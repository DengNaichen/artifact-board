import { Fragment, useRef, useState } from 'react';
import type {
  BoardAttachment,
  VerificationCardData,
  VerificationEntry,
  VerificationState,
  VerificationStatus,
} from '../../types/board';
import {
  ACCEPTED_ATTACHMENT_INPUT,
  isImageAttachment,
  matchBoardAttachment,
  resolveCardSpan,
} from '../../types/board';
import { extractClipboardImages } from '../../utils/clipboard';
import { formatVerificationStatus } from '../../utils/format';
import { CardShell } from '../CardShell';
import type { LightboxImageItem } from '../ImageLightbox';

interface VerificationCardProps {
  card: VerificationCardData;
  cardIndex?: number;
  verifications: Record<string, VerificationState>;
  attachments: BoardAttachment[];
  commentCount: number;
  isDrawerActive: boolean;
  canInteract: boolean;
  onToggleDrawer: (cardId: string) => void;
  onSubmitVerification: (
    entryId: string,
    payload: { status: VerificationStatus; observed: string; evidenceRef: string },
  ) => Promise<void>;
  onUploadAttachment: (file: File, targetId: string) => Promise<BoardAttachment>;
  onPreviewImage: (item: LightboxImageItem) => void;
  onDownloadAttachment: (item: Pick<BoardAttachment, 'url' | 'filename'>) => void;
}

function getDotClass(status: VerificationStatus): string {
  switch (status) {
    case 'passed':
      return 's-dot solid';
    case 'failed':
      return 's-dot ring';
    case 'blocked':
      return 's-dot';
    case 'untested':
    default:
      return 's-dot hollow';
  }
}

