import type { ActionState, BoardDocument, Pulse, Receipt, VerificationState } from '../../../src/shared/board.ts';
export interface Member {
  id: string;
  label: string;
  email: string;
  alias?: string | null;
  profileName?: string;
  picture?: string | null;
}
export type BoardRef = 'published' | 'draft' | number;
export interface BoardSummary {
  id: string;
  project: string;
  title: string;
  summary?: string;
  owner?: string;
  ownerId?: string;
  dueDate?: string;
  currentRevision: number;
  hasDraft: boolean;
  hasUnpublishedChanges: boolean;
  draftVersion: number;
  cardCount: number;
  pulse: Pulse;
  updatedAt: string;
}
export interface BoardAttachment {
  id: string;
  boardId: string;
  targetId: string;
  filename: string;
  contentType: string;
  sizeBytes: number;
  sha256: string;
  actorId: string;
  actorLabel: string;
  createdAt: string;
  url: string;
}
export interface CommentItem {
  id: string;
  boardId: string;
  targetId: string;
  parentId: string | null;
  revision: number;
  body: string;
  actorId: string;
  actorLabel: string;
  status: 'open' | 'resolved';
  resolvedBy: string | null;
  resolvedAt: string | null;
  attachmentIds?: string[];
  createdAt: string;
}
export interface RevisionMeta {
  revision: number;
  revisionId: string;
  changelog?: string;
  actorId?: string | null;
  actorLabel?: string;
  createdAt: string;
}
export interface DraftMeta {
  baseRevision: number;
  draftVersion: number;
  hasUnpublishedChanges: boolean;
  actorId?: string | null;
  actorLabel?: string;
  updatedAt: string;
}
export interface CardUnderstandingState {
  key: string;
  people: Array<{ actorId: string; label: string; picture?: string | null; createdAt: string }>;
}
export interface SessionInfo {
  actor: Member;
}
export interface PingResponse {
  currentRevision: number;
  draftVersion: number;
  hasUnpublishedChanges: boolean;
  lastEventId: string | number | null;
  updatedAt: string;
}
export interface BoardDetail {
  id: string;
  project: string;
  ref: BoardRef | string;
  revision: number;
  currentRevision: number;
  revisionId: string | null;
  document: BoardDocument;
  pulse: Pulse;
  actionStates: Record<string, ActionState>;
  verifications: Record<string, VerificationState>;
  receipts: Record<string, Receipt[]>;
  comments: CommentItem[];
  commentCounts: Record<string, number>;
  attachments?: BoardAttachment[];
  revisions: RevisionMeta[];
  history?: unknown[];
  draftMeta?: DraftMeta | null;
  understandings?: Record<string, CardUnderstandingState>;
  createdBy?: { id: string; label: string } | null;
  recipients?: Array<{ id: string; label: string | null }>;
  legacySignerIds?: Record<string, string>;
  canInteract: boolean;
  createdAt: string;
  updatedAt: string;
  a2ui?: unknown[];
}
