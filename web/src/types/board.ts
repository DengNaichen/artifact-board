export interface Member {
  alias?: string | null;
  profileName?: string;
  id: string;
  label: string;
  email: string;
  picture?: string | null;
}

export type CardSpan = 'full' | 'half' | 'wide' | 'narrow';

export type ActionStatus = 'todo' | 'in_progress' | 'blocked' | 'done';

export type VerificationStatus = 'untested' | 'blocked' | 'passed' | 'failed';

export type ReceiptAction =
  | 'submitted'
  | 'approved'
  | 'changes_requested'
  | 'waived'
  | 'accepted';

export interface ActionItem {
  id: string;
  title: string;
  owner?: string;
  ownerId?: string;
  period?: string;
  start?: number;
  end?: number;
  dueDate?: string;
  dependsOn?: string[];
  agreementRef?: string;
  defaultStatus?: ActionStatus;
}

export interface ActionCardData {
  id: string;
  type: 'action';
  title: string;
  subtitle?: string;
  span?: CardSpan;
  defaultView?: 'gantt' | 'list';
  timeScale?: string[];
  todayMarker?: string;
  items: ActionItem[];
}

export interface ClauseProposal {
  title?: string;
  condition?: string;
  requiredEvidence?: string;
  rationale?: string;
  reason?: string;
  requiredApprovers?: string[];
  requiredApproverIds?: string[];
}

export interface AgreementClause {
  id: string;
  title: string;
  condition: string;
  requiredEvidence?: string;
  proposed?: ClauseProposal | string | null;
  requiredApprovers?: string[];
  requiredApproverIds?: string[];
}

export interface AgreementCardData {
  id: string;
  type: 'agreement';
  title: string;
  subtitle?: string;
  span?: CardSpan;
  markdown?: string;
  clauses?: AgreementClause[];
}

export interface DeliverableArtifact {
  id: string;
  name: string;
  digest?: string;
  kind?: string;
  description?: string;
  uri?: string;
}

export interface DeliverableCardData {
  id: string;
  type: 'deliverable';
  title: string;
  subtitle?: string;
  span?: CardSpan;
  versionLabel?: string;
  diffSummary?: string;
  markdown?: string;
  artifacts?: DeliverableArtifact[];
  coversAgreements?: string[];
}

export interface VerificationEntry {
  id: string;
  subject: string;
  agreementRef?: string;
  deliverableRef?: string;
  expected: string;
  observed?: string;
  status?: VerificationStatus;
  evidenceRef?: string;
}

export interface VerificationCardData {
  id: string;
  type: 'verification';
  title: string;
  subtitle?: string;
  span?: CardSpan;
  environment?: string;
  targetVersion?: string;
  method?: string;
  entries: VerificationEntry[];
}

export type BoardCard =
  | ActionCardData
  | AgreementCardData
  | DeliverableCardData
  | VerificationCardData;

export interface BoardDocument {
  recipientIds?: string[];
  title: string;
  summary?: string;
  project?: string;
  owner?: string;
  ownerId?: string;
  dueDate?: string;
  cards: BoardCard[];
}

export interface Pulse {
  canSignOff: boolean;
  headline: string;
  actionSummary: {
    total: number;
    done: number;
    inProgress: number;
    blocked: number;
    todo: number;
  };
  verificationSummary: {
    total: number;
    passed: number;
    failed: number;
    blocked: number;
    untested: number;
  };
  agreementSummary: {
    total: number;
    approved: number;
    changesRequested: number;
    pending: number;
  };
  openCommentCount: number;
  staleReceiptCount: number;
}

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

export interface ActionState {
  status: ActionStatus;
  note?: string;
  updatedAt?: string;
}

export interface VerificationState {
  observed?: string;
  status: VerificationStatus;
  evidenceRef?: string;
  actorId?: string | null;
  actorLabel?: string;
  updatedAt?: string;
}

