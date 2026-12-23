import { useEffect, useState } from 'react';
import { apiClient } from '../api/client';
import type { CreatedShare, ShareItem } from '../types/board';
import { formatRoleLabel, formatShortTime } from '../utils/format';

interface ShareModalProps {
  boardId: string;
  boardTitle: string;
  onClose: () => void;
  onToast: (msg: string) => void;
}

export function ShareModal({ boardId, boardTitle, onClose, onToast }: ShareModalProps) {
  const [shares, setShares] = useState<ShareItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [recipient, setRecipient] = useState('');
  const [role, setRole] = useState<'viewer' | 'reviewer' | 'editor'>('reviewer');
  const [creating, setCreating] = useState(false);
  const [created, setCreated] = useState<CreatedShare | null>(null);
  const [revokingId, setRevokingId] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    apiClient
      .listShares(boardId)
      .then((list) => {
        if (active) setShares(list.filter((s) => !s.revokedAt));
      })
      .catch((err: unknown) => {
        if (active) onToast(err instanceof Error ? err.message : '加载分发链接失败');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [boardId, onToast]);

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    const name = recipient.trim();
    if (!name || creating) return;
    setCreating(true);
    try {
      const res = await apiClient.createShare(boardId, { recipient: name, role });
      setCreated(res);
      setRecipient('');
      const refreshed = await apiClient.listShares(boardId);
      setShares(refreshed.filter((s) => !s.revokedAt));
      onToast(`已为 ${res.recipient} 生成分发凭证`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : '生成链接失败');
    } finally {
      setCreating(false);
    }
  }

  async function handleRevoke(shareId: string) {
    if (revokingId) return;
    setRevokingId(shareId);
    try {
      await apiClient.revokeShare(boardId, shareId);
      setShares((prev) => prev.filter((s) => s.id !== shareId));
      if (created?.id === shareId) setCreated(null);
      onToast('已撤销该分发链接');
    } catch (err) {
      onToast(err instanceof Error ? err.message : '撤销失败');
    } finally {
      setRevokingId(null);
    }
  }

  function copyText(value: string, label: string) {
    navigator.clipboard
      ?.writeText(value)
      .then(() => onToast(`已复制${label}`))
      .catch(() => onToast('复制失败，请手动选中复制'));
  }

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="share-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="modal modal-wide">
        <div className="modal-head">
          <h3 className="modal-title" id="share-modal-title">
            分发评审链接 · {boardTitle}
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

        <p className="modal-desc">
          为协作方签发限定本 Board 的访问链接与 MCP 凭证。Reviewer 仅可见已发布版本并可提交回执、核验与批注。
        </p>

        <form className="share-create-row" onSubmit={(e) => void handleCreate(e)}>
          <input
            type="text"
            className="field-input"
            placeholder="接收方名称（如 客户评审 / 技术负责人）"
            aria-label="接收方名称"
            value={recipient}
            onChange={(e) => setRecipient(e.target.value)}
          />
          <select
            className="field-select"
            aria-label="权限角色"
            value={role}
            onChange={(e) => setRole(e.target.value as 'viewer' | 'reviewer' | 'editor')}
          >
            <option value="reviewer">Reviewer</option>
            <option value="viewer">Viewer</option>
            <option value="editor">Editor</option>
          </select>
          <button type="submit" className="btn-neutral" disabled={creating || !recipient.trim()}>
            {creating ? '生成中…' : '生成链接'}
          </button>
        </form>

        {created && (
          <div className="share-result">
            <div className="modal-label">
              新签发凭证（{created.recipient} · {formatRoleLabel(created.role)}，Token 仅展示一次）
            </div>
            <div className="share-copy-row">
              <span className="share-copy-val" title={created.url}>
                Web: {created.url}
              </span>
              <button
                type="button"
                className="inline-action-link"
                onClick={() => copyText(created.url, '评审链接')}
              >
                复制链接
              </button>
            </div>
            <div className="share-copy-row">
              <span className="share-copy-val" title={created.mcpToken}>
                MCP Token: {created.mcpToken}
              </span>
              <button
                type="button"
                className="inline-action-link"
                onClick={() => copyText(created.mcpToken, 'MCP Token')}
              >
                复制 Token
              </button>
            </div>
          </div>
        )}

        <div className="modal-label" style={{ marginBottom: 6 }}>
          生效中的分发链接 ({shares.length})
        </div>

        <div className="share-list">
          {loading ? (
            <div className="drawer-empty" style={{ padding: '16px 0' }}>
              正在读取分发列表…
            </div>
          ) : shares.length === 0 ? (
            <div className="drawer-empty" style={{ padding: '16px 0' }}>
              尚未创建外部分发链接。
            </div>
          ) : (
            shares.map((s) => (
              <div key={s.id} className="share-row">
                <div className="share-row-info">
                  <span className="share-recipient">{s.recipient}</span>
                  <span className="share-meta num">
                    {formatRoleLabel(s.role)} · 创建于 {formatShortTime(s.createdAt)}
                  </span>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  {s.url && (
                    <button
                      type="button"
                      className="inline-action-link"
                      onClick={() => copyText(s.url!, '评审链接')}
                    >
                      复制
                    </button>
                  )}
                  <button
                    type="button"
                    className="inline-action-link"
                    disabled={revokingId === s.id}
                    onClick={() => void handleRevoke(s.id)}
                  >
                    {revokingId === s.id ? '撤销中…' : '撤销'}
                  </button>
                </div>
              </div>
            ))
          )}
        </div>

        <div className="modal-actions">
          <button type="button" className="btn-ghost" onClick={onClose}>
            完成
          </button>
        </div>
      </div>
    </div>
  );
}
