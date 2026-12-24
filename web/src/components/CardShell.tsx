import { CardUnderstanding } from './CardUnderstanding';
import type { ReactNode } from 'react';
import type { BoardCard, CardSpan } from '../types/board';

interface CardShellProps {
  cardId: string;
  cardIndex?: number;
  cardType?: BoardCard['type'];
  title: string;
  subtitle?: string;
  span: CardSpan;
  commentCount: number;
  isDrawerActive: boolean;
  headerRightExtra?: ReactNode;
  onToggleDrawer: (cardId: string) => void;
  children: ReactNode;
}

export function CardShell({
  cardId,
  cardIndex,
  cardType,
  title,
  subtitle,
  span,
  commentCount,
  isDrawerActive,
  headerRightExtra,
  onToggleDrawer,
  children,
}: CardShellProps) {
  const indexVariant =
    cardType === 'agreement'
      ? ' agree'
      : cardType === 'action'
        ? ' action'
        : cardType === 'verification'
          ? ' verify'
          : '';

  return (
    <section
      id={cardId}
      className={`card span-${span}${isDrawerActive ? ' comment-active' : ''}`}
      data-card-id={cardId}
    >
      <div className="card-head">
        <div className="card-head-left">
          <div className="card-title-row">
            {typeof cardIndex === 'number' && (
              <span className={`card-index num${indexVariant}`}>
                {String(cardIndex).padStart(2, '0')}
              </span>
            )}
            <h2 className="card-title">{title}</h2>
          </div>
          {subtitle && <span className="card-meta">{subtitle}</span>}
        </div>
        <div className="card-head-right">
          {headerRightExtra}
          <button
            type="button"
            className="comment-btn num"
            data-open-drawer={cardId}
            aria-expanded={isDrawerActive}
            onClick={() => onToggleDrawer(cardId)}
          >
            <span>批注</span>
            <span>{commentCount}</span>
          </button>
        </div>
      </div>
      <div className="card-body">{children}</div>
      <CardUnderstanding cardId={cardId} />
    </section>
  );
}
