import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { ActionCardData, ActionItem, ActionState, ActionStatus } from '../../types/board';
import { ACTION_STATUS_OPTIONS, resolveCardSpan } from '../../types/board';
import { deriveActionTimeline } from '../../utils/actionTimeline';
import { formatActionStatus } from '../../utils/format';
import { CardUnderstanding } from '../CardUnderstanding';

interface ActionCardProps {
  card: ActionCardData;
  cardIndex?: number;
  revision?: number;
  actorId?: string;
  actorAlias?: string | null;
  actionStates: Record<string, ActionState>;
  commentCount: number;
  isDrawerActive: boolean;
  canInteract: boolean;
  agreementLabels?: Record<string, string>;
  onJumpTo?: (targetId: string) => void;
  onToggleDrawer: (cardId: string) => void;
  onToggleActionStatus: (itemId: string, nextStatus: ActionStatus, note?: string) => Promise<void>;
}

function StatusGlyph({ status, size = 16 }: { status: ActionStatus; size?: number }) {
  if (status === 'done') {
    return (
      <svg width={size} height={size} viewBox="0 0 16 16" fill="none" aria-hidden="true">
        <circle cx="8" cy="8" r="6.5" fill="var(--widget-green-dot)" />
        <path d="M5.2 8.2L7.1 10.1L10.9 6.1" stroke="#FFFFFF" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    );
  }
  if (status === 'in_progress') {
    return (
      <svg width={size} height={size} viewBox="0 0 16 16" fill="none" aria-hidden="true">
        <circle cx="8" cy="8" r="6" stroke="var(--widget-blue-dot)" strokeWidth="1.5" />
        <path d="M8 4.2A3.8 3.8 0 0 1 8 11.8Z" fill="var(--widget-blue-dot)" />
      </svg>
    );
  }
  if (status === 'blocked') {
    return (
      <svg width={size} height={size} viewBox="0 0 16 16" fill="none" aria-hidden="true">
        <circle cx="8" cy="8" r="6.5" fill="var(--widget-amber-dot)" />
        <path d="M8 4.9V8.6" stroke="#FFFFFF" strokeWidth="1.65" strokeLinecap="round" />
        <circle cx="8" cy="11" r="0.95" fill="#FFFFFF" />
      </svg>
    );
  }
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <circle cx="8" cy="8" r="6" stroke="var(--widget-todo-dot)" strokeWidth="1.5" />
    </svg>
  );
}

function initialOf(name: string): string {
  return Array.from(name.trim())[0]?.toUpperCase() || '?';
}

