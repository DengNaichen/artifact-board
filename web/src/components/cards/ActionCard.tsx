import { useMemo, useState } from 'react';
import type { ActionCardData, ActionItem, ActionState, ActionStatus } from '../../types/board';
import { ACTION_STATUS_OPTIONS, resolveCardSpan } from '../../types/board';
import { formatActionStatus } from '../../utils/format';
import { CardShell } from '../CardShell';

interface ActionCardProps {
  card: ActionCardData;
  cardIndex?: number;
  actionStates: Record<string, ActionState>;
  commentCount: number;
  isDrawerActive: boolean;
  canInteract: boolean;
  agreementLabels?: Record<string, string>;
  onJumpTo?: (targetId: string) => void;
  onToggleDrawer: (cardId: string) => void;
  onToggleActionStatus: (itemId: string, nextStatus: ActionStatus) => Promise<void>;
}

const FILTER_OPTIONS: Array<{ key: 'all' | ActionStatus; label: string; dot?: string }> = [
  { key: 'all', label: '全部' },
  { key: 'in_progress', label: '进行中', dot: 'blue' },
  { key: 'todo', label: '待开始', dot: 'idle' },
  { key: 'blocked', label: '阻塞', dot: 'amber' },
  { key: 'done', label: '已完成', dot: 'green' },
];

const BAR_CLASS: Record<ActionStatus, string> = {
  done: 'gantt-bar', in_progress: 'gantt-bar is-in-progress', blocked: 'gantt-bar is-blocked', todo: 'gantt-bar is-todo',
};

