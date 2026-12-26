import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ApiError, apiClient, clearAttachmentBlobCache, isDemoMode } from './api/client';
import { BentoDock } from './components/BentoDock';
import { CardDrawer } from './components/CardDrawer';
import { UnderstandingContext } from './components/CardUnderstanding';
import { ImageLightbox, type LightboxImageItem } from './components/ImageLightbox';
import { Members } from './components/Members';
import { PublishModal } from './components/PublishModal';
import { TopBar } from './components/TopBar';
import { ActionCard } from './components/cards/ActionCard';
import { AgreementCard, type CrossRefLink } from './components/cards/AgreementCard';
import { DeliverableCard } from './components/cards/DeliverableCard';
import { VerificationCard } from './components/cards/VerificationCard';
import type { ActionStatus, BoardAttachment, BoardCard, BoardDetail, BoardRef, BoardSummary, ReceiptAction, SessionInfo, VerificationStatus } from './types/board';
import { getCardTargetIds } from './types/board';

const countCardComments = (card: BoardCard, board: BoardDetail) => getCardTargetIds(card).reduce((s, id) => s + (board.commentCounts[id] ?? 0), 0);
const defaultRefOf = (s?: BoardSummary): BoardRef => (s?.currentRevision && !s.hasUnpublishedChanges ? 'published' : 'draft');
const AUTH_ERRORS: Record<string, string> = {
  google_denied: '已取消 Google 授权登录。', invalid_state: '登录会话已失效，请重新点击登录。',
  unverified_email: 'Google 账号邮箱未完成验证，无法登录。', token_exchange_failed: 'Google 授权校验失败，请重试。',
  userinfo_failed: '无法读取 Google 账号信息，请重试。',
};

