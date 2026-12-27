import type { ActionStatus, ReceiptAction, VerificationStatus } from '../../../src/shared/board.ts';
import type {
  BoardAttachment,
  BoardDetail,
  BoardRef,
  BoardSummary,
  CardUnderstandingState,
  CommentItem,
  PingResponse,
  SessionInfo,
} from '../types/board.ts';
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

async function parseErrorResponse(res: Response): Promise<ApiError> {
  const text = await res.text();
  try {
    const data = JSON.parse(text) as { error?: string; message?: string };
    return new ApiError(res.status, data.error || data.message || `HTTP ${res.status}`);
  } catch {
    return new ApiError(res.status, text || `HTTP ${res.status}`);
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

export const httpClient = {
  async getAuthStatus(): Promise<{ googleEnabled: boolean }> {
    try {
      const res = await fetch('/auth/status', { credentials: 'same-origin' });
      return res.ok ? ((await res.json()) as { googleEnabled: boolean }) : { googleEnabled: false };
    } catch {
      return { googleEnabled: false };
    }
  },
  async logout(): Promise<void> {
    await fetch('/auth/logout', { method: 'POST', credentials: 'same-origin' });
  },
  getSession: (): Promise<SessionInfo> => requestJson('/api/session'),
  listBoards: (project?: string): Promise<BoardSummary[]> =>
    requestJson(`/api/boards${project ? `?project=${encodeURIComponent(project)}` : ''}`),
  getBoard: (boardId: string, ref: BoardRef = 'published'): Promise<BoardDetail> =>
    requestJson(boardUrl(boardId, `?ref=${encodeURIComponent(String(ref))}`)),
  ping: (boardId: string): Promise<PingResponse> => requestJson(boardUrl(boardId, '/ping')),
  markUnderstanding: (
    board: BoardDetail,
    cardId: string,
    key: string,
    understood: boolean,
  ): Promise<CardUnderstandingState> =>
    postBoard(board.id, '/understanding', {
      cardId,
      key,
      understood,
      revision: board.revision,
      draftVersion: board.ref === 'draft' ? board.draftMeta?.draftVersion : undefined,
    }),
  publish: (
    boardId: string,
    payload: { expectedDraftVersion?: number; expectedRevision?: number; changelog?: string },
  ): Promise<BoardDetail> => postBoard(boardId, '/publish', payload),
  rollback: (
    boardId: string,
    payload: { targetRevision: number; mode: 'to_draft' | 'publish'; changelog?: string },
  ): Promise<BoardDetail> => postBoard(boardId, '/rollback', payload),
  recordReceipt: (
    boardId: string,
    payload: {
      revision: number;
      targetId: string;
      action: ReceiptAction;
      note?: string;
      actionStatus?: ActionStatus;
    },
  ): Promise<BoardDetail> => postBoard(boardId, '/receipts', payload),
  recordVerification: (
    boardId: string,
    payload: {
      revision: number;
      entryId: string;
      status: VerificationStatus;
      observed?: string;
      evidenceRef?: string;
    },
  ): Promise<BoardDetail> => postBoard(boardId, '/verifications', payload),
  addComment: (
    boardId: string,
    payload: { revision: number; targetId: string; parentId?: string; body: string; attachmentIds?: string[] },
  ): Promise<CommentItem> => postBoard(boardId, '/comments', payload),
  resolveComment: (
    boardId: string,
    payload: { commentId: string; status: 'resolved' | 'open' },
  ): Promise<CommentItem> => postBoard(boardId, '/comments/resolve', payload),

  async uploadAttachment(boardId: string, file: File, targetId?: string): Promise<BoardAttachment> {
    const body = new FormData();
    body.append('file', file);
    if (targetId) body.append('targetId', targetId);
    const res = await fetch(boardUrl(boardId, '/attachments'), {
      method: 'POST',
      credentials: 'same-origin',
      body,
    });
    if (!res.ok) throw await parseErrorResponse(res);
    return (await res.json()) as BoardAttachment;
  },

  async fetchAttachmentBlobUrl(url: string): Promise<string> {
    const res = await fetch(url, { credentials: 'same-origin' });
    if (!res.ok) throw await parseErrorResponse(res);
    return URL.createObjectURL(await res.blob());
  },

  listMembers: (): Promise<SessionInfo['actor'][]> => requestJson('/api/members'),
};
export type BoardClient = typeof httpClient;
export const accountClient = {
  connections: (): Promise<AgentConnection[]> => requestJson('/api/me/connections'),
  disconnect: (id: string) => requestJson(`/api/me/connections/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  changeToken: (create: boolean): Promise<{ token: string | null }> =>
    requestJson('/api/me/token', { method: create ? 'POST' : 'DELETE' }),
};
