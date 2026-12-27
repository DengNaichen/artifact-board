import type { BoardDocument } from './board.ts';
function actions(document?: BoardDocument) {
  return document?.cards.flatMap((card) => (card.type === 'action' ? card.items : [])) ?? [];
}
export function unchangedActionIds(previous: BoardDocument | undefined, next: BoardDocument) {
  const oldItems = new Map(actions(previous).map((item) => [item.id, JSON.stringify(item)]));
  return actions(next)
    .filter((item) => oldItems.get(item.id) === JSON.stringify(item))
    .map((item) => item.id);
}
