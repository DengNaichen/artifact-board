import { useEffect, useState } from 'react';
import type { AgreementCardData, AgreementClause, Receipt, ReceiptAction } from '../../types/board';
import { canSignClause, evaluateClauseStatus, resolveCardSpan, signerId } from '../../types/board';
import { formatReceiptAction } from '../../utils/format';
import { CardShell } from '../CardShell';
import { MarkdownContent } from '../MarkdownContent';

export interface CrossRefLink { id: string; label: string }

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

const CHOICES: Array<{ value: ReceiptAction; label: string; cls: string; submit: string }> = [
  { value: 'approved', label: '确认通过', cls: 'sel-approve', submit: '提交通过回执' },
  { value: 'changes_requested', label: '需修改', cls: 'sel-change', submit: '提交需修改' },
  { value: 'waived', label: '豁免', cls: 'sel-waive', submit: '提交豁免' },
];

const receiptTone = (act?: ReceiptAction) =>
  act === 'approved' || act === 'waived' ? ['is-ok', 'green'] : act === 'changes_requested' ? ['is-bad', 'red'] : ['', 'idle'];

function renderProposal(proposal: AgreementClause['proposed']) {
  if (!proposal) return null;
  const lines = typeof proposal === 'string'
    ? [proposal]
    : [
        proposal.title,
        proposal.condition,
        proposal.requiredEvidence && `建议依据：${proposal.requiredEvidence}`,
        proposal.requiredApprovers?.length && `拟议签署方：${proposal.requiredApprovers.join(' / ')}`,
        (proposal.reason || proposal.rationale) && `理由：${proposal.reason || proposal.rationale}`,
      ].filter(Boolean) as string[];
  return (
    <div className="clause-proposal">
      <span className="clause-proposal-label">变更提案（未生效）</span>
      {lines.map((line, i) => <span key={i} className="clause-proposal-text">{line}</span>)}
    </div>
  );
}

