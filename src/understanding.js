import { sha256Hex } from './members.js';
import { understandingContent } from './shared/cards.ts';

async function contentKey(card, board) {
  const text = understandingContent(card, board.verifications, board.attachments);
  return text === null ? null : sha256Hex(text);
}

export async function understandingMap(board, events) {
  const entries = await Promise.all(board.document.cards.map(async (c) => [c.id, await contentKey(c, board)]));
  const states = new Map(entries.filter(([, k]) => k).map(([id, key]) => [id, { key, people: new Map() }]));
  for (const e of events) {
    const state = states.get(e.target_id);
    if (!state || state.key !== e.content_key || e.revision > board.revision) continue;
    if (e.type === 'card_understanding_removed') state.people.delete(e.actor_id);
    else
      state.people.set(e.actor_id, {
        actorId: e.actor_id,
        label: e.actor_label,
        picture: e.picture,
        createdAt: e.created_at,
      });
  }
  return Object.fromEntries([...states].map(([id, s]) => [id, { key: s.key, people: [...s.people.values()] }]));
}
