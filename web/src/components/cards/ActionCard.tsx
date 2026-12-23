import { useMemo, useState } from 'react';
import type { ActionCardData, ActionItem, ActionState, ActionStatus } from '../../types/board';
import { resolveCardSpan } from '../../types/board';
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

interface HoverTip {
  title: string;
  meta: string;
  x: number;
  y: number;
}

const FILTER_OPTIONS: Array<{ key: 'all' | ActionStatus; label: string; dot?: string }> = [
  { key: 'all', label: '全部' },
  { key: 'in_progress', label: '进行中', dot: 'blue' },
  { key: 'todo', label: '待开始', dot: 'idle' },
  { key: 'blocked', label: '阻塞', dot: 'amber' },
  { key: 'done', label: '已完成', dot: 'green' },
];

export function ActionCard({
  card,
  cardIndex,
  actionStates,
  commentCount,
  isDrawerActive,
  canInteract,
  agreementLabels,
  onJumpTo,
  onToggleDrawer,
  onToggleActionStatus,
}: ActionCardProps) {
  const validTimeScale = card.timeScale && card.timeScale.length > 0 ? card.timeScale : null;
  const hasValidGanttData = useMemo(() => {
    if (!validTimeScale) return false;
    return card.items.some(
      (it) =>
        typeof it.start === 'number' &&
        typeof it.end === 'number' &&
        it.start >= 1 &&
        it.end >= it.start &&
        it.end <= validTimeScale.length,
    );
  }, [validTimeScale, card.items]);

  const initialView: 'gantt' | 'list' = hasValidGanttData
    ? (card.defaultView ?? 'gantt')
    : 'list';

  const [view, setView] = useState<'gantt' | 'list'>(initialView);
  const [statusFilter, setStatusFilter] = useState<'all' | ActionStatus>('all');
  const [pendingId, setPendingId] = useState<string | null>(null);
  const [tip, setTip] = useState<HoverTip | null>(null);

  const timeScale = validTimeScale ?? [];
  const totalCols = timeScale.length;
  const todayIdx = card.todayMarker && totalCols > 0 ? timeScale.indexOf(card.todayMarker) : -1;
  const todayRatio = todayIdx >= 0 ? (todayIdx + 0.5) / totalCols : null;

  const getStatus = (item: ActionItem): ActionStatus =>
    actionStates[item.id]?.status ?? item.defaultStatus ?? 'todo';

  const counts = useMemo(() => {
    const c = { all: card.items.length, in_progress: 0, todo: 0, blocked: 0, done: 0 };
    for (const it of card.items) {
      c[getStatus(it)] += 1;
    }
    return c;
  }, [card.items, actionStates]);

  const visibleItems = useMemo(
    () =>
      statusFilter === 'all'
        ? card.items
        : card.items.filter((it) => getStatus(it) === statusFilter),
    [card.items, actionStates, statusFilter],
  );

  const subtitle = [
    card.subtitle,
    `${counts.done} / ${card.items.length} 完成`,
  ]
    .filter(Boolean)
    .join(' · ');

  async function handleStatusChange(item: ActionItem, next: ActionStatus) {
    if (!canInteract || pendingId) return;
    if (getStatus(item) === next) return;
    setPendingId(item.id);
    try {
      await onToggleActionStatus(item.id, next);
    } finally {
      setPendingId(null);
    }
  }

  const effectiveView = hasValidGanttData ? view : 'list';

  const viewToggle = hasValidGanttData ? (
    <div className="seg" role="group" aria-label="视图切换">
      <button
        type="button"
        className={`seg-btn${effectiveView === 'list' ? ' active' : ''}`}
        data-action-view="list"
        aria-pressed={effectiveView === 'list'}
        onClick={() => setView('list')}
      >
        清单
      </button>
      <button
        type="button"
        className={`seg-btn${effectiveView === 'gantt' ? ' active' : ''}`}
        data-action-view="gantt"
        aria-pressed={effectiveView === 'gantt'}
        onClick={() => setView('gantt')}
      >
        甘特
      </button>
    </div>
  ) : undefined;

  return (
    <CardShell
      cardId={card.id}
      cardIndex={cardIndex}
      cardType="action"
      title={card.title}
      subtitle={subtitle}
      span={resolveCardSpan(card)}
      commentCount={commentCount}
      isDrawerActive={isDrawerActive}
      headerRightExtra={viewToggle}
      onToggleDrawer={onToggleDrawer}
    >
      {effectiveView === 'gantt' ? (
        <div className="gantt-wrap">
          <div
            className="gantt-header"
            style={{ gridTemplateColumns: `var(--gantt-label-w) minmax(0, 1fr)` }}
          >
            <span className="gantt-col-label">阶段</span>
            <div
              className="gantt-weeks"
              style={{ gridTemplateColumns: `repeat(${totalCols}, 1fr)` }}
            >
              {timeScale.map((col) => (
                <span key={col}>{col}</span>
              ))}
            </div>
          </div>

          <div className="gantt-body">
            <div
              className="gantt-grid-lines"
              aria-hidden="true"
              style={{
                left: 'var(--gantt-label-w)',
                gridTemplateColumns: `repeat(${totalCols}, 1fr)`,
              }}
            >
              {timeScale.map((col) => (
                <span key={col} />
              ))}
            </div>

            {todayRatio !== null && (
              <div
                className="gantt-today"
                aria-hidden="true"
                style={{
                  left: `calc(var(--gantt-label-w) + (100% - var(--gantt-label-w)) * ${todayRatio})`,
                }}
              >
                <span className="gantt-today-label">今日</span>
              </div>
            )}

            {card.items.map((item) => {
              const status = getStatus(item);
              const hasSchedule =
                typeof item.start === 'number' &&
                typeof item.end === 'number' &&
                item.start >= 1 &&
                item.end >= item.start &&
                item.end <= totalCols;
              const rawStart = hasSchedule ? item.start! : 1;
              const rawEnd = hasSchedule ? item.end! : rawStart;
              const leftPct = Math.max(0, Math.min(95, ((rawStart - 1) / totalCols) * 100));
              const spanUnits = Math.max(0.5, rawEnd - rawStart + 1);
              const widthPct = Math.max(4, Math.min(100 - leftPct, (spanUnits / totalCols) * 100));

              const barClass =
                status === 'in_progress'
                  ? 'gantt-bar is-in-progress'
                  : status === 'blocked'
                    ? 'gantt-bar is-blocked'
                    : status === 'todo'
                      ? 'gantt-bar is-todo'
                      : 'gantt-bar';

              const metaParts = [
                item.period ||
                  (hasSchedule
                    ? `${timeScale[Math.max(0, Math.floor(rawStart) - 1)] ?? ''}–${timeScale[Math.min(totalCols - 1, Math.ceil(rawEnd) - 1)] ?? ''}`
                    : '未排期'),
                item.owner,
                formatActionStatus(status),
                item.dueDate ? `截止 ${item.dueDate}` : null,
              ].filter(Boolean);

              return (
                <div
                  key={item.id}
                  id={item.id}
                  className="gantt-row"
                  style={{ gridTemplateColumns: `var(--gantt-label-w) minmax(0, 1fr)` }}
                >
                  <div className="gantt-task">
                    <span className="gantt-task-name" title={item.title}>
                      {item.title}
                    </span>
                    {item.period && <span className="gantt-task-span num">{item.period}</span>}
                  </div>
                  <div className="gantt-track">
                    {hasSchedule ? (
                      <div
                        className={barClass}
                        style={{ left: `${leftPct}%`, width: `${widthPct}%` }}
                        onPointerMove={(e) => {
                          setTip({
                            title: item.title,
                            meta: metaParts.join(' · '),
                            x: Math.min(window.innerWidth - 240, e.clientX + 14),
                            y: Math.max(12, e.clientY - 56),
                          });
                        }}
                        onPointerLeave={() => setTip(null)}
                      />
                    ) : (
                      <span className="gantt-unscheduled">未排期</span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          {tip && (
            <div className="gantt-tooltip" role="tooltip" style={{ left: tip.x, top: tip.y }}>
              <div>{tip.title}</div>
              <div className="gantt-tooltip-sub">{tip.meta}</div>
            </div>
          )}
        </div>
      ) : (
        <>
          <div className="filter-bar">
            <div className="filter-pills" role="group" aria-label="按状态筛选行动项">
              {FILTER_OPTIONS.map((opt) => (
                <button
                  key={opt.key}
                  type="button"
                  className={`f-pill num${statusFilter === opt.key ? ' active' : ''}`}
                  onClick={() => setStatusFilter(opt.key)}
                >
                  {opt.dot && <span className={`b-dot ${opt.dot}`} aria-hidden="true" />}
                  <span>
                    {opt.label} {counts[opt.key]}
                  </span>
                </button>
              ))}
            </div>
          </div>

          <div className="action-list">
            {visibleItems.length === 0 ? (
              <div className="empty-filter">当前筛选下暂无行动项</div>
            ) : (
              visibleItems.map((item) => {
                const status = getStatus(item);
                const isDone = status === 'done';
                const isBusy = pendingId === item.id;
                const refLabel = item.agreementRef
                  ? agreementLabels?.[item.agreementRef] || item.agreementRef
                  : null;
                const metaText = [item.owner, item.dueDate || item.period]
                  .filter(Boolean)
                  .join(' · ');

                return (
                  <div
                    key={item.id}
                    id={item.id}
                    className={`action-row${isDone ? ' is-done' : ''}`}
                  >
                    <select
                      className="status-select"
                      data-check-item={item.id}
                      data-s={status}
                      aria-label={`状态：${item.title}`}
                      value={status}
                      disabled={!canInteract || isBusy}
                      onChange={(e) =>
                        void handleStatusChange(item, e.target.value as ActionStatus)
                      }
                    >
                      <option value="todo">待开始</option>
                      <option value="in_progress">进行中</option>
                      <option value="blocked">阻塞</option>
                      <option value="done">已完成</option>
                    </select>

                    <div className="action-main">
                      <div className="action-title">{item.title}</div>
                      {item.agreementRef && refLabel && (
                        <div className="action-refs">
                          <button
                            type="button"
                            className="jump-link"
                            onClick={() => onJumpTo?.(item.agreementRef!)}
                          >
                            ↗ {refLabel}
                          </button>
                        </div>
                      )}
                    </div>

                    <div className="action-meta num">{metaText || '—'}</div>
                  </div>
                );
              })
            )}
          </div>
        </>
      )}
    </CardShell>
  );
}
