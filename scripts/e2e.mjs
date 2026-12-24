import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { AjvJsonSchemaValidator } from '@modelcontextprotocol/sdk/validation/ajv';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { documentSchema } from '../src/schema.js';

const origin = (process.env.ARTIFACT_URL ?? 'http://127.0.0.1:19486').replace(/\/$/, '');
const ownerToken = process.env.ARTIFACT_TOKEN ?? 'local-demo-token';
const fixture = JSON.parse(await readFile(new URL('../examples/q2-platform-delivery.json', import.meta.url), 'utf8'));
const clients = [];
async function connect(token, name) {
  const client = new Client({ name, version: '1.0.0' });
  clients.push(client);
  await client.connect(new StreamableHTTPClientTransport(new URL(origin + '/mcp'), { requestInit: { headers: { Authorization: 'Bearer ' + token } } }));
  return client;
}
async function call(client, name, args = {}) {
  const response = await client.callTool({ name, arguments: args });
  if (response.isError) throw new Error(response.content.map(item => item.text).join('\n'));
  return response.structuredContent?.result ?? JSON.parse(response.content[0].text);
}
async function http(path, token = ownerToken, body, method = body === undefined ? 'GET' : 'POST', requestOrigin = 'http://localhost:5173') {
  const response = await fetch(origin + path, { method, headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json', Origin: requestOrigin }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  return { status: response.status, body: response.status === 204 ? null : await response.json(), headers: response.headers };
}
async function expectStatus(path, token, body, status, method) {
  const response = await http(path, token, body, method);
  assert.equal(response.status, status, JSON.stringify(response.body));
  if (status >= 400) { assert.equal(response.body.status, status); assert.equal(typeof response.body.error, 'string'); }
  return response.body;
}
async function upload(base, token, { bytes, filename, type, targetId }, status = 201) {
  const form = new FormData();
  if (bytes !== undefined) form.append('file', new Blob([bytes], { type }), filename);
  if (targetId !== undefined) form.append('targetId', targetId);
  const response = await fetch(origin + base + '/attachments', {
    method: 'POST', headers: { Authorization: 'Bearer ' + token }, body: form
  });
  const attachment = await response.json();
  assert.equal(response.status, status, JSON.stringify(attachment));
  if (status === 201) {
    assert.equal(attachment.boardId, base.split('/').at(-1));
    assert.equal(attachment.targetId, targetId ?? '_board');
    assert.equal(attachment.filename, filename);
    assert.equal(attachment.contentType, type);
    assert.equal(attachment.sizeBytes, Buffer.byteLength(bytes));
    assert.equal(attachment.sha256, createHash('sha256').update(bytes).digest('hex'));
    assert.equal(attachment.url, base + '/attachments/' + attachment.id);
    assert.ok(!Object.hasOwn(attachment, 'r2_key'));
  }
  return attachment;
}
async function checkDownload(attachment, token, bytes, disposition) {
  const response = await fetch(origin + attachment.url, { headers: { Authorization: 'Bearer ' + token } });
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('content-type'), attachment.contentType);
  assert.equal(response.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(response.headers.get('content-security-policy'), 'sandbox');
  assert.equal(response.headers.get('cache-control'), 'private, no-store');
  assert.ok(response.headers.get('content-disposition').startsWith(disposition + '; filename="'));
  assert.ok(response.headers.get('content-disposition').includes("filename*=UTF-8''" + encodeURIComponent(attachment.filename)));
  assert.deepEqual(Buffer.from(await response.arrayBuffer()), Buffer.from(bytes));
}
const toolNames = async client => (await client.listTools()).tools.map(tool => tool.name).sort();
const readTools = ['whoami', 'list_members', 'list_boards', 'get_board', 'get_agent_context'];
const collaborate = ['record_receipt', 'record_verification', 'comment', 'save_agent_context', 'delete_agent_context'];
const pass = text => console.log('PASS ' + text);
const validator = new AjvJsonSchemaValidator();
function resolveBinding(model, path) {
  return path.split('/').slice(1).reduce((value, key) => value?.[key], model);
}
function checkSurface(artifact, catalog) {
  const [create, update] = artifact.a2ui;
  assert.equal(create.version, '1.0'); assert.equal(update.version, '1.0');
  assert.equal(create.createSurface.catalogId, catalog.catalogId);
  assert.equal(create.createSurface.surfaceId, update.updateDataModel.surfaceId);
  assert.equal(update.updateDataModel.path, '/');
  const components = create.createSurface.components, model = update.updateDataModel.value;
  assert.equal(new Set(components.map(component => component.id)).size, components.length);
  assert.ok(components.find(component => component.id === 'root'));
  for (const component of components) {
    const schema = catalog.components[component.component];
    assert.ok(schema, component.component);
    const validate = validator.getValidator({ ...schema, properties: { ...schema.properties, id: { type: 'string' } }, required: [...schema.required, 'id'], additionalProperties: false });
    const checked = validate(component);
    assert.ok(checked.valid, `${component.id}: ${checked.errorMessage}`);
    for (const child of component.children ?? []) assert.ok(components.some(value => value.id === child));
    for (const value of Object.values(component)) if (value && typeof value === 'object' && '@path' in value) assert.notEqual(resolveBinding(model, value['@path']), undefined);
  }
  return { components, model };
}

async function checkCatalog(client, catalog) {
  const { resources } = await client.listResources();
  assert.deepEqual(resources.map(resource => resource.uri), ['artifact://catalog']);
  assert.equal(resources[0].mimeType, 'application/json');
  const result = await client.readResource({ uri: 'artifact://catalog' });
  assert.deepEqual(JSON.parse(result.contents[0].text), catalog);
  await assert.rejects(client.readResource({ uri: 'artifact://private' }));
}

try {
  const health = await http('/'); assert.equal(health.body.status, 'ok');
  assert.equal(health.body.api, '/api/boards');
  const session = await fetch(origin + '/api/session');
  const me = (await session.json()).actor;
  assert.equal(me.id, 'demo:local');
  const peerToken = 'local-peer-token';
  const peer = await connect(peerToken, 'peer-e2e');
  const colleague = await call(peer, 'whoami');
  assert.notEqual(me.id, colleague.id);
  const preflight = await http('/api/boards', ownerToken, undefined, 'OPTIONS');
  assert.equal(preflight.status, 204);
  assert.equal(preflight.headers.get('access-control-allow-origin'), 'http://localhost:5173');
  assert.match(preflight.headers.get('access-control-allow-headers'), /Authorization/);
  assert.equal((await http('/api/session', ownerToken, undefined, 'GET', 'http://127.0.0.1:5173')).headers.get('access-control-allow-origin'), 'http://127.0.0.1:5173');
  assert.equal((await http('/', ownerToken, undefined, 'GET', 'https://untrusted.example')).status, 403);
  await expectStatus('/api/session', 'invalid', undefined, 401);
  const owner = await connect(ownerToken, 'owner-e2e');
  assert.deepEqual(await toolNames(owner), [...readTools, ...collaborate, 'save_draft'].sort());
  const catalog = (await http('/api/catalog')).body;
  assert.deepEqual((await http('/a2ui/v1_0/catalog.json')).body, catalog);
  assert.equal(catalog.protocolVersion, '1.0');
  assert.equal(catalog.catalogId, 'https://artifact-board.local/a2ui/v1_0/catalog.json');
  await checkCatalog(owner, catalog);
  assert.ok(validator.getValidator(catalog.documentSchema)(fixture).valid);
  const second = JSON.parse(await readFile(new URL('../examples/data-sync-acceptance.json', import.meta.url), 'utf8'));
  assert.ok(validator.getValidator(catalog.documentSchema)(second).valid);
  assert.equal(new Set(documentSchema.parse(fixture).cards.map(card => card.type)).size, 4);
  pass('health, session, CORS, eleven MCP tools and one matching catalog resource');

  const invalids = [
    document => { document.cards[1].clauses[0].id = 'act_design'; },
    document => { document.cards[0].id = 'root'; },
    document => { document.cards[0].id = 'constructor'; },
    document => { document.cards[0].id = '1invalid'; },
    document => { document.cards[0].span = 'third'; },
    document => { document.cards[0].items[0].defaultStatus = 'risk'; },
    document => { document.cards[3].entries[0].status = 'pending'; },
    document => { document.cards[0].manual_drift = true; },
    document => { document.pulse = { canSignOff: true }; },
    document => { document.cards[0].type = 'checklist'; },
    document => { document.summary = '字'.repeat(90000); }
  ];
  for (const mutate of invalids) {
    const document = structuredClone(fixture); mutate(document);
    await expectStatus('/api/boards', ownerToken, { document }, 400);
    await assert.rejects(call(owner, 'save_draft', { document }));
  }
  const document = structuredClone(fixture);
  assert.deepEqual(await call(owner, 'whoami'), me);
  const members = await call(owner, 'list_members');
  assert.deepEqual(members, (await http('/api/members')).body);
  assert.ok(members.some(m => m.id === colleague.id));
  assert.ok(members.every(m => !('token_hash' in m)));
  document.cards[1].clauses[0].requiredApproverIds = [colleague.id, me.id];
  document.cards[0].items[0].ownerId = colleague.id;
  document.recipientIds = [colleague.id];
  await expectStatus('/api/boards', ownerToken, { document: { ...document, recipientIds: ['missing'] } }, 400);
  await expectStatus('/api/boards', ownerToken, { document: { ...document, ownerId: 'missing' } }, 400);
  await assert.rejects(call(owner, 'save_draft', { document, publishImmediately: true }));
  const created = await call(owner, 'save_draft', { document });
  const boardId = created.id, base = '/api/boards/' + boardId;
  assert.deepEqual(created.createdBy, { id: me.id, label: me.label });
  assert.deepEqual(created.recipients, [{ id: colleague.id, label: colleague.label }]);
  assert.equal(created.currentRevision, 0);
  assert.equal(created.draftMeta.draftVersion, 1);
  assert.equal(created.ref, 'draft');
  assert.equal(created.draftMeta.hasUnpublishedChanges, true);
  assert.equal(created.revisions.length, 0);
  assert.equal(created.canInteract, false);
  assert.deepEqual(created.attachments, []);
  const draftSurface = checkSurface(created, catalog);
  assert.equal(draftSurface.components.find(component => component.id === 'terms').span, 'wide');
  assert.equal(created.actionStates.act_design.status, 'done');
  assert.equal(created.pulse.actionSummary.total, 4);
  await expectStatus(base, ownerToken, undefined, 404);
  assert.equal(created.document.cards[0].items[0].owner, colleague.label);
  assert.deepEqual(await toolNames(peer), await toolNames(owner));
  await expectStatus(base + '/shares', ownerToken, undefined, 405);
  await expectStatus(base + '/revoke', ownerToken, {}, 405);
  assert.equal((await call(peer, 'get_board', { boardId, ref: 'draft' })).draftMeta.draftVersion, 1);
  pass('strict 4+1 schema, global ID and UTF-8 size checks, draft-only and member access');

  const extra = { id: 'extra', type: 'deliverable', title: '附录', markdown: '补充说明' };
  const patch = { expectedDraftVersion: 1, mode: 'patch', operations: [
    { op: 'update_meta', title: fixture.title + ' v1', owner: '测试负责人' },
    { op: 'upsert_card', card: extra, afterId: 'terms' },
    { op: 'remove_card', cardId: 'extra' },
    { op: 'upsert_card', card: extra, afterId: 'terms' }
  ] };
  const edited = await call(peer, 'save_draft', { boardId, ...patch });
  assert.equal(edited.createdBy.id, me.id);
  assert.equal(edited.draftMeta.draftVersion, 2);
  assert.equal(edited.document.cards[2].id, 'extra');
  await expectStatus(base + '/draft', peerToken, patch, 409, 'PATCH');
  await assert.rejects(call(peer, 'save_draft', { boardId, ...patch }), /"status":409/);
  await expectStatus(base + '/draft', peerToken, { ...patch, expectedDraftVersion: 2, operations: [{ op: 'upsert_card', card: extra, afterId: 'missing' }] }, 400, 'PATCH');
  await expectStatus(base + '/draft', peerToken, { ...patch, expectedDraftVersion: 2, operations: [{ op: 'remove_card', cardId: 'missing' }] }, 404, 'PUT');
  const races = await Promise.all([http(base + '/draft', ownerToken, { ...patch, expectedDraftVersion: 2 }), http(base + '/draft', peerToken, { ...patch, expectedDraftVersion: 2 }, 'PATCH')]);
  assert.deepEqual(races.map(value => value.status).sort(), [200, 409]);
  assert.equal((await http(base + '/ping')).body.draftVersion, 3);
  assert.equal((await call(owner, 'get_board', { boardId, ref: 'draft', includeHistory: true })).history.filter(event => event.type === 'draft_updated').length, 2);

  await expectStatus(base + '/publish', ownerToken, { expectedDraftVersion: 2 }, 409);
  await assert.rejects(call(owner, 'publish', { boardId, expectedDraftVersion: 3, expectedRevision: 0 }));
  const published = await expectStatus(base + '/publish', ownerToken, { expectedDraftVersion: 3, expectedRevision: 0, changelog: '首次发布' }, 200);
  assert.equal(published.revision, 1); assert.equal(published.draftMeta.baseRevision, 1);
  assert.equal(published.draftMeta.hasUnpublishedChanges, false);
  assert.equal(published.revisions[0].revisionId, published.revisionId);
  assert.equal(published.revisions[0].actorLabel, me.label);
  const publishedSurface = checkSurface(published, catalog);
  assert.deepEqual(publishedSurface.model.pulse, published.pulse);
  assert.equal(new Set(publishedSurface.components.map(component => component.component)).size, 5);
  assert.deepEqual(await call(owner, 'get_board', { boardId }), (await http(base)).body);
  const visible = await call(peer, 'get_board', { boardId });
  assert.equal(visible.canInteract, true); assert.equal(visible.draftMeta.draftVersion, 3);
  const list = await call(owner, 'list_boards', { project: 'platform' });
  assert.deepEqual(list, (await http('/api/boards?project=platform')).body);
  const summary = list.find(item => item.id === boardId);
  assert.equal(summary.cardCount, 5); assert.equal(summary.owner, '测试负责人'); assert.equal(summary.dueDate, document.dueDate);
  assert.deepEqual(summary.pulse, published.pulse);
  assert.deepEqual(await call(peer, 'list_boards'), (await http('/api/boards', peerToken)).body);

  pass('partial patch, draft CAS (including concurrent writes), immutable publication, summary and A2UI projection');

  const receipt = { revision: 1, targetId: 'cl_scope', action: 'approved', note: '评审确认' };
  const observation = { revision: 1, entryId: 'ver_access', status: 'passed', observed: '24/24 通过', evidenceRef: 'run-001' };
  await expectStatus(base + '/receipts', peerToken, { ...receipt, actorId: me.id }, 400);
  await expectStatus(base + '/receipts', peerToken, { ...receipt, actionStatus: 'done' }, 400);
  await expectStatus(base + '/receipts', peerToken, { ...receipt, action: 'unknown' }, 400);
  await expectStatus(base + '/receipts', peerToken, { ...receipt, targetId: 'missing' }, 404);
  await expectStatus(base + '/verifications', peerToken, { ...observation, entryId: 'missing' }, 404);
  const reviewed = await call(peer, 'record_receipt', { boardId, ...receipt });
  assert.equal(reviewed.pulse.agreementSummary.pending, 2);
  await expectStatus(base + '/receipts', ownerToken, { ...receipt, action: 'changes_requested' }, 200);
  assert.equal((await http(base)).body.pulse.agreementSummary.changesRequested, 1);
  await expectStatus(base + '/receipts', ownerToken, receipt, 200);
  await expectStatus(base + '/receipts', peerToken, { revision: 1, targetId: 'cl_recovery', action: 'waived' }, 200);
  const blocked = await call(peer, 'record_receipt', { boardId, revision: 1, targetId: 'act_migrate', action: 'submitted', actionStatus: 'blocked', note: '等待试点确认' });
  assert.equal(blocked.pulse.actionSummary.blocked, 1);
  await call(peer, 'record_receipt', { boardId, revision: 1, targetId: 'act_migrate', action: 'submitted', actionStatus: 'done', note: '迁移完成' });
  for (const targetId of ['act_test', 'act_release']) {
    await expectStatus(base + '/receipts', ownerToken, { revision: 1, targetId, action: 'accepted', actionStatus: 'done' }, 200);
  }
  const waiting = await call(peer, 'record_verification', { boardId, ...observation, status: 'blocked' });
  assert.equal(waiting.pulse.verificationSummary.blocked, 1);
  await call(peer, 'record_verification', { boardId, ...observation });
  await expectStatus(base + '/verifications', peerToken, { revision: 1, entryId: 'ver_recovery', status: 'failed', observed: '18 分钟', evidenceRef: 'run-002' }, 200);
  assert.equal((await http(base)).body.pulse.verificationSummary.failed, 1);
  const state = await expectStatus(base + '/verifications', peerToken, { revision: 1, entryId: 'ver_recovery', status: 'passed', observed: '10 分钟' }, 200);
  assert.equal(state.verifications.ver_recovery.evidenceRef, 'run-002');
  assert.equal(state.verifications.ver_access.actorId, colleague.id);
  assert.equal(state.actionStates.act_migrate.note, '迁移完成');
  assert.equal(state.pulse.canSignOff, true);
  assert.equal(state.document.cards[3].markdown, document.cards[2].markdown);
  assert.equal(state.document.cards[4].entries[0].status, 'untested');
  const png = { filename: 'preview.png', type: 'image/png', targetId: 'extra',
    bytes: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGOIy7oEAALEAZsmm+uxAAAAAElFTkSuQmCC', 'base64') };
  const csv = { filename: '核验结果.csv', type: 'text/csv', bytes: Buffer.from('check,result\naccess,passed\n') };
  const image = await upload(base, peerToken, png);
  const report = await upload(base, peerToken, csv);
  const binary = await upload(base, ownerToken, { ...csv, filename: 'export.CSV', type: 'application/octet-stream', targetId: 'extra' });
  assert.equal(image.actorId, colleague.id);
  assert.equal(image.actorLabel, colleague.label);
  assert.equal(report.actorId, colleague.id);
  assert.equal(binary.actorId, me.id);
  const attachments = await expectStatus(base + '/attachments', peerToken, undefined, 200);
  assert.deepEqual(attachments, [image, report, binary]);
  assert.deepEqual(await expectStatus(base + '/attachments?targetId=extra', peerToken, undefined, 200), [image, binary]);
  assert.deepEqual(await expectStatus(base + '/attachments?targetId=_board', peerToken, undefined, 200), [report]);
  await expectStatus(base + '/attachments?targetId=root', peerToken, undefined, 400);
  await checkDownload(image, peerToken, png.bytes, 'inline');
  await checkDownload(report, peerToken, csv.bytes, 'attachment');
  await checkDownload(binary, ownerToken, csv.bytes, 'attachment');
  await expectStatus(image.url, 'invalid', undefined, 401);
  await expectStatus(base + '/attachments/' + randomUUID(), peerToken, undefined, 404);

  await upload(base, peerToken, {}, 400);
  await upload(base, peerToken, { ...png, targetId: 'root' }, 400);
  await upload(base, peerToken, { ...png, bytes: Buffer.alloc(10 * 1024 * 1024 + 1) }, 400);
  for (const [filename, type, bytes] of [
    ['blocked.svg', 'image/svg+xml', '<svg/>'],
    ['blocked.html', 'text/html', '<script>alert(1)</script>'],
    ['blocked.js', 'application/javascript', 'alert(1)'],
    ['blocked.svg', 'application/octet-stream', '<svg/>']
  ]) await upload(base, peerToken, { filename, type, bytes }, 400);
  assert.deepEqual(await expectStatus(base + '/attachments', peerToken, undefined, 200), attachments);
  const linkedComment = { revision: 1, targetId: 'extra', body: '请补充证据', attachmentIds: [image.id, report.id] };
  for (const attachmentIds of [['invalid'], [randomUUID()], Array(11).fill(image.id)]) {
    await expectStatus(base + '/comments', peerToken, { ...linkedComment, attachmentIds }, 400);
  }
  await assert.rejects(call(peer, 'comment', { op: 'add', boardId, ...linkedComment, attachmentIds: [randomUUID()] }), /"status":400/);
  const beforeComment = (await http(base + '/ping')).body;
  const root = await call(peer, 'comment', { op: 'add', boardId, ...linkedComment });
  const reply = await expectStatus(base + '/comments', peerToken, { revision: 1, targetId: 'extra', parentId: root.id, body: '正在补充', attachmentIds: [report.id] }, 200);
  assert.deepEqual(root.attachmentIds, linkedComment.attachmentIds);
  assert.deepEqual(reply.attachmentIds, [report.id]);
  assert.equal(reply.parentId, root.id);
  assert.equal(root.boardId, boardId);
  assert.ok((await http(base + '/ping')).body.lastEventId > beforeComment.lastEventId);
  const commented = await call(peer, 'get_board', { boardId });
  assert.equal(commented.comments.length, 2);
  assert.deepEqual(commented.attachments, attachments);
  assert.deepEqual(commented.comments.find(comment => comment.id === root.id).attachmentIds, linkedComment.attachmentIds);
  assert.deepEqual(commented.comments.find(comment => comment.id === reply.id).attachmentIds, [report.id]);
  assert.deepEqual(commented.attachments, (await http(base, peerToken)).body.attachments);
  const uploadEvents = (await call(owner, 'get_board', { boardId, includeHistory: true })).history.filter(event => event.type === 'attachment_uploaded');
  assert.deepEqual(uploadEvents.map(event => event.detail.attachmentId), [binary.id, report.id, image.id]);
  pass('R2 uploads, SHA-256, filtered lists, secure downloads, MIME/size validation and HTTP/MCP comment attachments');
  assert.equal(commented.pulse.openCommentCount, 1);
  assert.equal(commented.pulse.canSignOff, false);
  await expectStatus(base + '/comments/resolve', peerToken, { commentId: reply.id, status: 'resolved' }, 404);

  const reviewerPing = (await http(base + '/ping', peerToken)).body;
  assert.equal(reviewerPing.draftVersion, 3);
  pass('all receipt actions, named approvers, all-done signoff, live verification and comment pulse');

  const desired = structuredClone(state.document);
  desired.title += ' v2'; desired.project = 'platform-next';
  desired.cards[0].items.find(item => item.id === 'act_release').owner += ' ';
  desired.cards.find(card => card.id === 'terms').clauses[0].condition += '（新增回归要求）';
  desired.cards = desired.cards.filter(card => card.id !== 'extra');
  const replaced = await expectStatus(base + '/draft', peerToken, { expectedDraftVersion: 3, mode: 'replace', document: desired }, 200, 'PUT');
  assert.equal(replaced.draftMeta.draftVersion, 4);
  assert.equal((await http(base + '/ping', peerToken)).body.draftVersion, 4);
  assert.equal((await http(base)).body.document.title, state.document.title);
  assert.ok((await call(peer, 'get_board', { boardId, includeHistory: true })).history.some(event => event.type.startsWith('draft_')));
  await expectStatus(base + '/publish', ownerToken, { expectedRevision: 0 }, 409);
  const v2 = await expectStatus(base + '/publish', ownerToken, { expectedDraftVersion: 4, expectedRevision: 1, changelog: '调整范围' }, 200);
  assert.equal(v2.revision, 2);
  assert.deepEqual(v2.actionStates.act_migrate, state.actionStates.act_migrate);
  assert.equal(v2.actionStates.act_test.status, 'done');
  assert.equal(v2.actionStates.act_release.status, 'todo');
  assert.equal(v2.verifications.ver_access.status, 'untested');
  assert.equal(v2.pulse.agreementSummary.approved, 0);
  assert.equal(v2.receipts.cl_scope.length, 2);
  assert.ok(v2.receipts.cl_scope.every(receipt => receipt.stale && receipt.revision === 1));
  assert.equal(v2.pulse.staleReceiptCount, 6);
  assert.equal(v2.commentCounts.extra, 1);
  assert.equal(v2.pulse.canSignOff, false);
  const historical = await call(peer, 'get_board', { boardId, ref: 1 });
  assert.deepEqual(historical.document, state.document);
  assert.equal(historical.canInteract, false);
  assert.equal(historical.verifications.ver_access.status, 'passed');
  assert.ok(historical.receipts.cl_scope.every(receipt => !receipt.stale));
  assert.deepEqual(historical, (await http(base + '?ref=1', peerToken)).body);
  await expectStatus(base + '/receipts', peerToken, receipt, 409);
  await expectStatus(base + '/verifications', peerToken, observation, 409);
  await expectStatus(base + '/comments', peerToken, { revision: 1, targetId: 'terms', body: '过期' }, 409);
  const signed = await call(peer, 'record_receipt', { boardId, ...receipt, revision: 2 });
  assert.equal(signed.pulse.staleReceiptCount, 5);
  assert.equal(signed.receipts.cl_scope.filter(receipt => !receipt.stale).length, 1);
  assert.equal(signed.pulse.agreementSummary.pending, 2);
  await expectStatus(base + '/receipts', ownerToken, { ...receipt, revision: 2 }, 200);
  const confirmed = (await http(base)).body;
  assert.equal(confirmed.pulse.agreementSummary.approved, 1);
  assert.equal(confirmed.pulse.staleReceiptCount, 4);
  await call(peer, 'comment', { op: 'add', boardId, revision: 2, targetId: 'extra', parentId: root.id, body: '跨版本补充' });
  const resolved = await call(peer, 'comment', { op: 'resolve', boardId, commentId: root.id });
  assert.equal(resolved.status, 'resolved'); assert.ok(resolved.resolvedBy); assert.ok(resolved.resolvedAt);
  const reopened = await call(peer, 'comment', { op: 'reopen', boardId, commentId: root.id });
  assert.equal(reopened.status, 'open'); assert.equal(reopened.resolvedAt, null);
  await expectStatus(base + '/comments/resolve', peerToken, { commentId: root.id, status: 'resolved' }, 200);
  assert.equal((await http(base)).body.pulse.openCommentCount, 0);
  const restored = await expectStatus(base + '/rollback', ownerToken, { targetRevision: 1, mode: 'to_draft' }, 200);
  assert.equal(restored.currentRevision, 2); assert.equal(restored.draftMeta.draftVersion, 5);
  assert.deepEqual(restored.document, historical.document);
  const v3 = await expectStatus(base + '/rollback', ownerToken, { targetRevision: 1, mode: 'publish', changelog: '回滚演示' }, 200);
  assert.equal(v3.revision, 3); assert.deepEqual(v3.document, historical.document);
  assert.equal(v3.draftMeta.baseRevision, 3); assert.equal(v3.draftMeta.draftVersion, 6);
  assert.equal(v3.revisions.length, 3); assert.equal(v3.comments.length, 3);
  assert.deepEqual(v3.comments.find(comment => comment.body === '跨版本补充').attachmentIds, []);
  assert.deepEqual(v3.attachments, attachments);
  assert.ok(v3.receipts.cl_scope.every(receipt => receipt.stale));
  assert.deepEqual((await call(peer, 'get_board', { boardId, ref: 2 })).document, v2.document);
  pass('byte-exact action inheritance, stale receipts and re-signing, historical isolation, cross-version threads and rollback');

  second.cards[0].clauses[0].requiredApproverIds = [me.id];
  const immediate = await expectStatus('/api/boards', ownerToken, { document: second, publishImmediately: true, changelog: '直接发布' }, 201);
  assert.equal(immediate.currentRevision, 1); assert.equal(immediate.draftMeta.draftVersion, 1);
  assert.equal(immediate.revisions[0].changelog, '直接发布');
  assert.deepEqual((await call(owner, 'get_board', { boardId: immediate.id })).document, immediate.document);
  const immediateBase = '/api/boards/' + immediate.id;
  const simultaneous = await Promise.all([
    http(immediateBase + '/publish', ownerToken, { expectedDraftVersion: 1, expectedRevision: 1 }),
    http(immediateBase + '/publish', ownerToken, { expectedDraftVersion: 1, expectedRevision: 1 })
  ]);
  assert.deepEqual(simultaneous.map(result => result.status).sort(), [200, 409]);
  assert.equal((await call(owner, 'get_board', { boardId: immediate.id })).revisions.length, 2);
  await expectStatus(immediateBase, peerToken, undefined, 200);
  const restricted = { revision: 2, targetId: 'cl_rows', action: 'approved' };
  for (const action of ['approved', 'waived', 'changes_requested', 'submitted', 'accepted']) {
    await expectStatus(immediateBase + '/receipts', peerToken, { ...restricted, action }, 403);
    await assert.rejects(call(peer, 'record_receipt', { boardId: immediate.id, ...restricted, action }), /"status":403/);
  }
  assert.equal((await call(peer, 'get_board', { boardId: immediate.id })).receipts.cl_rows, undefined);
  const own = await call(owner, 'record_receipt', { boardId: immediate.id, ...restricted });
  assert.equal(own.receipts.cl_rows[0].actorId, me.id);
  await expectStatus(immediateBase + '/receipts', peerToken, { ...restricted, targetId: 'cl_latency' }, 200);
  pass('only designated signers can submit via HTTP or MCP, unassigned clauses remain open');
  const otherAttachment = await upload(immediateBase, ownerToken, csv);
  await expectStatus(otherAttachment.url, 'invalid', undefined, 401);
  await expectStatus(immediateBase + '/attachments/' + image.id, ownerToken, undefined, 404);
  await expectStatus(base + '/attachments/' + otherAttachment.id, peerToken, undefined, 404);
  await expectStatus(base + '/comments', peerToken, { revision: 3, targetId: '_board', body: '跨看板附件', attachmentIds: [otherAttachment.id] }, 400);
  await assert.rejects(call(peer, 'comment', { op: 'add', boardId, revision: 3, targetId: '_board', body: '跨看板附件', attachmentIds: [otherAttachment.id] }), /"status":400/);
  assert.equal((await call(peer, 'get_board', { boardId: immediate.id })).id, immediate.id);
  const latest = (await http(base + '?includeHistory=1')).body;
  assert.ok(latest.history.some(event => event.type === 'rollback_published' && event.revision === 3));
  assert.ok(latest.history.some(event => event.type === 'comment_resolved'));
  assert.ok(latest.history.some(event => event.actor_id === colleague.id && event.detail.via === 'mcp'));
  assert.equal(latest.history.filter(event => event.type === 'receipt_recorded' && event.target_id === 'cl_scope' && event.revision === 1).length, 3);
  assert.equal((await http(base + '/ping')).body.lastEventId, latest.history[0].id);
  assert.deepEqual(latest, await call(owner, 'get_board', { boardId, includeHistory: true }));
  assert.deepEqual((await http(base + '?includeHistory=0')).body.history, []);
  pass('concurrent publish, shared access, append-only audit and ping parity');
  const markDoc = { title: 'Understanding', summary: '', cards: [
    { id: 'empty', type: 'deliverable', title: 'Empty', markdown: '  ' },
    { id: 'brief', type: 'deliverable', title: 'Brief', markdown: 'Original content' },
    { id: 'terms', type: 'agreement', title: 'Review', markdown: 'Review content', clauses: [] },
  ] };
  const draft = await call(owner, 'save_draft', { document: markDoc });
  const markBase = '/api/boards/' + draft.id;
  const markUrl = markBase + '/understanding';
  async function mark(body, status = 200) {
    const result = await fetch(origin + markUrl, {
      method: 'POST', headers: { Origin: origin, 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    });
    const data = await result.json();
    assert.equal(result.status, status, JSON.stringify(data));
    return data;
  }
  const brief = { cardId: 'brief', revision: 0, draftVersion: 1, key: draft.understandings.brief.key, understood: true };
  assert.equal(draft.understandings.empty, undefined);
  assert.deepEqual(draft.understandings.brief.people, []);
  await mark({ ...brief, cardId: 'empty' }, 404);
  await mark({ ...brief, actorId: colleague.id }, 400);
  await mark({ ...brief, draftVersion: 8 }, 409);
  assert.equal((await http(markUrl, ownerToken, brief, 'POST', origin)).status, 403);
  assert.equal((await mark(brief)).people[0].actorId, me.id);
  assert.equal((await mark(brief)).people.length, 1);
  const release = await expectStatus(markBase + '/publish', ownerToken, { expectedDraftVersion: 1 }, 200);
  assert.equal(release.understandings.brief.people.length, 1);
  await mark({ cardId: 'terms', revision: 1, key: release.understandings.terms.key, understood: true });
  const visibleMarks = await call(peer, 'get_board', { boardId: draft.id });
  assert.equal(visibleMarks.understandings.terms.people[0].actorId, me.id);
  assert.deepEqual(visibleMarks.pulse, release.pulse);
  assert.deepEqual(visibleMarks.receipts, {});
  markDoc.cards[1].markdown = 'New content';
  markDoc.cards[2].span = 'full';
  const modified = await call(owner, 'save_draft', {
    boardId: draft.id, expectedDraftVersion: release.draftMeta.draftVersion, mode: 'replace', document: markDoc
  });
  const updated = await expectStatus(markBase + '/publish', ownerToken, { expectedDraftVersion: modified.draftMeta.draftVersion }, 200);
  assert.deepEqual(updated.understandings.brief.people, []);
  assert.equal(updated.understandings.terms.people.length, 1);
  await mark({ ...brief, draftVersion: undefined, revision: 2 }, 409);
  assert.deepEqual((await mark({ cardId: 'terms', revision: 2, key: updated.understandings.terms.key, understood: false })).people, []);
  const old = await call(peer, 'get_board', { boardId: draft.id, ref: 1 });
  assert.equal(old.understandings.terms.people.length, 1);
  assert.equal(old.understandings.brief.people.length, 1);
  pass('personal browser-only understanding, content changes, history, removal and MCP readback');

  const ctxDoc = { title: 'Agent Channel', summary: 'Human summary only', cards: [
    { id: 'plan', type: 'action', title: 'Plan', items: [{ id: 'act_impl', title: 'Implement', defaultStatus: 'todo' }] },
    { id: 'delivery', type: 'deliverable', title: 'Delivery', markdown: 'Short human summary' }
  ] };
  const ctxDraft = await call(owner, 'save_draft', { document: ctxDoc });
  const ctxBase = '/api/boards/' + ctxDraft.id;
  assert.deepEqual(ctxDraft.agentContext, []);
  const beforeKey = ctxDraft.understandings.delivery.key;
  const ctxMarkUrl = ctxBase + '/understanding';
  const markCtx = await fetch(origin + ctxMarkUrl, {
    method: 'POST', headers: { Origin: origin, 'Content-Type': 'application/json' },
    body: JSON.stringify({ cardId: 'delivery', revision: 0, draftVersion: 1, key: beforeKey, understood: true })
  });
  assert.equal(markCtx.status, 200);

  const savedBoardCtx = await call(owner, 'save_agent_context', {
    boardId: ctxDraft.id, key: 'handoff', summary: 'Repo and branch anchors',
    body: 'repo: demo/service\nbranch: feat/sync\ncommand: npm test'
  });
  assert.equal(savedBoardCtx.targetId, '_board');
  assert.equal(savedBoardCtx.key, 'handoff');
  assert.equal(savedBoardCtx.revision, 0);
  assert.equal(savedBoardCtx.actorId, me.id);
  assert.equal(savedBoardCtx.sizeBytes, Buffer.byteLength(savedBoardCtx.body));

  const savedCardCtx = await http(ctxBase + '/agent-context', peerToken, {
    targetId: 'act_impl', key: 'constraints.v1', summary: 'Technical boundaries',
    body: JSON.stringify({ avoid: ['drop_table'], retryPolicy: 'exponential' })
  }, 'PUT');
  assert.equal(savedCardCtx.status, 200);
  assert.equal(savedCardCtx.body.targetId, 'act_impl');
  assert.equal(savedCardCtx.body.actorId, colleague.id);

  await expectStatus(ctxBase + '/agent-context', ownerToken, { targetId: 'missing_card', key: 'k1', body: 'x' }, 404, 'PUT');
  await expectStatus(ctxBase + '/agent-context', ownerToken, { key: 'k1', body: 'x', revision: 2 }, 400, 'POST');
  await expectStatus(ctxBase + '/agent-context', ownerToken, { key: 'constructor', body: 'x' }, 400, 'POST');
  await expectStatus(ctxBase + '/agent-context', ownerToken, { key: 'too-big', body: 'a'.repeat(65 * 1024) }, 400, 'POST');
  await assert.rejects(call(owner, 'save_agent_context', { boardId: ctxDraft.id, targetId: 'missing_card', key: 'k1', body: 'x' }), /"status":404/);

  const draftAfterCtx = await call(peer, 'get_board', { boardId: ctxDraft.id, ref: 'draft' });
  assert.equal(draftAfterCtx.draftMeta.draftVersion, 1);
  assert.equal(draftAfterCtx.understandings.delivery.key, beforeKey);
  assert.equal(draftAfterCtx.understandings.delivery.people.length, 1);
  assert.equal(draftAfterCtx.agentContext.length, 2);
  assert.ok(draftAfterCtx.agentContext.every(item => !('body' in item)));

  const allCtx = await call(peer, 'get_agent_context', { boardId: ctxDraft.id });
  assert.equal(allCtx.length, 2);
  assert.deepEqual(allCtx, (await http(ctxBase + '/agent-context', peerToken)).body);
  const filteredCtx = await call(owner, 'get_agent_context', { boardId: ctxDraft.id, targetId: 'act_impl', key: 'constraints.v1' });
  assert.equal(filteredCtx.length, 1);
  assert.equal(filteredCtx[0].body, savedCardCtx.body.body);
  assert.deepEqual(await call(owner, 'get_agent_context', { boardId: ctxDraft.id, key: 'nonexistent' }), []);

  const updatedBoardCtx = await call(peer, 'save_agent_context', {
    boardId: ctxDraft.id, key: 'handoff', summary: 'Updated anchors',
    body: 'repo: demo/service\ncommit: abc1234'
  });
  assert.equal(updatedBoardCtx.createdAt, savedBoardCtx.createdAt);
  assert.equal(updatedBoardCtx.actorId, colleague.id);
  assert.equal(updatedBoardCtx.summary, 'Updated anchors');

  const ctxPublished = await expectStatus(ctxBase + '/publish', ownerToken, { expectedDraftVersion: 1 }, 200);
  assert.equal(ctxPublished.currentRevision, 1);
  assert.equal(ctxPublished.understandings.delivery.people.length, 1);
  const deliveryCtx = await call(owner, 'save_agent_context', {
    boardId: ctxDraft.id, targetId: 'delivery', key: 'repro', summary: 'Verification commands', body: 'npm run verify'
  });
  assert.equal(deliveryCtx.revision, 1);
  const boardAfterDeliveryCtx = await call(owner, 'get_board', { boardId: ctxDraft.id, includeHistory: true });
  assert.equal(boardAfterDeliveryCtx.draftMeta.hasUnpublishedChanges, false);
  assert.equal(boardAfterDeliveryCtx.understandings.delivery.key, beforeKey);
  assert.equal(boardAfterDeliveryCtx.understandings.delivery.people.length, 1);
  assert.ok(boardAfterDeliveryCtx.history.some(event => event.type === 'agent_context_saved' && event.target_id === 'delivery'));

  const delMcp = await call(owner, 'delete_agent_context', { boardId: ctxDraft.id, targetId: 'delivery', key: 'repro' });
  assert.deepEqual(delMcp, { deleted: true, boardId: ctxDraft.id, targetId: 'delivery', key: 'repro' });
  await assert.rejects(call(owner, 'delete_agent_context', { boardId: ctxDraft.id, targetId: 'delivery', key: 'repro' }), /"status":404/);
  const delHttpQuery = await http(ctxBase + '/agent-context?targetId=act_impl&key=constraints.v1', ownerToken, undefined, 'DELETE');
  assert.equal(delHttpQuery.status, 200);
  assert.equal(delHttpQuery.body.deleted, true);
  const delHttpBody = await http(ctxBase + '/agent-context', ownerToken, { key: 'handoff' }, 'DELETE');
  assert.equal(delHttpBody.status, 200);
  await expectStatus(ctxBase + '/agent-context?key=handoff', ownerToken, undefined, 404, 'DELETE');
  const finalCtxBoard = await call(owner, 'get_board', { boardId: ctxDraft.id, includeHistory: true });
  assert.deepEqual(finalCtxBoard.agentContext, []);
  assert.equal(finalCtxBoard.understandings.delivery.people.length, 1);
  assert.ok(finalCtxBoard.history.some(event => event.type === 'agent_context_deleted' && event.target_id === 'delivery'));
  assert.equal((await http(ctxBase + '/ping')).body.lastEventId, finalCtxBoard.history[0].id);
  pass('agent context channel on drafts and revisions, HTTP and MCP CRUD, isolation from human marks and audit');

  console.log('All end-to-end checks passed.');
} finally {
  for (const client of clients.reverse()) await client.close().catch(() => {});
}
