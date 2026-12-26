import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { AgreementCardData, AgreementClause, Receipt, ReceiptAction } from '../../types/board';
import { canSignClause, evaluateClauseStatus, resolveCardSpan, signerId } from '../../types/board';
import { avatarToneFor, CardUnderstanding } from '../CardUnderstanding';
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

const CHOICES: Array<{ value: ReceiptAction; label: string; dot: string; sel: string }> = [
  { value: 'approved', label: '通过', dot: 'approved', sel: 'sel-approved' },
  { value: 'changes_requested', label: '需修改', dot: 'changes_requested', sel: 'sel-changes_requested' },
  { value: 'waived', label: '豁免', dot: 'waived', sel: 'sel-waived' },
];

type ClauseVisualKind = 'approved' | 'pending' | 'changes_requested' | 'waived';

function clauseVisualState(clause: AgreementClause, allReceipts: Receipt[]): { kind: ClauseVisualKind; label: string; ev: ReturnType<typeof evaluateClauseStatus> } {
  const ev = evaluateClauseStatus(clause, allReceipts);
  const required = clause.requiredApprovers ?? [];
  if (ev.state === 'changes_requested') {
    return { kind: 'changes_requested', label: '需修改', ev };
  }
  if (ev.state === 'approved') {
    const hasWaived = ev.currentReceipts.some((r) => r.action === 'waived');
    const allApproved = ev.currentReceipts.length > 0 && ev.currentReceipts.every((r) => r.action === 'approved');
    if (hasWaived && !allApproved) {
      return { kind: 'waived', label: required.length ? `已豁免 · ${ev.metCount}/${ev.requiredCount}` : '已豁免', ev };
    }
    return { kind: 'approved', label: required.length ? `已满足 · ${ev.metCount}/${ev.requiredCount}` : '已确认', ev };
  }
  return { kind: 'pending', label: required.length ? `待确认 · ${ev.metCount}/${ev.requiredCount}` : '待确认', ev };
}

function signerStateClass(action?: ReceiptAction): string {
  if (action === 'approved') return 'state-approved';
  if (action === 'changes_requested') return 'state-changes_requested';
  if (action === 'waived') return 'state-waived';
  return '';
}

function signerSuffix(action?: ReceiptAction): string {
  if (action === 'approved') return '✓';
  if (action === 'changes_requested') return '需改';
  if (action === 'waived') return '豁免';
  return '';
}

function initialOf(name: string): string {
  return Array.from(name.trim())[0]?.toUpperCase() || '?';
}

