import { subItemsOf } from './schema.js';

// Ignore layout and object key order, but preserve the visible order of list items.
async function contentKey(card, board) {
  const { span, ...content } = card;
  if (card.type === 'verification') {
    content.entries = card.entries.map(entry => {
      const { observed, status, evidenceRef } = board.verifications[entry.id];
      return { ...entry, observed, status, evidenceRef };
    });
  }
  if (card.type === 'deliverable') {
    const targets = new Set([card.id, ...subItemsOf(card).map(item => item.id)]);
    content.files = board.attachments.filter(file => targets.has(file.targetId))
      .map(file => [file.filename, file.sha256]);
  }
  if (!card.markdown?.trim() && !subItemsOf(card).length && !content.files?.length) return null;
  const text = JSON.stringify(content, (_, value) => {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return value;
    return Object.fromEntries(Object.keys(value).sort().map(key => [key, value[key]]));
  });
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
}

export async function understandingMap(board, events) {
  const entries = await Promise.all(board.document.cards.map(async card => [card.id, await contentKey(card, board)]));
  const states = new Map(entries.filter(([, key]) => key).map(([id, key]) => [id, { key, people: new Map() }]));
  for (const event of events) {
    const state = states.get(event.target_id);
    if (!state || state.key !== event.content_key || event.revision > board.revision) continue;
    if (event.type === 'card_understanding_removed') {
      state.people.delete(event.actor_id);
    } else {
      state.people.set(event.actor_id, {
        actorId: event.actor_id, label: event.actor_label, picture: event.picture, createdAt: event.created_at
      });
    }
  }
  return Object.fromEntries([...states].map(([id, state]) =>
    [id, { key: state.key, people: [...state.people.values()] }]));
}
