import { validateAttachmentFile } from '../domain/attachments.ts';
import type { BoardAttachment } from '../types/board.ts';
import { ApiError, httpClient, accountClient } from './httpClient.ts';
import { createDemoClient } from './demoClient.ts';

export const demoMode =
  typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('demo') === '1';
const transport = demoMode ? createDemoClient() : httpClient;
export const account = demoMode ? null : accountClient;
const MAX_BLOB_CACHE = 80;
const blobCache = new Map<string, string>();
const blobPending = new Map<string, Promise<string>>();
const revokeIfBlob = (url?: string) => {
  if (url?.startsWith('blob:')) URL.revokeObjectURL(url);
};

function rememberBlobUrl(url: string, objectUrl: string): string {
  const prev = blobCache.get(url);
  if (prev && prev !== objectUrl) revokeIfBlob(prev);
  blobCache.delete(url);
  blobCache.set(url, objectUrl);
  while (blobCache.size > MAX_BLOB_CACHE) {
    const oldest = blobCache.keys().next().value;
    if (oldest === undefined) break;
    revokeIfBlob(blobCache.get(oldest));
    blobCache.delete(oldest);
  }
  return objectUrl;
}

export function clearAttachmentBlobCache(): void {
  blobCache.forEach(revokeIfBlob);
  blobCache.clear();
  blobPending.clear();
}

if (typeof window !== 'undefined') window.addEventListener('beforeunload', clearAttachmentBlobCache);

export const apiClient = {
  ...transport,
  async uploadAttachment(boardId: string, file: File, targetId?: string): Promise<BoardAttachment> {
    const err = validateAttachmentFile(file);
    if (err) throw new ApiError(400, err);
    return transport.uploadAttachment(boardId, file, targetId);
  },
  async fetchAttachmentBlobUrl(url: string): Promise<string> {
    const cached = blobCache.get(url);
    if (cached) {
      blobCache.delete(url);
      blobCache.set(url, cached);
      return cached;
    }
    const existing = blobPending.get(url);
    if (existing) return existing;
    const promise = transport.fetchAttachmentBlobUrl(url).then((objectUrl) => {
      if (blobPending.get(url) !== promise) {
        revokeIfBlob(objectUrl);
        throw new Error('附件请求已取消');
      }
      return rememberBlobUrl(url, objectUrl);
    });
    blobPending.set(url, promise);
    try {
      return await promise;
    } finally {
      if (blobPending.get(url) === promise) blobPending.delete(url);
    }
  },

  async downloadAttachment(attachment: Pick<BoardAttachment, 'url' | 'filename'>): Promise<void> {
    const link = document.createElement('a');
    link.href = await this.fetchAttachmentBlobUrl(attachment.url);
    link.download = attachment.filename || 'attachment';
    link.rel = 'noopener';
    link.style.display = 'none';
    document.body.appendChild(link);
    link.click();
    link.remove();
  },
};
