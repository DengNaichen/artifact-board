import type { BoardCard } from '../../../src/shared/board.ts';
export interface CrossRefLink {
  id: string;
  label: string;
}
export function cardLinks(cards: BoardCard[] = []) {
  const labels: Record<string, string> = {},
    refs: Record<string, CrossRefLink[]> = {};
  let seq = 0;
  for (const card of cards) {
    if (card.type === 'agreement')
      for (const cl of card.clauses ?? []) {
        labels[cl.id] = `约定 ${String(++seq).padStart(2, '0')} · ${cl.title}`;
        refs[cl.id] = [];
      }
  }
  for (const card of cards) {
    if (card.type === 'deliverable' && card.coversAgreements) {
      const label = card.title.length > 14 ? `${card.title.slice(0, 14)}…` : card.title;
      for (const cid of card.coversAgreements) refs[cid]?.push({ id: card.id, label });
    } else if (card.type === 'action') {
      card.items.forEach((it, i) => {
        if (it.agreementRef)
          refs[it.agreementRef]?.push({ id: it.id, label: it.title.length > 10 ? `行动 ${i + 1}` : it.title });
      });
    }
  }
  return { agreementLabels: labels, crossRefsByClauseId: refs };
}
