import { sha256Hex } from './members.js';
import { subItemsOf } from './schema.js';

async function contentKey(card, board) {
  const { span, ...content } = card;
  if (card.type === 'verification') {
    content.entries = card.entries.map(e => {
      const { observed, status, evidenceRef } = board.verifications[e.id];
      return { ...e, observed, status, evidenceRef };
    });
  } else if (card.type === 'deliverable') {
    const targets = new Set([card.id, ...subItemsOf(card).map(i => i.id)]);
    content.files = board.attachments.filter(f => targets.has(f.targetId)).map(f => [f.filename, f.sha256]);
  }
  if (!card.markdown?.trim() && !subItemsOf(card).length && !content.files?.length) return null;
  const text = JSON.stringify(content, (_, v) =>
    v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.keys(v).sort().map(k => [k, v[k]])) : v);
  return sha256Hex(text);
}

export async function understandingMap(board, events) {
  const entries = await Promise.all(board.document.cards.map(async c => [c.id, await contentKey(c, board)]));
  const states = new Map(entries.filter(([, k]) => k).map(([id, key]) => [id, { key, people: new Map() }]));
  for (const e of events) {
    const state = states.get(e.target_id);
    if (!state || state.key !== e.content_key || e.revision > board.revision) continue;
    if (e.type === 'card_understanding_removed') state.people.delete(e.actor_id);
    else state.people.set(e.actor_id, { actorId: e.actor_id, label: e.actor_label, picture: e.picture, createdAt: e.created_at });
  }
  return Object.fromEntries([...states].map(([id, s]) => [id, { key: s.key, people: [...s.people.values()] }]));
}
