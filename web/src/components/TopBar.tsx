import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { BoardCard } from '../../../src/shared/board.ts';
import type { BoardDetail, BoardRef, BoardSummary } from '../types/board.ts';
import { formatShortTime } from '../utils/format';
import { useTheme } from '../utils/theme';

interface TopBarProps {
  boards: BoardSummary[];
  currentBoard: BoardDetail;
  activeRef: BoardRef;
  members: ReactNode;
  onSelectBoard: (boardId: string) => void;
  onSelectRef: (ref: BoardRef) => void;
  onJumpTo: (elementId: string) => void;
  onOpenPublish: () => void;
}

const CARD_TYPE_LABEL: Record<BoardCard['type'], string> = {
  action: 'Action',
  deliverable: 'Deliverable',
  agreement: 'Agreement',
  verification: 'Verification',
};

const Chevron = ({ className, size = 12, onClick }: { className?: string; size?: number; onClick?: (e: React.MouseEvent) => void }) => (
  <svg className={className} width={size} height={size} viewBox="0 0 16 16" fill="none" aria-hidden="true" onClick={onClick}>
    <path d="M4 6l4 4 4-4" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

export function TopBar({ boards, currentBoard, activeRef, members, onSelectBoard, onSelectRef, onJumpTo, onOpenPublish }: TopBarProps) {
  const { theme, toggleTheme } = useTheme();
  const [openMenu, setOpenMenu] = useState<'board' | 'toc' | 'rev' | null>(null);
  const pillRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onDown = (e: MouseEvent) => { if (!pillRef.current?.contains(e.target as Node)) setOpenMenu(null); };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpenMenu(null); };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, []);

  const toggle = (menu: 'board' | 'toc' | 'rev') => setOpenMenu((cur) => (cur === menu ? null : menu));
  const hasPublished = currentBoard.currentRevision > 0;
  const showPublish = Boolean(currentBoard.draftMeta?.hasUnpublishedChanges) || !hasPublished || activeRef === 'draft';
  const activePublishedNumber = typeof activeRef === 'number' ? activeRef : currentBoard.currentRevision;
  const isPublishedView = activeRef !== 'draft';
  const hasMultiRev = currentBoard.revisions.length > 1;
  const { cards } = currentBoard.document;
  const { pulse } = currentBoard;
  const navTargets = [
    { card: cards.find((c) => c.type === 'action'), count: pulse.actionSummary.total, label: '行动' },
    { card: cards.find((c) => c.type === 'agreement'), count: pulse.agreementSummary.total, label: '约定' },
    { card: cards.find((c) => c.type === 'verification'), count: pulse.verificationSummary.total, label: '核验' },
  ].filter((t) => t.card && t.count > 0);

  return (
    <header className="topbar-float">
      <div className="topbar-pill" ref={pillRef}>
        <div className="pill-group">
          <button
            type="button"
            className="pill-item pill-board-btn board-trigger"
            aria-expanded={openMenu === 'board'}
            aria-haspopup="menu"
            onClick={() => toggle('board')}
          >
            <span className="pill-board-text">{currentBoard.document.title}</span>
            <Chevron className="pill-chevron" />
          </button>
          {openMenu === 'board' && (
            <div className="pill-popover dropdown-menu" role="menu">
              <div className="pop-sec-label">切换任务 Board</div>
              {boards.map((b) => (
                <button
                  key={b.id}
                  type="button"
                  role="menuitem"
                  className={`pop-row dropdown-item${b.id === currentBoard.id ? ' active' : ''}`}
                  onClick={() => { setOpenMenu(null); if (b.id !== currentBoard.id) onSelectBoard(b.id); }}
                >
                  <span className="pop-row-title dropdown-item-title">{b.title}</span>
                  <span className="pop-row-meta num">{b.dueDate || (b.currentRevision > 0 ? `v${b.currentRevision}` : 'Draft')}</span>
                </button>
              ))}
            </div>
          )}
        </div>

        <span className="pill-sep" aria-hidden="true" />

        <nav className="pill-group" aria-label="看板导航">
          <button
            type="button"
            className="pill-item"
            aria-expanded={openMenu === 'toc'}
            aria-haspopup="menu"
            onClick={() => toggle('toc')}
          >
            <span>目录</span>
            <span className="pill-count num">{cards.length}</span>
            <Chevron className="pill-chevron" />
          </button>
          {openMenu === 'toc' && (
            <div className="pill-popover" role="menu">
              <div className="pop-sec-label">当前看板目录</div>
              {cards.map((c, idx) => (
                <button
                  key={c.id}
                  type="button"
                  role="menuitem"
                  className="pop-row"
                  onClick={() => { setOpenMenu(null); onJumpTo(c.id); }}
                >
                  <span className="pop-row-title num">{String(idx + 1).padStart(2, '0')} · {c.title}</span>
                  <span className="pop-row-meta">{CARD_TYPE_LABEL[c.type]}</span>
                </button>
              ))}
            </div>
          )}
          {navTargets.map(({ card, label }) => (
            <button key={label} type="button" className="pill-item hide-sm" onClick={() => onJumpTo(card!.id)}>
              <span>{label}</span>
            </button>
          ))}
        </nav>

        <span className="pill-sep" aria-hidden="true" />

        <div className="pill-group" role="group" aria-label="版本切换">
          <button
            type="button"
            className={`pill-item${activeRef === 'draft' ? ' active' : ''}`}
            onClick={() => { setOpenMenu(null); onSelectRef('draft'); }}
          >
            Draft
          </button>
          {hasPublished && (
            <button
              type="button"
              className={`pill-item num${isPublishedView ? ' active' : ''}`}
              aria-expanded={hasMultiRev ? openMenu === 'rev' : undefined}
              onClick={() => (hasMultiRev && isPublishedView ? toggle('rev') : onSelectRef('published'))}
            >
              <span>v{activePublishedNumber}</span>
              {hasMultiRev && <Chevron className="pill-chevron" size={11} onClick={(e) => { e.stopPropagation(); toggle('rev'); }} />}
            </button>
          )}
          {openMenu === 'rev' && hasMultiRev && (
            <div className="pill-popover pill-popover-right dropdown-menu" role="menu">
              <div className="pop-sec-label">历史发布快照</div>
              {currentBoard.revisions.map((rev) => {
                const isLatest = rev.revision === currentBoard.currentRevision;
                const isSelected = (isLatest && activeRef === 'published') || activeRef === rev.revision;
                return (
                  <button
                    key={rev.revision}
                    type="button"
                    role="menuitem"
                    className={`pop-row dropdown-item${isSelected ? ' active' : ''}`}
                    onClick={() => { setOpenMenu(null); onSelectRef(isLatest ? 'published' : rev.revision); }}
                  >
                    <div className="pop-row-stack">
                      <span className="pop-row-title num">v{rev.revision}{isLatest ? ' · 当前发布' : ''}</span>
                      {rev.changelog && <span className="pop-row-sub">{rev.changelog}</span>}
                    </div>
                    <span className="pop-row-meta num">{formatShortTime(rev.createdAt)}</span>
                  </button>
                );
              })}
            </div>
          )}
          {showPublish && (
            <button type="button" className="pill-publish" onClick={onOpenPublish}>发布</button>
          )}
        </div>

        <span className="pill-sep" aria-hidden="true" />

        <div className="pill-group">
          <button
            type="button"
            className="pill-icon-btn"
            data-theme-toggle="true"
            aria-label={theme === 'dark' ? '切换浅色视图' : '切换深色视图'}
            title={theme === 'dark' ? '切换浅色视图' : '切换深色视图'}
            onClick={toggleTheme}
          >
            <svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">
              {theme === 'dark' ? (
                <>
                  <circle cx="8" cy="8" r="3.1" stroke="currentColor" strokeWidth="1.35" />
                  <path d="M8 1.75V3.1M8 12.9v1.35M1.75 8H3.1M12.9 8h1.35M3.58 3.58l.95.95M11.47 11.47l.95.95M12.42 3.58l-.95.95M4.53 11.47l-.95.95" stroke="currentColor" strokeWidth="1.35" strokeLinecap="round" />
                </>
              ) : (
                <path d="M12.6 9.85A5.25 5.25 0 0 1 6.15 3.4a5.25 5.25 0 1 0 6.45 6.45Z" stroke="currentColor" strokeWidth="1.35" strokeLinecap="round" strokeLinejoin="round" />
              )}
            </svg>
          </button>
          {members}
        </div>
      </div>
    </header>
  );
}
