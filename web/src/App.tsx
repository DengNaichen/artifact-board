import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ApiError,
  apiClient,
  clearAttachmentBlobCache,
  isDemoMode,
  isReviewRoute,
  setWorkspaceToken,
} from './api/client';
import { BentoDock } from './components/BentoDock';
import { CardDrawer } from './components/CardDrawer';
import { ImageLightbox, type LightboxImageItem } from './components/ImageLightbox';
import { PublishModal } from './components/PublishModal';
import { ShareModal } from './components/ShareModal';
import { TopBar } from './components/TopBar';
import { ActionCard } from './components/cards/ActionCard';
import { AgreementCard, type CrossRefLink } from './components/cards/AgreementCard';
import { DeliverableCard } from './components/cards/DeliverableCard';
import { VerificationCard } from './components/cards/VerificationCard';
import type {
  ActionStatus,
  BoardAttachment,
  BoardCard,
  BoardDetail,
  BoardRef,
  BoardSummary,
  ReceiptAction,
  SessionInfo,
  VerificationStatus,
} from './types/board';
import { getCardTargetIds } from './types/board';

function countCardComments(card: BoardCard, board: BoardDetail): number {
  const ids = getCardTargetIds(card);
  let sum = 0;
  for (const id of ids) {
    sum += board.commentCounts[id] ?? 0;
  }
  return sum;
}

