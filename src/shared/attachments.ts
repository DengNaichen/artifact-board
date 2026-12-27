export const MAX_ATTACHMENT_BYTES = 10 * 1024 * 1024;
export const IMAGE_MIMES = new Set(['image/png', 'image/jpeg', 'image/webp', 'image/gif']);
export const DOC_MIMES = new Set([
  'application/pdf',
  'text/csv',
  'text/plain',
  'text/markdown',
  'application/json',
  'application/zip',
]);

export function supportedAttachment(type: string, filename: string) {
  return (
    IMAGE_MIMES.has(type) ||
    DOC_MIMES.has(type) ||
    (type === 'application/octet-stream' && /\.(csv|log|sql|json|zip|md|txt|pdf)$/i.test(filename))
  );
}
