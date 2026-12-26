export interface Member {
  id: string; label: string; email: string; alias?: string | null; profileName?: string; picture?: string | null;
}
export type CardSpan = 'full' | 'half' | 'wide' | 'narrow';
export type ActionStatus = 'todo' | 'in_progress' | 'blocked' | 'done';
export type VerificationStatus = 'untested' | 'blocked' | 'passed' | 'failed';
export type ReceiptAction = 'submitted' | 'approved' | 'changes_requested' | 'waived' | 'accepted';
export type BoardRef = 'published' | 'draft' | number;

export const ACTION_STATUS_OPTIONS: Array<{ value: ActionStatus; label: string }> = [
  { value: 'todo', label: '待开始' }, { value: 'in_progress', label: '进行中' },
  { value: 'blocked', label: '阻塞' }, { value: 'done', label: '已完成' },
];

interface BaseCard { id: string; title: string; subtitle?: string; span?: CardSpan }
export interface ActionItem { id: string; title: string; owner?: string; ownerId?: string; period?: string; start?: number; end?: number; dueDate?: string; dependsOn?: string[]; agreementRef?: string; defaultStatus?: ActionStatus }
export interface ActionCardData extends BaseCard { type: 'action'; defaultView?: 'gantt' | 'list'; timeScale?: string[]; todayMarker?: string; items: ActionItem[] }
export interface ClauseProposal { title?: string; condition?: string; requiredEvidence?: string; rationale?: string; reason?: string; requiredApprovers?: string[]; requiredApproverIds?: string[] }
export interface AgreementClause { id: string; title: string; condition: string; requiredEvidence?: string; proposed?: ClauseProposal | string | null; requiredApprovers?: string[]; requiredApproverIds?: string[] }
export interface AgreementCardData extends BaseCard { type: 'agreement'; markdown?: string; clauses?: AgreementClause[] }
export interface DeliverableArtifact { id: string; name: string; digest?: string; kind?: string; description?: string; uri?: string }
export interface DeliverableCardData extends BaseCard { type: 'deliverable'; versionLabel?: string; diffSummary?: string; markdown?: string; artifacts?: DeliverableArtifact[]; coversAgreements?: string[] }
export interface VerificationEntry { id: string; subject: string; agreementRef?: string; deliverableRef?: string; expected: string; observed?: string; status?: VerificationStatus; evidenceRef?: string }
export interface VerificationCardData extends BaseCard { type: 'verification'; environment?: string; targetVersion?: string; method?: string; entries: VerificationEntry[] }
export type BoardCard = ActionCardData | AgreementCardData | DeliverableCardData | VerificationCardData;

export interface BoardDocument { title: string; summary?: string; project?: string; owner?: string; ownerId?: string; recipientIds?: string[]; dueDate?: string; cards: BoardCard[] }
export interface Pulse {
  canSignOff: boolean; headline: string; openCommentCount: number; staleReceiptCount: number;
  actionSummary: { total: number; done: number; inProgress: number; blocked: number; todo: number };
  verificationSummary: { total: number; passed: number; failed: number; blocked: number; untested: number };
  agreementSummary: { total: number; approved: number; changesRequested: number; pending: number };
}
export interface BoardSummary { id: string; project: string; title: string; summary?: string; owner?: string; ownerId?: string; dueDate?: string; currentRevision: number; hasDraft: boolean; hasUnpublishedChanges: boolean; draftVersion: number; cardCount: number; pulse: Pulse; updatedAt: string }
export interface ActionState { status: ActionStatus; note?: string; updatedAt?: string }
export interface VerificationState { observed?: string; status: VerificationStatus; evidenceRef?: string; actorId?: string | null; actorLabel?: string; updatedAt?: string }
export interface Receipt { id: string; actorId: string; actorLabel: string; action: ReceiptAction; note?: string; actionStatus?: ActionStatus; revision: number; stale: boolean; createdAt: string }
export interface BoardAttachment { id: string; boardId: string; targetId: string; filename: string; contentType: string; sizeBytes: number; sha256: string; actorId: string; actorLabel: string; createdAt: string; url: string }
export interface CommentItem { id: string; boardId: string; targetId: string; parentId: string | null; revision: number; body: string; actorId: string; actorLabel: string; status: 'open' | 'resolved'; resolvedBy: string | null; resolvedAt: string | null; attachmentIds?: string[]; createdAt: string }
export interface RevisionMeta { revision: number; revisionId: string; changelog?: string; actorId?: string | null; actorLabel?: string; createdAt: string }
export interface DraftMeta { baseRevision: number; draftVersion: number; hasUnpublishedChanges: boolean; actorId?: string | null; actorLabel?: string; updatedAt: string }
export interface CardUnderstandingState { key: string; people: Array<{ actorId: string; label: string; picture?: string | null; createdAt: string }> }
export interface SessionInfo { actor: Member }
export interface PingResponse { currentRevision: number; draftVersion: number; hasUnpublishedChanges: boolean; lastEventId: string | number | null; updatedAt: string }
export interface BoardDetail {
  id: string; project: string; ref: BoardRef | string; revision: number; currentRevision: number; revisionId: string | null;
  document: BoardDocument; pulse: Pulse; actionStates: Record<string, ActionState>; verifications: Record<string, VerificationState>;
  receipts: Record<string, Receipt[]>; comments: CommentItem[]; commentCounts: Record<string, number>; attachments?: BoardAttachment[];
  revisions: RevisionMeta[]; history?: unknown[]; draftMeta?: DraftMeta | null; understandings?: Record<string, CardUnderstandingState>;
  createdBy?: { id: string; label: string } | null; recipients?: Array<{ id: string; label: string | null }>;
  legacySignerIds?: Record<string, string>; canInteract: boolean; createdAt: string; updatedAt: string; a2ui?: unknown[];
}

