import { useEffect, useMemo, useRef, useState } from 'react';
import type { BoardAttachment, BoardCard, CommentItem, Receipt } from '../types/board';
import {
  ACCEPTED_ATTACHMENT_INPUT,
  getCardTargetIds,
  isImageAttachment,
} from '../types/board';
import { extractClipboardImages } from '../utils/clipboard';
import {
  formatActionStatus,
  formatFileSize,
  formatReceiptAction,
  formatShortTime,
} from '../utils/format';
import { AuthImage } from './AuthImage';
import type { LightboxImageItem } from './ImageLightbox';

interface CardDrawerProps {
  card: BoardCard | null;
  comments: CommentItem[];
  receipts: Record<string, Receipt[]>;
  attachments: BoardAttachment[];
  canInteract: boolean;
  onClose: () => void;
  onAddComment: (
    targetId: string,
    body: string,
    parentId?: string,
    attachmentIds?: string[],
  ) => Promise<void>;
  onResolveComment: (commentId: string, status: 'resolved' | 'open') => Promise<void>;
  onUploadAttachment: (file: File, targetId: string) => Promise<BoardAttachment>;
  onPreviewImage: (item: LightboxImageItem) => void;
  onDownloadAttachment: (item: Pick<BoardAttachment, 'url' | 'filename'>) => void;
}

function buildTargetLabelMap(card: BoardCard): Record<string, string> {
  const map: Record<string, string> = { [card.id]: card.title };
  if (card.type === 'action') {
    for (const item of card.items) map[item.id] = item.title;
  } else if (card.type === 'agreement') {
    for (const clause of card.clauses ?? []) map[clause.id] = clause.title;
  } else if (card.type === 'deliverable') {
    for (const art of card.artifacts ?? []) map[art.id] = art.name;
  } else if (card.type === 'verification') {
    for (const entry of card.entries) map[entry.id] = entry.subject;
  }
  return map;
}