export function ActionCard({
  card, cardIndex, actionStates, commentCount, isDrawerActive, canInteract,
  agreementLabels, onJumpTo, onToggleDrawer, onToggleActionStatus,
}: ActionCardProps) {
  const timeScale = card.timeScale ?? [];
  const totalCols = timeScale.length;
  const hasGantt = useMemo(() => totalCols > 0 && card.items.some(
    (it) => typeof it.start === 'number' && typeof it.end === 'number' && it.start >= 1 && it.end >= it.start && it.end <= totalCols,
  ), [totalCols, card.items]);

  const [view, setView] = useState<'gantt' | 'list'>(hasGantt ? (card.defaultView ?? 'gantt') : 'list');
  const [statusFilter, setStatusFilter] = useState<'all' | ActionStatus>('all');
  const [pendingId, setPendingId] = useState<string | null>(null);
  const [tip, setTip] = useState<{ title: string; meta: string; x: number; y: number } | null>(null);

  const getStatus = (item: ActionItem): ActionStatus => actionStates[item.id]?.status ?? item.defaultStatus ?? 'todo';
  const counts = useMemo(() => {
    const c = { all: card.items.length, in_progress: 0, todo: 0, blocked: 0, done: 0 };
    for (const it of card.items) c[getStatus(it)]++;
    return c;
  }, [card.items, actionStates]);
  const visibleItems = statusFilter === 'all' ? card.items : card.items.filter((it) => getStatus(it) === statusFilter);
  const todayIdx = card.todayMarker && totalCols ? timeScale.indexOf(card.todayMarker) : -1;
  const effectiveView = hasGantt ? view : 'list';

  async function handleStatusChange(item: ActionItem, next: ActionStatus) {
    if (!canInteract || pendingId || getStatus(item) === next) return;
    setPendingId(item.id);
    try { await onToggleActionStatus(item.id, next); } finally { setPendingId(null); }
  }

  const viewToggle = hasGantt ? (
    <div className="seg" role="group" aria-label="视图切换">
      {([['list', '清单'], ['gantt', '甘特']] as const).map(([v, label]) => (
        <button key={v} type="button" className={`seg-btn${effectiveView === v ? ' active' : ''}`}
          data-action-view={v} aria-pressed={effectiveView === v} onClick={() => setView(v)}>{label}</button>
      ))}
    </div>
  ) : undefined;

  return (
    <CardShell cardId={card.id} cardIndex={cardIndex} cardType="action" title={card.title}
      subtitle={[card.subtitle, `${counts.done} / ${card.items.length} 完成`].filter(Boolean).join(' · ')}
      span={resolveCardSpan(card)} commentCount={commentCount} isDrawerActive={isDrawerActive}
      headerRightExtra={viewToggle} onToggleDrawer={onToggleDrawer}>
      {effectiveView === 'gantt' ? (
        <div className="gantt-wrap">
          <div className="gantt-header">
            <span className="gantt-col-label">阶段</span>
            <div className="gantt-weeks" style={{ gridTemplateColumns: `repeat(${totalCols}, 1fr)` }}>
              {timeScale.map((col) => <span key={col}>{col}</span>)}
            </div>
          </div>
          <div className="gantt-body">
            <div className="gantt-grid-lines" aria-hidden="true" style={{ gridTemplateColumns: `repeat(${totalCols}, 1fr)` }}>
              {timeScale.map((col) => <span key={col} />)}
            </div>
            {todayIdx >= 0 && (
              <div className="gantt-today" aria-hidden="true"
                style={{ left: `calc(var(--gantt-label-w) + (100% - var(--gantt-label-w)) * ${(todayIdx + 0.5) / totalCols})` }}>
                <span className="gantt-today-label">今日</span>
              </div>
            )}
            {card.items.map((item) => {
              const status = getStatus(item);
              const ok = typeof item.start === 'number' && typeof item.end === 'number' && item.start >= 1 && item.end >= item.start && item.end <= totalCols;
              const s = ok ? item.start! : 1, e = ok ? item.end! : 1;
              const leftPct = Math.max(0, Math.min(95, ((s - 1) / totalCols) * 100));
              const widthPct = Math.max(4, Math.min(100 - leftPct, (Math.max(0.5, e - s + 1) / totalCols) * 100));
              const meta = [
                item.period || (ok ? `${timeScale[Math.max(0, Math.floor(s) - 1)] ?? ''}–${timeScale[Math.min(totalCols - 1, Math.ceil(e) - 1)] ?? ''}` : '未排期'),
                item.owner, formatActionStatus(status), item.dueDate ? `截止 ${item.dueDate}` : null,
              ].filter(Boolean).join(' · ');

              return (
                <div key={item.id} id={item.id} className="gantt-row">
                  <div className="gantt-task">
                    <span className="gantt-task-name" title={item.title}>{item.title}</span>
                    {item.period && <span className="gantt-task-span num">{item.period}</span>}
                  </div>
                  <div className="gantt-track">
                    {ok ? (
                      <div className={BAR_CLASS[status]} style={{ left: `${leftPct}%`, width: `${widthPct}%` }}
                        onPointerMove={(ev) => setTip({ title: item.title, meta, x: Math.min(window.innerWidth - 240, ev.clientX + 14), y: Math.max(12, ev.clientY - 56) })}
                        onPointerLeave={() => setTip(null)} />
                    ) : <span className="gantt-unscheduled">未排期</span>}
                  </div>
                </div>
              );
            })}
          </div>
          {tip && (
            <div className="gantt-tooltip" role="tooltip" style={{ left: tip.x, top: tip.y }}>
              <div>{tip.title}</div><div className="gantt-tooltip-sub">{tip.meta}</div>
            </div>
          )}
        </div>
      ) : (
        <>
          <div className="filter-bar">
            <div className="filter-pills" role="group" aria-label="按状态筛选行动项">
              {FILTER_OPTIONS.map((opt) => (
                <button key={opt.key} type="button" className={`f-pill num${statusFilter === opt.key ? ' active' : ''}`}
                  onClick={() => setStatusFilter(opt.key)}>
                  {opt.dot && <span className={`b-dot ${opt.dot}`} aria-hidden="true" />}
                  <span>{opt.label} {counts[opt.key]}</span>
                </button>
              ))}
            </div>
          </div>
          <div className="action-list">
            {!visibleItems.length ? <div className="empty-filter">当前筛选下暂无行动项</div> : visibleItems.map((item) => {
              const status = getStatus(item);
              const refLabel = item.agreementRef ? (agreementLabels?.[item.agreementRef] || item.agreementRef) : null;
              return (
                <div key={item.id} id={item.id} className={`action-row${status === 'done' ? ' is-done' : ''}`}>
                  <select className="status-select" data-check-item={item.id} data-s={status} aria-label={`状态：${item.title}`}
                    value={status} disabled={!canInteract || pendingId === item.id}
                    onChange={(e) => void handleStatusChange(item, e.target.value as ActionStatus)}>
                    {ACTION_STATUS_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                  </select>
                  <div className="action-main">
                    <div className="action-title">{item.title}</div>
                    {item.agreementRef && refLabel && (
                      <div className="action-refs">
                        <button type="button" className="jump-link" onClick={() => onJumpTo?.(item.agreementRef!)}>↗ {refLabel}</button>
                      </div>
                    )}
                  </div>
                  <div className="action-meta num">{[item.owner, item.dueDate || item.period].filter(Boolean).join(' · ') || '—'}</div>
                </div>
              );
            })}
          </div>
        </>
      )}
    </CardShell>
  );
}