export interface Receipt {
  id: string;
  actorId: string;
  actorLabel: string;
  action: ReceiptAction;
  note?: string;
  actionStatus?: ActionStatus;
  revision: number;
  stale: boolean;
  createdAt: string;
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

export interface BoardDetail {
  understandings?: Record<string, CardUnderstandingState>;
  createdBy?: { id: string; label: string } | null;
  recipients?: Array<{ id: string; label: string | null }>;
  legacySignerIds?: Record<string, string>;
  id: string;
  project: string;
  ref: 'published' | 'draft' | string | number;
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
  canInteract: boolean;
  createdAt: string;
  updatedAt: string;
  a2ui?: unknown[];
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

export type BoardRef = 'published' | 'draft' | number;

export function resolveCardSpan(card: BoardCard): CardSpan {
  if (card.span) return card.span;
  switch (card.type) {
    case 'action':
    case 'verification':
      return 'full';
    case 'agreement':
      return 'wide';
    case 'deliverable':
      return 'narrow';
  }
}

export function getCardTargetIds(card: BoardCard): string[] {
  const ids = [card.id];
  switch (card.type) {
    case 'action':
      for (const item of card.items) ids.push(item.id);
      break;
    case 'agreement':
      for (const clause of card.clauses ?? []) ids.push(clause.id);
      break;
    case 'deliverable':
      for (const art of card.artifacts ?? []) ids.push(art.id);
      break;
    case 'verification':
      for (const entry of card.entries) ids.push(entry.id);
      break;
  }
  return ids;
}

export const MAX_ATTACHMENT_BYTES = 10 * 1024 * 1024;

export const ACCEPTED_ATTACHMENT_INPUT =
  '.png,.jpg,.jpeg,.webp,.gif,.pdf,.csv,.txt,.log,.sql,.md,.json,.zip,image/png,image/jpeg,image/webp,image/gif,application/pdf,text/csv,text/plain,text/markdown,application/json,application/zip';

const ALLOWED_IMAGE_MIMES = new Set([
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/gif',
]);

const ALLOWED_DOC_MIMES = new Set([
  'application/pdf',
  'text/csv',
  'text/plain',
  'text/markdown',
  'application/json',
  'application/zip',
]);

const ALLOWED_FALLBACK_EXTS = new Set([
  '.png',
  '.jpg',
  '.jpeg',
  '.webp',
  '.gif',
  '.csv',
  '.log',
  '.sql',
  '.json',
  '.zip',
  '.md',
  '.txt',
  '.pdf',
]);

const FORBIDDEN_MIMES = new Set([
  'image/svg+xml',
  'text/html',
  'application/javascript',
  'text/javascript',
]);

const FORBIDDEN_EXTS = new Set(['.svg', '.html', '.htm', '.js', '.mjs', '.cjs']);

function getFileExt(filename?: string): string {
  if (!filename) return '';
  const idx = filename.lastIndexOf('.');
  return idx >= 0 ? filename.slice(idx).toLowerCase() : '';
}

export function isImageAttachment(att: { contentType?: string; filename?: string }): boolean {
  const ct = (att.contentType ?? '').toLowerCase().split(';')[0].trim();
  if (ALLOWED_IMAGE_MIMES.has(ct)) return true;
  const ext = getFileExt(att.filename);
  return ext === '.png' || ext === '.jpg' || ext === '.jpeg' || ext === '.webp' || ext === '.gif';
}

export function isSiteAttachmentUri(uri?: string): boolean {
  if (!uri) return false;
  return /^\/api\/boards\/[^/]+\/attachments\/[^/?#]+$/.test(uri.trim());
}

export function validateAttachmentFile(file: File): string | null {
  if (file.size <= 0) return '不能上传空文件';
  if (file.size > MAX_ATTACHMENT_BYTES) return '附件不能超过 10 MB';
  const ct = (file.type || '').toLowerCase().split(';')[0].trim();
  const ext = getFileExt(file.name);
  if (FORBIDDEN_MIMES.has(ct) || FORBIDDEN_EXTS.has(ext)) {
    return '出于安全限制，不支持上传 SVG、HTML 或 JS 文件';
  }
  if (ALLOWED_IMAGE_MIMES.has(ct) || ALLOWED_DOC_MIMES.has(ct)) {
    return null;
  }
  if ((!ct || ct === 'application/octet-stream') && ALLOWED_FALLBACK_EXTS.has(ext)) {
    return null;
  }
  return '仅支持 PNG/JPEG/WebP/GIF 截图及 PDF/CSV/TXT/LOG/SQL/MD/JSON/ZIP 文件';
}

export function matchBoardAttachment(
  refValue: string | undefined,
  attachments: BoardAttachment[],
): BoardAttachment | undefined {
  const ref = (refValue ?? '').trim();
  if (!ref || attachments.length === 0) return undefined;
  return (
    attachments.find((a) => a.url === ref || a.id === ref || a.filename === ref) ??
    attachments.find((a) => ref.includes(a.url) || ref.includes(a.id))
  );
}

export interface EvaluatedClauseStatus {
  state: 'approved' | 'changes_requested' | 'pending';
  metCount: number;
  requiredCount: number;
  hasStale: boolean;
  currentReceipts: Receipt[];
  staleReceipts: Receipt[];
  byActor: Record<string, Receipt>;
}

export function signerId(clause: AgreementClause, index: number, legacy?: Record<string, string>) {
  if (clause.requiredApproverIds?.length) return clause.requiredApproverIds[index];
  const name = clause.requiredApprovers?.[index];
  return name && legacy && Object.hasOwn(legacy, name) ? legacy[name] : undefined;
}

export function canSignClause(clause: AgreementClause, actorId?: string, legacy?: Record<string, string>): boolean {
  if (!actorId) return false;
  if (clause.requiredApproverIds?.length) return clause.requiredApproverIds.includes(actorId);
  return !clause.requiredApprovers?.length ||
    clause.requiredApprovers.some((_, i) => signerId(clause, i, legacy) === actorId);
}

/**
 * Evaluates a clause's receipt state using the exact same rules as backend computePulse:
 * - Stale receipts do not count toward the current revision verdict.
 * - Any current `changes_requested` takes precedence.
 * - Only `approved` / `waived` satisfy a required approver slot (matched by member ID, or label on legacy snapshots).
 */
export function evaluateClauseStatus(
  clause: AgreementClause,
  allReceipts: Receipt[] = [],
): EvaluatedClauseStatus {
  const currentReceipts = allReceipts.filter((r) => !r.stale);
  const staleReceipts = allReceipts.filter((r) => r.stale);
  const byActor: Record<string, Receipt> = Object.create(null);
  const key = (r: Receipt) => clause.requiredApproverIds ? r.actorId : r.actorLabel;
  for (const r of currentReceipts) byActor[key(r)] ??= r;

  const required = clause.requiredApproverIds ?? clause.requiredApprovers ?? [];
  const hasChanges = currentReceipts.some((r) => r.action === 'changes_requested');
  const approvedCurrent = currentReceipts.filter(
    (r) => r.action === 'approved' || r.action === 'waived',
  );

  if (required.length > 0) {
    const metCount = required.filter((label) =>
      approvedCurrent.some((r) => key(r) === label),
    ).length;
    const state = hasChanges
      ? 'changes_requested'
      : metCount === required.length
        ? 'approved'
        : 'pending';
    return {
      state,
      metCount,
      requiredCount: required.length,
      hasStale: staleReceipts.length > 0,
      currentReceipts,
      staleReceipts,
      byActor,
    };
  }

  const metCount = approvedCurrent.length > 0 ? 1 : 0;
  const state = hasChanges ? 'changes_requested' : metCount > 0 ? 'approved' : 'pending';
  return {
    state,
    metCount,
    requiredCount: 1,
    hasStale: staleReceipts.length > 0,
    currentReceipts,
    staleReceipts,
    byActor,
  };
}
