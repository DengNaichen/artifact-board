import { useRef, useState } from 'react';
import type { BoardAttachment, DeliverableCardData } from '../../types/board';
import { ACCEPTED_ATTACHMENT_INPUT, isImageAttachment, isSiteAttachmentUri, resolveCardSpan } from '../../types/board';
import { AttachmentList } from '../AuthImage';
import { CardShell } from '../CardShell';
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

export function DeliverableCard({
  card, cardIndex, attachments, commentCount, isDrawerActive, canUpload,
  agreementLabels, onJumpTo, onToggleDrawer, onUploadAttachment, onPreviewImage, onDownloadAttachment,
}: DeliverableCardProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [uploading, setUploading] = useState(false);

  const artifacts = card.artifacts ?? [];
  const covers = card.coversAgreements ?? [];
  const targetIds = new Set([card.id, ...artifacts.map((a) => a.id)]);
  const cardAttachments = attachments.filter((att) => targetIds.has(att.targetId));
  const mdText = card.markdown ?? '';
  const span = mdText.includes('```mermaid') || mdText.includes('\n|') || mdText.length >= 480 ? 'full' : resolveCardSpan(card);

  async function handleFileSelect(e: React.ChangeEvent<HTMLInputElement>) {
    const files = Array.from(e.target.files ?? []);
    e.target.value = '';
    if (!files.length || uploading) return;
    setUploading(true);
    try { for (const file of files) await onUploadAttachment(file, card.id); } finally { setUploading(false); }
  }

  const headerRightExtra = canUpload ? (
    <>
      <input ref={fileInputRef} type="file" multiple accept={ACCEPTED_ATTACHMENT_INPUT} style={{ display: 'none' }} onChange={(e) => void handleFileSelect(e)} />
      <button type="button" className="card-head-action" disabled={uploading} onClick={() => fileInputRef.current?.click()}>
        {uploading ? '上传中…' : '上传附件'}
      </button>
    </>
  ) : undefined;

  return (
    <CardShell cardId={card.id} cardIndex={cardIndex} cardType="deliverable" title={card.title}
      subtitle={[card.subtitle, card.versionLabel].filter(Boolean).join(' · ') || undefined}
      span={span} commentCount={commentCount} isDrawerActive={isDrawerActive}
      headerRightExtra={headerRightExtra} onToggleDrawer={onToggleDrawer}>
      {card.diffSummary && <p className="card-lead">{card.diffSummary}</p>}
      {covers.length > 0 && (
        <div className="jump-bar">
          <span className="jump-label">关联约定：</span>
          {covers.map((cid) => (
            <button key={cid} type="button" className="jump-link" onClick={() => onJumpTo?.(cid)}>
              {agreementLabels?.[cid] || cid} ↓
            </button>
          ))}
        </div>
      )}
      {card.markdown && <MarkdownContent source={card.markdown} />}
      {artifacts.length > 0 && (
        <div className="artifact-list">
          <div className="artifact-heading">产物清单 ({artifacts.length})</div>
          {artifacts.map((art) => {
            const siteUri = isSiteAttachmentUri(art.uri) ? art.uri!.trim() : null;
            const matched = siteUri ? attachments.find((a) => a.url === siteUri) : undefined;
            const filename = matched?.filename || art.name;
            const isImg = Boolean(siteUri && isImageAttachment({ contentType: matched?.contentType, filename }));
            return (
              <div key={art.id} className="artifact-row">
                <div className="artifact-top">
                  <span className="artifact-name" title={art.name}>{art.name}</span>
                  <span className="artifact-right">
                    {art.digest && <span className="artifact-digest num" title={art.digest}>{art.digest.length > 20 ? `${art.digest.slice(0, 19)}…` : art.digest}</span>}
                    {siteUri && isImg && (
                      <button type="button" className="inline-action-link" onClick={() => onPreviewImage({ url: siteUri, filename, sizeBytes: matched?.sizeBytes })}>预览</button>
                    )}
                    {siteUri && (
                      <button type="button" className="inline-action-link" onClick={() => onDownloadAttachment({ url: siteUri, filename })}>下载</button>
                    )}
                  </span>
                </div>
                {(art.description || art.kind) && <div className="artifact-desc">{[art.kind, art.description].filter(Boolean).join(' · ')}</div>}
              </div>
            );
          })}
        </div>
      )}
      {cardAttachments.length > 0 && (
        <div className="artifact-list">
          <div className="artifact-heading">卡片附件 ({cardAttachments.length})</div>
          <AttachmentList items={cardAttachments} onPreview={onPreviewImage} onDownload={onDownloadAttachment} />
        </div>
      )}
    </CardShell>
  );
}