export function CardDrawer({
  card,
  comments,
  receipts,
  attachments,
  canInteract,
  onClose,
  onAddComment,
  onResolveComment,
  onUploadAttachment,
  onPreviewImage,
  onDownloadAttachment,
}: CardDrawerProps) {
  const [tab, setTab] = useState<'comments' | 'receipts'>('comments');
  const [input, setInput] = useState('');
  const [replyTo, setReplyTo] = useState<CommentItem | null>(null);
  const [pendingAttachments, setPendingAttachments] = useState<BoardAttachment[]>([]);
  const [uploading, setUploading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    setReplyTo(null);
    setInput('');
    setPendingAttachments([]);
  }, [card?.id]);

  const attachmentById = useMemo(() => {
    const map = new Map<string, BoardAttachment>();
    for (const att of attachments) {
      map.set(att.id, att);
    }
    return map;
  }, [attachments]);

  const isOpen = Boolean(card);
  const targetIds = card ? new Set(getCardTargetIds(card)) : new Set<string>();
  const labelMap = card ? buildTargetLabelMap(card) : {};

  const cardComments = card ? comments.filter((c) => targetIds.has(c.targetId)) : [];
  const rootComments = cardComments.filter((c) => !c.parentId);
  const repliesByParent = new Map<string, CommentItem[]>();
  for (const c of cardComments) {
    if (c.parentId) {
      const list = repliesByParent.get(c.parentId) ?? [];
      list.push(c);
      repliesByParent.set(c.parentId, list);
    }
  }

  const cardReceipts: Array<{ targetId: string; receipt: Receipt }> = [];
  if (card) {
    for (const tid of targetIds) {
      for (const r of receipts[tid] ?? []) {
        cardReceipts.push({ targetId: tid, receipt: r });
      }
    }
    cardReceipts.sort((a, b) => b.receipt.createdAt.localeCompare(a.receipt.createdAt));
  }

  async function uploadFiles(files: File[]) {
    if (!card || !canInteract || files.length === 0 || uploading) return;
    setUploading(true);
    try {
      const targetId = replyTo ? replyTo.targetId : card.id;
      const uploadedList: BoardAttachment[] = [];
      for (const file of files) {
        const uploaded = await onUploadAttachment(file, targetId);
        uploadedList.push(uploaded);
      }
      if (uploadedList.length > 0) {
        setPendingAttachments((prev) => {
          const seen = new Set(prev.map((a) => a.id));
          const merged = [...prev];
          for (const item of uploadedList) {
            if (!seen.has(item.id)) {
              seen.add(item.id);
              merged.push(item);
            }
          }
          return merged;
        });
      }
    } finally {
      setUploading(false);
    }
  }

  function handleFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const files = Array.from(e.target.files ?? []);
    e.target.value = '';
    void uploadFiles(files);
  }

  function handlePaste(e: React.ClipboardEvent<HTMLInputElement>) {
    const images = extractClipboardImages(e.clipboardData);
    if (images.length === 0) return;
    e.preventDefault();
    void uploadFiles(images);
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!card || !canInteract || submitting || uploading) return;
    const trimmed = input.trim();
    if (!trimmed && pendingAttachments.length === 0) return;
    setSubmitting(true);
    try {
      const targetId = replyTo ? replyTo.targetId : card.id;
      const attachmentIds =
        pendingAttachments.length > 0 ? pendingAttachments.map((a) => a.id) : undefined;
      const bodyText = trimmed || `上传了 ${pendingAttachments.length} 个附件`;
      await onAddComment(targetId, bodyText, replyTo?.id, attachmentIds);
      setInput('');
      setReplyTo(null);
      setPendingAttachments([]);
    } finally {
      setSubmitting(false);
    }
  }

  function renderCommentAttachments(ids?: string[]) {
    if (!ids || ids.length === 0) return null;
    const items = ids
      .map((id) => attachmentById.get(id))
      .filter((att): att is BoardAttachment => Boolean(att));
    if (items.length === 0) return null;

    return (
      <div className="drawer-att-list">
        {items.map((att) =>
          isImageAttachment(att) ? (
            <div key={att.id} className="drawer-att-image">
              <button
                type="button"
                className="att-thumb-btn"
                aria-label={`预览截图 ${att.filename}`}
                onClick={() =>
                  onPreviewImage({
                    url: att.url,
                    filename: att.filename,
                    sizeBytes: att.sizeBytes,
                  })
                }
              >
                <AuthImage
                  src={att.url}
                  alt={att.filename}
                  className="att-thumb-img drawer-thumb-img"
                />
              </button>
              <div className="att-file-row">
                <span className="att-file-name mono" title={att.filename}>
                  {att.filename}
                </span>
                <span className="att-file-actions">
                  <span className="att-file-size mono num">{formatFileSize(att.sizeBytes)}</span>
                  <button
                    type="button"
                    className="drawer-action-btn"
                    onClick={() => onDownloadAttachment(att)}
                  >
                    下载
                  </button>
                </span>
              </div>
            </div>
          ) : (
            <div key={att.id} className="att-file-row">
              <span className="att-file-name mono" title={att.filename}>
                {att.filename}
              </span>
              <span className="att-file-actions">
                <span className="att-file-size mono num">{formatFileSize(att.sizeBytes)}</span>
                <button
                  type="button"
                  className="drawer-action-btn"
                  onClick={() => onDownloadAttachment(att)}
                >
                  下载
                </button>
              </span>
            </div>
          ),
        )}
      </div>
    );
  }

  return (
    <>
      <div className={`drawer-backdrop${isOpen ? ' open' : ''}`} onClick={onClose} />
      <aside
        className={`comment-drawer${isOpen ? ' open' : ''}`}
        aria-label="卡片批注与回执抽屉"
        aria-hidden={!isOpen}
      >
        <div className="drawer-head">
          <div className="drawer-head-info">
            <div className="drawer-title">{card?.title ?? ''}</div>
            <div className="drawer-sub num">
              {tab === 'comments' ? `${cardComments.length} 条批注` : `${cardReceipts.length} 条回执`}
            </div>
          </div>
          <button
            type="button"
            className="drawer-close"
            aria-label="关闭抽屉"
            onClick={onClose}
          >
            <svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">
              <path
                d="M4 4l8 8M12 4l-8 8"
                stroke="currentColor"
                strokeWidth="1.6"
                strokeLinecap="round"
              />
            </svg>
          </button>
        </div>

        <div className="drawer-tabs" role="tablist">
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'comments'}
            className={`drawer-tab num${tab === 'comments' ? ' active' : ''}`}
            onClick={() => setTab('comments')}
          >
            批注 {cardComments.length}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'receipts'}
            className={`drawer-tab num${tab === 'receipts' ? ' active' : ''}`}
            onClick={() => setTab('receipts')}
          >
            回执 {cardReceipts.length}
          </button>
        </div>

        <div className="drawer-list">
          {tab === 'comments' ? (
            rootComments.length === 0 ? (
              <div className="drawer-empty">当前卡片暂无批注。</div>
            ) : (
              rootComments.map((root) => {
                const replies = repliesByParent.get(root.id) ?? [];
                const isResolved = root.status === 'resolved';
                return (
                  <div key={root.id} className={`drawer-msg${isResolved ? ' resolved' : ''}`}>
                    {card && root.targetId !== card.id && (
                      <div className="drawer-target-tag">
                        锚点：{labelMap[root.targetId] ?? root.targetId}
                      </div>
                    )}
                    <div className="drawer-msg-head">
                      <span className="drawer-author-group">
                        <span className="drawer-author">{root.actorLabel}</span>
                        <span className="drawer-time num">{formatShortTime(root.createdAt)}</span>
                      </span>
                      <span className="drawer-time num">
                        {isResolved ? '已解决' : `v${root.revision}`}
                      </span>
                    </div>
                    <p className="drawer-body">{root.body}</p>
                    {renderCommentAttachments(root.attachmentIds)}

                    {canInteract && (
                      <div className="drawer-actions">
                        <button
                          type="button"
                          className="drawer-action-btn"
                          onClick={() => setReplyTo(root)}
                        >
                          回复
                        </button>
                        <button
                          type="button"
                          className="drawer-action-btn"
                          onClick={() =>
                            void onResolveComment(root.id, isResolved ? 'open' : 'resolved')
                          }
                        >
                          {isResolved ? '重新打开' : '标记已解决'}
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
                                <span className="drawer-time num">
                                  {formatShortTime(rep.createdAt)}
                                </span>
                              </span>
                            </div>
                            <p className="drawer-body">{rep.body}</p>
                            {renderCommentAttachments(rep.attachmentIds)}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })
            )
          ) : cardReceipts.length === 0 ? (
            <div className="drawer-empty">当前卡片暂无具名回执记录。</div>
          ) : (
            cardReceipts.map(({ targetId, receipt }) => (
              <div key={receipt.id} className="drawer-msg">
                {card && targetId !== card.id && (
                  <div className="drawer-target-tag">
                    目标：{labelMap[targetId] ?? targetId}
                  </div>
                )}
                <div className="drawer-msg-head">
                  <span className="drawer-author-group">
                    <span className="drawer-author">{receipt.actorLabel}</span>
                    <span className="drawer-time num">
                      {formatReceiptAction(receipt.action)}
                      {receipt.actionStatus ? ` · ${formatActionStatus(receipt.actionStatus)}` : ''}
                    </span>
                  </span>
                  <span className="drawer-time num">
                    v{receipt.revision}
                    {receipt.stale ? ' · Stale' : ''}
                  </span>
                </div>
                {receipt.note && <p className="drawer-body">{receipt.note}</p>}
                <div className="drawer-time num" style={{ marginTop: 4 }}>
                  {formatShortTime(receipt.createdAt)}
                </div>
              </div>
            ))
          )}
        </div>

        {tab === 'comments' && canInteract && (
          <div className="drawer-foot">
            <input
              ref={fileInputRef}
              type="file"
              multiple
              accept={ACCEPTED_ATTACHMENT_INPUT}
              style={{ display: 'none' }}
              onChange={handleFileChange}
            />

            {replyTo && (
              <div className="drawer-replying">
                <span>回复 {replyTo.actorLabel}</span>
                <button
                  type="button"
                  className="drawer-action-btn"
                  onClick={() => setReplyTo(null)}
                >
                  取消
                </button>
              </div>
            )}

            {pendingAttachments.length > 0 && (
              <div className="att-pending-list" aria-label="待发送附件">
                {pendingAttachments.map((att) => (
                  <div key={att.id} className="att-pending-item">
                    <span className="att-file-name mono" title={att.filename}>
                      {att.filename}
                    </span>
                    <span className="att-file-actions">
                      <span className="att-file-size mono num">
                        {formatFileSize(att.sizeBytes)}
                      </span>
                      <button
                        type="button"
                        className="att-remove-btn"
                        aria-label={`移除附件 ${att.filename}`}
                        onClick={() =>
                          setPendingAttachments((prev) => prev.filter((item) => item.id !== att.id))
                        }
                      >
                        ×
                      </button>
                    </span>
                  </div>
                ))}
              </div>
            )}

            <form className="drawer-form" onSubmit={(e) => void handleSubmit(e)}>
              <input
                type="text"
                className="drawer-input"
                placeholder={replyTo ? `回复 ${replyTo.actorLabel}（可粘贴截图）…` : '添加批注或粘贴截图…'}
                aria-label="输入批注内容"
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onPaste={handlePaste}
                disabled={submitting}
              />
              <button
                type="button"
                className="btn-ghost drawer-attach-btn"
                disabled={uploading || submitting}
                onClick={() => fileInputRef.current?.click()}
              >
                {uploading ? '上传中' : '附件'}
              </button>
              <button
                type="submit"
                className="btn-ghost"
                disabled={submitting || uploading || (!input.trim() && pendingAttachments.length === 0)}
              >
                发送
              </button>
            </form>
          </div>
        )}
      </aside>
    </>
  );
}
