import { useEffect, useMemo, useRef, useState } from 'react';
import type { BoardAttachment, CommentItem } from '../types/board.ts';
import type { BoardCard, Receipt } from '../../../src/shared/board.ts';
import { ACCEPTED_ATTACHMENT_INPUT } from '../domain/attachments.ts';
import { getCardTargetIds } from '../../../src/shared/cards.ts';
import { extractClipboardImages } from '../utils/clipboard';
import { formatActionStatus, formatFileSize, formatReceiptAction, formatShortTime } from '../utils/format';
import { AttachmentList } from './AuthImage';
import type { LightboxImageItem } from './ImageLightbox';

interface CardDrawerProps {
  card: BoardCard | null;
  comments: CommentItem[];
  receipts: Record<string, Receipt[]>;
  attachments: BoardAttachment[];
  canInteract: boolean;
  onClose: () => void;
  onAddComment: (targetId: string, body: string, parentId?: string, attachmentIds?: string[]) => Promise<void>;
  onResolveComment: (commentId: string, status: 'resolved' | 'open') => Promise<void>;
  onUploadAttachment: (file: File, targetId: string) => Promise<BoardAttachment>;
  onPreviewImage: (item: LightboxImageItem) => void;
  onDownloadAttachment: (item: Pick<BoardAttachment, 'url' | 'filename'>) => void;
}

function buildTargetLabels(card: BoardCard): Record<string, string> {
  const entries = card.type === 'action' ? card.items.map((x) => [x.id, x.title])
    : card.type === 'agreement' ? (card.clauses ?? []).map((x) => [x.id, x.title])
      : card.type === 'deliverable' ? (card.artifacts ?? []).map((x) => [x.id, x.name])
        : card.entries.map((x) => [x.id, x.subject]);
  return { [card.id]: card.title, ...Object.fromEntries(entries) };
}