export function App() {
  const [session, setSession] = useState<SessionInfo | null>(null);
  const [boards, setBoards] = useState<BoardSummary[]>([]);
  const [board, setBoard] = useState<BoardDetail | null>(null);
  const [activeRef, setActiveRef] = useState<BoardRef>('draft');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [auth, setAuth] = useState({ required: false, googleEnabled: false, nonce: 0 });
  const [drawerCardId, setDrawerCardId] = useState<string | null>(null);
  const [requestedClauseId, setRequestedClauseId] = useState<string | null>(null);
  const [lightboxItem, setLightboxItem] = useState<LightboxImageItem | null>(null);
  const [publishOpen, setPublishOpen] = useState(false);
  const [rollingBack, setRollingBack] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const toastTimerRef = useRef<number | null>(null), pingSigRef = useRef<string | null>(null), demo = isDemoMode();

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToast(null), 2200);
  }, []);

  const loadBoard = useCallback(async (boardId: string, ref: BoardRef, silent = false) => {
    if (!silent) setError(null);
    try {
      const detail = await apiClient.getBoard(boardId, ref);
      setBoard(detail); setActiveRef(ref);
      return detail;
    } catch (err) {
      if (!silent) setError(err instanceof Error ? err.message : '加载看板失败');
      throw err;
    }
  }, []);

  async function run<T>(fn: () => Promise<T>, errMsg: string, okMsg?: string | ((v: T) => string), rethrow = false) {
    try {
      const v = await fn();
      if (okMsg) showToast(typeof okMsg === 'function' ? okMsg(v) : okMsg);
      return v;
    } catch (err) {
      showToast(err instanceof Error ? err.message : errMsg);
      if (rethrow) throw err;
    }
  }

  useEffect(() => {
    let cancelled = false;
    (async () => {
      setLoading(true); setError(null); setAuth((a) => ({ ...a, required: false }));
      try {
        const sess = await apiClient.getSession();
        if (cancelled) return;
        setSession(sess);
        const list = await apiClient.listBoards();
        if (cancelled) return;
        setBoards(list);
        if (!list.length) { setBoard(null); return; }
        const requested = new URLSearchParams(window.location.search).get('board');
        const initial = list.find((i) => i.id === requested) ?? list[0], ref = defaultRefOf(initial);
        const detail = await apiClient.getBoard(initial.id, ref);
        if (!cancelled) { setBoard(detail); setActiveRef(ref); }
      } catch (err) {
        if (cancelled) return;
        if (err instanceof ApiError && err.status === 401) {
          const { googleEnabled } = await apiClient.getAuthStatus();
          if (!cancelled) setAuth((a) => ({ ...a, required: true, googleEnabled }));
        } else setError(err instanceof ApiError && err.status === 403 ? '无法访问工作区，请重新登录。' : err instanceof Error ? err.message : '无法连接 Artifact Board 服务');
      } finally { if (!cancelled) setLoading(false); }
    })();
    return () => { cancelled = true; };
  }, [auth.nonce]);

  useEffect(() => {
    if (!board?.id || demo) return;
    const url = new URL(window.location.href);
    url.searchParams.set('board', board.id);
    window.history.replaceState(null, '', url);
  }, [board?.id, demo]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { setDrawerCardId(null); setPublishOpen(false); } };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  useEffect(() => {
    if (!board || demo) return;
    const boardId = board.id;
    let active = true;
    const timer = window.setInterval(async () => {
      try {
        const res = await apiClient.ping(boardId);
        if (!active) return;
        const sig = `${res.currentRevision}:${res.draftVersion}:${String(res.lastEventId ?? '')}`;
        if (pingSigRef.current === null) { pingSigRef.current = sig; return; }
        if (sig !== pingSigRef.current) {
          pingSigRef.current = sig;
          const refreshed = await apiClient.getBoard(boardId, activeRef);
          if (!active) return;
          setBoard(refreshed);
          apiClient.listBoards().then((list) => { if (active) setBoards(list); }).catch(() => {});
        }
      } catch (err) { if (active && err instanceof ApiError && err.status === 401) window.location.reload(); }
    }, 3000);
    return () => { active = false; window.clearInterval(timer); };
  }, [board?.id, activeRef, demo]);

  useEffect(() => { pingSigRef.current = null; }, [board?.id]);

  const activeDrawerCard = useMemo(() => (board && drawerCardId ? board.document.cards.find((c) => c.id === drawerCardId) ?? null : null), [board, drawerCardId]);
  const isHistoricalReadOnly = board !== null && typeof activeRef === 'number' && activeRef < board.currentRevision;

  const handleJumpTo = useCallback((elementId: string, opts?: { openClauseId?: string }) => {
    if (opts?.openClauseId) setRequestedClauseId(opts.openClauseId);
    const el = document.getElementById(elementId);
    if (!el) return;
    el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    el.classList.add('jump-flash');
    window.setTimeout(() => el.classList.remove('jump-flash'), 950);
  }, []);

  const { agreementLabels, crossRefsByClauseId } = useMemo(() => {
    const labels: Record<string, string> = {}, refs: Record<string, CrossRefLink[]> = {};
    if (!board) return { agreementLabels: labels, crossRefsByClauseId: refs };
    let seq = 0;
    for (const card of board.document.cards) {
      if (card.type === 'agreement') for (const cl of card.clauses ?? []) { labels[cl.id] = `约定 ${String(++seq).padStart(2, '0')} · ${cl.title}`; refs[cl.id] = []; }
    }
    for (const card of board.document.cards) {
      if (card.type === 'deliverable' && card.coversAgreements) {
        const label = card.title.length > 14 ? `${card.title.slice(0, 14)}…` : card.title;
        for (const cid of card.coversAgreements) refs[cid]?.push({ id: card.id, label });
      } else if (card.type === 'action') {
        card.items.forEach((it, i) => { if (it.agreementRef) refs[it.agreementRef]?.push({ id: it.id, label: it.title.length > 10 ? `行动 ${i + 1}` : it.title }); });
      }
    }
    return { agreementLabels: labels, crossRefsByClauseId: refs };
  }, [board]);

  const rev = board ? (board.revision || board.currentRevision) : 0;
  const handleSelectBoard = (id: string) => { setDrawerCardId(null); setLightboxItem(null); clearAttachmentBlobCache(); return run(() => loadBoard(id, defaultRefOf(boards.find((b) => b.id === id))), '切换看板失败', (d) => `已切换至：${d.document.title}`); };
  const handleSelectRef = (ref: BoardRef) => board && run(() => loadBoard(board.id, ref), '切换版本失败');
  const handleUnderstanding = async (cardId: string, key: string, understood: boolean) => {
    if (!board || isHistoricalReadOnly) return;
    try {
      const state = await apiClient.markUnderstanding(board, cardId, key, understood);
      setBoard((cur) => cur?.id === board.id && cur.understandings?.[cardId]?.key === key && cur.ref === board.ref && cur.revision === board.revision ? { ...cur, understandings: { ...cur.understandings, [cardId]: state } } : cur);
    } catch (err) { showToast(err instanceof ApiError && err.status === 409 ? '卡片已更新，请重新阅读后再标记。' : '未能更新理解标记，请重试。'); }
  };
  const handleToggleActionStatus = async (itemId: string, nextStatus: ActionStatus, note?: string, rethrow = false) => {
    if (board) await run(async () => setBoard(await apiClient.recordReceipt(board.id, { revision: rev, targetId: itemId, action: 'submitted', actionStatus: nextStatus, note: note?.trim() || undefined }, activeRef)), '更新行动项状态失败', '已更新行动状态', rethrow);
  };
  const handleSubmitReceipt = async (targetId: string, action: ReceiptAction, note: string) => { if (board) await run(async () => setBoard(await apiClient.recordReceipt(board.id, { revision: rev, targetId, action, note: note || undefined }, activeRef)), '提交回执失败', '已记录具名回执', true); };
  const handleSubmitVerification = async (entryId: string, p: { status: VerificationStatus; observed: string; evidenceRef: string }) => { if (board) await run(async () => setBoard(await apiClient.recordVerification(board.id, { revision: rev, entryId, status: p.status, observed: p.observed, evidenceRef: p.evidenceRef || undefined }, activeRef)), '提交核验记录失败', '已更新核验记录', true); };
  const handleAddComment = async (targetId: string, body: string, parentId?: string, attachmentIds?: string[]) => { if (board) await run(async () => { await apiClient.addComment(board.id, { revision: rev, targetId, parentId, body, attachmentIds }); await loadBoard(board.id, activeRef, true); }, '发送批注失败', parentId ? '已回复批注' : '已添加批注'); };
  const handleResolveComment = async (commentId: string, status: 'resolved' | 'open') => { if (board) await run(async () => { await apiClient.resolveComment(board.id, { commentId, status }); await loadBoard(board.id, activeRef, true); }, '更新批注状态失败', status === 'resolved' ? '已标记为已解决' : '已重新打开批注'); };
  const handleUploadAttachment = async (file: File, targetId: string): Promise<BoardAttachment> => {
    if (!board) throw new Error('当前未加载看板');
    return (await run(async () => {
      const uploaded = await apiClient.uploadAttachment(board.id, file, targetId);
      setBoard((prev) => prev?.id === board.id && !prev.attachments?.some((a) => a.id === uploaded.id) ? { ...prev, attachments: [uploaded, ...(prev.attachments ?? [])] } : prev);
      return uploaded;
    }, '上传附件失败', (u) => `已上传：${u.filename}`, true))!;
  };
  const handleDownloadAttachment = (item: Pick<BoardAttachment, 'url' | 'filename'>) => run(() => apiClient.downloadAttachment(item), '下载附件失败');
  const handlePublish = async (changelog: string) => {
    if (!board) return;
    await run(async () => {
      const published = await apiClient.publish(board.id, { expectedDraftVersion: board.draftMeta?.draftVersion, expectedRevision: board.currentRevision, changelog: changelog || undefined });
      setBoard(published); setActiveRef('published'); setPublishOpen(false);
      apiClient.listBoards().then(setBoards).catch(() => {});
      return published;
    }, '发布失败', (p) => `已发布不可变快照 v${p.currentRevision}`);
  };
  const handleRollbackToDraft = async () => {
    if (!board || rollingBack) return;
    setRollingBack(true);
    try { await run(async () => { setBoard(await apiClient.rollback(board.id, { targetRevision: board.revision, mode: 'to_draft', changelog: `从 v${board.revision} 回滚到草稿` })); setActiveRef('draft'); }, '回滚失败', `已将 v${board.revision} 内容回滚至草稿`); } finally { setRollingBack(false); }
  };
  const handleLogout = async () => { await apiClient.logout(); clearAttachmentBlobCache(); setSession(null); setBoard(null); setBoards([]); setAuth((a) => ({ ...a, nonce: a.nonce + 1 })); };

  if (loading) return <div className="state-panel"><div className="card-title">Artifact Board</div><div className="card-meta">正在加载看板数据…</div></div>;
  if (auth.required) {
    const params = new URLSearchParams(window.location.search), authErr = params.get('auth_error'), email = params.get('email');
    const authMsg = authErr === 'not_allowed' ? (email ? `账号 ${email} 不在访问白名单内，请切换账号或联系管理员开通。` : '当前 Google 账号不在访问白名单内，请切换账号或联系管理员开通。') : (authErr ? (AUTH_ERRORS[authErr] ?? '登录失败，请重试。') : null);
    params.delete('auth_error'); params.delete('email');
    const qs = params.toString(), href = `/auth/google/start?next=${encodeURIComponent(`${window.location.pathname}${qs ? `?${qs}` : ''}`)}`;
    return (
      <div className="auth-shell"><div className="auth-card">
        <div className="auth-head"><div className="auth-title">Artifact Board</div><div className="auth-sub">使用授权白名单内的账号登录协作看板</div></div>
        {authMsg && <div className="auth-notice" role="alert">{authMsg}</div>}
        {auth.googleEnabled ? <a className="btn-accent auth-google-btn" href={href}>使用 Google 账号登录</a> : <p className="auth-notice">此实例尚未配置 Google 登录。</p>}
      </div></div>
    );
  }

  const members = session && <Members me={session.actor} onLogout={handleLogout} />;
  if (error || !board) return <div className="state-panel"><div className="card-title">{error ? '无法打开看板' : '暂无任务看板'}</div><div className="card-meta">{error || '当前工作区还没有创建 Board，可通过 MCP save_draft 或 API 创建。'}</div>{members}</div>;

  const canInteractNow = board.canInteract && !isHistoricalReadOnly;
  const currentRevMeta = board.revisions.find((r) => r.revision === board.revision);

  return (
    <>
      <TopBar boards={boards} currentBoard={board} activeRef={activeRef} members={members}
        onSelectBoard={(id) => void handleSelectBoard(id)} onSelectRef={(r) => void handleSelectRef(r)}
        onJumpTo={handleJumpTo} onOpenPublish={() => setPublishOpen(true)} />
      <main className="canvas-shell">
        {isHistoricalReadOnly && (
          <div className="history-banner">
            <div className="history-banner-text">
              <span className="history-banner-rev num">只读历史版本 v{board.revision}</span>
              <span>{currentRevMeta?.changelog || '此快照为历史固化版本，不可直接修改。'}</span>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexShrink: 0 }}>
              <button type="button" className="btn-ghost" onClick={() => void handleSelectRef('published')}>返回 v{board.currentRevision}</button>
              <button type="button" className="btn-neutral" disabled={rollingBack} onClick={() => void handleRollbackToDraft()}>{rollingBack ? '回滚中…' : '回滚到草稿'}</button>
            </div>
          </div>
        )}
        <BentoDock key={`${board.id}-${activeRef}-${board.revision}`} board={board} actor={session?.actor} canInteract={canInteractNow} onJumpTo={handleJumpTo} onToggleActionStatus={(id, next) => handleToggleActionStatus(id, next)} />
        <UnderstandingContext.Provider value={{ actorId: session?.actor.id, states: board.understandings, onChange: session && !isHistoricalReadOnly ? handleUnderstanding : undefined }}>
          <div className="card-grid">
            {board.document.cards.map((card, idx) => {
              const common = { cardIndex: idx + 1, commentCount: countCardComments(card, board), isDrawerActive: drawerCardId === card.id, onToggleDrawer: (id: string) => setDrawerCardId((p) => (p === id ? null : id)) };
              if (card.type === 'action') return <ActionCard key={card.id} {...common} card={card} revision={rev} actorId={session?.actor.id} actorAlias={session?.actor.alias} actionStates={board.actionStates} canInteract={canInteractNow} agreementLabels={agreementLabels} onJumpTo={handleJumpTo} onToggleActionStatus={(id, next, note) => handleToggleActionStatus(id, next, note, true)} />;
              if (card.type === 'agreement') return <AgreementCard key={card.id} {...common} card={card} revision={rev} legacySignerIds={board.legacySignerIds} actorId={session?.actor.id} actorLabel={session?.actor.label} receipts={board.receipts} canInteract={canInteractNow} requestedClauseId={requestedClauseId} crossRefsByClauseId={crossRefsByClauseId} onClearRequestedClause={() => setRequestedClauseId(null)} onJumpTo={handleJumpTo} onSubmitReceipt={handleSubmitReceipt} />;
              if (card.type === 'deliverable') return <DeliverableCard key={card.id} {...common} card={card} attachments={board.attachments ?? []} canUpload={canInteractNow} agreementLabels={agreementLabels} onJumpTo={handleJumpTo} onUploadAttachment={handleUploadAttachment} onPreviewImage={setLightboxItem} onDownloadAttachment={(i) => void handleDownloadAttachment(i)} />;
              return <VerificationCard key={card.id} {...common} card={card} revision={rev} verifications={board.verifications} attachments={board.attachments ?? []} canInteract={canInteractNow} onSubmitVerification={handleSubmitVerification} onUploadAttachment={handleUploadAttachment} onPreviewImage={setLightboxItem} onDownloadAttachment={(i) => void handleDownloadAttachment(i)} />;
            })}
          </div>
        </UnderstandingContext.Provider>
        <footer className="canvas-footer">
          <span>Artifact Board · {board.project}</span>
          <span className="canvas-footer-right num">{demo ? 'Demo Mock · ' : ''}{session?.actor.label}</span>
        </footer>
      </main>
      <CardDrawer card={activeDrawerCard} comments={board.comments} receipts={board.receipts} attachments={board.attachments ?? []} canInteract={canInteractNow} onClose={() => setDrawerCardId(null)} onAddComment={handleAddComment} onResolveComment={handleResolveComment} onUploadAttachment={handleUploadAttachment} onPreviewImage={setLightboxItem} onDownloadAttachment={(i) => void handleDownloadAttachment(i)} />
      <ImageLightbox item={lightboxItem} onClose={() => setLightboxItem(null)} onDownload={(i) => void handleDownloadAttachment(i)} />
      {publishOpen && <PublishModal nextRevision={board.currentRevision + 1} cardCount={board.document.cards.length} onClose={() => setPublishOpen(false)} onConfirm={handlePublish} />}
      {toast && <div className="toast" role="status" aria-live="polite">{toast}</div>}
    </>
  );
}
