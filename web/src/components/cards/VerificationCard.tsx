import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { BoardAttachment, VerificationCardData, VerificationEntry, VerificationState, VerificationStatus } from '../../types/board';
import { ACCEPTED_ATTACHMENT_INPUT, isImageAttachment, matchBoardAttachment, resolveCardSpan } from '../../types/board';
import { extractClipboardImages } from '../../utils/clipboard';
import { formatVerificationStatus } from '../../utils/format';
import type { LightboxImageItem } from '../ImageLightbox';

interface VerificationCardProps {
  card: VerificationCardData;
  cardIndex?: number;
  revision?: number;
  verifications: Record<string, VerificationState>;
  attachments: BoardAttachment[];
  commentCount: number;
  isDrawerActive: boolean;
  canInteract: boolean;
  onToggleDrawer: (cardId: string) => void;
  onSubmitVerification: (entryId: string, payload: { status: VerificationStatus; observed: string; evidenceRef: string }) => Promise<void>;
  onUploadAttachment: (file: File, targetId: string) => Promise<BoardAttachment>;
  onPreviewImage: (item: LightboxImageItem) => void;
  onDownloadAttachment: (item: Pick<BoardAttachment, 'url' | 'filename'>) => void;
}

const VERIFY_OPTIONS: Array<{ value: VerificationStatus; label: string }> = [
  { value: 'passed', label: '已通过' },
  { value: 'failed', label: '未通过' },
  { value: 'blocked', label: '阻塞' },
  { value: 'untested', label: '未测' },
];