export function CardDrawer({
  card, comments, receipts, attachments, canInteract, onClose,
  onAddComment, onResolveComment, onUploadAttachment, onPreviewImage, onDownloadAttachment,
}: CardDrawerProps) {
  const [tab, setTab] = useState<'comments' | 'receipts'>('comments');
  const [input, setInput] = useState('');
  const [replyTo, setReplyTo] = useState<CommentItem | null>(null);
  const [pendingAttachments, setPendingAttachments] = useState<BoardAttachment[]>([]);
  const [uploading, setUploading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => { setReplyTo(null); setInput(''); setPendingAttachments([]); }, [card?.id]);

  const attById = useMemo(() => new Map(attachments.map((a) => [a.id, a])), [attachments]);
  const isOpen = Boolean(card);
  const targetIds = card ? new Set(getCardTargetIds(card)) : new Set<string>();
  const labelMap = card ? buildTargetLabels(card) : {};

  const cardComments = card ? comments.filter((c) => targetIds.has(c.targetId)) : [];
  const rootComments = cardComments.filter((c) => !c.parentId);
  const repliesByParent = new Map<string, CommentItem[]>();
  for (const c of cardComments) {
    if (c.parentId) repliesByParent.set(c.parentId, [...(repliesByParent.get(c.parentId) ?? []), c]);
  }
  const cardReceipts = card
    ? [...targetIds].flatMap((tid) => (receipts[tid] ?? []).map((receipt) => ({ targetId: tid, receipt })))
        .sort((a, b) => b.receipt.createdAt.localeCompare(a.receipt.createdAt))
    : [];

  async function uploadFiles(files: File[]) {
    if (!card || !canInteract || !files.length || uploading) return;
    setUploading(true);
    try {
      const targetId = replyTo?.targetId ?? card.id;
      const uploaded: BoardAttachment[] = [];
      for (const file of files) uploaded.push(await onUploadAttachment(file, targetId));
      setPendingAttachments((prev) => {
        const seen = new Set(prev.map((a) => a.id));
        return [...prev, ...uploaded.filter((a) => !seen.has(a.id))];
      });
    } finally { setUploading(false); }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!card || !canInteract || submitting || uploading) return;
    const trimmed = input.trim();
    if (!trimmed && !pendingAttachments.length) return;
    setSubmitting(true);
    try {
      const ids = pendingAttachments.length ? pendingAttachments.map((a) => a.id) : undefined;
      await onAddComment(replyTo?.targetId ?? card.id, trimmed || `上传了 ${pendingAttachments.length} 个附件`, replyTo?.id, ids);
      setInput(''); setReplyTo(null); setPendingAttachments([]);
    } finally { setSubmitting(false); }
  }

  const resolveAttachments = (ids?: string[]) =>
    (ids ?? []).map((id) => attById.get(id)).filter((a): a is BoardAttachment => Boolean(a));

  return (
    <>
      <div className={`drawer-backdrop${isOpen ? ' open' : ''}`} onClick={onClose} />
      <aside className={`comment-drawer${isOpen ? ' open' : ''}`} aria-label="卡片批注与回执抽屉" aria-hidden={!isOpen}>
        <div className="drawer-head">
          <div className="drawer-head-info">
            <div className="drawer-title">{card?.title ?? ''}</div>
            <div className="drawer-sub num">{tab === 'comments' ? `${cardComments.length} 条批注` : `${cardReceipts.length} 条回执`}</div>
          </div>
          <button type="button" className="drawer-close" aria-label="关闭抽屉" onClick={onClose}>×</button>
        </div>

        <div className="drawer-tabs" role="tablist">
          {([['comments', '批注', cardComments.length], ['receipts', '回执', cardReceipts.length]] as const).map(([key, label, count]) => (
            <button key={key} type="button" role="tab" aria-selected={tab === key}
              className={`drawer-tab num${tab === key ? ' active' : ''}`} onClick={() => setTab(key)}>
              {label} {count}
            </button>
          ))}
        </div>

        <div className="drawer-list">
          {tab === 'comments' ? (
            !rootComments.length ? <div className="drawer-empty">当前卡片暂无批注。</div> : rootComments.map((root) => {
              const replies = repliesByParent.get(root.id) ?? [];
              const resolved = root.status === 'resolved';
              return (
                <div key={root.id} className={`drawer-msg${resolved ? ' resolved' : ''}`}>
                  {card && root.targetId !== card.id && <div className="drawer-target-tag">锚点：{labelMap[root.targetId] ?? root.targetId}</div>}
                  <div className="drawer-msg-head">
                    <span className="drawer-author-group">
                      <span className="drawer-author">{root.actorLabel}</span>
                      <span className="drawer-time num">{formatShortTime(root.createdAt)}</span>
                    </span>
                    <span className="drawer-time num">{resolved ? '已解决' : `v${root.revision}`}</span>
                  </div>
                  <p className="drawer-body">{root.body}</p>
                  <AttachmentList variant="drawer" items={resolveAttachments(root.attachmentIds)} onPreview={onPreviewImage} onDownload={onDownloadAttachment} />
                  {canInteract && (
                    <div className="drawer-actions">
                      <button type="button" className="drawer-action-btn" onClick={() => setReplyTo(root)}>回复</button>
                      <button type="button" className="drawer-action-btn" onClick={() => void onResolveComment(root.id, resolved ? 'open' : 'resolved')}>
                        {resolved ? '重新打开' : '标记已解决'}
                      </button>
                    </div>
                  )}
                  {replies.length > 0 && (
                    <div className="drawer-replies">
                      {replies.map((rep) => (
                        <div key={rep.id}>
                          <div className="drawer-msg-head">
                            <span className="drawer-author-group">
                              <span className="drawer-author">{rep.actorLabel}</span>
                              <span className="drawer-time num">{formatShortTime(rep.createdAt)}</span>
                            </span>
                          </div>
                          <p className="drawer-body">{rep.body}</p>
                          <AttachmentList variant="drawer" items={resolveAttachments(rep.attachmentIds)} onPreview={onPreviewImage} onDownload={onDownloadAttachment} />
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              );
            })
          ) : !cardReceipts.length ? (
            <div className="drawer-empty">当前卡片暂无具名回执记录。</div>
          ) : (
            cardReceipts.map(({ targetId, receipt }) => (
              <div key={receipt.id} className="drawer-msg">
                {card && targetId !== card.id && <div className="drawer-target-tag">目标：{labelMap[targetId] ?? targetId}</div>}
                <div className="drawer-msg-head">
                  <span className="drawer-author-group">
                    <span className="drawer-author">{receipt.actorLabel}</span>
                    <span className="drawer-time num">
                      {formatReceiptAction(receipt.action)}{receipt.actionStatus ? ` · ${formatActionStatus(receipt.actionStatus)}` : ''}
                    </span>
                  </span>
                  <span className="drawer-time num">v{receipt.revision}{receipt.stale ? ' · Stale' : ''}</span>
                </div>
                {receipt.note && <p className="drawer-body">{receipt.note}</p>}
                <div className="drawer-time num" style={{ marginTop: 4 }}>{formatShortTime(receipt.createdAt)}</div>
              </div>
            ))
          )}
        </div>

        {tab === 'comments' && canInteract && (
          <div className="drawer-foot">
            <input ref={fileInputRef} type="file" multiple accept={ACCEPTED_ATTACHMENT_INPUT} style={{ display: 'none' }}
              onChange={(e) => { const f = Array.from(e.target.files ?? []); e.target.value = ''; void uploadFiles(f); }} />
            {replyTo && (
              <div className="drawer-replying">
                <span>回复 {replyTo.actorLabel}</span>
                <button type="button" className="drawer-action-btn" onClick={() => setReplyTo(null)}>取消</button>
              </div>
            )}
            {pendingAttachments.length > 0 && (
              <div className="att-pending-list" aria-label="待发送附件">
                {pendingAttachments.map((att) => (
                  <div key={att.id} className="att-pending-item">
                    <span className="att-file-name mono" title={att.filename}>{att.filename}</span>
                    <span className="att-file-actions">
                      <span className="att-file-size mono num">{formatFileSize(att.sizeBytes)}</span>
                      <button type="button" className="att-remove-btn" aria-label={`移除附件 ${att.filename}`}
                        onClick={() => setPendingAttachments((p) => p.filter((x) => x.id !== att.id))}>×</button>
                    </span>
                  </div>
                ))}
              </div>
            )}
            <form className="drawer-form" onSubmit={(e) => void handleSubmit(e)}>
              <input type="text" className="drawer-input" aria-label="输入批注内容" value={input} disabled={submitting}
                placeholder={replyTo ? `回复 ${replyTo.actorLabel}（可粘贴截图）…` : '添加批注或粘贴截图…'}
                onChange={(e) => setInput(e.target.value)}
                onPaste={(e) => { const imgs = extractClipboardImages(e.clipboardData); if (imgs.length) { e.preventDefault(); void uploadFiles(imgs); } }} />
              <button type="button" className="btn-ghost drawer-attach-btn" disabled={uploading || submitting}
                onClick={() => fileInputRef.current?.click()}>{uploading ? '上传中' : '附件'}</button>
              <button type="submit" className="btn-ghost" disabled={submitting || uploading || (!input.trim() && !pendingAttachments.length)}>发送</button>
            </form>
          </div>
        )}
      </aside>
    </>
  );
}