const DEFAULT_SPANS: Record<BoardCard['type'], CardSpan> = { action: 'full', verification: 'full', agreement: 'wide', deliverable: 'narrow' };
export const resolveCardSpan = (card: BoardCard): CardSpan => card.span ?? DEFAULT_SPANS[card.type];
export const getCardTargetIds = (card: BoardCard): string[] => [
  card.id,
  ...(card.type === 'action' ? card.items : card.type === 'agreement' ? (card.clauses ?? []) : card.type === 'deliverable' ? (card.artifacts ?? []) : card.entries).map((x) => x.id),
];

export const MAX_ATTACHMENT_BYTES = 10 * 1024 * 1024;
export const ACCEPTED_ATTACHMENT_INPUT = '.png,.jpg,.jpeg,.webp,.gif,.pdf,.csv,.txt,.log,.sql,.md,.json,.zip,image/png,image/jpeg,image/webp,image/gif,application/pdf,text/csv,text/plain,text/markdown,application/json,application/zip';
const IMAGE_MIMES = new Set(['image/png', 'image/jpeg', 'image/webp', 'image/gif']);
const DOC_MIMES = new Set(['application/pdf', 'text/csv', 'text/plain', 'text/markdown', 'application/json', 'application/zip']);
const FORBIDDEN_MIMES = new Set(['image/svg+xml', 'text/html', 'application/javascript', 'text/javascript']);

export const isImageAttachment = (att: { contentType?: string; filename?: string }): boolean =>
  IMAGE_MIMES.has((att.contentType ?? '').toLowerCase().split(';')[0].trim()) || /\.(png|jpe?g|webp|gif)$/i.test(att.filename ?? '');

export const isSiteAttachmentUri = (uri?: string): boolean =>
  Boolean(uri && /^\/api\/boards\/[^/]+\/attachments\/[^/?#]+$/.test(uri.trim()));

export function validateAttachmentFile(file: File): string | null {
  if (file.size <= 0) return '不能上传空文件';
  if (file.size > MAX_ATTACHMENT_BYTES) return '附件不能超过 10 MB';
  const ct = (file.type || '').toLowerCase().split(';')[0].trim();
  if (FORBIDDEN_MIMES.has(ct) || /\.(svg|html?|m?js|cjs)$/i.test(file.name)) return '出于安全限制，不支持上传 SVG、HTML 或 JS 文件';
  if (IMAGE_MIMES.has(ct) || DOC_MIMES.has(ct)) return null;
  if ((!ct || ct === 'application/octet-stream') && /\.(png|jpe?g|webp|gif|csv|log|sql|json|zip|md|txt|pdf)$/i.test(file.name)) return null;
  return '仅支持 PNG/JPEG/WebP/GIF 截图及 PDF/CSV/TXT/LOG/SQL/MD/JSON/ZIP 文件';
}

export function matchBoardAttachment(refValue: string | undefined, attachments: BoardAttachment[]): BoardAttachment | undefined {
  const ref = (refValue ?? '').trim();
  if (!ref || !attachments.length) return undefined;
  return attachments.find((a) => a.url === ref || a.id === ref || a.filename === ref) ?? attachments.find((a) => ref.includes(a.url) || ref.includes(a.id));
}

export interface EvaluatedClauseStatus {
  state: 'approved' | 'changes_requested' | 'pending'; metCount: number; requiredCount: number; hasStale: boolean;
  currentReceipts: Receipt[]; staleReceipts: Receipt[]; byActor: Record<string, Receipt>;
}

export function signerId(clause: AgreementClause, index: number, legacy?: Record<string, string>) {
  if (clause.requiredApproverIds?.length) return clause.requiredApproverIds[index];
  const name = clause.requiredApprovers?.[index];
  return name && legacy && Object.hasOwn(legacy, name) ? legacy[name] : undefined;
}

export function canSignClause(clause: AgreementClause, actorId?: string, legacy?: Record<string, string>): boolean {
  if (!actorId) return false;
  if (clause.requiredApproverIds?.length) return clause.requiredApproverIds.includes(actorId);
  return !clause.requiredApprovers?.length || clause.requiredApprovers.some((_, i) => signerId(clause, i, legacy) === actorId);
}

export function evaluateClauseStatus(clause: AgreementClause, allReceipts: Receipt[] = []): EvaluatedClauseStatus {
  const currentReceipts = allReceipts.filter((r) => !r.stale), staleReceipts = allReceipts.filter((r) => r.stale);
  const byActor: Record<string, Receipt> = Object.create(null);
  const key = (r: Receipt) => (clause.requiredApproverIds ? r.actorId : r.actorLabel);
  for (const r of currentReceipts) byActor[key(r)] ??= r;
  const required = clause.requiredApproverIds ?? clause.requiredApprovers ?? [];
  const hasChanges = currentReceipts.some((r) => r.action === 'changes_requested');
  const approved = currentReceipts.filter((r) => r.action === 'approved' || r.action === 'waived');
  const requiredCount = required.length || 1;
  const metCount = required.length ? required.filter((l) => approved.some((r) => key(r) === l)).length : (approved.length > 0 ? 1 : 0);
  return {
    state: hasChanges ? 'changes_requested' : metCount === requiredCount ? 'approved' : 'pending',
    metCount, requiredCount, hasStale: staleReceipts.length > 0, currentReceipts, staleReceipts, byActor,
  };
}
