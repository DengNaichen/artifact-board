import type { BoardCard, VerificationEntry, VerificationState, ActionItem, ActionState } from './board.ts';
export const getCardTargetIds = (card: BoardCard): string[] => [
  card.id,
  ...(card.type === 'action'
    ? card.items
    : card.type === 'agreement'
      ? (card.clauses ?? [])
      : card.type === 'deliverable'
        ? (card.artifacts ?? [])
        : card.entries
  ).map((x) => x.id),
];

export function actionStatusOf(item: ActionItem, states: Record<string, ActionState>) {
  return states[item.id]?.status ?? item.defaultStatus ?? 'todo';
}
export function verificationOf(entry: VerificationEntry, states: Record<string, VerificationState>) {
  const live = states[entry.id];
  return {
    status: live?.status ?? entry.status ?? 'untested',
    observed: live?.observed ?? entry.observed ?? '',
    evidenceRef: live?.evidenceRef ?? entry.evidenceRef ?? '',
  };
}

export function understandingContent(
  card: BoardCard,
  verifications: Record<string, VerificationState>,
  attachments: Array<{ targetId: string; filename: string; sha256: string }>,
) {
  const { span, ...content } = card;
  const targets = new Set(getCardTargetIds(card));
  const files =
    card.type === 'deliverable'
      ? attachments.filter((f) => targets.has(f.targetId)).map((f) => [f.filename, f.sha256])
      : [];
  if (!('markdown' in card && card.markdown?.trim()) && targets.size === 1 && !files.length) return null;
  if (content.type === 'verification')
    content.entries = content.entries.map((e) => ({ ...e, ...verificationOf(e, verifications) }));
  const value = card.type === 'deliverable' ? { ...content, files } : content;
  return JSON.stringify(value, (_, v) =>
    v && typeof v === 'object' && !Array.isArray(v)
      ? Object.fromEntries(
          Object.keys(v)
            .sort()
            .map((k) => [k, v[k]]),
        )
      : v,
  );
}
