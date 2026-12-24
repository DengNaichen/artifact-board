import { useState } from 'react';
import type { ActionItem, ActionStatus, BoardDetail, Member } from '../types/board';
import { evaluateClauseStatus, signerId } from '../types/board';

interface BentoDockProps {
  board: BoardDetail;
  actor?: Member;
  canInteract: boolean;
  onJumpTo: (elementId: string, opts?: { openClauseId?: string }) => void;
  onToggleActionStatus: (itemId: string, nextStatus: ActionStatus) => Promise<void>;
}

const ACTION_STATUS_OPTIONS: Array<{ value: ActionStatus; label: string }> = [
  { value: 'todo', label: '待开始' },
  { value: 'in_progress', label: '进行中' },
  { value: 'blocked', label: '阻塞' },
  { value: 'done', label: '已完成' },
];

export function BentoDock({
  board,
  actor,
  canInteract,
  onJumpTo,
  onToggleActionStatus,
}: BentoDockProps) {
  const { document: doc, pulse, receipts, actionStates } = board;
  const actorId = actor?.id;
  const [busyActionId, setBusyActionId] = useState<string | null>(null);
  const allActions = doc.cards.flatMap(card => card.type === 'action'
    ? card.items.map(item => ({ item, cardId: card.id })) : []);
  const getActionStatus = (item: ActionItem): ActionStatus =>
    actionStates[item.id]?.status ?? item.defaultStatus ?? 'todo';

  const clauses = doc.cards.flatMap(card => card.type === 'agreement' ? card.clauses ?? [] : []);
  const waiting = new Map<string, { name: string; targets: string[] }>();
  const pendingSignatures = [];
  let termTarget: string | undefined;
  for (const clause of clauses) {
    const result = evaluateClauseStatus(clause, receipts[clause.id]);
    if (result.state !== 'approved') termTarget ??= clause.id;
    const labels = clause.requiredApprovers ?? [];
    for (const [index, key] of (clause.requiredApproverIds ?? labels).entries()) {
      const action = result.byActor[key]?.action;
      if (action === 'approved' || action === 'waived' || action === 'changes_requested') continue;
      const id = signerId(clause, index, board.legacySignerIds);
      const group = id ?? 'unbound:' + key;
      const entry = waiting.get(group) ?? { name: labels[index] ?? key, targets: [] as string[] };
      entry.targets.push(clause.id);
      waiting.set(group, entry);
      if (id && id === actorId) pendingSignatures.push(clause);
    }
  }

  const assigned = allActions.filter(({ item }) =>
    item.ownerId ? item.ownerId === actorId : Boolean(actor?.alias && item.owner === actor.alias));
  const pendingActions = assigned.filter(({ item }) => getActionStatus(item) !== 'done');
  const count = pendingSignatures.length + pendingActions.length;
  const checks = doc.cards.flatMap(card => card.type === 'verification' ? card.entries : []);
  const checkStatus = (entry: typeof checks[number]) =>
    board.verifications[entry.id]?.status ?? entry.status ?? 'untested';
  const checkTarget = checks.find(entry => ['failed', 'blocked'].includes(checkStatus(entry)))
    ?? checks.find(entry => checkStatus(entry) !== 'passed') ?? checks[0];
  const { agreementSummary: terms, actionSummary: actions, verificationSummary: verification } = pulse;
  const showProgress = clauses.length || allActions.length || checks.length ||
    pulse.openCommentCount || pulse.staleReceiptCount;
  const finished = pulse.canSignOff && canInteract && !count;
  const actionTarget = allActions.find(({ item }) => getActionStatus(item) === 'blocked')
    ?? allActions.find(({ item }) => getActionStatus(item) !== 'done') ?? allActions[0];

  function jumpToAction(entry: typeof allActions[number]) {
    onJumpTo(document.getElementById(entry.item.id) ? entry.item.id : entry.cardId);
  }
  const sender = board.createdBy?.id === 'workspace' ? null : board.createdBy?.label;
  const readers = board.recipients?.map(person => person.label ?? '已离开的成员').join('、');
  const sameOwner = sender && doc.ownerId === board.createdBy?.id;
  const metaParts = [
    doc.project && doc.project !== 'default' ? doc.project : null,
    sender && readers ? `${sender} → ${readers}` : readers ? `发给 ${readers}`
      : sender ? `${sender} ${sameOwner ? '发起并负责' : '发起'}` : null,
    doc.owner && (!sameOwner || readers) ? `负责人 ${doc.owner}` : null,
    doc.dueDate ? `截止 ${doc.dueDate}` : null,
  ].filter(Boolean);

  async function handleQuickStatus(item: ActionItem, next: ActionStatus) {
    if (!canInteract || busyActionId) return;
    if (getActionStatus(item) === next) return;
    setBusyActionId(item.id);
    try {
      await onToggleActionStatus(item.id, next);
    } finally {
      setBusyActionId(null);
    }
  }

  return (
    <>
      <section className="hero-header">
        <div className="hero-copy">
          <div className="hero-meta num">
            {metaParts.map((part, i) => (
              <span key={`${part}-${i}`} className="hero-meta-item">
                {i > 0 && <span className="sep" aria-hidden="true">·</span>}
                <span>{part}</span>
              </span>
            ))}
          </div>
          <h1 className="hero-title">{doc.title}</h1>
          {doc.summary && <p className="hero-summary">{doc.summary}</p>}
        </div>
      </section>

      {canInteract && count > 0 && (
        <section className="board-progress" aria-label="我的待办">
          <h2 className="personal-heading">我的待办 <span className="num">{count}</span></h2>
          <div className="personal-list">
            {pendingSignatures.map(clause => {
              const stale = receipts[clause.id]?.some(r => r.actorId === actorId && r.stale);
              return (
                <button key={clause.id} className="personal-row" type="button"
                  onClick={() => onJumpTo(clause.id, { openClauseId: clause.id })}>
                  <span className="work-kind">{stale ? '待重签' : '待确认'}</span>
                  <span className="work-title">{clause.title}</span>
                  <span className="work-link">查看条款 →</span>
                </button>
              );
            })}
            {pendingActions.map(entry => {
              const { item } = entry;
              return (
                <div key={item.id} className="personal-row">
                  <span className="work-kind action">行动</span>
                  <button type="button" className="work-title"
                    onClick={() => jumpToAction(entry)}>
                    {item.title}
                    {(item.dueDate || item.period) && <small>{item.dueDate ? `截止 ${item.dueDate}` : item.period}</small>}
                  </button>
                  <select className="status-select" data-s={getActionStatus(item)} aria-label={`${item.title}的状态`}
                    value={getActionStatus(item)} disabled={Boolean(busyActionId)}
                    onChange={event => void handleQuickStatus(item, event.target.value as ActionStatus)}>
                    {ACTION_STATUS_OPTIONS.map(opt => <option key={opt.value} value={opt.value}>{opt.label}</option>)}
                  </select>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {Boolean(showProgress) && (
        <section className="progress-metrics num" aria-label="协作概览">
          {finished ? <span className="progress-complete">✓ 全部完成</span> : (
            <>
              {clauses.length > 0 && (
                <button onClick={() => onJumpTo(termTarget ?? clauses[0].id)}>
                  约定 {terms.approved}/{terms.total}
                  {terms.changesRequested > 0 && <em>{terms.changesRequested} 需修改</em>}
                </button>
              )}
              {actionTarget && (
                <button onClick={() => jumpToAction(actionTarget)}>
                  行动 {actions.done}/{actions.total}
                  {actions.blocked > 0 && <em>{actions.blocked} 阻塞</em>}
                </button>
              )}
              {checkTarget && (
                <button onClick={() => onJumpTo(checkTarget.id)}>
                  核验 {verification.passed}/{verification.total}
                  {verification.failed > 0 && <em>{verification.failed} 未通过</em>}
                  {verification.blocked > 0 && <em>{verification.blocked} 阻塞</em>}
                </button>
              )}
              {pulse.openCommentCount > 0 && <span>{pulse.openCommentCount} 条未解决批注</span>}
              {pulse.staleReceiptCount > 0 && <span>{pulse.staleReceiptCount} 条过期回执</span>}
              {canInteract && waiting.size > 0 && (
                <span className="waiting-list">
                  等待确认
                  {Array.from(waiting, ([key, { name, targets }]) => (
                    <button key={key} onClick={() => onJumpTo(targets[0])}
                      title={`查看 ${name} 待确认的首条约定`}>
                      {name} <b>{targets.length}</b>
                    </button>
                  ))}
                </span>
              )}
            </>
          )}
        </section>
      )}
    </>
  );
}
