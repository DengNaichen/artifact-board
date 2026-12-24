import type {
  ActionStatus,
  BoardAttachment,
  BoardDetail,
  BoardRef,
  BoardSummary,
  CardUnderstandingState,
  CommentItem,
  PingResponse,
  ReceiptAction,
  SessionInfo,
  VerificationStatus,
} from '../types/board';
import { validateAttachmentFile } from '../types/board';
import { demoStore } from './demoStore';

export interface AgentConnection {
  id: string;
  name: string;
  host: string;
  createdAt: number;
  expiresAt: number;
}

export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export function isDemoMode(): boolean {
  if (typeof window === 'undefined') return false;
  const params = new URLSearchParams(window.location.search);
  return params.get('demo') === '1';
}

async function parseErrorResponse(res: Response): Promise<ApiError> {
  let message = `HTTP ${res.status}`;
  try {
    const data = (await res.json()) as { error?: string; message?: string };
    message = data.error || data.message || message;
  } catch {
    const text = await res.text().catch(() => '');
    if (text) message = text;
  }
  return new ApiError(res.status, message);
}

async function requestJson<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers ?? {});
  if (!headers.has('Content-Type') && init.body) {
    headers.set('Content-Type', 'application/json');
  }

  const res = await fetch(path, { credentials: 'same-origin', ...init, headers });
  if (!res.ok) {
    throw await parseErrorResponse(res);
  }
  return (await res.json()) as T;
}

const MAX_BLOB_CACHE_SIZE = 80;
const blobUrlCache = new Map<string, string>();
const blobPendingCache = new Map<string, Promise<string>>();

function rememberBlobUrl(url: string, objectUrl: string): string {
  if (blobUrlCache.has(url)) {
    const prev = blobUrlCache.get(url)!;
    if (prev !== objectUrl && prev.startsWith('blob:')) {
      URL.revokeObjectURL(prev);
    }
    blobUrlCache.delete(url);
  }
  blobUrlCache.set(url, objectUrl);
  while (blobUrlCache.size > MAX_BLOB_CACHE_SIZE) {
    const oldestKey = blobUrlCache.keys().next().value;
    if (oldestKey === undefined) break;
    const oldestVal = blobUrlCache.get(oldestKey);
    blobUrlCache.delete(oldestKey);
    if (oldestVal && oldestVal.startsWith('blob:')) {
      URL.revokeObjectURL(oldestVal);
    }
  }
  return objectUrl;
}

export function revokeAttachmentBlobUrl(url: string): void {
  const existing = blobUrlCache.get(url);
  if (existing && existing.startsWith('blob:')) {
    URL.revokeObjectURL(existing);
  }
  blobUrlCache.delete(url);
}

export function clearAttachmentBlobCache(): void {
  for (const val of blobUrlCache.values()) {
    if (val.startsWith('blob:')) {
      URL.revokeObjectURL(val);
    }
  }
  blobUrlCache.clear();
  blobPendingCache.clear();
}

if (typeof window !== 'undefined') {
  window.addEventListener('beforeunload', () => {
    clearAttachmentBlobCache();
  });
}

