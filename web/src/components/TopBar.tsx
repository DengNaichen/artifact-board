import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { BoardDetail, BoardRef, BoardSummary } from '../types/board';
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

const Chevron = ({ className, size, onClick }: { className?: string; size?: number; onClick?: (e: React.MouseEvent) => void }) => (
  <svg className={className} width={size} height={size} viewBox="0 0 16 16" fill="none" aria-hidden="true" onClick={onClick}>
    <path d="M4 6l4 4 4-4" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

export function TopBar({ boards, currentBoard, activeRef, members, onSelectBoard, onSelectRef, onJumpTo, onOpenPublish }: TopBarProps) {
  const { theme, toggleTheme } = useTheme();
  const [openMenu, setOpenMenu] = useState<'board' | 'toc' | 'rev' | null>(null);
  const headerRef = useRef<HTMLElement>(null);

  useEffect(() => {
    const onDown = (e: MouseEvent) => { if (!headerRef.current?.contains(e.target as Node)) setOpenMenu(null); };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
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
    { card: cards.find((c) => c.type === 'agreement'), count: pulse.agreementSummary.total, label: '约定' },
    { card: cards.find((c) => c.type === 'action'), count: pulse.actionSummary.total, label: '行动' },
    { card: cards.find((c) => c.type === 'verification'), count: pulse.verificationSummary.total, label: '核验' },
  ].filter((t) => t.card && t.count > 0);

  return (
    <header className="topbar" ref={headerRef}>
      <div className="topbar-inner">
        <div className="topbar-left">
          <span className="brand-badge" aria-hidden="true">Y</span>
          <button type="button" className="board-trigger" aria-expanded={openMenu === 'board'} aria-haspopup="menu" onClick={() => toggle('board')}>
            <span className="board-trigger-text">{currentBoard.document.title}</span>
            <Chevron className="board-chevron" />
          </button>
          {openMenu === 'board' && (
            <div className="dropdown-menu" role="menu">
              <div className="dropdown-label">切换任务 Board</div>
              {boards.map((b) => (
                <button key={b.id} type="button" role="menuitem" className={`dropdown-item${b.id === currentBoard.id ? ' active' : ''}`}
                  onClick={() => { setOpenMenu(null); if (b.id !== currentBoard.id) onSelectBoard(b.id); }}>
                  <span className="dropdown-item-title">{b.title}</span>
                  <span className="dropdown-item-meta num">{b.dueDate || (b.currentRevision > 0 ? `v${b.currentRevision}` : 'Draft')}</span>
                </button>
              ))}
            </div>
          )}
        </div>

        <nav className="topbar-center" aria-label="看板导航">
          <div className="toc-wrap">
            <button type="button" className="nav-chip" aria-expanded={openMenu === 'toc'} onClick={() => toggle('toc')}>
              <strong>目录</strong><span className="num">{cards.length}</span><span aria-hidden="true">▾</span>
            </button>
            {openMenu === 'toc' && (
              <div className="toc-popover" role="menu">
                {cards.map((c, idx) => (
                  <button key={c.id} type="button" role="menuitem" className="toc-item" onClick={() => { setOpenMenu(null); onJumpTo(c.id); }}>
                    <span className="toc-num">{String(idx + 1).padStart(2, '0')}</span>
                    <span className="toc-text">{c.title}</span>
                  </button>
                ))}
              </div>
            )}
          </div>
          {navTargets.map(({ card, label }) => (
            <button key={label} type="button" className="nav-chip hide-sm num" onClick={() => onJumpTo(card!.id)}>
              <span>{label}</span>
            </button>
          ))}
        </nav>

        <div className="topbar-right">
          <div className="ver-switch" role="group" aria-label="版本切换">
            <button type="button" className={`ver-opt${activeRef === 'draft' ? ' active' : ''}`}
              onClick={() => { setOpenMenu(null); onSelectRef('draft'); }}>Draft</button>
            {hasPublished && (
              <button type="button" className={`ver-opt num${isPublishedView ? ' active' : ''}`}
                aria-expanded={hasMultiRev ? openMenu === 'rev' : undefined}
                onClick={() => (hasMultiRev && isPublishedView ? toggle('rev') : onSelectRef('published'))}>
                <span>v{activePublishedNumber}</span>
                {hasMultiRev && <Chevron size={11} onClick={(e) => { e.stopPropagation(); toggle('rev'); }} />}
              </button>
            )}
            {openMenu === 'rev' && hasMultiRev && (
              <div className="dropdown-menu dropdown-menu-right" role="menu">
                <div className="dropdown-label">历史发布快照</div>
                {currentBoard.revisions.map((rev) => {
                  const isLatest = rev.revision === currentBoard.currentRevision;
                  const isSelected = (isLatest && activeRef === 'published') || activeRef === rev.revision;
                  return (
                    <button key={rev.revision} type="button" role="menuitem" className={`dropdown-item${isSelected ? ' active' : ''}`}
                      onClick={() => { setOpenMenu(null); onSelectRef(isLatest ? 'published' : rev.revision); }}>
                      <div style={{ minWidth: 0 }}>
                        <div className="dropdown-item-title num">v{rev.revision}{isLatest ? ' · 当前发布' : ''}</div>
                        {rev.changelog && <div className="dropdown-item-sub">{rev.changelog}</div>}
                      </div>
                      <span className="dropdown-item-meta num">{formatShortTime(rev.createdAt)}</span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          <button type="button" className="theme-toggle-btn" data-theme-toggle="true"
            aria-label={theme === 'dark' ? '切换浅色视图' : '切换深色视图'}
            title={theme === 'dark' ? '切换浅色视图' : '切换深色视图'} onClick={toggleTheme}>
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
          {showPublish && <button type="button" className="btn-publish" onClick={onOpenPublish}>发布</button>}
        </div>
      </div>
    </header>
  );
}
