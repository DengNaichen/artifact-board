import type { BoardAttachment } from '../types/board.ts';
import {
  MAX_ATTACHMENT_BYTES,
  IMAGE_MIMES,
  DOC_MIMES,
  supportedAttachment,
} from '../../../src/shared/attachments.ts';
export const ACCEPTED_ATTACHMENT_INPUT = [
  '.png',
  '.jpg',
  '.jpeg',
  '.webp',
  '.gif',
  '.pdf',
  '.csv',
  '.txt',
  '.log',
  '.sql',
  '.md',
  '.json',
  '.zip',
  ...IMAGE_MIMES,
  ...DOC_MIMES,
].join(',');
const FORBIDDEN_MIMES = new Set(['image/svg+xml', 'text/html', 'application/javascript', 'text/javascript']);

export const isImageAttachment = (att: { contentType?: string; filename?: string }): boolean =>
  IMAGE_MIMES.has((att.contentType ?? '').toLowerCase().split(';')[0].trim()) ||
  /\.(png|jpe?g|webp|gif)$/i.test(att.filename ?? '');

export const isSiteAttachmentUri = (uri?: string): boolean =>
  Boolean(uri && /^\/api\/boards\/[^/]+\/attachments\/[^/?#]+$/.test(uri.trim()));

export function validateAttachmentFile(file: File): string | null {
  if (file.size <= 0) return '不能上传空文件';
  if (file.size > MAX_ATTACHMENT_BYTES) return '附件不能超过 10 MB';
  const ct = (file.type || '').toLowerCase().split(';')[0].trim();
  if (FORBIDDEN_MIMES.has(ct) || /\.(svg|html?|m?js|cjs)$/i.test(file.name))
    return '出于安全限制，不支持上传 SVG、HTML 或 JS 文件';
  if (supportedAttachment(ct, file.name)) return null;
  if (!ct && /\.(png|jpe?g|webp|gif|csv|log|sql|json|zip|md|txt|pdf)$/i.test(file.name)) return null;
  return '仅支持 PNG/JPEG/WebP/GIF 截图及 PDF/CSV/TXT/LOG/SQL/MD/JSON/ZIP 文件';
}

export function matchBoardAttachment(
  refValue: string | undefined,
  attachments: BoardAttachment[],
): BoardAttachment | undefined {
  const ref = (refValue ?? '').trim();
  if (!ref || !attachments.length) return undefined;
  return (
    attachments.find((a) => a.url === ref || a.id === ref || a.filename === ref) ??
    attachments.find((a) => ref.includes(a.url) || ref.includes(a.id))
  );
}