export function AgreementCard({
  card, cardIndex, revision, actorId, legacySignerIds, actorLabel, receipts, commentCount,
  isDrawerActive, canInteract, requestedClauseId, crossRefsByClauseId,
  onClearRequestedClause, onJumpTo, onToggleDrawer, onSubmitReceipt,
}: AgreementCardProps) {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [selectedAction, setSelectedAction] = useState<ReceiptAction | null>(null);
  const [note, setNote] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const clauses = card.clauses ?? [];

  const resetForm = (nextId: string | null = null) => {
    setEditingId(nextId); setSelectedAction(null); setNote(''); setSubmitError(null);
  };

  useEffect(() => {
    if (requestedClauseId && canInteract && clauses.some((c) => c.id === requestedClauseId && canSignClause(c, actorId, legacySignerIds))) {
      resetForm(requestedClauseId);
      onClearRequestedClause?.();
    }
  }, [requestedClauseId, canInteract, actorId, legacySignerIds, clauses, onClearRequestedClause]);

  useEffect(() => { resetForm(); }, [revision]);

  async function handleConfirm(clauseId: string) {
    if (submitting || !selectedAction) return;
    setSubmitting(true); setSubmitError(null);
    try {
      await onSubmitReceipt(clauseId, selectedAction, note.trim());
      resetForm();
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : '提交失败，请重试');
    } finally { setSubmitting(false); }
  }

  const totalSlots = clauses.reduce((sum, c) => sum + (c.requiredApprovers?.length ?? 0), 0);
  const subtitle = card.subtitle || (clauses.length ? `${clauses.length} 项约定${totalSlots ? ` · ${totalSlots} 个签署位` : ''}` : undefined);

  return (
    <CardShell cardId={card.id} cardIndex={cardIndex} cardType="agreement" title={card.title} subtitle={subtitle}
      span={clauses.length >= 2 ? 'full' : resolveCardSpan(card)} commentCount={commentCount}
      isDrawerActive={isDrawerActive} onToggleDrawer={onToggleDrawer}>
      {card.markdown && <MarkdownContent source={card.markdown} className="agreement-intro" />}
      <div className={`agree-grid${clauses.length === 1 ? ' single-col' : ''}`}>
        {clauses.map((clause, idx) => {
          const ev = evaluateClauseStatus(clause, receipts[clause.id] ?? []);
          const isEditing = editingId === clause.id;
          const required = clause.requiredApprovers ?? [];
          const keys = clause.requiredApproverIds ?? required;
          const canSign = canInteract && canSignClause(clause, actorId, legacySignerIds);
          const extra = ev.currentReceipts.filter((r) => !keys.includes(clause.requiredApproverIds ? r.actorId : r.actorLabel));
          const refs = crossRefsByClauseId?.[clause.id] ?? [];
          const pillCls = ev.state === 'approved' ? 'green' : ev.state === 'changes_requested' ? 'red' : 'amber';
          const pillLabel = ev.state === 'changes_requested' ? '需修改'
            : `${ev.state === 'approved' ? (required.length ? '已满足' : '已确认') : '待确认'}${required.length ? ` · ${ev.metCount}/${ev.requiredCount}` : ''}`;
          const openOrToggle = () => { if (canSign) isEditing ? resetForm() : resetForm(clause.id); };

          return (
            <div key={clause.id} id={clause.id} className="agree-bento-card">
              <div className="abc-head">
                <span className="card-index agree num">{String(idx + 1).padStart(2, '0')}</span>
                <div className="abc-head-right">
                  {ev.hasStale && <span className="st-pill muted num">v{ev.staleReceipts[0].revision} 待重签</span>}
                  <span className={`st-pill ${pillCls} num`}><span className={`b-dot ${pillCls}`} aria-hidden="true" /><span>{pillLabel}</span></span>
                </div>
              </div>
              <h3 className="abc-title">{clause.title}</h3>
              <p className="abc-cond">{clause.condition}</p>
              {(clause.requiredEvidence || refs.length > 0) && (
                <div className="abc-meta">
                  {clause.requiredEvidence && <span>依据：{clause.requiredEvidence}</span>}
                  {refs.map((r) => <button key={r.id} type="button" className="jump-link" onClick={() => onJumpTo?.(r.id)}>{r.label} ↗</button>)}
                </div>
              )}
              {renderProposal(clause.proposed)}

              <div className="abc-dock">
                <div className="dock-row">
                  <div className="signer-chips">
                    {required.map((name, i) => {
                      const memberId = signerId(clause, i, legacySignerIds);
                      const mine = Boolean(memberId && memberId === actorId);
                      const rec = ev.byActor[keys[i]];
                      const [stCls, dotCls] = receiptTone(rec?.action);
                      const suffix = rec?.action === 'approved' ? ' ✓' : rec?.action === 'changes_requested' ? ' 需改' : rec?.action === 'waived' ? ' 豁免' : '';
                      return (
                        <button key={keys[i]} type="button" className={`signer-chip ${stCls}${isEditing && mine ? ' is-open' : ''}`}
                          disabled={!canSign || !mine} title={rec?.note ? `${name}：${rec.note}` : undefined} onClick={openOrToggle}>
                          <span className={`b-dot ${dotCls}`} aria-hidden="true" />
                          <span>{name}{mine ? '（我）' : ''}{suffix || (!rec && !memberId ? ' · 待加入或绑定' : '')}</span>
                        </button>
                      );
                    })}
                    {extra.map((rec) => (
                      <span key={rec.id} className={`signer-chip static ${receiptTone(rec.action)[0]}`} title={rec.note || undefined}>
                        <span>{rec.actorLabel} · {formatReceiptAction(rec.action)}</span>
                      </span>
                    ))}
                    {!required.length && !extra.length && <span className="dock-hint">暂无具名回执</span>}
                  </div>
                  {canSign && (
                    <button type="button" className="dock-action-btn" onClick={openOrToggle}>
                      {isEditing ? '收起' : ev.currentReceipts.some((r) => r.actorId === actorId) ? '更新回执' : '填写回执'}
                    </button>
                  )}
                </div>

                {ev.currentReceipts.some((r) => r.note) && (
                  <div className="abc-notes">
                    {ev.currentReceipts.filter((r) => r.note).map((r) => (
                      <div key={r.id} className="abc-note-line"><strong>{r.actorLabel}</strong>：{r.note}</div>
                    ))}
                  </div>
                )}

                {isEditing && canSign && (
                  <div className="inline-sign-box">
                    <div className="isb-head">
                      <span>以 {actorLabel || '当前身份'} 填写回执{revision > 0 ? `（v${revision}）` : ''}</span>
                      <button type="button" className="mini-act" onClick={() => resetForm()}>取消</button>
                    </div>
                    <div className="isb-choices" role="radiogroup" aria-label="回执结论">
                      {CHOICES.map((opt) => (
                        <button key={opt.value} type="button" role="radio" aria-checked={selectedAction === opt.value}
                          className={`choice-btn${selectedAction === opt.value ? ` ${opt.cls}` : ''}`}
                          onClick={() => setSelectedAction(opt.value)}>{opt.label}</button>
                      ))}
                    </div>
                    <textarea className="note-input" rows={2} placeholder="可选备注（提交失败会保留已填内容）"
                      aria-label="补充回执备注" value={note} onChange={(e) => setNote(e.target.value)} />
                    {submitError && <div className="isb-error" role="alert">{submitError}</div>}
                    <div className="form-foot">
                      <button type="button" className="form-submit" disabled={submitting || !selectedAction} onClick={() => void handleConfirm(clause.id)}>
                        {submitting ? '提交中…' : (CHOICES.find((c) => c.value === selectedAction)?.submit ?? '选择结论后提交')}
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
