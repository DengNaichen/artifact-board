import { useEffect, useState } from 'react';
import type { AgreementCardData, AgreementClause, Receipt, ReceiptAction } from '../../types/board';
import { canSignClause, evaluateClauseStatus, resolveCardSpan, signerId } from '../../types/board';
import { formatReceiptAction } from '../../utils/format';
import { CardShell } from '../CardShell';
import { MarkdownContent } from '../MarkdownContent';

export interface CrossRefLink {
  id: string;
  label: string;
}

interface AgreementCardProps {
  card: AgreementCardData;
  cardIndex?: number;
  revision: number;
  actorId?: string;
  legacySignerIds?: Record<string, string>;
  actorLabel?: string;
  receipts: Record<string, Receipt[]>;
  commentCount: number;
  isDrawerActive: boolean;
  canInteract: boolean;
  requestedClauseId?: string | null;
  crossRefsByClauseId?: Record<string, CrossRefLink[]>;
  onClearRequestedClause?: () => void;
  onJumpTo?: (targetId: string) => void;
  onToggleDrawer: (cardId: string) => void;
  onSubmitReceipt: (targetId: string, action: ReceiptAction, note: string) => Promise<void>;
}

const RECEIPT_CHOICES: Array<{ value: ReceiptAction; label: string; cls: string }> = [
  { value: 'approved', label: '确认通过', cls: 'sel-approve' },
  { value: 'changes_requested', label: '需修改', cls: 'sel-change' },
  { value: 'waived', label: '豁免', cls: 'sel-waive' },
];

function renderProposal(proposal: AgreementClause['proposed']) {
  if (!proposal) return null;
  if (typeof proposal === 'string') {
    return (
      <div className="clause-proposal">
        <span className="clause-proposal-label">变更提案（未生效）</span>
        <span className="clause-proposal-text">{proposal}</span>
      </div>
    );
  }
  const reasonText = proposal.reason || proposal.rationale;
  return (
    <div className="clause-proposal">
      <span className="clause-proposal-label">变更提案（未生效）</span>
      {proposal.title && <span className="clause-proposal-text">{proposal.title}</span>}
      {proposal.condition && <span className="clause-proposal-text">{proposal.condition}</span>}
      {proposal.requiredEvidence && (
        <span className="clause-proposal-text">建议依据：{proposal.requiredEvidence}</span>
      )}
      {proposal.requiredApprovers && proposal.requiredApprovers.length > 0 && (
        <span className="clause-proposal-text">
          拟议签署方：{proposal.requiredApprovers.join(' / ')}
        </span>
      )}
      {reasonText && <span className="clause-proposal-text">理由：{reasonText}</span>}
    </div>
  );
}

