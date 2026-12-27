import { useBoardActions } from './app/useBoardActions';
import { useBoardSession } from './app/useBoardSession';
import { useFeedback } from './app/useFeedback';
import { SignIn } from './components/SignIn';
import { cardLinks } from './domain/cardLinks';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { clearAttachmentBlobCache, demoMode as demo } from './api/client';
import { BentoDock } from './components/BentoDock';
import { CardDrawer } from './components/CardDrawer';
import { UnderstandingContext } from './components/CardUnderstanding';
import { ImageLightbox, type LightboxImageItem } from './components/ImageLightbox';
import { Members } from './components/Members';
import { PublishModal } from './components/PublishModal';
import { TopBar } from './components/TopBar';
import { ActionCard } from './components/cards/ActionCard';
import { AgreementCard } from './components/cards/AgreementCard';
import { DeliverableCard } from './components/cards/DeliverableCard';
import { VerificationCard } from './components/cards/VerificationCard';
import type { BoardCard } from '../../src/shared/board.ts';
import type { BoardDetail, BoardRef } from './types/board';
import { getCardTargetIds } from '../../src/shared/cards.ts';

const countCardComments = (card: BoardCard, board: BoardDetail) =>
  getCardTargetIds(card).reduce((s, id) => s + (board.commentCounts[id] ?? 0), 0);
