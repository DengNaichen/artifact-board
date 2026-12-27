import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createDemoClient } from '../src/api/demoClient.ts';
import { unchangedActionIds } from '../../src/shared/revisions.ts';
import { evaluateClauseStatus, projectReceipts } from '../../src/shared/agreements.ts';

const id = 'board-q2-core';
test('only the latest receipt per signer up to the selected revision counts', () => {
  const clause = { requiredApproverIds: ['a', 'b'] };
  const rows = [
    ['a', 1, 'approved'],
    ['b', 2, 'approved'],
    ['a', 2, 'changes_requested'],
    ['a', 3, 'waived'],
  ].map(([actorId, revision, action]) => ['term', { actorId, revision, action }]);
  const state = (revision) =>
    evaluateClauseStatus(clause, projectReceipts(new Set(['term']), revision, rows).term);
  assert.equal(state(1).state, 'pending');
  assert.equal(state(2).state, 'changes_requested');
  assert.equal(state(3).state, 'pending');
  rows.push(['term', { actorId: 'b', revision: 3, action: 'approved' }]);
  assert.equal(state(3).state, 'approved');
  assert.deepEqual(projectReceipts(new Set(), 3, rows), {});
});

test('only unchanged actions carry forward', () => {
  const doc = (items) => ({ cards: [{ type: 'action', items }] });
  const task = { id: 'a', title: 'one' };
  assert.deepEqual(
    unchangedActionIds(doc([task, { id: 'b' }]), doc([{ ...task }, { id: 'b', title: 'changed' }, { id: 'c' }])),
    ['a'],
  );
});

test('demo isolates draft, history and current revision and rejects stale writes', async () => {
  const api = createDemoClient();
  const input = { revision: 2, targetId: 'cl_window', action: 'approved' };
  await assert.rejects(api.recordReceipt(id, { ...input, targetId: 'cl_schema' }));
  await api.recordReceipt(id, input);
  await api.recordReceipt(id, { revision: 2, targetId: 'act_api', action: 'submitted', actionStatus: 'done' });
  await api.recordVerification(id, { revision: 2, entryId: 'ver_rows', status: 'failed' });
  const draft = await api.getBoard(id, 'draft');
  assert.deepEqual(draft.receipts, {});
  await assert.rejects(api.publish(id, { expectedRevision: 1 }));
  const next = await api.publish(id, { expectedRevision: 2 });
  assert.equal(next.actionStates.act_api.status, 'done');
  assert.ok(next.receipts.cl_window.every((r) => r.stale));
  assert.equal(next.pulse.agreementSummary.approved, 0);
  assert.equal(next.pulse.staleReceiptCount, 4);
  assert.notEqual(next.verifications.ver_rows?.status, 'failed');
  await assert.rejects(api.recordReceipt(id, input));
  await assert.rejects(api.recordVerification(id, { revision: 2, entryId: 'ver_rows', status: 'passed' }));
  await api.recordReceipt(id, { ...input, revision: 3, action: 'changes_requested' });
  const past = await api.getBoard(id, 2);
  assert.equal(past.canInteract, false);
  assert.equal(past.verifications.ver_rows.status, 'failed');
  assert.equal(past.receipts.cl_window.find((r) => r.actorId === 'actor-tech').action, 'approved');
  await assert.rejects(api.getBoard(id, 99));
});

test('list and detail count only unresolved root comments', async () => {
  const api = createDemoClient();
  const board = await api.getBoard(id);
  assert.equal(board.commentCounts.schedule, 1);
  assert.equal(board.commentCounts.delivery_v2, undefined);
  await api.resolveComment(id, { commentId: 'cmt-1', status: 'resolved' });
  const updated = await api.getBoard(id);
  assert.equal(updated.pulse.openCommentCount, board.pulse.openCommentCount - 1);
  assert.deepEqual((await api.listBoards()).find((b) => b.id === id).pulse, updated.pulse);
});

test('understanding follows the content, including verification changes and files', async () => {
  const api = createDemoClient();
  const board = await api.getBoard(id);
  const verification = board.document.cards.find((c) => c.type === 'verification');
  const delivery = board.document.cards.find((c) => c.type === 'deliverable');
  for (const { id: cardId } of [verification, delivery]) {
    await api.markUnderstanding(board, cardId, board.understandings[cardId].key, true);
  }
  const marked = await api.getBoard(id);
  assert.equal(marked.understandings[verification.id].people.length, 1);
  await api.recordVerification(id, { revision: 2, entryId: 'ver_rows', status: 'failed' });
  await api.uploadAttachment(id, new File(['report'], 'test.txt', { type: 'text/plain' }), delivery.id);
  const changed = await api.getBoard(id);
  for (const { id: cardId } of [verification, delivery]) {
    assert.equal(changed.understandings[cardId].people.length, 0);
    await assert.rejects(api.markUnderstanding(board, cardId, board.understandings[cardId].key, true));
  }
});

test('rollback targets only the requested revision and instance', async () => {
  const api = createDemoClient();
  const draft = await api.rollback(id, { targetRevision: 1, mode: 'to_draft' });
  assert.equal(draft.currentRevision, 2);
  assert.equal(draft.canInteract, false);
  assert.deepEqual(draft.document, (await api.getBoard(id, 1)).document);
  const release = await api.rollback(id, { targetRevision: 1, mode: 'publish' });
  assert.equal(release.revision, 3);
  assert.deepEqual(release.document, draft.document);
  assert.equal((await createDemoClient().getBoard(id)).revision, 2);
});
