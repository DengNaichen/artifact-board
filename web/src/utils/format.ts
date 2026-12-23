import type { ActionStatus, ReceiptAction, VerificationStatus } from '../types/board';

export function formatShortTime(iso?: string | null): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  const hh = String(d.getHours()).padStart(2, '0');
  const min = String(d.getMinutes()).padStart(2, '0');
  return `${mm}/${dd} ${hh}:${min}`;
}

export function formatActionStatus(status: ActionStatus): string {
  switch (status) {
    case 'done':
      return '已完成';
    case 'in_progress':
      return '进行中';
    case 'blocked':
      return '阻塞';
    case 'todo':
    default:
      return '待开始';
  }
}

export function formatVerificationStatus(status: VerificationStatus): string {
  switch (status) {
    case 'passed':
      return '已通过';
    case 'failed':
      return '未通过';
    case 'blocked':
      return '阻塞';
    case 'untested':
    default:
      return '未测';
  }
}

export function formatReceiptAction(action: ReceiptAction): string {
  switch (action) {
    case 'approved':
      return '已确认';
    case 'accepted':
      return '已签收';
    case 'changes_requested':
      return '需修改';
    case 'waived':
      return '已豁免';
    case 'submitted':
    default:
      return '已提交';
  }
}

export function formatRoleLabel(role: string): string {
  switch (role) {
    case 'owner':
      return 'Owner';
    case 'editor':
      return 'Editor';
    case 'reviewer':
      return 'Reviewer';
    case 'viewer':
      return 'Viewer';
    default:
      return role;
  }
}

export function formatFileSize(bytes?: number): string {
  if (!bytes || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb < 10 ? kb.toFixed(1) : Math.round(kb)} KB`;
  const mb = kb / 1024;
  return `${mb.toFixed(1)} MB`;
}
