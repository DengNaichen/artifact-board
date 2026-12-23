import { componentNames, defaultSpan, subItemsOf, supportedCatalog } from './schema.js';

const binding = path => ({ '@path': path });

export function buildSurface({ id, document, actionStates, verifications, receipts, commentCounts, pulse, revision, ref, draftMeta }) {
  const surfaceId = `board_${id.replaceAll('-', '_')}_${ref === 'draft' ? `draft_${draftMeta.draftVersion}` : `r${revision}`}`;
  const model = { actionStates, verifications, receipts: { ...receipts }, commentCounts: { ...commentCounts }, pulse };
  const components = document.cards.map(({ type, ...card }) => {
    for (const target of [card, ...subItemsOf(card)]) {
      model.commentCounts[target.id] ??= 0;
      model.receipts[target.id] ??= [];
    }
    return {
      ...card, span: card.span ?? defaultSpan[type], component: componentNames[type],
      openCommentCount: binding(`/commentCounts/${card.id}`), receipts: binding('/receipts'),
      ...(type === 'action' ? { actionStates: binding('/actionStates') } : {}),
      ...(type === 'verification' ? { verifications: binding('/verifications') } : {})
    };
  });
  model.commentCounts._board ??= 0;
  model.receipts._board ??= [];
  components.unshift({
    id: 'root', component: 'Board', title: document.title, summary: document.summary,
    children: document.cards.map(card => card.id), pulse: binding('/pulse'),
    openCommentCount: binding('/commentCounts/_board'), receipts: binding('/receipts/_board')
  });
  return [
    { version: '1.0', createSurface: { surfaceId, catalogId: supportedCatalog.catalogId, components } },
    { version: '1.0', updateDataModel: { surfaceId, path: '/', value: model } }
  ];
}
