import type {
  ActionStatus, BoardAttachment, BoardDetail, BoardRef, BoardSummary,
  CardUnderstandingState, CommentItem, PingResponse, ReceiptAction, SessionInfo, VerificationStatus,
} from '../types/board';
import { validateAttachmentFile } from '../types/board';
import { demoStore } from './demoStore';

export interface AgentConnection {
  id: string; name: string; host: string; createdAt: number; expiresAt: number;
}

export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export const isDemoMode = (): boolean =>
  typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('demo') === '1';

async function parseErrorResponse(res: Response): Promise<ApiError> {
  try {
    const data = (await res.json()) as { error?: string; message?: string };
    return new ApiError(res.status, data.error || data.message || `HTTP ${res.status}`);
  } catch {
    return new ApiError(res.status, (await res.text().catch(() => '')) || `HTTP ${res.status}`);
  }
}

async function requestJson<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers ?? {});
  if (!headers.has('Content-Type') && init.body) headers.set('Content-Type', 'application/json');
  const res = await fetch(path, { credentials: 'same-origin', ...init, headers });
  if (!res.ok) throw await parseErrorResponse(res);
  return (await res.json()) as T;
}

const boardUrl = (boardId: string, suffix = '') => `/api/boards/${encodeURIComponent(boardId)}${suffix}`;
const postBoard = <T>(boardId: string, suffix: string, payload: unknown) =>
  requestJson<T>(boardUrl(boardId, suffix), { method: 'POST', body: JSON.stringify(payload) });

const MAX_BLOB_CACHE = 80;
const blobCache = new Map<string, string>();
const blobPending = new Map<string, Promise<string>>();
const revokeIfBlob = (url?: string) => { if (url?.startsWith('blob:')) URL.revokeObjectURL(url); };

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

export function revokeAttachmentBlobUrl(url: string): void {
  revokeIfBlob(blobCache.get(url));
  blobCache.delete(url);
}

export function clearAttachmentBlobCache(): void {
  blobCache.forEach(revokeIfBlob);
  blobCache.clear();
  blobPending.clear();
}

if (typeof window !== 'undefined') window.addEventListener('beforeunload', clearAttachmentBlobCache);

