import { componentNames, defaultSpan, subItemsOf, supportedCatalog } from './schema.js';

const binding = path => ({ '@path': path });

export function buildSurface({ id, document, actionStates, verifications, receipts, commentCounts, pulse, revision, ref, draftMeta }) {
  const surfaceId = `board_${id.replaceAll('-', '_')}_${ref === 'draft' ? `draft_${draftMeta.draftVersion}` : `r${revision}`}`;
  const model = { actionStates, verifications, receipts: { ...receipts, _board: receipts._board ?? [] }, commentCounts: { ...commentCounts, _board: commentCounts._board ?? 0 }, pulse };
  const components = [
    { id: 'root', component: 'Board', title: document.title, summary: document.summary, children: document.cards.map(c => c.id),
      pulse: binding('/pulse'), openCommentCount: binding('/commentCounts/_board'), receipts: binding('/receipts/_board') },
    ...document.cards.map(({ type, ...card }) => {
      for (const t of [card, ...subItemsOf(card)]) { model.commentCounts[t.id] ??= 0; model.receipts[t.id] ??= []; }
      return {
        ...card, span: card.span ?? defaultSpan[type], component: componentNames[type],
        openCommentCount: binding(`/commentCounts/${card.id}`), receipts: binding('/receipts'),
        ...(type === 'action' ? { actionStates: binding('/actionStates') } : type === 'verification' ? { verifications: binding('/verifications') } : {})
      };
    })
  ];
  return [
    { version: '1.0', createSurface: { surfaceId, catalogId: supportedCatalog.catalogId, components } },
    { version: '1.0', updateDataModel: { surfaceId, path: '/', value: model } }
  ];
}
