import { createContext, useContext, useState } from 'react';
import type { CardUnderstandingState } from '../types/board';

export const UnderstandingContext = createContext<{
  actorId?: string;
  states?: Record<string, CardUnderstandingState>;
  onChange?: (cardId: string, key: string, understood: boolean) => Promise<void>;
}>({});

function Portrait({ picture, label }: { picture?: string | null; label: string }) {
  const [failed, setFailed] = useState(false);
  return picture && !failed
    ? <img src={picture} alt="" referrerPolicy="no-referrer" onError={() => setFailed(true)} />
    : <span aria-hidden="true">{Array.from(label.trim())[0]?.toUpperCase()}</span>;
}

export function CardUnderstanding({ cardId }: { cardId: string }) {
  const { actorId, states, onChange } = useContext(UnderstandingContext);
  const [busy, setBusy] = useState(false);
  const state = states?.[cardId];
  if (!state || (!onChange && !state.people.length)) return null;

  async function change(understood: boolean) {
    if (busy || !state || !onChange) return;
    setBusy(true);
    try {
      await onChange(cardId, state.key, understood);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="understanding" role="group" aria-label="已理解这张卡片的成员">
      {state.people.map(person => {
        const mine = person.actorId === actorId && onChange;
        const stamp = new Date(person.createdAt).toLocaleString('zh-CN', { dateStyle: 'medium', timeStyle: 'short' });
        const hint = `${person.label} 已理解 · ${stamp}${mine ? ' · 点击撤回' : ''}`;
        const portrait = <Portrait picture={person.picture} label={person.label} />;
        return mine ? (
          <button key={person.actorId} type="button" className="understanding-avatar" aria-label={hint}
            disabled={busy} onClick={() => void change(false)}>{portrait}</button>
        ) : (
          <span key={person.actorId} className="understanding-avatar" role="img" tabIndex={0} aria-label={hint}>
            {portrait}
          </span>
        );
      })}
      {onChange && !state.people.some(person => person.actorId === actorId) && (
        <button
          type="button"
          className="understanding-add"
          aria-label="标记已理解"
          disabled={busy}
          onClick={() => void change(true)}
        >
          <svg width="15" height="15" viewBox="0 0 16 16" fill="none" aria-hidden="true">
            <path d="m3.5 8.2 2.8 2.8 6.2-6.2" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round"/>
          </svg>
        </button>
      )}
    </div>
  );
}
