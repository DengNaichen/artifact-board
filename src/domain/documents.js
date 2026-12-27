import { AppError, parseInput } from '../core/errors.js';
import { actionsOf, clausesOf, documentSchema } from '../schema.js';

export function patchDocument(document, operations) {
  const { cards } = document;
  for (const op of operations) {
    if (op.op === 'update_meta') {
      const { op: _, ...fields } = op;
      if (fields.owner !== undefined && fields.ownerId === undefined) delete document.ownerId;
      Object.assign(document, fields);
      continue;
    }
    const idx = cards.findIndex((c) => c.id === (op.cardId ?? op.card.id));
    if (op.op === 'remove_card') {
      if (idx === -1) throw new AppError('Card not found.', 404);
      cards.splice(idx, 1);
      continue;
    }
    if (idx !== -1 && !op.afterId) {
      cards[idx] = op.card;
      continue;
    }
    if (idx !== -1) cards.splice(idx, 1);
    const anchor = op.afterId ? cards.findIndex((c) => c.id === op.afterId) : cards.length - 1;
    if (op.afterId && anchor === -1) throw new AppError('Anchor card not found.', 400);
    cards.splice(anchor + 1, 0, op.card);
  }
  return parseInput(documentSchema, document);
}

export async function bindMembers(document, listMembers) {
  const members = await listMembers(),
    byId = new Map(members.map((m) => [m.id, m]));
  const matching = (name) => {
    const v = members.find((m) => m.alias === name);
    return v ? [v] : members.filter((m) => m.label === name);
  };
  const display = (id) => {
    const p = byId.get(id);
    if (!p) throw new AppError('Unknown member ID. Check list_members.');
    return members.some((o) => o.id !== id && o.label === p.label) ? `${p.label} (${p.email})` : p.label;
  };
  if (document.recipientIds) {
    document.recipientIds = [...new Set(document.recipientIds)];
    document.recipientIds.forEach(display);
  }
  for (const item of [document, ...actionsOf(document)]) {
    if (!item.ownerId && item.owner) {
      const m = matching(item.owner);
      if (m.length === 1) item.ownerId = m[0].id;
    }
    if (item.ownerId) item.owner = display(item.ownerId);
  }
  for (const clause of clausesOf(document)) {
    for (const item of [clause, clause.proposed]) {
      if (!item || typeof item !== 'object') continue;
      if (!item.requiredApproverIds && item.requiredApprovers?.length) {
        item.requiredApproverIds = item.requiredApprovers.map((label) => {
          const m = matching(label);
          if (m.length !== 1)
            throw new AppError('Specify requiredApproverIds from list_members for unknown or ambiguous signers.');
          return m[0].id;
        });
      }
      const ids = item.requiredApproverIds;
      if (!ids) continue;
      if (new Set(ids).size !== ids.length) throw new AppError('Duplicate approver ID.');
      item.requiredApprovers = ids.map(display);
    }
  }
  return parseInput(documentSchema, document);
}
