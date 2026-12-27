import { useMemo, useRef, useState } from 'react';
import type { BoardAttachment } from '../../types/board.ts';
import type { DeliverableArtifact, DeliverableCardData } from '../../../../src/shared/board.ts';
import { ACCEPTED_ATTACHMENT_INPUT, isImageAttachment, isSiteAttachmentUri } from '../../domain/attachments.ts';
import { formatFileSize } from '../../utils/format';
import { CardUnderstanding } from '../CardUnderstanding';
import type { LightboxImageItem } from '../ImageLightbox';
import { MarkdownContent } from '../MarkdownContent';

interface DeliverableCardProps {
  card: DeliverableCardData;
  cardIndex?: number;
  attachments: BoardAttachment[];
  commentCount: number;
  isDrawerActive: boolean;
  canUpload: boolean;
  agreementLabels?: Record<string, string>;
  onJumpTo?: (targetId: string) => void;
  onToggleDrawer: (cardId: string) => void;
  onUploadAttachment: (file: File, targetId: string) => Promise<BoardAttachment>;
  onPreviewImage: (item: LightboxImageItem) => void;
  onDownloadAttachment: (item: Pick<BoardAttachment, 'url' | 'filename'>) => void;
}

type MaterialDotKind = 'img' | 'script' | 'data' | 'decl';

interface MaterialRow {
  key: string;
  anchorId?: string;
  name: string;
  desc?: string;
  dotKind: MaterialDotKind;
  downloadItem?: { url: string; filename: string; sizeBytes?: number };
  isImage: boolean;
  externalHref?: string;
}

function classifyMaterialKind(filename: string, contentType?: string, declaredKind?: string, hasFile = true): MaterialDotKind {
  if (!hasFile) return 'decl';
  if (isImageAttachment({ contentType, filename }) || declaredKind === 'image' || declaredKind === 'screenshot') return 'img';
  if (/\.(sh|bash|zsh|py|ts|tsx|js|mjs|cjs|sql|yml|yaml|toml|json|tf|dockerfile)$/i.test(filename) || declaredKind === 'script' || declaredKind === 'code') return 'script';
  return 'data';
}

function buildUnifiedMaterials(card: DeliverableCardData, attachments: BoardAttachment[]): MaterialRow[] {
  const artifacts: DeliverableArtifact[] = card.artifacts ?? [];
  const byUrl = new Map(attachments.map((a) => [a.url, a]));
  const shownAttachmentIds = new Set<string>();
  const rows: MaterialRow[] = [];

  for (const art of artifacts) {
    const rawUri = art.uri?.trim() || '';
    const siteMatch = rawUri && isSiteAttachmentUri(rawUri) ? byUrl.get(rawUri) : undefined;
    const isSameBoardFile = Boolean(siteMatch);
    const filename = siteMatch?.filename || art.name;
    const isImg = Boolean(siteMatch && isImageAttachment({ contentType: siteMatch.contentType, filename }));
    const externalHref = !siteMatch && /^https?:\/\//i.test(rawUri) ? rawUri : undefined;
    const duplicateAction = Boolean(siteMatch && shownAttachmentIds.has(siteMatch.id));
    if (siteMatch) shownAttachmentIds.add(siteMatch.id);

    const descParts = [
      art.description,
      siteMatch ? formatFileSize(siteMatch.sizeBytes) : null,
    ].filter(Boolean);

    rows.push({
      key: `art:${art.id}`,
      anchorId: art.id,
      name: art.name,
      desc: descParts.join(' · ') || undefined,
      dotKind: classifyMaterialKind(filename, siteMatch?.contentType, art.kind, isSameBoardFile || Boolean(externalHref)),
      downloadItem: siteMatch && !duplicateAction ? { url: siteMatch.url, filename, sizeBytes: siteMatch.sizeBytes } : undefined,
      isImage: Boolean(isImg && !duplicateAction),
      externalHref,
    });
  }

  const targetIds = new Set([card.id, ...artifacts.map((a) => a.id)]);
  for (const att of attachments) {
    if (!targetIds.has(att.targetId) || shownAttachmentIds.has(att.id)) continue;
    shownAttachmentIds.add(att.id);
    const isImg = isImageAttachment(att);
    rows.push({
      key: `att:${att.id}`,
      name: att.filename,
      desc: formatFileSize(att.sizeBytes),
      dotKind: classifyMaterialKind(att.filename, att.contentType, undefined, true),
      downloadItem: { url: att.url, filename: att.filename, sizeBytes: att.sizeBytes },
      isImage: isImg,
    });
  }

  return rows;
}

