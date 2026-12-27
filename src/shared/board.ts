export type CardSpan = 'full' | 'half' | 'wide' | 'narrow';
export type ActionStatus = 'todo' | 'in_progress' | 'blocked' | 'done';
export type VerificationStatus = 'untested' | 'blocked' | 'passed' | 'failed';
export type ReceiptAction = 'submitted' | 'approved' | 'changes_requested' | 'waived' | 'accepted';
interface BaseCard {
  id: string;
  title: string;
  subtitle?: string;
  span?: CardSpan;
}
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
export interface ActionCardData extends BaseCard {
  type: 'action';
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
export interface AgreementCardData extends BaseCard {
  type: 'agreement';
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
export interface DeliverableCardData extends BaseCard {
  type: 'deliverable';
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
export interface VerificationCardData extends BaseCard {
  type: 'verification';
  environment?: string;
  targetVersion?: string;
  method?: string;
  entries: VerificationEntry[];
}
export type BoardCard = ActionCardData | AgreementCardData | DeliverableCardData | VerificationCardData;

export interface BoardDocument {
  title: string;
  summary?: string;
  project?: string;
  owner?: string;
  ownerId?: string;
  recipientIds?: string[];
  dueDate?: string;
  cards: BoardCard[];
}
export interface Pulse {
  canSignOff: boolean;
  headline: string;
  openCommentCount: number;
  staleReceiptCount: number;
  actionSummary: { total: number; done: number; inProgress: number; blocked: number; todo: number };
  verificationSummary: { total: number; passed: number; failed: number; blocked: number; untested: number };
  agreementSummary: { total: number; approved: number; changesRequested: number; pending: number };
}
export interface ActionState {
  status: ActionStatus;
  note?: string;
  updatedAt?: string | null;
}
export interface VerificationState {
  observed?: string;
  status: VerificationStatus;
  evidenceRef?: string;
  actorId?: string | null;
  actorLabel?: string | null;
  updatedAt?: string | null;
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
