import { decode } from '../core/storage.js';

export const commentView = (r) => ({
  id: r.id,
  boardId: r.board_id,
  targetId: r.target_id,
  parentId: r.parent_id,
  revision: r.revision,
  body: r.body,
  attachmentIds: decode(r.attachment_ids),
  actorId: r.actor_id,
  actorLabel: r.actor_label,
  status: r.status,
  resolvedBy: r.resolved_by,
  resolvedAt: r.resolved_at,
  createdAt: r.created_at,
});
export const attachmentView = (r) => ({
  id: r.id,
  boardId: r.board_id,
  targetId: r.target_id,
  filename: r.filename,
  contentType: r.content_type,
  sizeBytes: r.size_bytes,
  sha256: r.sha256,
  actorId: r.actor_id,
  actorLabel: r.actor_label,
  createdAt: r.created_at,
  url: `/api/boards/${r.board_id}/attachments/${r.id}`,
});
export const agentContextSummaryView = (r) => ({
  targetId: r.target_id,
  key: r.context_key,
  summary: r.summary,
  revision: r.revision,
  sizeBytes: r.size_bytes,
  actorId: r.actor_id,
  actorLabel: r.actor_label,
  createdAt: r.created_at,
  updatedAt: r.updated_at,
});