export function DeliverableCard({
  card, cardIndex, attachments, isDrawerActive, canUpload,
  onUploadAttachment, onPreviewImage, onDownloadAttachment,
}: DeliverableCardProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [uploading, setUploading] = useState(false);

  const materials = useMemo(() => buildUnifiedMaterials(card, attachments), [card, attachments]);
  // Respect explicit historical span; default to full without guessing width from markdown content
  const span = card.span ?? 'full';
  const hasProse = Boolean(card.diffSummary?.trim() || card.markdown?.trim());

  async function handleFileSelect(e: React.ChangeEvent<HTMLInputElement>) {
    const files = Array.from(e.target.files ?? []);
    e.target.value = '';
    if (!files.length || uploading) return;
    setUploading(true);
    try {
      for (const file of files) await onUploadAttachment(file, card.id);
    } finally {
      setUploading(false);
    }
  }

  return (
    <section
      id={card.id}
      className={`deliv-widget-section span-${span}${isDrawerActive ? ' comment-active' : ''}`}
      data-card-id={card.id}
    >
      {canUpload && (
        <input
          ref={fileInputRef}
          type="file"
          multiple
          accept={ACCEPTED_ATTACHMENT_INPUT}
          style={{ display: 'none' }}
          onChange={(e) => void handleFileSelect(e)}
        />
      )}

      <div className="deliv-widget-eyebrow">
        {typeof cardIndex === 'number' && <span className="deliv-eyebrow-num num">{String(cardIndex).padStart(2, '0')}</span>}
        <span>Deliverable</span>
      </div>

      <article className="deliv-paper">
        <header className="deliv-head">
          <h2 className="deliv-title">{card.title}</h2>
        </header>

        {hasProse && (
          <div className="deliv-prose">
            {card.diffSummary?.trim() && <p className="deliv-legacy-diff">{card.diffSummary.trim()}</p>}
            {card.markdown?.trim() && <MarkdownContent source={card.markdown} variant="deliverable" />}
          </div>
        )}

        {materials.length > 0 && (
          <div className="deliv-materials">
            <div className="deliv-materials-head">
              <span className="deliv-materials-label">材料</span>
              {canUpload && (
                <button
                  type="button"
                  className="deliv-upload-link"
                  disabled={uploading}
                  onClick={() => fileInputRef.current?.click()}
                >
                  {uploading ? '上传中…' : '+ 添加附件'}
                </button>
              )}
            </div>

            <div className="deliv-material-list">
              {materials.map((item) => (
                <div key={item.key} id={item.anchorId} className="deliv-material-row">
                  <div className="deliv-material-main">
                    <span className={`deliv-mat-dot ${item.dotKind}`} aria-hidden="true" />
                    <span className="deliv-material-name" title={item.name}>{item.name}</span>
                    {item.desc && <span className="deliv-material-desc">{item.desc}</span>}
                  </div>
                  <div className="deliv-material-actions">
                    {item.downloadItem && item.isImage && (
                      <button
                        type="button"
                        className="deliv-mat-btn"
                        onClick={() => onPreviewImage(item.downloadItem!)}
                      >
                        预览
                      </button>
                    )}
                    {item.downloadItem && (
                      <button
                        type="button"
                        className="deliv-mat-btn"
                        onClick={() => onDownloadAttachment(item.downloadItem!)}
                      >
                        下载
                      </button>
                    )}
                    {!item.downloadItem && item.externalHref && (
                      <a
                        className="deliv-mat-btn"
                        href={item.externalHref}
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        查看
                      </a>
                    )}
                    {!item.downloadItem && !item.externalHref && (
                      <span className="deliv-mat-none">未附文件</span>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </article>

      <div className="deliv-footer-bar">
        {canUpload && materials.length === 0 ? (
          <button
            type="button"
            className="deliv-upload-link"
            disabled={uploading}
            onClick={() => fileInputRef.current?.click()}
          >
            {uploading ? '上传中…' : '+ 添加附件'}
          </button>
        ) : <span />}
        <CardUnderstanding cardId={card.id} />
      </div>
    </section>
  );
}