export function AgreementCard({
  card, cardIndex, revision, actorId, legacySignerIds, actorLabel, receipts,
  isDrawerActive, canInteract, requestedClauseId,
  onClearRequestedClause, onSubmitReceipt,
}: AgreementCardProps) {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [selectedAction, setSelectedAction] = useState<ReceiptAction | null>(null);
  const [note, setNote] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [popPos, setPopPos] = useState<{ left: number; top: number } | null>(null);

  const popoverRef = useRef<HTMLDivElement | null>(null);
  const triggerRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const clauses = card.clauses ?? [];

  const closePopover = useCallback(() => {
    setEditingId(null);
    setSelectedAction(null);
    setNote('');
    setSubmitError(null);
    setPopPos(null);
  }, []);

  const openClausePopover = useCallback((clause: AgreementClause) => {
    if (editingId === clause.id) {
      closePopover();
      return;
    }
    const ev = evaluateClauseStatus(clause, receipts[clause.id] ?? []);
    const mine = ev.currentReceipts.find((r) => r.actorId === actorId);
    const validChoice = mine && CHOICES.some((c) => c.value === mine.action) ? mine.action : null;
    setEditingId(clause.id);
    setSelectedAction(validChoice);
    setNote(mine?.note ?? '');
    setSubmitError(null);
  }, [actorId, closePopover, editingId, receipts]);

  const positionPopover = useCallback(() => {
    if (!editingId) return;
    const trigger = triggerRefs.current[editingId];
    const pop = popoverRef.current;
    if (!trigger || !pop) return;
    const rect = trigger.getBoundingClientRect();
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

  useEffect(() => {
    if (!requestedClauseId || !canInteract) return;
    const target = clauses.find((c) => c.id === requestedClauseId && canSignClause(c, actorId, legacySignerIds));
    if (target) {
      openClausePopover(target);
      onClearRequestedClause?.();
    }
  }, [requestedClauseId, canInteract, actorId, legacySignerIds, clauses, openClausePopover, onClearRequestedClause]);

  useEffect(() => { closePopover(); }, [revision, closePopover]);

  async function handleConfirm() {
    if (!editingId || submitting || !selectedAction) return;
    setSubmitting(true);
    setSubmitError(null);
    try {
      await onSubmitReceipt(editingId, selectedAction, note.trim());
      closePopover();
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : '提交失败，请重试');
    } finally {
      setSubmitting(false);
    }
  }

  const editingIdx = editingId ? clauses.findIndex((c) => c.id === editingId) : -1;
  const span = clauses.length >= 2 ? 'full' : resolveCardSpan(card);

  return (
    <section
      id={card.id}
      className={`agree-widget-section span-${span}${isDrawerActive ? ' comment-active' : ''}`}
      data-card-id={card.id}
    >
      <div className="agree-widget-eyebrow">
        {typeof cardIndex === 'number' && <span className="agree-eyebrow-num mono">{String(cardIndex).padStart(2, '0')}</span>}
        <span>Agreement</span>
      </div>

      <header className="agree-widget-head-card">
        <h2 className="agree-widget-title">{card.title}</h2>
        {card.markdown && <MarkdownContent source={card.markdown} className="agree-widget-intro" />}
      </header>

      <div className={`agree-widget-grid${clauses.length <= 1 ? ' single-col' : ''}`}>
        {clauses.map((clause, idx) => {
          const { kind, label, ev } = clauseVisualState(clause, receipts[clause.id] ?? []);
          const required = clause.requiredApprovers ?? [];
          const keys = clause.requiredApproverIds ?? required;
          const canSign = canInteract && canSignClause(clause, actorId, legacySignerIds);
          const extra = ev.currentReceipts.filter((r) => !keys.includes(clause.requiredApproverIds ? r.actorId : r.actorLabel));
          const isEditing = editingId === clause.id;
          const myExtraReceipt = required.length === 0 ? extra.find((r) => r.actorId === actorId) : undefined;
          const showOpenSelfChip = required.length === 0 && canSign && !myExtraReceipt;

          return (
            <article key={clause.id} id={clause.id} className="agree-sub-widget">
              <div className="agree-sub-top">
                <div className="agree-sub-id">
                  <span className={`agree-s-dot ${kind}`} aria-hidden="true" />
                  <span className="agree-sub-idx mono">{String(idx + 1).padStart(2, '0')}</span>
                </div>
                <span className={`agree-status-pill ${kind} mono`}>{label}</span>
              </div>

              <h3 className="agree-sub-title">{clause.title}</h3>
              <p className="agree-sub-cond">{clause.condition}</p>

              <div className="agree-signers-row">
                {required.map((name, i) => {
                  const memberId = signerId(clause, i, legacySignerIds);
                  const mine = Boolean(memberId && memberId === actorId);
                  const rec = ev.byActor[keys[i]];
                  const clickable = mine && canSign;
                  const suffix = signerSuffix(rec?.action);
                  const noteText = rec?.note ? `${name}：${rec.note}` : undefined;
                  return (
                    <span key={keys[i]} className="agree-signer-anchor">
                      <button
                        ref={clickable ? (el) => { triggerRefs.current[clause.id] = el; } : undefined}
                        type="button"
                        className={`agree-signer-pill ${clickable ? 'is-mine' : 'is-static'} ${signerStateClass(rec?.action)}${isEditing && clickable ? ' is-open' : ''}`}
                        disabled={!clickable}
                        data-note={noteText}
                        title={noteText}
                        onClick={clickable ? () => openClausePopover(clause) : undefined}
                      >
                        <span className={`agree-avatar-dot ${avatarToneFor(memberId || name)}`} aria-hidden="true">{initialOf(name)}</span>
                        <span>{name}{mine ? '（我）' : ''}</span>
                        {suffix && <span className="agree-signer-mark">{suffix}</span>}
                        {rec?.note && <span className="agree-note-pip" aria-hidden="true" />}
                      </button>
                    </span>
                  );
                })}

                {extra.map((rec) => {
                  const mine = Boolean(actorId && rec.actorId === actorId);
                  const clickable = mine && canSign;
                  const suffix = signerSuffix(rec.action);
                  const noteText = rec.note ? `${rec.actorLabel}：${rec.note}` : undefined;
                  return (
                    <span key={rec.id} className="agree-signer-anchor">
                      <button
                        ref={clickable ? (el) => { triggerRefs.current[clause.id] = el; } : undefined}
                        type="button"
                        className={`agree-signer-pill ${clickable ? 'is-mine' : 'is-static'} ${signerStateClass(rec.action)}${isEditing && clickable ? ' is-open' : ''}`}
                        disabled={!clickable}
                        data-note={noteText}
                        title={noteText}
                        onClick={clickable ? () => openClausePopover(clause) : undefined}
                      >
                        <span className={`agree-avatar-dot ${avatarToneFor(rec.actorId || rec.actorLabel)}`} aria-hidden="true">{initialOf(rec.actorLabel)}</span>
                        <span>{rec.actorLabel}{mine ? '（我）' : ''}</span>
                        {suffix && <span className="agree-signer-mark">{suffix}</span>}
                        {rec.note && <span className="agree-note-pip" aria-hidden="true" />}
                      </button>
                    </span>
                  );
                })}

                {showOpenSelfChip && (
                  <span className="agree-signer-anchor">
                    <button
                      ref={(el) => { triggerRefs.current[clause.id] = el; }}
                      type="button"
                      className={`agree-signer-pill is-mine${isEditing ? ' is-open' : ''}`}
                      onClick={() => openClausePopover(clause)}
                    >
                      <span className={`agree-avatar-dot ${avatarToneFor(actorId || actorLabel || 'me')}`} aria-hidden="true">{initialOf(actorLabel || '我')}</span>
                      <span>{actorLabel ? `${actorLabel}（我）` : '我（待确认）'}</span>
                    </button>
                  </span>
                )}

                {!required.length && !extra.length && !showOpenSelfChip && (
                  <span className="agree-dock-hint">暂无具名回执</span>
                )}
              </div>
            </article>
          );
        })}
      </div>

      <CardUnderstanding cardId={card.id} variant="widget" />

      {editingId && canInteract && (
        <div
          ref={popoverRef}
          className="agree-receipt-popover"
          role="dialog"
          aria-label="填写条款回执"
          style={popPos ? { left: `${popPos.left}px`, top: `${popPos.top}px` } : { visibility: 'hidden', left: 0, top: 0 }}
        >
          <div className="agree-pop-head">
            <span>条款 {editingIdx >= 0 ? String(editingIdx + 1).padStart(2, '0') : ''} · {actorLabel || '我'}{revision > 0 ? `（v${revision}）` : ''}</span>
            <button type="button" className="agree-pop-close" onClick={closePopover}>关闭</button>
          </div>
          <div className="agree-pop-seg" role="radiogroup" aria-label="回执结论">
            {CHOICES.map((opt) => (
              <button
                key={opt.value}
                type="button"
                role="radio"
                aria-checked={selectedAction === opt.value}
                className={`agree-pop-opt${selectedAction === opt.value ? ` ${opt.sel}` : ''}`}
                onClick={() => setSelectedAction(opt.value)}
              >
                <span className={`agree-s-dot ${opt.dot}`} aria-hidden="true" />
                <span>{opt.label}</span>
              </button>
            ))}
          </div>
          <div className="agree-pop-input-row">
            <input
              type="text"
              className="agree-pop-input"
              placeholder="补充备注（可选）"
              aria-label="补充回执备注"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && selectedAction && !submitting) void handleConfirm();
              }}
            />
            <button
              type="button"
              className="agree-pop-go"
              disabled={submitting || !selectedAction}
              onClick={() => void handleConfirm()}
            >
              {submitting ? '…' : '确认'}
            </button>
          </div>
          {submitError && <div className="agree-pop-error" role="alert">{submitError}</div>}
        </div>
      )}
    </section>
  );
}
