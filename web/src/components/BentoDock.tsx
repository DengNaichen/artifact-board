import { useEffect, useMemo, useState } from 'react';
import type {
  ActionCardData,
  ActionItem,
  ActionStatus,
  AgreementCardData,
  AgreementClause,
  BoardDetail,
  Receipt,
} from '../types/board';
import { evaluateClauseStatus } from '../types/board';

interface BentoDockProps {
  board: BoardDetail;
  modeNote: string;
  canInteract: boolean;
  onJumpTo: (elementId: string, opts?: { openClauseId?: string; openSigner?: string }) => void;
  onToggleActionStatus: (itemId: string, nextStatus: ActionStatus) => Promise<void>;
}

const ACTION_STATUS_OPTIONS: Array<{ value: ActionStatus; label: string }> = [
  { value: 'todo', label: '待开始' },
  { value: 'in_progress', label: '进行中' },
  { value: 'blocked', label: '阻塞' },
  { value: 'done', label: '已完成' },
];

function getShortActionLabel(item: ActionItem, idx: number): string {
  const raw = item.title.trim();
  // Try a crisp short label (max ~4 CJK chars or 1 short English token)
  const clean = raw
    .replace(/^(完成|确认|收集|评估|本地用|编写|推进|核对|修复|上线|发布)\s*/u, '')
    .trim();
  const base = clean || raw;
  const firstWord = base.split(/[\s，,。、：:（(·/—-]+/)[0] || base;
  if (firstWord.length <= 5) return firstWord;
  return `${firstWord.slice(0, 4)}` || `#${idx + 1}`;
}

export function BentoDock({
  board,
  modeNote,
  canInteract,
  onJumpTo,
  onToggleActionStatus,
}: BentoDockProps) {
  const { document: doc, pulse, receipts, actionStates } = board;

  const agreementCards = useMemo(
    () => doc.cards.filter((c): c is AgreementCardData => c.type === 'agreement'),
    [doc.cards],
  );
  const actionCards = useMemo(
    () => doc.cards.filter((c): c is ActionCardData => c.type === 'action'),
    [doc.cards],
  );

  const allClauses = useMemo<Array<{ clause: AgreementClause; cardId: string; index: number }>>(() => {
    const out: Array<{ clause: AgreementClause; cardId: string; index: number }> = [];
    let idx = 0;
    for (const card of agreementCards) {
      for (const clause of card.clauses ?? []) {
        idx += 1;
        out.push({ clause, cardId: card.id, index: idx });
      }
    }
    return out;
  }, [agreementCards]);

  const allActions = useMemo<Array<{ item: ActionItem; cardId: string }>>(() => {
    const out: Array<{ item: ActionItem; cardId: string }> = [];
    for (const card of actionCards) {
      for (const item of card.items) {
        out.push({ item, cardId: card.id });
      }
    }
    return out;
  }, [actionCards]);

  // Unique named approvers aggregated across all agreement clauses
  const signerGroups = useMemo(() => {
    const map = new Map<
      string,
      Array<{ clause: AgreementClause; cardId: string; index: number; receipt?: Receipt }>
    >();
    for (const entry of allClauses) {
      const evaluated = evaluateClauseStatus(entry.clause, receipts[entry.clause.id] ?? []);
      for (const approver of entry.clause.requiredApprovers ?? []) {
        const list = map.get(approver) ?? [];
        list.push({
          ...entry,
          receipt: evaluated.byActor[approver],
        });
        map.set(approver, list);
      }
    }
    return Array.from(map.entries()).map(([name, items]) => {
      const met = items.filter(
        (x) => x.receipt && (x.receipt.action === 'approved' || x.receipt.action === 'waived'),
      ).length;
      return { name, items, met, total: items.length };
    });
  }, [allClauses, receipts]);

  const totalSignerSlots = useMemo(
    () => signerGroups.reduce((sum, g) => sum + g.total, 0),
    [signerGroups],
  );
  const metSignerSlots = useMemo(
    () => signerGroups.reduce((sum, g) => sum + g.met, 0),
    [signerGroups],
  );

  const [selectedSigner, setSelectedSigner] = useState<string>('');
  const [selectedActionId, setSelectedActionId] = useState<string>('');
  const [busyActionId, setBusyActionId] = useState<string | null>(null);

  useEffect(() => {
    if (signerGroups.length > 0 && !signerGroups.some((g) => g.name === selectedSigner)) {
      setSelectedSigner(signerGroups[0].name);
    }
  }, [signerGroups, selectedSigner]);

  useEffect(() => {
    if (allActions.length > 0 && !allActions.some((a) => a.item.id === selectedActionId)) {
      const inProg = allActions.find(
        (a) => (actionStates[a.item.id]?.status ?? a.item.defaultStatus ?? 'todo') === 'in_progress',
      );
      setSelectedActionId(inProg ? inProg.item.id : allActions[0].item.id);
    }
  }, [allActions, actionStates, selectedActionId]);

  const activeSignerGroup =
    signerGroups.find((g) => g.name === selectedSigner) ?? signerGroups[0] ?? null;
  const activeActionEntry =
    allActions.find((a) => a.item.id === selectedActionId) ?? allActions[0] ?? null;

  const getActionStatus = (item: ActionItem): ActionStatus =>
    actionStates[item.id]?.status ?? item.defaultStatus ?? 'todo';

  // Primary verdict CTA computed strictly from structured Pulse counts
  const verdictAction = useMemo(() => {
    const firstAgreementCardId = agreementCards[0]?.id;
    const firstActionCardId = actionCards[0]?.id;
    const firstVerifyCardId = doc.cards.find((c) => c.type === 'verification')?.id;

    if (pulse.agreementSummary.changesRequested > 0 && firstAgreementCardId) {
      return { label: '查看需修改约定', targetId: firstAgreementCardId, dot: 'red' as const };
    }
    if (pulse.agreementSummary.pending > 0 && firstAgreementCardId) {
      return { label: '查看待确认约定', targetId: firstAgreementCardId, dot: 'amber' as const };
    }
    if (pulse.actionSummary.total - pulse.actionSummary.done > 0 && firstActionCardId) {
      return { label: '查看未完成行动', targetId: firstActionCardId, dot: 'amber' as const };
    }
    if (pulse.verificationSummary.total - pulse.verificationSummary.passed > 0 && firstVerifyCardId) {
      return { label: '查看待核验项', targetId: firstVerifyCardId, dot: 'amber' as const };
    }
    if (pulse.canSignOff) {
      return {
        label: firstAgreementCardId ? '复核全部约定' : '查看看板详情',
        targetId: firstAgreementCardId ?? doc.cards[0]?.id ?? '',
        dot: 'green' as const,
      };
    }
    return {
      label: '定位阻塞项',
      targetId: firstAgreementCardId ?? firstActionCardId ?? doc.cards[0]?.id ?? '',
      dot: 'amber' as const,
    };
  }, [pulse, agreementCards, actionCards, doc.cards]);

  const verdictSubParts = useMemo(() => {
    const parts: string[] = [];
    if (pulse.agreementSummary.total > 0) {
      parts.push(
        `约定 ${pulse.agreementSummary.approved}/${pulse.agreementSummary.total}${totalSignerSlots > 0 ? `（${totalSignerSlots} 签署位）` : ''}`,
      );
    }
    if (pulse.actionSummary.total > 0) {
      const extra: string[] = [];
      if (pulse.actionSummary.inProgress > 0) extra.push(`${pulse.actionSummary.inProgress} 进行中`);
      if (pulse.actionSummary.blocked > 0) extra.push(`${pulse.actionSummary.blocked} 阻塞`);
      parts.push(
        `行动 ${pulse.actionSummary.done}/${pulse.actionSummary.total}${extra.length ? `（${extra.join('、')}）` : ''}`,
      );
    }
    if (pulse.verificationSummary.total > 0) {
      parts.push(`核验 ${pulse.verificationSummary.passed}/${pulse.verificationSummary.total}`);
    }
    if (pulse.openCommentCount > 0) {
      parts.push(`未解批注 ${pulse.openCommentCount}`);
    }
    if (pulse.staleReceiptCount > 0) {
      parts.push(`待重签 ${pulse.staleReceiptCount}`);
    }
    return parts;
  }, [pulse, totalSignerSlots]);

  const metaParts = [
    doc.project || board.project,
    doc.owner ? `负责人：${doc.owner}` : null,
    doc.dueDate ? `截止 ${doc.dueDate}` : null,
    modeNote,
    `${doc.cards.length} 张卡片`,
  ].filter(Boolean);

  const showApproverWidget = allClauses.length > 0;
  const showActionWidget = allActions.length > 0;
  const showDock = showApproverWidget || showActionWidget;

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

        {(pulse.agreementSummary.total > 0 ||
          pulse.actionSummary.total > 0 ||
          pulse.verificationSummary.total > 0 ||
          pulse.openCommentCount > 0) && (
          <div className="verdict-capsule" aria-label="签收状态总览">
            <div className="verdict-info">
              <div className="verdict-headline">
                <span className={`b-dot ${verdictAction.dot}`} aria-hidden="true" />
                <span>{pulse.headline}</span>
              </div>
              {verdictSubParts.length > 0 && (
                <div className="verdict-sub num">{verdictSubParts.join(' · ')}</div>
              )}
            </div>
            {verdictAction.targetId && (
              <button
                type="button"
                className={`verdict-cta${pulse.canSignOff ? ' is-ready' : ''}`}
                onClick={() => onJumpTo(verdictAction.targetId)}
              >
                <span>{verdictAction.label}</span>
                <span aria-hidden="true">→</span>
              </button>
            )}
          </div>
        )}
      </section>

      {showDock && (
        <section
          className={`bento-dock${showApproverWidget && showActionWidget ? '' : ' single-col'}`}
          aria-label="首屏快捷协作微组件"
        >
          {showApproverWidget && (
            <article className="dock-tile">
              <div className="dock-head">
                <span className="dock-kicker">
                  <span className="b-dot blue" aria-hidden="true" />
                  <span>{signerGroups.length > 0 ? '待谁拍板 · 签署人待办' : '约定条款 · 确认进度'}</span>
                </span>
                <span className="dock-metric num">
                  {signerGroups.length > 0
                    ? `${metSignerSlots} / ${totalSignerSlots} 签署位`
                    : `${pulse.agreementSummary.approved} / ${pulse.agreementSummary.total} 满足`}
                </span>
              </div>

              {signerGroups.length > 0 ? (
                <>
                  <div className="signer-grid">
                    {signerGroups.map((g) => (
                      <button
                        key={g.name}
                        type="button"
                        className={`signer-btn${g.met === g.total ? ' all-done' : ''}${activeSignerGroup?.name === g.name ? ' active' : ''}`}
                        onClick={() => setSelectedSigner(g.name)}
                      >
                        <div className="signer-avatar">{g.name.slice(0, 2)}</div>
                        <div className="signer-info">
                          <div className="signer-name-row">
                            <span className="signer-name" title={g.name}>
                              {g.name}
                            </span>
                            <span className="signer-frac num">
                              {g.met}/{g.total}
                            </span>
                          </div>
                          <div className="signer-dots" aria-hidden="true">
                            {g.items.map((it) => {
                              const act = it.receipt?.action;
                              const cls =
                                act === 'approved' || act === 'waived'
                                  ? 'green'
                                  : act === 'changes_requested'
                                    ? 'red'
                                    : 'amber';
                              return <span key={it.clause.id} className={`b-dot ${cls}`} />;
                            })}
                          </div>
                        </div>
                      </button>
                    ))}
                  </div>

                  {activeSignerGroup && (
                    <div className="signer-drawer">
                      <div className="sd-head">
                        <span>
                          {activeSignerGroup.name} 名下待签（{activeSignerGroup.total} 条）
                        </span>
                        <span>点击条目直达签署</span>
                      </div>
                      <div className="sd-list">
                        {activeSignerGroup.items.map((it) => {
                          const act = it.receipt?.action;
                          const badgeCls =
                            act === 'approved' || act === 'waived'
                              ? 'is-ok'
                              : act === 'changes_requested'
                                ? 'is-bad'
                                : '';
                          const badgeLabel =
                            act === 'approved'
                              ? '已通过 ✓'
                              : act === 'waived'
                                ? '已豁免'
                                : act === 'changes_requested'
                                  ? '需修改'
                                  : canInteract
                                    ? '去签署 →'
                                    : '查看 →';

                          return (
                            <div key={it.clause.id} className="sd-row">
                              <button
                                type="button"
                                className="sd-clause-link"
                                onClick={() =>
                                  onJumpTo(it.clause.id, {
                                    openClauseId: canInteract ? it.clause.id : undefined,
                                    openSigner: activeSignerGroup.name,
                                  })
                                }
                              >
                                <span className="mono sd-num">
                                  {String(it.index).padStart(2, '0')}
                                </span>
                                <span>{it.clause.title}</span>
                              </button>
                              <button
                                type="button"
                                className={`mini-act ${badgeCls}`}
                                onClick={() =>
                                  onJumpTo(it.clause.id, {
                                    openClauseId: canInteract ? it.clause.id : undefined,
                                    openSigner: activeSignerGroup.name,
                                  })
                                }
                              >
                                {badgeLabel}
                              </button>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </>
              ) : (
                <div className="signer-drawer">
                  <div className="sd-list">
                    {allClauses.map((entry) => {
                      const ev = evaluateClauseStatus(
                        entry.clause,
                        receipts[entry.clause.id] ?? [],
                      );
                      const cls =
                        ev.state === 'approved'
                          ? 'is-ok'
                          : ev.state === 'changes_requested'
                            ? 'is-bad'
                            : '';
                      return (
                        <div key={entry.clause.id} className="sd-row">
                          <button
                            type="button"
                            className="sd-clause-link"
                            onClick={() =>
                              onJumpTo(entry.clause.id, {
                                openClauseId: canInteract ? entry.clause.id : undefined,
                              })
                            }
                          >
                            <span className="mono sd-num">
                              {String(entry.index).padStart(2, '0')}
                            </span>
                            <span>{entry.clause.title}</span>
                          </button>
                          <button
                            type="button"
                            className={`mini-act ${cls}`}
                            onClick={() =>
                              onJumpTo(entry.clause.id, {
                                openClauseId: canInteract ? entry.clause.id : undefined,
                              })
                            }
                          >
                            {ev.state === 'approved'
                              ? '已满足'
                              : ev.state === 'changes_requested'
                                ? '需修改'
                                : '待确认'}
                          </button>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </article>
          )}

          {showActionWidget && (
            <article className="dock-tile">
              <div className="dock-head">
                <span className="dock-kicker">
                  <span className="b-dot blue" aria-hidden="true" />
                  <span>行动节拍 · {allActions.length} 项落地状态</span>
                </span>
                <span className="dock-metric num">
                  {pulse.actionSummary.done} / {pulse.actionSummary.total} 完成
                </span>
              </div>

              <div className="capsule-stage">
                <div
                  className="capsule-row"
                  style={{
                    gridTemplateColumns: `repeat(${Math.min(allActions.length, 8)}, minmax(0, 1fr))`,
                  }}
                >
                  {allActions.slice(0, 8).map((entry, idx) => {
                    const st = getActionStatus(entry.item);
                    const isActive = activeActionEntry?.item.id === entry.item.id;
                    return (
                      <button
                        key={entry.item.id}
                        type="button"
                        className={`cap-col${isActive ? ' active' : ''}`}
                        aria-label={entry.item.title}
                        onClick={() => setSelectedActionId(entry.item.id)}
                      >
                        <span className="cap-pill" data-s={st} />
                        <span className="cap-lbl" title={entry.item.title}>
                          {getShortActionLabel(entry.item, idx)}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {activeActionEntry && (
                <div className="action-inspector">
                  <button
                    type="button"
                    className="ai-title"
                    onClick={() => onJumpTo(activeActionEntry.item.id)}
                  >
                    {activeActionEntry.item.title}
                  </button>
                  <div className="ai-meta num">
                    {[
                      activeActionEntry.item.owner,
                      activeActionEntry.item.dueDate || activeActionEntry.item.period,
                    ]
                      .filter(Boolean)
                      .join(' · ') || '点击胶囊切换查看'}
                  </div>
                  <div className="state-pills" role="group" aria-label="快捷切换行动状态">
                    {ACTION_STATUS_OPTIONS.map((opt) => {
                      const currentSt = getActionStatus(activeActionEntry.item);
                      return (
                        <button
                          key={opt.value}
                          type="button"
                          className={`st-btn${currentSt === opt.value ? ' active' : ''}`}
                          data-v={opt.value}
                          disabled={!canInteract || busyActionId === activeActionEntry.item.id}
                          onClick={() => void handleQuickStatus(activeActionEntry.item, opt.value)}
                        >
                          {opt.label}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </article>
          )}
        </section>
      )}
    </>
  );
}