export function App() {
  const [session, setSession] = useState<SessionInfo | null>(null);
  const [boards, setBoards] = useState<BoardSummary[]>([]);
  const [board, setBoard] = useState<BoardDetail | null>(null);
  const [activeRef, setActiveRef] = useState<BoardRef>('draft');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [authRequired, setAuthRequired] = useState(false);
  const [googleEnabled, setGoogleEnabled] = useState(false);
  const [showTokenLogin, setShowTokenLogin] = useState(false);
  const [tokenInput, setTokenInput] = useState('');
  const [authNonce, setAuthNonce] = useState(0);

  const [drawerCardId, setDrawerCardId] = useState<string | null>(null);
  const [requestedClauseId, setRequestedClauseId] = useState<string | null>(null);
  const [lightboxItem, setLightboxItem] = useState<LightboxImageItem | null>(null);
  const [publishOpen, setPublishOpen] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  const [rollingBack, setRollingBack] = useState(false);

  const [toast, setToast] = useState<string | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const pingSigRef = useRef<string | null>(null);

  const demo = isDemoMode();
  const reviewRoute = isReviewRoute();

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = window.setTimeout(() => {
      setToast(null);
    }, 2200);
  }, []);

  const isReviewMode = reviewRoute || Boolean(session?.actor.boardId);

  const loadBoard = useCallback(async (boardId: string, ref: BoardRef, silent = false) => {
    if (!silent) setError(null);
    try {
      const detail = await apiClient.getBoard(boardId, ref);
      setBoard(detail);
      setActiveRef(ref);
      return detail;
    } catch (err) {
      if (!silent) {
        setError(err instanceof Error ? err.message : '加载看板失败');
      }
      throw err;
    }
  }, []);

  // Initial bootstrap: session -> board list / review target -> board detail
  useEffect(() => {
    let cancelled = false;

    async function init() {
      setLoading(true);
      setError(null);
      setAuthRequired(false);
      try {
        const sess = await apiClient.getSession();
        if (cancelled) return;
        setSession(sess);

        const defaultRefForRole: BoardRef =
          sess.actor.role === 'owner' || sess.actor.role === 'editor' ? 'draft' : 'published';

        if (sess.actor.boardId) {
          const detail = await apiClient.getBoard(sess.actor.boardId, defaultRefForRole);
          if (cancelled) return;
          setBoard(detail);
          setActiveRef(defaultRefForRole);
          return;
        }

        const list = await apiClient.listBoards();
        if (cancelled) return;
        setBoards(list);

        if (list.length === 0) {
          setBoard(null);
          return;
        }

        const params = new URLSearchParams(window.location.search);
        const requestedBoardId = params.get('board');
        const initialSummary =
          list.find((item) => item.id === requestedBoardId) ?? list[0];

        const initialRef: BoardRef =
          initialSummary.currentRevision > 0 && !(defaultRefForRole === 'draft' && initialSummary.hasUnpublishedChanges)
            ? 'published'
            : defaultRefForRole === 'draft' && initialSummary.hasDraft
              ? 'draft'
              : 'published';

        const detail = await apiClient.getBoard(initialSummary.id, initialRef);
        if (cancelled) return;
        setBoard(detail);
        setActiveRef(initialRef);
      } catch (err) {
        if (cancelled) return;
        if (err instanceof ApiError && err.status === 401) {
          if (isReviewRoute()) {
            setError('访问凭证无效或已过期，请确认分享链接中的 Token。');
          } else {
            const status = await apiClient.getAuthStatus();
            if (cancelled) return;
            setGoogleEnabled(status.googleEnabled);
            setAuthRequired(true);
          }
        } else if (err instanceof ApiError && err.status === 403) {
          setError('当前角色无权访问该看板内容。');
        } else {
          setError(err instanceof Error ? err.message : '无法连接 Artifact Board 服务');
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    void init();
    return () => {
      cancelled = true;
    };
  }, [authNonce]);

  // Keyboard Escape handler
  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        setDrawerCardId(null);
        setPublishOpen(false);
        setShareOpen(false);
      }
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  // 3-second silent polling on /api/boards/:id/ping
  useEffect(() => {
    if (!board || demo) return;
    const boardId = board.id;
    let active = true;

    async function poll() {
      try {
        const res = await apiClient.ping(boardId);
        if (!active) return;
        const sig = `${res.currentRevision}:${res.draftVersion}:${String(res.lastEventId ?? '')}`;
        if (pingSigRef.current === null) {
          pingSigRef.current = sig;
          return;
        }
        if (sig !== pingSigRef.current) {
          pingSigRef.current = sig;
          const refreshed = await apiClient.getBoard(boardId, activeRef);
          if (!active) return;
          setBoard(refreshed);
          if (!isReviewMode) {
            apiClient
              .listBoards()
              .then((list) => {
                if (active) setBoards(list);
              })
              .catch(() => {});
          }
        }
      } catch {
        // Silent background polling failure; retry next tick
      }
    }

    const timer = window.setInterval(() => {
      void poll();
    }, 3000);

    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [board?.id, activeRef, demo, isReviewMode]);

  // Reset ping signature when switching boards
  useEffect(() => {
    pingSigRef.current = null;
  }, [board?.id]);

  const activeDrawerCard = useMemo(
    () => (board && drawerCardId ? board.document.cards.find((c) => c.id === drawerCardId) ?? null : null),
    [board, drawerCardId],
  );

  const isHistoricalReadOnly =
    board !== null &&
    typeof activeRef === 'number' &&
    activeRef < board.currentRevision;

  const handleJumpTo = useCallback(
    (elementId: string, opts?: { openClauseId?: string; openSigner?: string }) => {
      if (opts?.openClauseId) {
        setRequestedClauseId(opts.openClauseId);
      }
      const el = document.getElementById(elementId);
      if (!el) return;
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      el.classList.add('jump-flash');
      window.setTimeout(() => {
        el.classList.remove('jump-flash');
      }, 950);
    },
    [],
  );

  const { agreementLabels, crossRefsByClauseId } = useMemo(() => {
    const labels: Record<string, string> = {};
    const refs: Record<string, CrossRefLink[]> = {};
    if (!board) return { agreementLabels: labels, crossRefsByClauseId: refs };

    let clauseSeq = 0;
    for (const card of board.document.cards) {
      if (card.type === 'agreement') {
        for (const cl of card.clauses ?? []) {
          clauseSeq += 1;
          labels[cl.id] = `约定 ${String(clauseSeq).padStart(2, '0')} · ${cl.title}`;
          refs[cl.id] = [];
        }
      }
    }

    for (const card of board.document.cards) {
      if (card.type === 'deliverable' && card.coversAgreements) {
        const shortTitle =
          card.title.length > 14 ? `${card.title.slice(0, 14)}…` : card.title;
        for (const cid of card.coversAgreements) {
          if (refs[cid]) {
            refs[cid].push({ id: card.id, label: shortTitle });
          }
        }
      }
      if (card.type === 'action') {
        card.items.forEach((it, idx) => {
          if (it.agreementRef && refs[it.agreementRef]) {
            const shortAct =
              it.title.length > 10 ? `行动 ${idx + 1}` : it.title;
            refs[it.agreementRef].push({ id: it.id, label: shortAct });
          }
        });
      }
    }

    return { agreementLabels: labels, crossRefsByClauseId: refs };
  }, [board]);

  const currentRevMeta = useMemo(() => {
    if (!board) return null;
    return board.revisions.find((r) => r.revision === board.revision) ?? null;
  }, [board]);

  async function handleSelectBoard(nextBoardId: string) {
    setDrawerCardId(null);
    setLightboxItem(null);
    clearAttachmentBlobCache();
    const summary = boards.find((b) => b.id === nextBoardId);
    const canSeeDraft = session?.actor.role === 'owner' || session?.actor.role === 'editor';
    const nextRef: BoardRef =
      summary && summary.currentRevision > 0 && !(canSeeDraft && summary.hasUnpublishedChanges)
        ? 'published'
        : canSeeDraft && (summary?.hasDraft ?? true)
          ? 'draft'
          : 'published';
    try {
      const detail = await loadBoard(nextBoardId, nextRef);
      showToast(`已切换至：${detail.document.title}`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : '切换看板失败');
    }
  }

  async function handleSelectRef(nextRef: BoardRef) {
    if (!board) return;
    try {
      await loadBoard(board.id, nextRef);
    } catch (err) {
      showToast(err instanceof Error ? err.message : '切换版本失败');
    }
  }

  async function handleToggleActionStatus(itemId: string, nextStatus: ActionStatus) {
    if (!board) return;
    try {
      const updated = await apiClient.recordReceipt(
        board.id,
        {
          revision: board.revision || board.currentRevision,
          targetId: itemId,
          action: 'submitted',
          actionStatus: nextStatus,
        },
        activeRef,
      );
      setBoard(updated);
    } catch (err) {
      showToast(err instanceof Error ? err.message : '更新行动项状态失败');
    }
  }

  async function handleSubmitAgreementReceipt(
    targetId: string,
    action: ReceiptAction,
    note: string,
  ) {
    if (!board) return;
    try {
      const updated = await apiClient.recordReceipt(
        board.id,
        {
          revision: board.revision || board.currentRevision,
          targetId,
          action,
          note: note || undefined,
        },
        activeRef,
      );
      setBoard(updated);
      showToast('已记录具名回执');
    } catch (err) {
      showToast(err instanceof Error ? err.message : '提交回执失败');
      throw err;
    }
  }

  async function handleSubmitVerification(
    entryId: string,
    payload: { status: VerificationStatus; observed: string; evidenceRef: string },
  ) {
    if (!board) return;
    try {
      const updated = await apiClient.recordVerification(
        board.id,
        {
          revision: board.revision || board.currentRevision,
          entryId,
          status: payload.status,
          observed: payload.observed,
          evidenceRef: payload.evidenceRef || undefined,
        },
        activeRef,
      );
      setBoard(updated);
      showToast('已更新核验记录');
    } catch (err) {
      showToast(err instanceof Error ? err.message : '提交核验记录失败');
      throw err;
    }
  }

  async function handleAddComment(
    targetId: string,
    body: string,
    parentId?: string,
    attachmentIds?: string[],
  ) {
    if (!board) return;
    try {
      await apiClient.addComment(board.id, {
        revision: board.revision || board.currentRevision,
        targetId,
        parentId,
        body,
        attachmentIds,
      });
      await loadBoard(board.id, activeRef, true);
      showToast(parentId ? '已回复批注' : '已添加批注');
    } catch (err) {
      showToast(err instanceof Error ? err.message : '发送批注失败');
    }
  }

  async function handleUploadAttachment(file: File, targetId: string): Promise<BoardAttachment> {
    if (!board) {
      throw new Error('当前未加载看板');
    }
    try {
      const uploaded = await apiClient.uploadAttachment(board.id, file, targetId);
      setBoard((prev) => {
        if (!prev || prev.id !== board.id) return prev;
        const existing = prev.attachments ?? [];
        if (existing.some((a) => a.id === uploaded.id)) return prev;
        return { ...prev, attachments: [uploaded, ...existing] };
      });
      showToast(`已上传：${uploaded.filename}`);
      return uploaded;
    } catch (err) {
      const msg = err instanceof Error ? err.message : '上传附件失败';
      showToast(msg);
      throw err;
    }
  }

  async function handleDownloadAttachment(item: Pick<BoardAttachment, 'url' | 'filename'>) {
    try {
      await apiClient.downloadAttachment(item);
    } catch (err) {
      showToast(err instanceof Error ? err.message : '下载附件失败');
    }
  }

  async function handleResolveComment(commentId: string, status: 'resolved' | 'open') {
    if (!board) return;
    try {
      await apiClient.resolveComment(board.id, { commentId, status });
      await loadBoard(board.id, activeRef, true);
      showToast(status === 'resolved' ? '已标记为已解决' : '已重新打开批注');
    } catch (err) {
      showToast(err instanceof Error ? err.message : '更新批注状态失败');
    }
  }

  async function handlePublish(changelog: string) {
    if (!board) return;
    try {
      const published = await apiClient.publish(board.id, {
        expectedDraftVersion: board.draftMeta?.draftVersion,
        expectedRevision: board.currentRevision,
        changelog: changelog || undefined,
      });
      setBoard(published);
      setActiveRef('published');
      setPublishOpen(false);
      if (!isReviewMode) {
        apiClient.listBoards().then(setBoards).catch(() => {});
      }
      showToast(`已发布不可变快照 v${published.currentRevision}`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : '发布失败');
    }
  }

  async function handleRollbackToDraft() {
    if (!board || rollingBack) return;
    setRollingBack(true);
    try {
      const rolled = await apiClient.rollback(board.id, {
        targetRevision: board.revision,
        mode: 'to_draft',
        changelog: `从 v${board.revision} 回滚到草稿`,
      });
      setBoard(rolled);
      setActiveRef('draft');
      showToast(`已将 v${board.revision} 内容回滚至草稿`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : '回滚失败');
    } finally {
      setRollingBack(false);
    }
  }

  async function handleLogout() {
    await apiClient.logout();
    clearAttachmentBlobCache();
    setSession(null);
    setBoard(null);
    setBoards([]);
    setAuthNonce((n) => n + 1);
  }

  function handleTokenSubmit(e: React.FormEvent) {
    e.preventDefault();
    const cleaned = tokenInput.trim();
    if (!cleaned) return;
    setWorkspaceToken(cleaned);
    setTokenInput('');
    setAuthNonce((n) => n + 1);
  }

  if (loading) {
    return (
      <div className="state-panel">
        <div className="card-title">Artifact Board</div>
        <div className="card-meta">正在加载看板数据…</div>
      </div>
    );
  }

  if (authRequired) {
    const params = new URLSearchParams(window.location.search);
    const authErr = params.get('auth_error');
    const deniedEmail = params.get('email');
    const authErrMap: Record<string, string> = {
      not_allowed: deniedEmail
        ? `账号 ${deniedEmail} 不在访问白名单内，请切换账号或联系管理员开通。`
        : '当前 Google 账号不在访问白名单内，请切换账号或联系管理员开通。',
      google_denied: '已取消 Google 授权登录。',
      invalid_state: '登录会话已失效，请重新点击登录。',
      unverified_email: 'Google 账号邮箱未完成验证，无法登录。',
      token_exchange_failed: 'Google 授权校验失败，请重试。',
      userinfo_failed: '无法读取 Google 账号信息，请重试。',
    };
    const nextUrl = (() => {
      const nextParams = new URLSearchParams(window.location.search);
      nextParams.delete('auth_error');
      nextParams.delete('email');
      const qs = nextParams.toString();
      return `${window.location.pathname}${qs ? `?${qs}` : ''}`;
    })();
    const googleStartHref = `/auth/google/start?next=${encodeURIComponent(nextUrl)}`;

    return (
      <div className="auth-shell">
        <div className="auth-card">
          <div className="auth-head">
            <div className="auth-title">Artifact Board</div>
            <div className="auth-sub">使用授权白名单内的账号登录协作看板</div>
          </div>

          {authErr && (
            <div className="auth-notice" role="alert">
              {authErrMap[authErr] ?? '登录失败，请重试。'}
            </div>
          )}

          {googleEnabled && (
            <a className="btn-accent auth-google-btn" href={googleStartHref}>
              使用 Google 账号登录
            </a>
          )}

          <div className="auth-alt">
            {googleEnabled && !showTokenLogin ? (
              <button
                type="button"
                className="btn-ghost"
                onClick={() => setShowTokenLogin(true)}
              >
                或使用访问令牌登录
              </button>
            ) : (
              <form className="auth-token-form" onSubmit={handleTokenSubmit}>
                <input
                  type="password"
                  className="field-input"
                  placeholder="输入 WORKSPACE_TOKEN"
                  value={tokenInput}
                  onChange={(e) => setTokenInput(e.target.value)}
                  autoComplete="off"
                />
                <button type="submit" className={googleEnabled ? 'btn-neutral' : 'btn-accent'}>
                  进入工作区
                </button>
              </form>
            )}
          </div>
        </div>
      </div>
    );
  }

  if (error || !board) {
    return (
      <div className="state-panel">
        <div className="card-title">{error ? '无法打开看板' : '暂无任务看板'}</div>
        <div className="card-meta">
          {error || '当前工作区还没有创建 Board，可通过 MCP save_draft 或 API 创建。'}
        </div>
      </div>
    );
  }

  const modeNote =
    activeRef === 'draft'
      ? board.draftMeta?.hasUnpublishedChanges
        ? `Draft · 待发布 (基于 v${board.currentRevision})`
        : 'Draft · 已与线上同步'
      : isHistoricalReadOnly
        ? `v${board.revision} · 历史只读快照`
        : `v${board.revision} · 已发布快照`;

  const canInteractNow = board.canInteract && !isHistoricalReadOnly;

  return (
    <>
      <TopBar
        boards={boards}
        currentBoard={board}
        activeRef={activeRef}
        isReviewMode={isReviewMode}
        onSelectBoard={(id) => void handleSelectBoard(id)}
        onSelectRef={(ref) => void handleSelectRef(ref)}
        onJumpTo={handleJumpTo}
        onOpenShare={() => setShareOpen(true)}
        onOpenPublish={() => setPublishOpen(true)}
      />

      <main className="canvas-shell">
        {isHistoricalReadOnly && (
          <div className="history-banner">
            <div className="history-banner-text">
              <span className="history-banner-rev num">只读历史版本 v{board.revision}</span>
              <span>{currentRevMeta?.changelog || '此快照为历史固化版本，不可直接修改。'}</span>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexShrink: 0 }}>
              <button
                type="button"
                className="btn-ghost"
                onClick={() => void handleSelectRef('published')}
              >
                返回 v{board.currentRevision}
              </button>
              {board.role === 'owner' && (
                <button
                  type="button"
                  className="btn-neutral"
                  disabled={rollingBack}
                  onClick={() => void handleRollbackToDraft()}
                >
                  {rollingBack ? '回滚中…' : '回滚到草稿'}
                </button>
              )}
            </div>
          </div>
        )}

        <BentoDock
          board={board}
          modeNote={modeNote}
          canInteract={canInteractNow}
          onJumpTo={handleJumpTo}
          onToggleActionStatus={handleToggleActionStatus}
        />

        <div className="card-grid">
          {board.document.cards.map((card, idx) => {
            const cardIndex = idx + 1;
            const count = countCardComments(card, board);
            const active = drawerCardId === card.id;
            const toggleDrawer = (id: string) =>
              setDrawerCardId((prev) => (prev === id ? null : id));

            switch (card.type) {
              case 'action':
                return (
                  <ActionCard
                    key={card.id}
                    card={card}
                    cardIndex={cardIndex}
                    actionStates={board.actionStates}
                    commentCount={count}
                    isDrawerActive={active}
                    canInteract={canInteractNow}
                    agreementLabels={agreementLabels}
                    onJumpTo={handleJumpTo}
                    onToggleDrawer={toggleDrawer}
                    onToggleActionStatus={handleToggleActionStatus}
                  />
                );
              case 'agreement':
                return (
                  <AgreementCard
                    key={card.id}
                    card={card}
                    cardIndex={cardIndex}
                    revision={board.revision || board.currentRevision}
                    actorLabel={session?.actor.label}
                    receipts={board.receipts}
                    commentCount={count}
                    isDrawerActive={active}
                    canInteract={canInteractNow}
                    requestedClauseId={requestedClauseId}
                    crossRefsByClauseId={crossRefsByClauseId}
                    onClearRequestedClause={() => setRequestedClauseId(null)}
                    onJumpTo={handleJumpTo}
                    onToggleDrawer={toggleDrawer}
                    onSubmitReceipt={handleSubmitAgreementReceipt}
                  />
                );
              case 'deliverable':
                return (
                  <DeliverableCard
                    key={card.id}
                    card={card}
                    cardIndex={cardIndex}
                    attachments={board.attachments ?? []}
                    commentCount={count}
                    isDrawerActive={active}
                    canUpload={
                      (board.role === 'owner' || board.role === 'editor') &&
                      canInteractNow
                    }
                    agreementLabels={agreementLabels}
                    onJumpTo={handleJumpTo}
                    onToggleDrawer={toggleDrawer}
                    onUploadAttachment={handleUploadAttachment}
                    onPreviewImage={setLightboxItem}
                    onDownloadAttachment={(item) => void handleDownloadAttachment(item)}
                  />
                );
              case 'verification':
                return (
                  <VerificationCard
                    key={card.id}
                    card={card}
                    cardIndex={cardIndex}
                    verifications={board.verifications}
                    attachments={board.attachments ?? []}
                    commentCount={count}
                    isDrawerActive={active}
                    canInteract={canInteractNow}
                    onToggleDrawer={toggleDrawer}
                    onSubmitVerification={handleSubmitVerification}
                    onUploadAttachment={handleUploadAttachment}
                    onPreviewImage={setLightboxItem}
                    onDownloadAttachment={(item) => void handleDownloadAttachment(item)}
                  />
                );
            }
          })}
        </div>

        <footer className="canvas-footer">
          <span>Artifact Board · {board.project}</span>
          <span className="canvas-footer-right num">
            {demo ? 'Demo Mock · ' : ''}
            {session ? `${session.actor.label} (${board.role})` : board.role}
            {session && !isReviewMode && session.actor.id.startsWith('google:') && (
              <button
                type="button"
                className="footer-logout-btn"
                onClick={() => void handleLogout()}
              >
                退出
              </button>
            )}
          </span>
        </footer>
      </main>

      <CardDrawer
        card={activeDrawerCard}
        comments={board.comments}
        receipts={board.receipts}
        attachments={board.attachments ?? []}
        canInteract={board.canInteract && !isHistoricalReadOnly}
        onClose={() => setDrawerCardId(null)}
        onAddComment={handleAddComment}
        onResolveComment={handleResolveComment}
        onUploadAttachment={handleUploadAttachment}
        onPreviewImage={setLightboxItem}
        onDownloadAttachment={(item) => void handleDownloadAttachment(item)}
      />

      <ImageLightbox
        item={lightboxItem}
        onClose={() => setLightboxItem(null)}
        onDownload={(item) => void handleDownloadAttachment(item)}
      />

      {publishOpen && (
        <PublishModal
          nextRevision={board.currentRevision + 1}
          cardCount={board.document.cards.length}
          onClose={() => setPublishOpen(false)}
          onConfirm={handlePublish}
        />
      )}

      {shareOpen && (
        <ShareModal
          boardId={board.id}
          boardTitle={board.document.title}
          onClose={() => setShareOpen(false)}
          onToast={showToast}
        />
      )}

      {toast && (
        <div className="toast" role="status" aria-live="polite">
          {toast}
        </div>
      )}
    </>
  );
}