function VerifyStatusGlyph({ status, size = 16 }: { status: VerificationStatus; size?: number }) {
  if (status === 'passed') {
    return (
      <svg width={size} height={size} viewBox="0 0 16 16" fill="none" aria-hidden="true">
        <circle cx="8" cy="8" r="6.5" fill="var(--widget-green-dot)" />
        <path d="M5.2 8.2L7.1 10.1L10.9 6.1" stroke="#FFFFFF" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    );
  }
  if (status === 'failed') {
    return (
      <svg width={size} height={size} viewBox="0 0 16 16" fill="none" aria-hidden="true">
        <circle cx="8" cy="8" r="6.5" fill="var(--widget-red-dot)" />
        <path d="M5.6 5.6L10.4 10.4M10.4 5.6L5.6 10.4" stroke="#FFFFFF" strokeWidth="1.6" strokeLinecap="round" />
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

export function VerificationCard({
  card, cardIndex, revision, verifications, attachments, isDrawerActive, canInteract,
  onSubmitVerification, onUploadAttachment, onPreviewImage, onDownloadAttachment,
}: VerificationCardProps) {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draft, setDraft] = useState<{ status: VerificationStatus; observed: string; evidenceRef: string }>({
    status: 'passed', observed: '', evidenceRef: '',
  });
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [popPos, setPopPos] = useState<{ left: number; top: number } | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const popoverRef = useRef<HTMLDivElement | null>(null);
  const triggerRefs = useRef<Record<string, HTMLButtonElement | null>>({});

  const resolveEntry = useCallback((entry: VerificationEntry) => {
    const live = verifications[entry.id];
    return {
      status: live?.status ?? entry.status ?? 'untested',
      observed: live?.observed ?? entry.observed ?? '',
      evidenceRef: live?.evidenceRef ?? entry.evidenceRef ?? '',
    };
  }, [verifications]);

  const passedCount = useMemo(
    () => card.entries.filter((e) => resolveEntry(e).status === 'passed').length,
    [card.entries, resolveEntry],
  );

  const closePopover = useCallback(() => {
    setEditingId(null);
    setSubmitError(null);
    setPopPos(null);
  }, []);

  const openPopover = useCallback((entry: VerificationEntry) => {
    if (!canInteract) return;
    if (editingId === entry.id) {
      closePopover();
      return;
    }
    setEditingId(entry.id);
    setDraft(resolveEntry(entry));
    setSubmitError(null);
  }, [canInteract, closePopover, editingId, resolveEntry]);

  const positionPopover = useCallback(() => {
    if (!editingId) return;
    const anchor = triggerRefs.current[editingId];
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
  }, [editingId, positionPopover, submitError, draft.evidenceRef]);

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

  useEffect(() => { closePopover(); }, [revision, card.id, closePopover]);

  async function uploadEvidence(entryId: string, file: File) {
    if (uploading) return;
    setUploading(true);
    setSubmitError(null);
    try {
      const uploaded = await onUploadAttachment(file, entryId);
      setDraft((d) => ({ ...d, evidenceRef: uploaded.filename }));
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : '上传附件失败');
    } finally {
      setUploading(false);
    }
  }

  async function handleSave() {
    if (!editingId || saving || uploading) return;
    setSaving(true);
    setSubmitError(null);
    try {
      await onSubmitVerification(editingId, {
        status: draft.status,
        observed: draft.observed.trim(),
        evidenceRef: draft.evidenceRef.trim(),
      });
      closePopover();
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : '保存失败，请重试');
    } finally {
      setSaving(false);
    }
  }

  const editingEntry = editingId ? card.entries.find((e) => e.id === editingId) ?? null : null;
  const matchedAttachment = editingEntry ? matchBoardAttachment(draft.evidenceRef, attachments) : undefined;
  const span = resolveCardSpan(card);

  return (
    <section
      id={card.id}
      className={`ver-widget-section span-${span}${isDrawerActive ? ' comment-active' : ''}`}
      data-card-id={card.id}
    >
      <input
        ref={fileInputRef}
        type="file"
        accept={ACCEPTED_ATTACHMENT_INPUT}
        style={{ display: 'none' }}
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = '';
          if (f && editingId) void uploadEvidence(editingId, f);
        }}
      />

      <div className="ver-widget-eyebrow">
        {typeof cardIndex === 'number' && <span className="ver-eyebrow-num num">{String(cardIndex).padStart(2, '0')}</span>}
        <span>Verification</span>
      </div>

      <div className="ver-main-card">
        <header className="ver-head">
          <h2 className="ver-title">{card.title}</h2>
          {card.entries.length > 0 && (
            <div className="ver-summary-right">
              {card.entries.length <= 12 && (
                <div className="ver-mini-pips" aria-hidden="true">
                  {card.entries.map((entry) => (
                    <span key={entry.id} className={`ver-mini-pip ${resolveEntry(entry).status}`} />
                  ))}
                </div>
              )}
              <span className="ver-progress-text num">
                <strong>{passedCount}</strong> / {card.entries.length} 通过
              </span>
            </div>
          )}
        </header>

        <div className="ver-list">
          {!card.entries.length ? (
            <div className="ver-empty">暂无核验项</div>
          ) : card.entries.map((entry) => {
            const resolved = resolveEntry(entry);
            const isOpen = editingId === entry.id;
            const showAlertPill = resolved.status === 'failed' || resolved.status === 'blocked';

            return (
              <div key={entry.id} id={entry.id} className={`ver-row${isOpen ? ' is-open' : ''}`}>
                <button
                  ref={(el) => { triggerRefs.current[entry.id] = el; }}
                  type="button"
                  className={`ver-status-btn${isOpen ? ' is-open' : ''}`}
                  data-verify-edit={entry.id}
                  data-s={resolved.status}
                  disabled={!canInteract}
                  aria-expanded={isOpen}
                  aria-label={`${entry.subject}，状态：${formatVerificationStatus(resolved.status)}${canInteract ? '，点击录入核验结果' : ''}`}
                  title={canInteract ? `${formatVerificationStatus(resolved.status)} · 点击录入核验` : formatVerificationStatus(resolved.status)}
                  onClick={() => openPopover(entry)}
                >
                  <VerifyStatusGlyph status={resolved.status} size={16} />
                </button>

                <div className="ver-row-main">
                  <div className="ver-row-top">
                    <span className="ver-subject">{entry.subject}</span>
                    {showAlertPill && (
                      <span className={`ver-status-pill ${resolved.status}`}>{formatVerificationStatus(resolved.status)}</span>
                    )}
                  </div>
                  <div className={`ver-observed${resolved.observed ? (resolved.status === 'failed' ? ' is-failed' : '') : ' is-empty'}`}>
                    {resolved.observed ? `实测 ${resolved.observed}` : '待录入实测结果'}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {editingEntry && canInteract && (
        <div
          ref={popoverRef}
          className="ver-popover"
          role="dialog"
          aria-label="录入核验结果"
          style={popPos ? { left: `${popPos.left}px`, top: `${popPos.top}px` } : { visibility: 'hidden', left: 0, top: 0 }}
        >
          <div className="ver-pop-head">
            <span className="ver-pop-title" title={editingEntry.subject}>{editingEntry.subject}</span>
            <button type="button" className="ver-pop-close" onClick={closePopover}>关闭</button>
          </div>

          {editingEntry.expected && (
            <div className="ver-pop-expected">预期 · {editingEntry.expected}</div>
          )}

          <div className="ver-pop-grid" role="radiogroup" aria-label="核验状态">
            {VERIFY_OPTIONS.map((opt) => (
              <button
                key={opt.value}
                type="button"
                role="radio"
                aria-checked={draft.status === opt.value}
                className={`ver-pop-opt${draft.status === opt.value ? ` sel-${opt.value}` : ''}`}
                onClick={() => setDraft((d) => ({ ...d, status: opt.value }))}
              >
                <VerifyStatusGlyph status={opt.value} size={14} />
                <span>{opt.label}</span>
              </button>
            ))}
          </div>

          <input
            type="text"
            className="ver-pop-input"
            placeholder="填写实测结果"
            aria-label="实测结果"
            value={draft.observed}
            onChange={(e) => setDraft((d) => ({ ...d, observed: e.target.value }))}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !saving && !uploading) void handleSave();
            }}
          />

          <div className="ver-pop-evidence-row">
            <input
              type="text"
              className="ver-pop-input"
              placeholder="核验依据或粘贴截图（可选）"
              aria-label="核验依据"
              value={draft.evidenceRef}
              onChange={(e) => setDraft((d) => ({ ...d, evidenceRef: e.target.value }))}
              onPaste={(e) => {
                const imgs = extractClipboardImages(e.clipboardData);
                if (imgs.length) {
                  e.preventDefault();
                  void uploadEvidence(editingEntry.id, imgs[0]);
                }
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !saving && !uploading) void handleSave();
              }}
            />
            <button
              type="button"
              className="ver-pop-upload"
              disabled={uploading}
              onClick={() => fileInputRef.current?.click()}
            >
              {uploading ? '…' : '传截图'}
            </button>
          </div>

          <div className="ver-pop-foot">
            <div className="ver-pop-att-links">
              {matchedAttachment && isImageAttachment(matchedAttachment) && (
                <button
                  type="button"
                  className="ver-pop-link"
                  onClick={() => onPreviewImage({ url: matchedAttachment.url, filename: matchedAttachment.filename, sizeBytes: matchedAttachment.sizeBytes })}
                >
                  预览依据
                </button>
              )}
              {matchedAttachment && (
                <button type="button" className="ver-pop-link" onClick={() => onDownloadAttachment(matchedAttachment)}>
                  下载依据
                </button>
              )}
            </div>
            <button
              type="button"
              className="ver-pop-go"
              disabled={saving || uploading}
              onClick={() => void handleSave()}
            >
              {saving ? '…' : '保存'}
            </button>
          </div>

          {submitError && <div className="ver-pop-error" role="alert">{submitError}</div>}
        </div>
      )}
    </section>
  );
}