export function App() {
  const workspace = useBoardSession();
  const { session, board, boards, activeRef, loading, error, auth, selectBoard, loadBoard, handleLogout } =
    workspace;
  const feedback = useFeedback();
  const { toast, run } = feedback;
  const {
    rev,
    isHistoricalReadOnly,
    publishOpen,
    setPublishOpen,
    rollingBack,
    handleUnderstanding,
    handleToggleActionStatus,
    handleSubmitReceipt,
    handleSubmitVerification,
    handleAddComment,
    handleResolveComment,
    handleUploadAttachment,
    handleDownloadAttachment,
    handlePublish,
    handleRollbackToDraft,
  } = useBoardActions(workspace, feedback);
  const [drawerCardId, setDrawerCardId] = useState<string | null>(null);
  const [requestedClauseId, setRequestedClauseId] = useState<string | null>(null);
  const [lightboxItem, setLightboxItem] = useState<LightboxImageItem | null>(null);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setDrawerCardId(null);
        setPublishOpen(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const activeDrawerCard = useMemo(
    () => (board && drawerCardId ? (board.document.cards.find((c) => c.id === drawerCardId) ?? null) : null),
    [board, drawerCardId],
  );

  const handleJumpTo = useCallback((elementId: string, opts?: { openClauseId?: string }) => {
    if (opts?.openClauseId) setRequestedClauseId(opts.openClauseId);
    const el = document.getElementById(elementId);
    if (!el) return;
    el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    el.classList.add('jump-flash');
    window.setTimeout(() => el.classList.remove('jump-flash'), 950);
  }, []);

  const { agreementLabels, crossRefsByClauseId } = useMemo(
    () => cardLinks(board?.document.cards),
    [board?.document.cards],
  );
  const handleSelectBoard = (id: string) => {
    setDrawerCardId(null);
    setLightboxItem(null);
    clearAttachmentBlobCache();
    return run(
      () => selectBoard(id),
      '切换看板失败',
      (d) => (d ? `已切换至：${d.document.title}` : ''),
    );
  };
  const handleSelectRef = (ref: BoardRef) => board && run(() => loadBoard(board.id, ref), '切换版本失败');
  if (loading)
    return (
      <div className="state-panel">
        <div className="card-title">Artifact Board</div>
        <div className="card-meta">正在加载看板数据…</div>
      </div>
    );
  if (auth.required) return <SignIn googleEnabled={auth.googleEnabled} />;
  const members = session && <Members me={session.actor} onLogout={handleLogout} />;
  if (error || !board)
    return (
      <div className="state-panel">
        <div className="card-title">{error ? '无法打开看板' : '暂无任务看板'}</div>
        <div className="card-meta">
          {error || '当前工作区还没有创建 Board，可通过 MCP save_draft 或 API 创建。'}
        </div>
        {members}
      </div>
    );

  const canInteractNow = board.canInteract && !isHistoricalReadOnly;
  const currentRevMeta = board.revisions.find((r) => r.revision === board.revision);

  return (
    <>
      <TopBar
        boards={boards}
        currentBoard={board}
        activeRef={activeRef}
        members={members}
        onSelectBoard={(id) => void handleSelectBoard(id)}
        onSelectRef={(r) => void handleSelectRef(r)}
        onJumpTo={handleJumpTo}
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
              <button type="button" className="btn-ghost" onClick={() => void handleSelectRef('published')}>
                返回 v{board.currentRevision}
              </button>
              <button
                type="button"
                className="btn-neutral"
                disabled={rollingBack}
                onClick={() => void handleRollbackToDraft()}
              >
                {rollingBack ? '回滚中…' : '回滚到草稿'}
              </button>
            </div>
          </div>
        )}
        <BentoDock
          key={`${board.id}-${activeRef}-${board.revision}`}
          board={board}
          actor={session?.actor}
          canInteract={canInteractNow}
          onJumpTo={handleJumpTo}
          onToggleActionStatus={(id, next) => handleToggleActionStatus(id, next)}
        />
        <UnderstandingContext.Provider
          value={{
            actorId: session?.actor.id,
            states: board.understandings,
            onChange: session && !isHistoricalReadOnly ? handleUnderstanding : undefined,
          }}
        >
          <div className="card-grid">
            {board.document.cards.map((card, idx) => {
              const common = {
                cardIndex: idx + 1,
                commentCount: countCardComments(card, board),
                isDrawerActive: drawerCardId === card.id,
                onToggleDrawer: (id: string) => setDrawerCardId((p) => (p === id ? null : id)),
              };
              if (card.type === 'action')
                return (
                  <ActionCard
                    key={card.id}
                    {...common}
                    card={card}
                    revision={rev}
                    actorId={session?.actor.id}
                    actorAlias={session?.actor.alias}
                    actionStates={board.actionStates}
                    canInteract={canInteractNow}
                    agreementLabels={agreementLabels}
                    onJumpTo={handleJumpTo}
                    onToggleActionStatus={(id, next, note) => handleToggleActionStatus(id, next, note, true)}
                  />
                );
              if (card.type === 'agreement')
                return (
                  <AgreementCard
                    key={card.id}
                    {...common}
                    card={card}
                    revision={rev}
                    legacySignerIds={board.legacySignerIds}
                    actorId={session?.actor.id}
                    actorLabel={session?.actor.label}
                    receipts={board.receipts}
                    canInteract={canInteractNow}
                    requestedClauseId={requestedClauseId}
                    crossRefsByClauseId={crossRefsByClauseId}
                    onClearRequestedClause={() => setRequestedClauseId(null)}
                    onJumpTo={handleJumpTo}
                    onSubmitReceipt={handleSubmitReceipt}
                  />
                );
              if (card.type === 'deliverable')
                return (
                  <DeliverableCard
                    key={card.id}
                    {...common}
                    card={card}
                    attachments={board.attachments ?? []}
                    canUpload={canInteractNow}
                    agreementLabels={agreementLabels}
                    onJumpTo={handleJumpTo}
                    onUploadAttachment={handleUploadAttachment}
                    onPreviewImage={setLightboxItem}
                    onDownloadAttachment={(i) => void handleDownloadAttachment(i)}
                  />
                );
              return (
                <VerificationCard
                  key={card.id}
                  {...common}
                  card={card}
                  revision={rev}
                  verifications={board.verifications}
                  attachments={board.attachments ?? []}
                  canInteract={canInteractNow}
                  onSubmitVerification={handleSubmitVerification}
                  onUploadAttachment={handleUploadAttachment}
                  onPreviewImage={setLightboxItem}
                  onDownloadAttachment={(i) => void handleDownloadAttachment(i)}
                />
              );
            })}
          </div>
        </UnderstandingContext.Provider>
        <footer className="canvas-footer">
          <span>Artifact Board · {board.project}</span>
          <span className="canvas-footer-right num">
            {demo ? 'Demo Mock · ' : ''}
            {session?.actor.label}
          </span>
        </footer>
      </main>
      <CardDrawer
        card={activeDrawerCard}
        comments={board.comments}
        receipts={board.receipts}
        attachments={board.attachments ?? []}
        canInteract={canInteractNow}
        onClose={() => setDrawerCardId(null)}
        onAddComment={handleAddComment}
        onResolveComment={handleResolveComment}
        onUploadAttachment={handleUploadAttachment}
        onPreviewImage={setLightboxItem}
        onDownloadAttachment={(i) => void handleDownloadAttachment(i)}
      />
      <ImageLightbox
        item={lightboxItem}
        onClose={() => setLightboxItem(null)}
        onDownload={(i) => void handleDownloadAttachment(i)}
      />
      {publishOpen && (
        <PublishModal
          nextRevision={board.currentRevision + 1}
          cardCount={board.document.cards.length}
          onClose={() => setPublishOpen(false)}
          onConfirm={handlePublish}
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