export const apiClient = {
  async getAuthStatus(): Promise<{ googleEnabled: boolean }> {
    if (isDemoMode()) return { googleEnabled: false };
    try {
      const res = await fetch('/auth/status', { credentials: 'same-origin' });
      if (!res.ok) return { googleEnabled: false };
      return (await res.json()) as { googleEnabled: boolean };
    } catch {
      return { googleEnabled: false };
    }
  },

  async logout(): Promise<void> {
    if (isDemoMode()) return;
    await fetch('/auth/logout', { method: 'POST', credentials: 'same-origin' });
  },

  async getSession(): Promise<SessionInfo> {
    if (isDemoMode()) return demoStore.getSession();
    return requestJson<SessionInfo>('/api/session');
  },

  async listBoards(project?: string): Promise<BoardSummary[]> {
    if (isDemoMode()) return demoStore.listBoards();
    const qs = project ? `?project=${encodeURIComponent(project)}` : '';
    return requestJson<BoardSummary[]>(`/api/boards${qs}`);
  },

  async getBoard(boardId: string, ref: BoardRef = 'published'): Promise<BoardDetail> {
    if (isDemoMode()) return demoStore.getBoard(boardId, ref);
    const qs = `?ref=${encodeURIComponent(String(ref))}`;
    return requestJson<BoardDetail>(`/api/boards/${encodeURIComponent(boardId)}${qs}`);
  },

  async ping(boardId: string): Promise<PingResponse> {
    if (isDemoMode()) return demoStore.ping(boardId);
    return requestJson<PingResponse>(`/api/boards/${encodeURIComponent(boardId)}/ping`);
  },

  async markUnderstanding(board: BoardDetail, cardId: string, key: string, understood: boolean) {
    if (isDemoMode()) return demoStore.markUnderstanding(board.id, cardId, key, understood);
    return requestJson<CardUnderstandingState>(`/api/boards/${encodeURIComponent(board.id)}/understanding`, {
      method: 'POST',
      body: JSON.stringify({
        cardId, key, understood, revision: board.revision,
        draftVersion: board.ref === 'draft' ? board.draftMeta?.draftVersion : undefined,
      }),
    });
  },

  async publish(
    boardId: string,
    payload: { expectedDraftVersion?: number; expectedRevision?: number; changelog?: string },
  ): Promise<BoardDetail> {
    if (isDemoMode()) return demoStore.publish(boardId, payload.changelog);
    return requestJson<BoardDetail>(`/api/boards/${encodeURIComponent(boardId)}/publish`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  async rollback(
    boardId: string,
    payload: { targetRevision: number; mode: 'to_draft' | 'publish'; changelog?: string },
  ): Promise<BoardDetail> {
    if (isDemoMode()) return demoStore.rollback(boardId, payload.targetRevision);
    return requestJson<BoardDetail>(`/api/boards/${encodeURIComponent(boardId)}/rollback`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  async recordReceipt(
    boardId: string,
    payload: {
      revision: number;
      targetId: string;
      action: ReceiptAction;
      note?: string;
      actionStatus?: ActionStatus;
    },
    activeRef: BoardRef,
  ): Promise<BoardDetail> {
    if (isDemoMode()) return demoStore.recordReceipt(boardId, payload, activeRef);
    return requestJson<BoardDetail>(`/api/boards/${encodeURIComponent(boardId)}/receipts`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  async recordVerification(
    boardId: string,
    payload: {
      revision: number;
      entryId: string;
      status: VerificationStatus;
      observed?: string;
      evidenceRef?: string;
    },
    activeRef: BoardRef,
  ): Promise<BoardDetail> {
    if (isDemoMode()) return demoStore.recordVerification(boardId, payload, activeRef);
    return requestJson<BoardDetail>(`/api/boards/${encodeURIComponent(boardId)}/verifications`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  async addComment(
    boardId: string,
    payload: {
      revision: number;
      targetId: string;
      parentId?: string;
      body: string;
      attachmentIds?: string[];
    },
  ): Promise<CommentItem> {
    if (isDemoMode()) return demoStore.addComment(boardId, payload);
    return requestJson<CommentItem>(`/api/boards/${encodeURIComponent(boardId)}/comments`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  async uploadAttachment(
    boardId: string,
    file: File,
    targetId?: string,
  ): Promise<BoardAttachment> {
    const validationError = validateAttachmentFile(file);
    if (validationError) {
      throw new ApiError(400, validationError);
    }
    if (isDemoMode()) {
      return demoStore.uploadAttachment(boardId, file, targetId);
    }
    const headers = new Headers();
    const formData = new FormData();
    formData.append('file', file);
    if (targetId) {
      formData.append('targetId', targetId);
    }
    const res = await fetch(`/api/boards/${encodeURIComponent(boardId)}/attachments`, {
      method: 'POST',
      credentials: 'same-origin',
      headers,
      body: formData,
    });
    if (!res.ok) {
      throw await parseErrorResponse(res);
    }
    return (await res.json()) as BoardAttachment;
  },

  async fetchAttachmentBlobUrl(url: string): Promise<string> {
    const cached = blobUrlCache.get(url);
    if (cached) {
      blobUrlCache.delete(url);
      blobUrlCache.set(url, cached);
      return cached;
    }
    const inFlight = blobPendingCache.get(url);
    if (inFlight) return inFlight;

    const promise = (async () => {
      if (isDemoMode()) {
        const resolved = await demoStore.resolveAttachmentBlobUrl(url);
        return rememberBlobUrl(url, resolved);
      }
      const headers = new Headers();
      const res = await fetch(url, { credentials: 'same-origin', headers });
      if (!res.ok) {
        throw await parseErrorResponse(res);
      }
      const blob = await res.blob();
      const objectUrl = URL.createObjectURL(blob);
      return rememberBlobUrl(url, objectUrl);
    })();

    blobPendingCache.set(url, promise);
    try {
      return await promise;
    } finally {
      blobPendingCache.delete(url);
    }
  },

  async downloadAttachment(
    attachment: Pick<BoardAttachment, 'url' | 'filename'>,
  ): Promise<void> {
    const blobUrl = await this.fetchAttachmentBlobUrl(attachment.url);
    const link = document.createElement('a');
    link.href = blobUrl;
    link.download = attachment.filename || 'attachment';
    link.rel = 'noopener';
    link.style.display = 'none';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  },

  async resolveComment(
    boardId: string,
    payload: { commentId: string; status: 'resolved' | 'open' },
  ): Promise<CommentItem> {
    if (isDemoMode()) return demoStore.resolveComment(boardId, payload);
    return requestJson<CommentItem>(`/api/boards/${encodeURIComponent(boardId)}/comments/resolve`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  async listMembers(): Promise<SessionInfo['actor'][]> {
    if (isDemoMode()) return [
      demoStore.getSession().actor,
      { id: 'actor-delivery', label: '交付负责人', email: 'delivery@demo.invalid' },
      { id: 'actor-acceptance', label: '验收负责人', email: 'acceptance@demo.invalid' },
      { id: 'actor-reviewer', label: '甲方评审', email: 'reviewer@demo.invalid' },
    ];
    return requestJson('/api/members');
  },

  async connections(): Promise<AgentConnection[]> {
    return requestJson('/api/me/connections');
  },

  async disconnect(id: string) {
    return requestJson('/api/me/connections/' + encodeURIComponent(id), { method: 'DELETE' });
  },

  async changeToken(create: boolean): Promise<{ token: string | null }> {
    return requestJson('/api/me/token', { method: create ? 'POST' : 'DELETE' });
  },
};
