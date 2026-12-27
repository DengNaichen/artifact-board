import type { ActionStatus, ReceiptAction, VerificationStatus } from '../../../src/shared/board.ts';

const pad2 = (n: number) => String(n).padStart(2, '0');
export function formatShortTime(iso?: string | null): string {
  if (!iso) return '';
  const d = new Date(iso);
  return Number.isNaN(d.getTime())
    ? iso
    : `${pad2(d.getMonth() + 1)}/${pad2(d.getDate())} ${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}

const ACTION_LABELS: Record<ActionStatus, string> = { done: '已完成', in_progress: '进行中', blocked: '阻塞', todo: '待开始' };
const VERIFY_LABELS: Record<VerificationStatus, string> = { passed: '已通过', failed: '未通过', blocked: '阻塞', untested: '未测' };
const RECEIPT_LABELS: Record<ReceiptAction, string> = { approved: '已确认', accepted: '已签收', changes_requested: '需修改', waived: '已豁免', submitted: '已提交' };

export const formatActionStatus = (s: ActionStatus) => ACTION_LABELS[s] ?? '待开始';
export const formatVerificationStatus = (s: VerificationStatus) => VERIFY_LABELS[s] ?? '未测';
export const formatReceiptAction = (a: ReceiptAction) => RECEIPT_LABELS[a] ?? '已提交';

export function formatFileSize(bytes?: number): string {
  if (!bytes || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  return kb < 1024 ? `${kb < 10 ? kb.toFixed(1) : Math.round(kb)} KB` : `${(kb / 1024).toFixed(1)} MB`;
}
