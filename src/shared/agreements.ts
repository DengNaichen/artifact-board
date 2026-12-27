import type { AgreementClause, Receipt } from './board.ts';
export interface EvaluatedClauseStatus {
  state: 'approved' | 'changes_requested' | 'pending';
  metCount: number;
  requiredCount: number;
  hasStale: boolean;
  currentReceipts: Receipt[];
  staleReceipts: Receipt[];
  byActor: Record<string, Receipt>;
}

export function signerId(clause: AgreementClause, index: number, legacy?: Record<string, string>) {
  if (clause.requiredApproverIds?.length) return clause.requiredApproverIds[index];
  const name = clause.requiredApprovers?.[index];
  return name && legacy && Object.hasOwn(legacy, name) ? legacy[name] : undefined;
}

export function canSignClause(
  clause: AgreementClause,
  actorId?: string,
  legacy?: Record<string, string>,
): boolean {
  if (!actorId) return false;
  if (clause.requiredApproverIds?.length) return clause.requiredApproverIds.includes(actorId);
  return (
    !clause.requiredApprovers?.length ||
    clause.requiredApprovers.some((_, i) => signerId(clause, i, legacy) === actorId)
  );
}

export function evaluateClauseStatus(clause: AgreementClause, allReceipts: Receipt[] = []): EvaluatedClauseStatus {
  const currentReceipts = allReceipts.filter((r) => !r.stale),
    staleReceipts = allReceipts.filter((r) => r.stale);
  const byActor: Record<string, Receipt> = Object.create(null);
  const key = (r: Receipt) => (clause.requiredApproverIds ? r.actorId : r.actorLabel);
  for (const r of currentReceipts) byActor[key(r)] ??= r;
  const required = clause.requiredApproverIds ?? clause.requiredApprovers ?? [];
  const hasChanges = currentReceipts.some((r) => r.action === 'changes_requested');
  const approved = currentReceipts.filter((r) => r.action === 'approved' || r.action === 'waived');
  const requiredCount = required.length || 1;
  const metCount = required.length
    ? required.filter((l) => approved.some((r) => key(r) === l)).length
    : approved.length > 0
      ? 1
      : 0;
  return {
    state: hasChanges ? 'changes_requested' : metCount === requiredCount ? 'approved' : 'pending',
    metCount,
    requiredCount,
    hasStale: staleReceipts.length > 0,
    currentReceipts,
    staleReceipts,
    byActor,
  };
}

// History is ordered by revision and then insertion order. The last receipt wins per signer.
export function projectReceipts(
  targets: Set<string>,
  revision: number,
  history: Iterable<[string, Omit<Receipt, 'stale'>]>,
): Record<string, Receipt[]> {
  const grouped = new Map<string, Map<string, Receipt>>();
  for (const [target, receipt] of history) {
    if (!targets.has(target) || receipt.revision > revision) continue;
    const signers = grouped.get(target) ?? new Map<string, Receipt>();
    signers.set(receipt.actorId, { ...receipt, stale: receipt.revision !== revision });
    grouped.set(target, signers);
  }
  return Object.fromEntries(Array.from(grouped, ([target, signers]) => [target, Array.from(signers.values())]));
}
