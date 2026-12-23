import { useEffect, useRef, useState } from 'react';
import type { BoardDetail, BoardRef, BoardSummary } from '../types/board';
import { formatShortTime } from '../utils/format';
import { useTheme } from '../utils/theme';

interface TopBarProps {
  boards: BoardSummary[];
  currentBoard: BoardDetail;
  activeRef: BoardRef;
  isReviewMode: boolean;
  onSelectBoard: (boardId: string) => void;
  onSelectRef: (ref: BoardRef) => void;
  onJumpTo: (elementId: string) => void;
  onOpenShare: () => void;
  onOpenPublish: () => void;
}

export function TopBar({
  boards,
  currentBoard,
  activeRef,
  isReviewMode,
  onSelectBoard,
  onSelectRef,
  onJumpTo,
  onOpenShare,
  onOpenPublish,
}: TopBarProps) {
  const { theme, toggleTheme } = useTheme();
  const [boardMenuOpen, setBoardMenuOpen] = useState(false);
  const [tocOpen, setTocOpen] = useState(false);
  const [revMenuOpen, setRevMenuOpen] = useState(false);
  const leftRef = useRef<HTMLDivElement>(null);
  const tocRef = useRef<HTMLDivElement>(null);
  const revRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    function handleClickOutside(e: MouseEvent) {
      if (leftRef.current && !leftRef.current.contains(e.target as Node)) {
        setBoardMenuOpen(false);
      }
      if (tocRef.current && !tocRef.current.contains(e.target as Node)) {
        setTocOpen(false);
      }
      if (revRef.current && !revRef.current.contains(e.target as Node)) {
        setRevMenuOpen(false);
      }
    }
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const canSeeDraft = currentBoard.role === 'owner' || currentBoard.role === 'editor';
  const isOwner = currentBoard.role === 'owner';
  const hasPublished = currentBoard.currentRevision > 0;
  const showPublishButton =
    isOwner &&
    (Boolean(currentBoard.draftMeta?.hasUnpublishedChanges) ||
      currentBoard.currentRevision === 0 ||
      activeRef === 'draft');

  const activePublishedNumber =
    typeof activeRef === 'number' ? activeRef : currentBoard.currentRevision;

  const isViewingPublishedOrHistory = activeRef !== 'draft';
  const hasMultipleRevisions = currentBoard.revisions.length > 1;

  const cards = currentBoard.document.cards;
  const firstAgreement = cards.find((c) => c.type === 'agreement');
  const firstAction = cards.find((c) => c.type === 'action');
  const firstVerify = cards.find((c) => c.type === 'verification');
  const { pulse } = currentBoard;

  return (
    <header className="topbar">
      <div className="topbar-inner">
        <div className="topbar-left" ref={leftRef}>
          <span className="brand-badge" aria-hidden="true">Y</span>

          {isReviewMode ? (
            <span className="board-title-static">{currentBoard.document.title}</span>
          ) : (
            <>
              <button
                type="button"
                className="board-trigger"
                aria-expanded={boardMenuOpen}
                aria-haspopup="menu"
                onClick={() => setBoardMenuOpen((prev) => !prev)}
              >
                <span className="board-trigger-text">{currentBoard.document.title}</span>
                <svg className="board-chevron" viewBox="0 0 16 16" fill="none" aria-hidden="true">
                  <path
                    d="M4 6l4 4 4-4"
                    stroke="currentColor"
                    strokeWidth="1.6"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </svg>
              </button>

              {boardMenuOpen && (
                <div className="dropdown-menu" role="menu">
                  <div className="dropdown-label">切换任务 Board</div>
                  {boards.map((b) => (
                    <button
                      key={b.id}
                      type="button"
                      role="menuitem"
                      className={`dropdown-item${b.id === currentBoard.id ? ' active' : ''}`}
                      onClick={() => {
                        setBoardMenuOpen(false);
                        if (b.id !== currentBoard.id) onSelectBoard(b.id);
                      }}
                    >
                      <span className="dropdown-item-title">{b.title}</span>
                      <span className="dropdown-item-meta num">
                        {b.dueDate || (b.currentRevision > 0 ? `v${b.currentRevision}` : 'Draft')}
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </>
          )}
        </div>

        <nav className="topbar-center" aria-label="看板导航">
          <div className="toc-wrap" ref={tocRef}>
            <button
              type="button"
              className="nav-chip"
              aria-expanded={tocOpen}
              onClick={() => setTocOpen((prev) => !prev)}
            >
              <strong>目录</strong>
              <span className="num">{cards.length}</span>
              <span aria-hidden="true">▾</span>
            </button>

            {tocOpen && (
              <div className="toc-popover" role="menu">
                {cards.map((c, idx) => (
                  <button
                    key={c.id}
                    type="button"
                    role="menuitem"
                    className="toc-item"
                    onClick={() => {
                      setTocOpen(false);
                      onJumpTo(c.id);
                    }}
                  >
                    <span className="toc-num">{String(idx + 1).padStart(2, '0')}</span>
                    <span className="toc-text">{c.title}</span>
                  </button>
                ))}
              </div>
            )}
          </div>

          {firstAgreement && pulse.agreementSummary.total > 0 && (
            <>
              <span className="nav-sep hide-sm" aria-hidden="true">·</span>
              <button
                type="button"
                className="nav-chip hide-sm num"
                onClick={() => onJumpTo(firstAgreement.id)}
              >
                <span>约定</span>
                <strong>
                  {pulse.agreementSummary.approved}/{pulse.agreementSummary.total}
                </strong>
              </button>
            </>
          )}

          {firstAction && pulse.actionSummary.total > 0 && (
            <>
              <span className="nav-sep hide-sm" aria-hidden="true">·</span>
              <button
                type="button"
                className="nav-chip hide-sm num"
                onClick={() => onJumpTo(firstAction.id)}
              >
                <span>行动</span>
                <strong>
                  {pulse.actionSummary.done}/{pulse.actionSummary.total}
                </strong>
              </button>
            </>
          )}

          {firstVerify && pulse.verificationSummary.total > 0 && (
            <>
              <span className="nav-sep hide-sm" aria-hidden="true">·</span>
              <button
                type="button"
                className="nav-chip hide-sm num"
                onClick={() => onJumpTo(firstVerify.id)}
              >
                <span>核验</span>
                <strong>
                  {pulse.verificationSummary.passed}/{pulse.verificationSummary.total}
                </strong>
              </button>
            </>
          )}
        </nav>

        <div className="topbar-right">
          <div className="ver-switch" role="group" aria-label="版本切换" ref={revRef}>
            {canSeeDraft && (
              <button
                type="button"
                className={`ver-opt${activeRef === 'draft' ? ' active' : ''}`}
                onClick={() => {
                  setRevMenuOpen(false);
                  onSelectRef('draft');
                }}
              >
                Draft
              </button>
            )}

            {hasPublished && (
              <button
                type="button"
                className={`ver-opt num${isViewingPublishedOrHistory ? ' active' : ''}`}
                aria-expanded={hasMultipleRevisions ? revMenuOpen : undefined}
                onClick={() => {
                  if (hasMultipleRevisions && isViewingPublishedOrHistory) {
                    setRevMenuOpen((prev) => !prev);
                  } else {
                    onSelectRef('published');
                  }
                }}
              >
                <span>v{activePublishedNumber}</span>
                {hasMultipleRevisions && (
                  <svg
                    width="11"
                    height="11"
                    viewBox="0 0 16 16"
                    fill="none"
                    aria-hidden="true"
                    onClick={(e) => {
                      e.stopPropagation();
                      setRevMenuOpen((prev) => !prev);
                    }}
                  >
                    <path
                      d="M4 6l4 4 4-4"
                      stroke="currentColor"
                      strokeWidth="1.6"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  </svg>
                )}
              </button>
            )}

            {revMenuOpen && hasMultipleRevisions && (
              <div className="dropdown-menu dropdown-menu-right" role="menu">
                <div className="dropdown-label">历史发布快照</div>
                {currentBoard.revisions.map((rev) => {
                  const isLatest = rev.revision === currentBoard.currentRevision;
                  const isSelected =
                    (isLatest && activeRef === 'published') || activeRef === rev.revision;
                  return (
                    <button
                      key={rev.revision}
                      type="button"
                      role="menuitem"
                      className={`dropdown-item${isSelected ? ' active' : ''}`}
                      onClick={() => {
                        setRevMenuOpen(false);
                        onSelectRef(isLatest ? 'published' : rev.revision);
                      }}
                    >
                      <div style={{ minWidth: 0 }}>
                        <div className="dropdown-item-title num">
                          v{rev.revision}
                          {isLatest ? ' · 当前发布' : ''}
                        </div>
                        {rev.changelog && <div className="dropdown-item-sub">{rev.changelog}</div>}
                      </div>
                      <span className="dropdown-item-meta num">{formatShortTime(rev.createdAt)}</span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          <button
            type="button"
            className="theme-toggle-btn"
            data-theme-toggle="true"
            aria-label={theme === 'dark' ? '切换浅色视图' : '切换深色视图'}
            title={theme === 'dark' ? '切换浅色视图' : '切换深色视图'}
            onClick={toggleTheme}
          >
            {theme === 'dark' ? (
              <svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">
                <circle cx="8" cy="8" r="3.1" stroke="currentColor" strokeWidth="1.35" />
                <path
                  d="M8 1.75V3.1M8 12.9v1.35M1.75 8H3.1M12.9 8h1.35M3.58 3.58l.95.95M11.47 11.47l.95.95M12.42 3.58l-.95.95M4.53 11.47l-.95.95"
                  stroke="currentColor"
                  strokeWidth="1.35"
                  strokeLinecap="round"
                />
              </svg>
            ) : (
              <svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">
                <path
                  d="M12.6 9.85A5.25 5.25 0 0 1 6.15 3.4a5.25 5.25 0 1 0 6.45 6.45Z"
                  stroke="currentColor"
                  strokeWidth="1.35"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
            )}
          </button>

          {isOwner && (
            <>
              <button type="button" className="btn-ghost" onClick={onOpenShare}>
                分享
              </button>
              {showPublishButton && (
                <button type="button" className="btn-publish" onClick={onOpenPublish}>
                  发布
                </button>
              )}
            </>
          )}
        </div>
      </div>
    </header>
  );
}
