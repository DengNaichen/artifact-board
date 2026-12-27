import { useState } from 'react';
import type { ActionStatus, ReceiptAction, VerificationStatus } from '../../../src/shared/board.ts';
import type { BoardAttachment } from '../types/board';
import { ApiError } from '../api/httpClient';
import { apiClient } from '../api/client';
import type { useBoardSession } from './useBoardSession';
import type { useFeedback } from './useFeedback';

export function useBoardActions(
  { board, activeRef, setBoard, refresh, applyUpdate, applyRevision }: ReturnType<typeof useBoardSession>,
  { showToast, run }: ReturnType<typeof useFeedback>,
) {
  const [publishOpen, setPublishOpen] = useState(false);
  const [rollingBack, setRollingBack] = useState(false);
  const isHistoricalReadOnly =
    board !== null && typeof activeRef === 'number' && activeRef < board.currentRevision;
  const rev = board ? board.revision || board.currentRevision : 0;
  const handleUnderstanding = async (cardId: string, key: string, understood: boolean) => {
    if (!board || isHistoricalReadOnly) return;
    try {
      const state = await apiClient.markUnderstanding(board, cardId, key, understood);
      setBoard((cur) =>
        cur?.id === board.id &&
        cur.understandings?.[cardId]?.key === key &&
        cur.ref === board.ref &&
        cur.revision === board.revision
          ? { ...cur, understandings: { ...cur.understandings, [cardId]: state } }
          : cur,
      );
    } catch (err) {
      showToast(
        err instanceof ApiError && err.status === 409
          ? '卡片已更新，请重新阅读后再标记。'
          : '未能更新理解标记，请重试。',
      );
    }
  };
  const handleToggleActionStatus = async (
    itemId: string,
    nextStatus: ActionStatus,
    note?: string,
    rethrow = false,
  ) => {
    if (board)
      await run(
        async () =>
          applyUpdate(
            await apiClient.recordReceipt(board.id, {
              revision: rev,
              targetId: itemId,
              action: 'submitted',
              actionStatus: nextStatus,
              note: note?.trim() || undefined,
            }),
          ),
        '更新行动项状态失败',
        '已更新行动状态',
        rethrow,
      );
  };
  const handleSubmitReceipt = async (targetId: string, action: ReceiptAction, note: string) => {
    if (board)
      await run(
        async () =>
          applyUpdate(
            await apiClient.recordReceipt(board.id, { revision: rev, targetId, action, note: note || undefined }),
          ),
        '提交回执失败',
        '已记录具名回执',
        true,
      );
  };
  const handleSubmitVerification = async (
    entryId: string,
    p: { status: VerificationStatus; observed: string; evidenceRef: string },
  ) => {
    if (board)
      await run(
        async () =>
          applyUpdate(
            await apiClient.recordVerification(board.id, {
              revision: rev,
              entryId,
              status: p.status,
              observed: p.observed,
              evidenceRef: p.evidenceRef || undefined,
            }),
          ),
        '提交核验记录失败',
        '已更新核验记录',
        true,
      );
  };
  const handleAddComment = async (targetId: string, body: string, parentId?: string, attachmentIds?: string[]) => {
    if (board)
      await run(
        async () => {
          await apiClient.addComment(board.id, { revision: rev, targetId, parentId, body, attachmentIds });
          await refresh();
        },
        '发送批注失败',
        parentId ? '已回复批注' : '已添加批注',
      );
  };
  const handleResolveComment = async (commentId: string, status: 'resolved' | 'open') => {
    if (board)
      await run(
        async () => {
          await apiClient.resolveComment(board.id, { commentId, status });
          await refresh();
        },
        '更新批注状态失败',
        status === 'resolved' ? '已标记为已解决' : '已重新打开批注',
      );
  };
  const handleUploadAttachment = async (file: File, targetId: string): Promise<BoardAttachment> => {
    if (!board) throw new Error('当前未加载看板');
    return (await run(
      async () => {
        const uploaded = await apiClient.uploadAttachment(board.id, file, targetId);
        setBoard((prev) =>
          prev?.id === board.id && !prev.attachments?.some((a) => a.id === uploaded.id)
            ? { ...prev, attachments: [uploaded, ...(prev.attachments ?? [])] }
            : prev,
        );
        return uploaded;
      },
      '上传附件失败',
      (u) => `已上传：${u.filename}`,
      true,
    ))!;
  };
  const handleDownloadAttachment = (item: Pick<BoardAttachment, 'url' | 'filename'>) =>
    run(() => apiClient.downloadAttachment(item), '下载附件失败');
  const handlePublish = async (changelog: string) => {
    if (!board) return;
    await run(
      async () => {
        const published = await applyRevision(
          apiClient.publish(board.id, {
            expectedDraftVersion: board.draftMeta?.draftVersion,
            expectedRevision: board.currentRevision,
            changelog: changelog || undefined,
          }),
          'published',
        );
        setPublishOpen(false);
        return published;
      },
      '发布失败',
      (p) => `已发布不可变快照 v${p.currentRevision}`,
    );
  };
  const handleRollbackToDraft = async () => {
    if (!board || rollingBack) return;
    setRollingBack(true);
    try {
      await run(
        async () => {
          await applyRevision(
            apiClient.rollback(board.id, {
              targetRevision: board.revision,
              mode: 'to_draft',
              changelog: `从 v${board.revision} 回滚到草稿`,
            }),
            'draft',
          );
        },
        '回滚失败',
        `已将 v${board.revision} 内容回滚至草稿`,
      );
    } finally {
      setRollingBack(false);
    }
  };
  return {
    rev,
    isHistoricalReadOnly,
    publishOpen,
    setPublishOpen,
    rollingBack,
    handleUnderstanding,
    handleToggleActionStatus,
    handleSubmitReceipt,
    handleSubmitVerification,
    handleAddComment,
    handleResolveComment,
    handleUploadAttachment,
    handleDownloadAttachment,
    handlePublish,
    handleRollbackToDraft,
  };
}
