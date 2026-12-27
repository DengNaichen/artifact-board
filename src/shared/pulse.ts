import { actionStatusOf, verificationOf } from './cards.ts';
import type { BoardDocument, ActionState, VerificationState, Receipt, Pulse } from './board.ts';
import { evaluateClauseStatus } from './agreements.ts';

export function countOpenThreads(
  comments: Iterable<{ targetId: string; parentId: string | null; status: string }>,
): Record<string, number> {
  const counts: Record<string, number> = Object.create(null);
  for (const c of comments)
    if (!c.parentId && c.status === 'open') counts[c.targetId] = (counts[c.targetId] ?? 0) + 1;
  return counts;
}

export function computePulse(
  document: BoardDocument,
  actionStates: Record<string, ActionState>,
  verifications: Record<string, VerificationState>,
  receipts: Record<string, Receipt[]>,
  commentCounts: Record<string, number>,
): Pulse {
  const actionSummary = { total: 0, done: 0, inProgress: 0, blocked: 0, todo: 0 };
  const verificationSummary = { total: 0, passed: 0, failed: 0, blocked: 0, untested: 0 };
  const agreementSummary = { total: 0, approved: 0, changesRequested: 0, pending: 0 };
  for (const card of document.cards) {
    if (card.type === 'action')
      for (const item of card.items) {
        const status = actionStatusOf(item, actionStates);
        actionSummary.total++;
        actionSummary[status === 'in_progress' ? 'inProgress' : status]++;
      }
    if (card.type === 'verification')
      for (const entry of card.entries) {
        verificationSummary.total++;
        verificationSummary[verificationOf(entry, verifications).status]++;
      }
    if (card.type === 'agreement')
      for (const clause of card.clauses ?? []) {
        const { state } = evaluateClauseStatus(clause, receipts[clause.id] ?? []);
        agreementSummary.total++;
        agreementSummary[state === 'changes_requested' ? 'changesRequested' : state]++;
      }
  }
  const openCommentCount = Object.values(commentCounts).reduce((s, n) => s + n, 0);
  const staleReceiptCount = Object.values(receipts)
    .flat()
    .filter((r) => r.stale).length;
  const blockers = (
    [
      [agreementSummary.pending, '条约定待确认'],
      [agreementSummary.changesRequested, '条约定需修改'],
      [actionSummary.total - actionSummary.done, '项行动未完成'],
      [verificationSummary.total - verificationSummary.passed, '项核验未通过'],
      [openCommentCount, '条批注待解决'],
      [staleReceiptCount, '条回执待重新确认'],
    ] as [number, string][]
  ).filter(([n]) => n > 0);

  return {
    canSignOff: !blockers.length,
    headline: !blockers.length ? '可以签收' : '暂不能签收 · ' + blockers[0].join(' '),
    actionSummary,
    verificationSummary,
    agreementSummary,
    openCommentCount,
    staleReceiptCount,
  };
}