export function VerificationCard({
  card,
  cardIndex,
  verifications,
  attachments,
  commentCount,
  isDrawerActive,
  canInteract,
  onToggleDrawer,
  onSubmitVerification,
  onUploadAttachment,
  onPreviewImage,
  onDownloadAttachment,
}: VerificationCardProps) {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draftStatus, setDraftStatus] = useState<VerificationStatus>('passed');
  const [draftObserved, setDraftObserved] = useState('');
  const [draftEvidence, setDraftEvidence] = useState('');
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const resolveEntry = (entry: VerificationEntry) => {
    const live = verifications[entry.id];
    return {
      status: live?.status ?? entry.status ?? 'untested',
      observed: live?.observed !== undefined ? live.observed : (entry.observed ?? ''),
      evidenceRef: live?.evidenceRef !== undefined ? live.evidenceRef : (entry.evidenceRef ?? ''),
      actorLabel: live?.actorLabel,
    };
  };

  function openEdit(entry: VerificationEntry) {
    const resolved = resolveEntry(entry);
    setEditingId(entry.id);
    setDraftStatus(resolved.status);
    setDraftObserved(resolved.observed);
    setDraftEvidence(resolved.evidenceRef);
  }

  async function handleUploadEvidenceFile(entryId: string, file: File) {
    if (uploading) return;
    setUploading(true);
    try {
      const uploaded = await onUploadAttachment(file, entryId);
      setDraftEvidence(uploaded.filename);
    } finally {
      setUploading(false);
    }
  }

  async function handleFileInputChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !editingId) return;
    await handleUploadEvidenceFile(editingId, file);
  }

  function handleEvidencePaste(entryId: string, e: React.ClipboardEvent<HTMLInputElement>) {
    const images = extractClipboardImages(e.clipboardData);
    if (images.length === 0) return;
    e.preventDefault();
    void handleUploadEvidenceFile(entryId, images[0]);
  }

  async function handleSave(entryId: string) {
    if (saving || uploading) return;
    setSaving(true);
    try {
      await onSubmitVerification(entryId, {
        status: draftStatus,
        observed: draftObserved.trim(),
        evidenceRef: draftEvidence.trim(),
      });
      setEditingId(null);
    } finally {
      setSaving(false);
    }
  }

  const hasMeta = Boolean(card.environment || card.targetVersion || card.method);

  return (
    <CardShell
      cardId={card.id}
      cardIndex={cardIndex}
      cardType="verification"
      title={card.title}
      subtitle={card.subtitle || `${card.entries.length} 项核验`}
      span={resolveCardSpan(card)}
      commentCount={commentCount}
      isDrawerActive={isDrawerActive}
      onToggleDrawer={onToggleDrawer}
    >
      <input
        ref={fileInputRef}
        type="file"
        accept={ACCEPTED_ATTACHMENT_INPUT}
        style={{ display: 'none' }}
        onChange={(e) => void handleFileInputChange(e)}
      />

      {hasMeta && (
        <div className="verify-meta">
          {card.environment && <span className="mono">环境：{card.environment}</span>}
          {card.targetVersion && <span className="mono">目标版本：{card.targetVersion}</span>}
          {card.method && <span>方法：{card.method}</span>}
        </div>
      )}

      <div className="table-wrap">
        <table className="data-table">
          <thead>
            <tr>
              <th>核验项</th>
              <th>预期基线</th>
              <th>实测结果</th>
              <th>状态</th>
              <th>依据</th>
            </tr>
          </thead>
          <tbody>
            {card.entries.map((entry) => {
              const resolved = resolveEntry(entry);
              const isEditing = editingId === entry.id;
              const matchedAtt = matchBoardAttachment(resolved.evidenceRef, attachments);
              const matchedIsImage = matchedAtt ? isImageAttachment(matchedAtt) : false;

              return (
                <Fragment key={entry.id}>
                  <tr id={entry.id}>
                    <td>{entry.subject}</td>
                    <td className="td-muted">{entry.expected}</td>
                    <td className={resolved.observed ? '' : 'td-muted'}>
                      {resolved.observed || '待录入'}
                    </td>
                    <td>
                      <span
                        className={`status-inline${resolved.status === 'passed' || resolved.status === 'failed' ? ' strong' : ''}`}
                      >
                        <span className={getDotClass(resolved.status)} aria-hidden="true" />
                        <span>{formatVerificationStatus(resolved.status)}</span>
                      </span>
                    </td>
                    <td>
                      <span className="verify-evidence-wrap">
                        <span className="td-mono" title={resolved.evidenceRef || undefined}>
                          {resolved.evidenceRef || '—'}
                        </span>
                        {matchedAtt && matchedIsImage && (
                          <button
                            type="button"
                            className="inline-action-link"
                            onClick={() =>
                              onPreviewImage({
                                url: matchedAtt.url,
                                filename: matchedAtt.filename,
                                sizeBytes: matchedAtt.sizeBytes,
                              })
                            }
                          >
                            预览
                          </button>
                        )}
                        {matchedAtt && (
                          <button
                            type="button"
                            className="inline-action-link"
                            onClick={() => onDownloadAttachment(matchedAtt)}
                          >
                            下载
                          </button>
                        )}
                        {canInteract && (
                          <button
                            type="button"
                            className="inline-action-link"
                            data-verify-edit={entry.id}
                            onClick={() => (isEditing ? setEditingId(null) : openEdit(entry))}
                          >
                            {isEditing ? '收起' : '录入'}
                          </button>
                        )}
                      </span>
                    </td>
                  </tr>

                  {isEditing && canInteract && (
                    <tr className="verify-edit-row">
                      <td colSpan={5}>
                        <div className="verify-edit-grid">
                          <select
                            className="field-select"
                            aria-label="核验状态"
                            value={draftStatus}
                            onChange={(e) => setDraftStatus(e.target.value as VerificationStatus)}
                          >
                            <option value="passed">已通过 (passed)</option>
                            <option value="failed">未通过 (failed)</option>
                            <option value="blocked">阻塞 (blocked)</option>
                            <option value="untested">未测 (untested)</option>
                          </select>
                          <input
                            type="text"
                            className="field-input"
                            placeholder="填写实测结果 (observed)"
                            aria-label="实测结果"
                            value={draftObserved}
                            onChange={(e) => setDraftObserved(e.target.value)}
                          />
                          <div className="verify-evidence-input-group">
                            <input
                              type="text"
                              className="field-input"
                              style={{ flex: 1 }}
                              placeholder="核验依据编号或粘贴截图 (evidenceRef)"
                              aria-label="核验依据"
                              value={draftEvidence}
                              onChange={(e) => setDraftEvidence(e.target.value)}
                              onPaste={(e) => handleEvidencePaste(entry.id, e)}
                            />
                            <button
                              type="button"
                              className="btn-ghost verify-upload-btn"
                              disabled={uploading}
                              onClick={() => fileInputRef.current?.click()}
                            >
                              {uploading ? '上传中…' : '上传截图/日志'}
                            </button>
                          </div>
                          <div style={{ display: 'flex', gap: 6, justifyContent: 'flex-end' }}>
                            <button
                              type="button"
                              className="btn-ghost"
                              onClick={() => setEditingId(null)}
                            >
                              取消
                            </button>
                            <button
                              type="button"
                              className="btn-neutral"
                              disabled={saving || uploading}
                              onClick={() => void handleSave(entry.id)}
                            >
                              {saving ? '保存中…' : '保存'}
                            </button>
                          </div>
                        </div>
                      </td>
                    </tr>
                  )}
                </Fragment>
              );
            })}
          </tbody>
        </table>
      </div>
    </CardShell>
  );
}
