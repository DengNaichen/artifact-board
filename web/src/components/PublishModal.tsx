import { useState } from 'react';

interface PublishModalProps {
  nextRevision: number;
  cardCount: number;
  onClose: () => void;
  onConfirm: (changelog: string) => Promise<void>;
}

export function PublishModal({
  nextRevision,
  cardCount,
  onClose,
  onConfirm,
}: PublishModalProps) {
  const [changelog, setChangelog] = useState('');
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (submitting) return;
    setSubmitting(true);
    try {
      await onConfirm(changelog.trim());
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="publish-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="modal">
        <div className="modal-head">
          <h3 className="modal-title num" id="publish-modal-title">
            发布不可变快照 v{nextRevision}
          </h3>
          <button type="button" className="drawer-close" aria-label="关闭" onClick={onClose}>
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

        <p className="modal-desc num">
          发布后当前 {cardCount} 张卡片内容将固化为只读版本 v{nextRevision}，外部评审链接默认访问该快照。
        </p>

        <form onSubmit={(e) => void handleSubmit(e)}>
          <div className="modal-field">
            <label className="modal-label" htmlFor="publish-changelog">
              变更摘要 (Changelog)
            </label>
            <input
              id="publish-changelog"
              type="text"
              className="field-input"
              placeholder="例如：补全双侧核验记录与回滚演练摘要"
              value={changelog}
              onChange={(e) => setChangelog(e.target.value)}
              autoFocus
            />
          </div>

          <div className="modal-actions">
            <button type="button" className="btn-ghost" onClick={onClose}>
              取消
            </button>
            <button type="submit" className="btn-publish" disabled={submitting}>
              {submitting ? '发布中…' : `确认发布 v${nextRevision}`}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
