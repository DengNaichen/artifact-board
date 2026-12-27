import { useState, useCallback, useEffect, useRef } from 'react';
import { apiClient, clearAttachmentBlobCache, demoMode } from '../api/client';
import { ApiError } from '../api/httpClient';
import type { BoardDetail, BoardRef, BoardSummary, SessionInfo } from '../types/board';
const defaultRefOf = (s?: BoardSummary): BoardRef =>
  s?.currentRevision && !s.hasUnpublishedChanges ? 'published' : 'draft';

export function useBoardSession() {
  const [session, setSession] = useState<SessionInfo | null>(null);
  const [boards, setBoards] = useState<BoardSummary[]>([]);
  const [board, setBoard] = useState<BoardDetail | null>(null);
  const [activeRef, setActiveRef] = useState<BoardRef>('draft');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [auth, setAuth] = useState({ required: false, googleEnabled: false, nonce: 0 });

  const navigation = useRef(0);
  const loadBoard = useCallback(async (id: string, ref: BoardRef) => {
    const request = ++navigation.current;
    const detail = await apiClient.getBoard(id, ref);
    if (request !== navigation.current) return;
    setBoard(detail);
    setActiveRef(ref);
    return detail;
  }, []);

  const selectBoard = (id: string) => loadBoard(id, defaultRefOf(boards.find((b) => b.id === id)));
  function applyUpdate(detail: BoardDetail) {
    if (!board) return;
    setBoard((current) =>
      current?.id === board.id && current.ref === board.ref && current.revision === board.revision
        ? detail
        : current,
    );
  }
  const refresh = async () => {
    if (!board) return;
    const token = navigation.current;
    const detail = await apiClient.getBoard(board.id, activeRef);
    if (token === navigation.current) applyUpdate(detail);
  };
  useEffect(() => {
    let cancelled = false;
    (async () => {
      setLoading(true);
      setError(null);
      setAuth((a) => ({ ...a, required: false }));
      try {
        const sess = await apiClient.getSession();
        if (cancelled) return;
        setSession(sess);
        const list = await apiClient.listBoards();
        if (cancelled) return;
        setBoards(list);
        if (!list.length) {
          setBoard(null);
          return;
        }
        const requested = new URLSearchParams(window.location.search).get('board');
        const initial = list.find((i) => i.id === requested) ?? list[0],
          ref = defaultRefOf(initial);
        const detail = await apiClient.getBoard(initial.id, ref);
        if (!cancelled) {
          setBoard(detail);
          setActiveRef(ref);
        }
      } catch (err) {
        if (cancelled) return;
        if (err instanceof ApiError && err.status === 401) {
          const { googleEnabled } = await apiClient.getAuthStatus();
          if (!cancelled) setAuth((a) => ({ ...a, required: true, googleEnabled }));
        } else
          setError(
            err instanceof ApiError && err.status === 403
              ? '无法访问工作区，请重新登录。'
              : err instanceof Error
                ? err.message
                : '无法连接 Artifact Board 服务',
          );
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [auth.nonce]);

  useEffect(() => {
    if (!board?.id || demoMode) return;
    const url = new URL(window.location.href);
    url.searchParams.set('board', board.id);
    window.history.replaceState(null, '', url);
  }, [board?.id]);

  const boardId = board?.id;
  useEffect(() => {
    if (!boardId || demoMode) return;
    let active = true;
    let busy = false;
    let signature: string | undefined;
    const timer = window.setInterval(async () => {
      if (busy) return;
      busy = true;
      try {
        const res = await apiClient.ping(boardId);
        if (!active) return;
        const next = JSON.stringify([res.currentRevision, res.draftVersion, res.lastEventId]);
        if (signature !== undefined && signature !== next) {
          const detail = await apiClient.getBoard(boardId, activeRef);
          if (!active) return;
          setBoard(detail);
          apiClient
            .listBoards()
            .then((list) => {
              if (active) setBoards(list);
            })
            .catch(() => {});
        }
        signature = next;
      } catch (err) {
        if (active && err instanceof ApiError && err.status === 401) window.location.reload();
      } finally {
        busy = false;
      }
    }, 3000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [boardId, activeRef]);

  async function applyRevision(result: Promise<BoardDetail>, ref: BoardRef) {
    const view = navigation.current;
    const detail = await result;
    if (view !== navigation.current) return detail;
    const request = ++navigation.current;
    setBoard(detail);
    setActiveRef(ref);
    apiClient
      .listBoards()
      .then((list) => {
        if (request === navigation.current) setBoards(list);
      })
      .catch(() => {});
    return detail;
  }
  const handleLogout = async () => {
    await apiClient.logout();
    navigation.current++;
    clearAttachmentBlobCache();
    setSession(null);
    setBoard(null);
    setBoards([]);
    setAuth((a) => ({ ...a, nonce: a.nonce + 1 }));
  };

  return {
    session,
    board,
    boards,
    activeRef,
    loading,
    error,
    auth,
    setBoard,
    selectBoard,
    loadBoard,
    refresh,
    applyUpdate,
    applyRevision,
    handleLogout,
  };
}