export function AgreementCard({
  card,
  cardIndex,
  revision,
  actorId,
  legacySignerIds,
  actorLabel,
  receipts,
  commentCount,
  isDrawerActive,
  canInteract,
  requestedClauseId,
  crossRefsByClauseId,
  onClearRequestedClause,
  onJumpTo,
  onToggleDrawer,
  onSubmitReceipt,
}: AgreementCardProps) {
  const [editingClauseId, setEditingClauseId] = useState<string | null>(null);
  const [selectedAction, setSelectedAction] = useState<ReceiptAction | null>(null);
  const [note, setNote] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  const clauses = card.clauses ?? [];

  // Open inline form when requested from BentoDock
  useEffect(() => {
    if (!requestedClauseId || !canInteract) return;
    if (clauses.some((c) => c.id === requestedClauseId && canSignClause(c, actorId, legacySignerIds))) {
      setEditingClauseId(requestedClauseId);
      setSelectedAction(null);
      setNote('');
      setSubmitError(null);
      onClearRequestedClause?.();
    }
  }, [requestedClauseId, canInteract, actorId, legacySignerIds, clauses, onClearRequestedClause]);

  // Reset open form on revision switch so stale drafts never submit against a new revision
  useEffect(() => {
    setEditingClauseId(null);
    setSelectedAction(null);
    setNote('');
    setSubmitError(null);
  }, [revision]);

  async function handleConfirm(clauseId: string) {
    if (submitting || !selectedAction) return;
    setSubmitting(true);
    setSubmitError(null);
    try {
      await onSubmitReceipt(clauseId, selectedAction, note.trim());
      setEditingClauseId(null);
      setSelectedAction(null);
      setNote('');
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : '提交失败，请重试');
    } finally {
      setSubmitting(false);
    }
  }

  const totalSlots = clauses.reduce((sum, c) => sum + (c.requiredApprovers?.length ?? 0), 0);
  const subtitle =
    card.subtitle ||
    (clauses.length > 0
      ? `${clauses.length} 项约定${totalSlots > 0 ? ` · ${totalSlots} 个签署位` : ''}`
      : undefined);

  return (
    <CardShell
      cardId={card.id}
      cardIndex={cardIndex}
      cardType="agreement"
      title={card.title}
      subtitle={subtitle}
      span={clauses.length >= 2 ? 'full' : resolveCardSpan(card)}
      commentCount={commentCount}
      isDrawerActive={isDrawerActive}
      onToggleDrawer={onToggleDrawer}
    >
      {card.markdown && (
        <MarkdownContent source={card.markdown} className="agreement-intro" />
      )}

      <div className={`agree-grid${clauses.length === 1 ? ' single-col' : ''}`}>
        {clauses.map((clause, idx) => {
          const allList = receipts[clause.id] ?? [];
          const evaluated = evaluateClauseStatus(clause, allList);
          const isEditing = editingClauseId === clause.id;
          const required = clause.requiredApprovers ?? [];
          const keys = clause.requiredApproverIds ?? required;
          const canSign = canInteract && canSignClause(clause, actorId, legacySignerIds);
          const extraReceipts = evaluated.currentReceipts.filter(
            (r) => !keys.includes(clause.requiredApproverIds ? r.actorId : r.actorLabel),
          );
          const refs = crossRefsByClauseId?.[clause.id] ?? [];

          const pillCls =
            evaluated.state === 'approved'
              ? 'green'
              : evaluated.state === 'changes_requested'
                ? 'red'
                : 'amber';
          const pillLabel =
            evaluated.state === 'approved'
              ? required.length > 0
                ? `已满足 · ${evaluated.metCount}/${evaluated.requiredCount}`
                : '已确认'
              : evaluated.state === 'changes_requested'
                ? '需修改'
                : required.length > 0
                  ? `待确认 · ${evaluated.metCount}/${evaluated.requiredCount}`
                  : '待确认';

          const submitBtnText = submitting
            ? '提交中…'
            : selectedAction === 'approved'
              ? '提交通过回执'
              : selectedAction === 'changes_requested'
                ? '提交需修改'
                : selectedAction === 'waived'
                  ? '提交豁免'
                  : '选择结论后提交';

          const openOrToggle = () => {
            if (!canSign) return;
            if (isEditing) {
              setEditingClauseId(null);
              setSubmitError(null);
            } else {
              setEditingClauseId(clause.id);
              setSelectedAction(null);
              setNote('');
              setSubmitError(null);
            }
          };

          return (
            <div key={clause.id} id={clause.id} className="agree-bento-card">
              <div className="abc-head">
                <span className="card-index agree num">
                  {String(idx + 1).padStart(2, '0')}
                </span>
                <div className="abc-head-right">
                  {evaluated.hasStale && (
                    <span className="st-pill muted num">v{evaluated.staleReceipts[0].revision} 待重签</span>
                  )}
                  <span className={`st-pill ${pillCls} num`}>
                    <span className={`b-dot ${pillCls}`} aria-hidden="true" />
                    <span>{pillLabel}</span>
                  </span>
                </div>
              </div>

              <h3 className="abc-title">{clause.title}</h3>
              <p className="abc-cond">{clause.condition}</p>

              {(clause.requiredEvidence || refs.length > 0) && (
                <div className="abc-meta">
                  {clause.requiredEvidence && <span>依据：{clause.requiredEvidence}</span>}
                  {refs.map((r) => (
                    <button
                      key={r.id}
                      type="button"
                      className="jump-link"
                      onClick={() => onJumpTo?.(r.id)}
                    >
                      {r.label} ↗
                    </button>
                  ))}
                </div>
              )}

              {renderProposal(clause.proposed)}

              <div className="abc-dock">
                <div className="dock-row">
                  <div className="signer-chips">
                    {required.map((name, index) => {
                      const memberId = signerId(clause, index, legacySignerIds);
                      const mine = Boolean(memberId && memberId === actorId);
                      const rec = evaluated.byActor[keys[index]];
                      const act = rec?.action;
                      const stCls =
                        act === 'approved' || act === 'waived'
                          ? 'is-ok'
                          : act === 'changes_requested'
                            ? 'is-bad'
                            : '';
                      const dotCls =
                        act === 'approved' || act === 'waived'
                          ? 'green'
                          : act === 'changes_requested'
                            ? 'red'
                            : 'idle';
                      const suffix =
                        act === 'approved'
                          ? ' ✓'
                          : act === 'changes_requested'
                            ? ' 需改'
                            : act === 'waived'
                              ? ' 豁免'
                              : '';

                      return (
                        <button
                          key={keys[index]}
                          type="button"
                          className={`signer-chip ${stCls}${isEditing && mine ? ' is-open' : ''}`}
                          disabled={!canSign || !mine}
                          title={rec?.note ? `${name}：${rec.note}` : undefined}
                          onClick={openOrToggle}
                        >
                          <span className={`b-dot ${dotCls}`} aria-hidden="true" />
                          <span>
                            {name}{mine ? '（我）' : ''}
                            {suffix || (!rec && !memberId ? ' · 待加入或绑定' : '')}
                          </span>
                        </button>
                      );
                    })}

                    {extraReceipts.map((rec) => {
                      const stCls =
                        rec.action === 'approved' || rec.action === 'waived'
                          ? 'is-ok'
                          : rec.action === 'changes_requested'
                            ? 'is-bad'
                            : '';
                      return (
                        <span
                          key={rec.id}
                          className={`signer-chip static ${stCls}`}
                          title={rec.note || undefined}
                        >
                          <span>
                            {rec.actorLabel} · {formatReceiptAction(rec.action)}
                          </span>
                        </span>
                      );
                    })}

                    {required.length === 0 && extraReceipts.length === 0 && (
                      <span className="dock-hint">暂无具名回执</span>
                    )}
                  </div>

                  {canSign && (
                    <button
                      type="button"
                      className="dock-action-btn"
                      onClick={openOrToggle}
                    >
                      {isEditing
                        ? '收起'
                        : evaluated.currentReceipts.some(r => r.actorId === actorId)
                          ? '更新回执'
                          : '填写回执'}
                    </button>
                  )}
                </div>

                {evaluated.currentReceipts.some((r) => r.note) && (
                  <div className="abc-notes">
                    {evaluated.currentReceipts
                      .filter((r) => r.note)
                      .map((r) => (
                        <div key={r.id} className="abc-note-line">
                          <strong>{r.actorLabel}</strong>：{r.note}
                        </div>
                      ))}
                  </div>
                )}

                {isEditing && canSign && (
                  <div className="inline-sign-box">
                    <div className="isb-head">
                      <span>
                        以 {actorLabel || '当前身份'} 填写回执{revision > 0 ? `（v${revision}）` : ''}
                      </span>
                      <button
                        type="button"
                        className="mini-act"
                        onClick={() => {
                          setEditingClauseId(null);
                          setSubmitError(null);
                        }}
                      >
                        取消
                      </button>
                    </div>

                    <div className="isb-choices" role="radiogroup" aria-label="回执结论">
                      {RECEIPT_CHOICES.map((opt) => (
                        <button
                          key={opt.value}
                          type="button"
                          role="radio"
                          aria-checked={selectedAction === opt.value}
                          className={`choice-btn${selectedAction === opt.value ? ` ${opt.cls}` : ''}`}
                          onClick={() => setSelectedAction(opt.value)}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>

                    <textarea
                      className="note-input"
                      rows={2}
                      placeholder="可选备注（提交失败会保留已填内容）"
                      aria-label="补充回执备注"
                      value={note}
                      onChange={(e) => setNote(e.target.value)}
                    />

                    {submitError && (
                      <div className="isb-error" role="alert">
                        {submitError}
                      </div>
                    )}

                    <div className="form-foot">
                      <button
                        type="button"
                        className="form-submit"
                        disabled={submitting || !selectedAction}
                        onClick={() => void handleConfirm(clause.id)}
                      >
                        {submitBtnText}
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </CardShell>
  );
}