export function ActionCard({
  card, cardIndex, revision, actorId, actorAlias, actionStates,
  isDrawerActive, canInteract, onToggleActionStatus,
}: ActionCardProps) {
  const timeline = useMemo(() => deriveActionTimeline(card), [card]);

  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [selectedStatus, setSelectedStatus] = useState<ActionStatus>('todo');
  const [note, setNote] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [popPos, setPopPos] = useState<{ left: number; top: number } | null>(null);

  const popoverRef = useRef<HTMLDivElement | null>(null);
  const anchorElRef = useRef<HTMLElement | null>(null);
  const triggerRefs = useRef<Record<string, HTMLButtonElement | null>>({});

  const getStatus = useCallback((item: ActionItem): ActionStatus => actionStates[item.id]?.status ?? item.defaultStatus ?? 'todo', [actionStates]);
  const getNote = useCallback((item: ActionItem): string => actionStates[item.id]?.note?.trim() ?? '', [actionStates]);

  const doneCount = useMemo(
    () => card.items.filter((it) => getStatus(it) === 'done').length,
    [card.items, getStatus],
  );

  const closePopover = useCallback(() => {
    setEditingId(null);
    setNote('');
    setSubmitError(null);
    setPopPos(null);
    anchorElRef.current = null;
  }, []);

  const openItemPopover = useCallback((item: ActionItem, anchor?: HTMLElement | null) => {
    if (!canInteract) return;
    if (editingId === item.id) {
      closePopover();
      return;
    }
    anchorElRef.current = anchor ?? triggerRefs.current[item.id] ?? null;
    setEditingId(item.id);
    setSelectedStatus(getStatus(item));
    setNote(getNote(item));
    setSubmitError(null);
  }, [canInteract, closePopover, editingId, getNote, getStatus]);

  const positionPopover = useCallback(() => {
    if (!editingId) return;
    const anchor = anchorElRef.current ?? triggerRefs.current[editingId];
    const pop = popoverRef.current;
    if (!anchor || !pop) return;
    const rect = anchor.getBoundingClientRect();
    const popRect = pop.getBoundingClientRect();
    let left = rect.left;
    if (left + popRect.width > window.innerWidth - 16) left = window.innerWidth - popRect.width - 16;
    if (left < 16) left = 16;
    let top = rect.bottom + 8;
    if (top + popRect.height > window.innerHeight - 16) top = rect.top - popRect.height - 8;
    if (top < 16) top = 16;
    setPopPos({ left, top });
  }, [editingId]);

  useLayoutEffect(() => {
    if (!editingId) return;
    positionPopover();
    window.addEventListener('resize', positionPopover);
    window.addEventListener('scroll', positionPopover, true);
    return () => {
      window.removeEventListener('resize', positionPopover);
      window.removeEventListener('scroll', positionPopover, true);
    };
  }, [editingId, positionPopover, submitError]);

  useEffect(() => {
    if (!editingId) return;
    const onPointerDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (popoverRef.current?.contains(target)) return;
      if (anchorElRef.current?.contains(target)) return;
      if (triggerRefs.current[editingId]?.contains(target)) return;
      closePopover();
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') closePopover();
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [editingId, closePopover]);

  useEffect(() => { closePopover(); }, [revision, card.id, closePopover]);

  async function handleConfirm() {
    if (!editingId || submitting) return;
    setSubmitting(true);
    setSubmitError(null);
    try {
      await onToggleActionStatus(editingId, selectedStatus, note.trim());
      closePopover();
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : '更新失败，请重试');
    } finally {
      setSubmitting(false);
    }
  }

  const editingItem = editingId ? card.items.find((it) => it.id === editingId) ?? null : null;
  const span = resolveCardSpan(card);

  return (
    <section
      id={card.id}
      className={`act-widget-section span-${span}${isDrawerActive ? ' comment-active' : ''}`}
      data-card-id={card.id}
    >
      <div className="act-widget-eyebrow">
        {typeof cardIndex === 'number' && <span className="act-eyebrow-num num">{String(cardIndex).padStart(2, '0')}</span>}
        <span>Action</span>
      </div>

      <div className="act-main-card">
        <header className="act-head">
          <h2 className="act-title">{card.title}</h2>
          {card.items.length > 0 && (
            <div className="act-summary-right">
              {card.items.length <= 12 && (
                <div className="act-mini-pips" aria-hidden="true">
                  {card.items.map((it) => (
                    <span key={it.id} className={`act-mini-pip ${getStatus(it)}`} />
                  ))}
                </div>
              )}
              <span className="act-progress-text num">
                <strong>{doneCount}</strong> / {card.items.length} 完成
              </span>
            </div>
          )}
        </header>

        {timeline && (
          <div className="act-timeline">
            <div className="act-scale-row">
              <span className="act-scale-spacer">{timeline.mode === 'stages' ? '推进阶段' : '排期节奏'}</span>
              <div className="act-scale-cols num" style={{ gridTemplateColumns: `repeat(${timeline.ticks.length}, 1fr)` }}>
                {timeline.ticks.map((tick, idx) => (
                  <span key={`${tick.label}-${idx}`} className={`act-scale-col${tick.isToday ? ' is-today' : ''}`}>{tick.label}</span>
                ))}
              </div>
            </div>

            <div className={`act-tracks${hoveredId ? ' has-hover' : ''}`}>
              {timeline.todayPct !== null && (
                <div
                  className="act-today-hairline"
                  aria-hidden="true"
                  style={{ left: `calc(var(--act-track-label-w) + var(--act-track-gap) + (100% - var(--act-track-label-w) - var(--act-track-gap)) * ${timeline.todayPct / 100})` }}
                />
              )}
              {card.items.map((item) => {
                const status = getStatus(item);
                const entry = timeline.entries[item.id];
                const linked = hoveredId === item.id || editingId === item.id;
                const showActiveSpan = entry?.kind === 'milestone' && (status === 'in_progress' || status === 'blocked') && (entry.spanWidthPct ?? 0) > 1.2;

                return (
                  <div
                    key={item.id}
                    className={`act-track-row${status === 'done' ? ' is-done' : ''}${linked ? ' is-linked' : ''}${canInteract ? ' is-clickable' : ''}`}
                    onPointerEnter={() => setHoveredId(item.id)}
                    onPointerLeave={() => setHoveredId((prev) => (prev === item.id ? null : prev))}
                    onClick={canInteract ? (ev) => openItemPopover(item, triggerRefs.current[item.id] ?? ev.currentTarget) : undefined}
                  >
                    <span className="act-track-name" title={item.title}>{item.title}</span>
                    {entry?.kind === 'bar' ? (
                      <div className="act-track-lane">
                        <div className={`act-track-bar ${status}`} style={{ left: `${entry.leftPct}%`, width: `${entry.widthPct}%` }} />
                      </div>
                    ) : entry?.kind === 'milestone' ? (
                      <div className="act-track-lane">
                        {showActiveSpan && (
                          <div
                            className={`act-track-span ${status}`}
                            style={{ left: `${entry.spanLeftPct}%`, width: `${entry.spanWidthPct}%` }}
                          />
                        )}
                        <span
                          className={`act-track-dot ${status}`}
                          style={{ left: `${entry.dotPct}%` }}
                        />
                      </div>
                    ) : (
                      <span className="act-unscheduled">未排期</span>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}

        <div className="act-linear-list">
          {!card.items.length ? (
            <div className="act-empty">暂无行动项</div>
          ) : card.items.map((item) => {
            const status = getStatus(item);
            const itemNote = getNote(item);
            const dueText = item.dueDate || item.period || '';
            const isMe = Boolean(item.ownerId ? item.ownerId === actorId : (actorAlias && item.owner === actorAlias));
            const isOpen = editingId === item.id;
            const linked = hoveredId === item.id || isOpen;

            return (
              <div
                key={item.id}
                id={item.id}
                className={`act-row${status === 'done' ? ' is-done' : ''}${linked ? ' is-linked' : ''}`}
                onPointerEnter={() => setHoveredId(item.id)}
                onPointerLeave={() => setHoveredId((prev) => (prev === item.id ? null : prev))}
              >
                <button
                  ref={(el) => { triggerRefs.current[item.id] = el; }}
                  type="button"
                  className={`act-status-icon-btn${isOpen ? ' is-open' : ''}`}
                  data-check-item={item.id}
                  data-s={status}
                  disabled={!canInteract}
                  aria-expanded={isOpen}
                  aria-label={`${item.title}，状态：${formatActionStatus(status)}${canInteract ? '，点击更新' : ''}`}
                  title={canInteract ? `${formatActionStatus(status)} · 点击更新状态` : formatActionStatus(status)}
                  onClick={() => openItemPopover(item, triggerRefs.current[item.id])}
                >
                  <StatusGlyph status={status} size={16} />
                </button>

                <div className="act-row-main">
                  <div className="act-row-title-line">
                    <span className="act-row-title" title={item.title}>{item.title}</span>
                    {status === 'blocked' && <span className="act-blocked-tag">阻塞</span>}
                  </div>
                  {itemNote && <div className="act-row-note">{itemNote}</div>}
                </div>

                {(item.owner || dueText) && (
                  <div className="act-row-meta">
                    {item.owner && (
                      <span className="act-owner">
                        <span className={`act-avatar${isMe ? ' is-me' : ''}`} aria-hidden="true">{initialOf(item.owner)}</span>
                        <span>{item.owner}{isMe ? '（我）' : ''}</span>
                      </span>
                    )}
                    {dueText && <span className="act-due num">{dueText}</span>}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>

      <CardUnderstanding cardId={card.id} variant="widget" />

      {editingItem && canInteract && (
        <div
          ref={popoverRef}
          className="act-status-popover"
          role="dialog"
          aria-label="更新行动状态"
          style={popPos ? { left: `${popPos.left}px`, top: `${popPos.top}px` } : { visibility: 'hidden', left: 0, top: 0 }}
        >
          <div className="act-pop-head">
            <span className="act-pop-title" title={editingItem.title}>{editingItem.title}</span>
            <button type="button" className="act-pop-close" onClick={closePopover}>关闭</button>
          </div>

          <div className="act-pop-grid" role="radiogroup" aria-label="选择行动状态">
            {ACTION_STATUS_OPTIONS.map((opt) => (
              <button
                key={opt.value}
                type="button"
                role="radio"
                aria-checked={selectedStatus === opt.value}
                className={`act-pop-opt${selectedStatus === opt.value ? ` sel-${opt.value}` : ''}`}
                onClick={() => setSelectedStatus(opt.value)}
              >
                <StatusGlyph status={opt.value} size={14} />
                <span>{opt.label}</span>
              </button>
            ))}
          </div>

          <div className="act-pop-input-row">
            <input
              type="text"
              className="act-pop-input"
              placeholder="补充进度或阻塞说明（可选）"
              aria-label="补充行动说明"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !submitting) void handleConfirm();
              }}
            />
            <button
              type="button"
              className="act-pop-go"
              disabled={submitting}
              onClick={() => void handleConfirm()}
            >
              {submitting ? '…' : '确认'}
            </button>
          </div>

          {submitError && <div className="act-pop-error" role="alert">{submitError}</div>}
        </div>
      )}
    </section>
  );
}