export const apiClient = {
  async getAuthStatus(): Promise<{ googleEnabled: boolean }> {
    if (isDemoMode()) return { googleEnabled: false };
    try {
      const res = await fetch('/auth/status', { credentials: 'same-origin' });
      return res.ok ? ((await res.json()) as { googleEnabled: boolean }) : { googleEnabled: false };
    } catch { return { googleEnabled: false }; }
  },
  async logout(): Promise<void> {
    if (!isDemoMode()) await fetch('/auth/logout', { method: 'POST', credentials: 'same-origin' });
  },
  getSession: (): Promise<SessionInfo> =>
    isDemoMode() ? Promise.resolve(demoStore.getSession()) : requestJson('/api/session'),
  listBoards: (project?: string): Promise<BoardSummary[]> =>
    isDemoMode() ? Promise.resolve(demoStore.listBoards()) : requestJson(`/api/boards${project ? `?project=${encodeURIComponent(project)}` : ''}`),
  getBoard: (boardId: string, ref: BoardRef = 'published'): Promise<BoardDetail> =>
    isDemoMode() ? Promise.resolve(demoStore.getBoard(boardId, ref)) : requestJson(boardUrl(boardId, `?ref=${encodeURIComponent(String(ref))}`)),
  ping: (boardId: string): Promise<PingResponse> =>
    isDemoMode() ? Promise.resolve(demoStore.ping(boardId)) : requestJson(boardUrl(boardId, '/ping')),
  markUnderstanding: (board: BoardDetail, cardId: string, key: string, understood: boolean): Promise<CardUnderstandingState> =>
    isDemoMode()
      ? Promise.resolve(demoStore.markUnderstanding(board.id, cardId, key, understood))
      : postBoard(board.id, '/understanding', {
          cardId, key, understood, revision: board.revision,
          draftVersion: board.ref === 'draft' ? board.draftMeta?.draftVersion : undefined,
        }),
  publish: (boardId: string, payload: { expectedDraftVersion?: number; expectedRevision?: number; changelog?: string }): Promise<BoardDetail> =>
    isDemoMode() ? Promise.resolve(demoStore.publish(boardId, payload.changelog)) : postBoard(boardId, '/publish', payload),
  rollback: (boardId: string, payload: { targetRevision: number; mode: 'to_draft' | 'publish'; changelog?: string }): Promise<BoardDetail> =>
    isDemoMode() ? Promise.resolve(demoStore.rollback(boardId, payload.targetRevision)) : postBoard(boardId, '/rollback', payload),
  recordReceipt: (boardId: string, payload: { revision: number; targetId: string; action: ReceiptAction; note?: string; actionStatus?: ActionStatus }, activeRef: BoardRef): Promise<BoardDetail> =>
    isDemoMode() ? Promise.resolve(demoStore.recordReceipt(boardId, payload, activeRef)) : postBoard(boardId, '/receipts', payload),
  recordVerification: (boardId: string, payload: { revision: number; entryId: string; status: VerificationStatus; observed?: string; evidenceRef?: string }, activeRef: BoardRef): Promise<BoardDetail> =>
    isDemoMode() ? Promise.resolve(demoStore.recordVerification(boardId, payload, activeRef)) : postBoard(boardId, '/verifications', payload),
  addComment: (boardId: string, payload: { revision: number; targetId: string; parentId?: string; body: string; attachmentIds?: string[] }): Promise<CommentItem> =>
    isDemoMode() ? Promise.resolve(demoStore.addComment(boardId, payload)) : postBoard(boardId, '/comments', payload),
  resolveComment: (boardId: string, payload: { commentId: string; status: 'resolved' | 'open' }): Promise<CommentItem> =>
    isDemoMode() ? Promise.resolve(demoStore.resolveComment(boardId, payload)) : postBoard(boardId, '/comments/resolve', payload),

  async uploadAttachment(boardId: string, file: File, targetId?: string): Promise<BoardAttachment> {
    const err = validateAttachmentFile(file);
    if (err) throw new ApiError(400, err);
    if (isDemoMode()) return demoStore.uploadAttachment(boardId, file, targetId);
    const body = new FormData();
    body.append('file', file);
    if (targetId) body.append('targetId', targetId);
    const res = await fetch(boardUrl(boardId, '/attachments'), { method: 'POST', credentials: 'same-origin', body });
    if (!res.ok) throw await parseErrorResponse(res);
    return (await res.json()) as BoardAttachment;
  },

  async fetchAttachmentBlobUrl(url: string): Promise<string> {
    const cached = blobCache.get(url);
    if (cached) { blobCache.delete(url); blobCache.set(url, cached); return cached; }
    const existing = blobPending.get(url);
    if (existing) return existing;
    const promise = (async () => {
      if (isDemoMode()) return rememberBlobUrl(url, await demoStore.resolveAttachmentBlobUrl(url));
      const res = await fetch(url, { credentials: 'same-origin' });
      if (!res.ok) throw await parseErrorResponse(res);
      return rememberBlobUrl(url, URL.createObjectURL(await res.blob()));
    })();
    blobPending.set(url, promise);
    try { return await promise; } finally { blobPending.delete(url); }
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

  listMembers: (): Promise<SessionInfo['actor'][]> =>
    isDemoMode()
      ? Promise.resolve([
          demoStore.getSession().actor,
          { id: 'actor-delivery', label: '交付负责人', email: 'delivery@demo.invalid' },
          { id: 'actor-acceptance', label: '验收负责人', email: 'acceptance@demo.invalid' },
          { id: 'actor-reviewer', label: '甲方评审', email: 'reviewer@demo.invalid' },
        ])
      : requestJson('/api/members'),
  connections: (): Promise<AgentConnection[]> => requestJson('/api/me/connections'),
  disconnect: (id: string) => requestJson(`/api/me/connections/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  changeToken: (create: boolean): Promise<{ token: string | null }> =>
    requestJson('/api/me/token', { method: create ? 'POST' : 'DELETE' }),
};
