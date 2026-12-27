import type { BoardCard, CardSpan } from '../../../src/shared/board.ts';
import { formatActionStatus, formatVerificationStatus } from '../utils/format';

export const ACTION_STATUS_OPTIONS = (['todo', 'in_progress', 'blocked', 'done'] as const).map((value) => ({
  value,
  label: formatActionStatus(value),
}));
export const VERIFY_OPTIONS = (['passed', 'failed', 'blocked', 'untested'] as const).map((value) => ({
  value,
  label: formatVerificationStatus(value),
}));

const DEFAULT_SPANS: Record<BoardCard['type'], CardSpan> = {
  action: 'full',
  verification: 'full',
  agreement: 'wide',
  deliverable: 'narrow',
};
export const resolveCardSpan = (card: BoardCard): CardSpan => card.span ?? DEFAULT_SPANS[card.type];
