import { actionsOf, attachmentTargetSchema, clausesOf, entriesOf, documentSchema, targetsOf } from './schema.js';
import { buildSurface } from './surface.js';

export class AppError extends Error {
  constructor(message, status = 400, details) {
    super(message);
    this.status = status;
    this.details = details;
  }
}

export function parseInput(schema, input) {
  const result = schema.safeParse(input);
  if (!result.success) throw new AppError('Invalid input.', 400, result.error.issues);
  return result.data;
}

export const workspaceActor = { id: 'workspace', label: 'Workspace', role: 'owner' };
export const permissions = {
  viewer: ['read'],
  reviewer: ['read', 'collaborate'],
  editor: ['read', 'collaborate', 'draft'],
  owner: ['read', 'collaborate', 'draft', 'manage']
};
export function hasPermission(actor, operation) {
  return permissions[actor.role]?.includes(operation) ?? false;
}
function authorize(actor, id, operation = 'read') {
  if (actor.role !== 'owner' && id !== null && id !== actor.boardId) throw new AppError('Board not found.', 404);
  if (!hasPermission(actor, operation)) throw new AppError('Permission denied.', 403);
}

const now = () => new Date().toISOString();
const uid = () => crypto.randomUUID();
const encode = value => JSON.stringify(value);
const decode = value => JSON.parse(value);
const projectOf = document => document.project ?? 'default';
const draftEventFilter = "type NOT IN ('draft_created','draft_updated','draft_restored') AND revision > 0";
const currentGuard = 'EXISTS (SELECT 1 FROM ap_boards WHERE id=? AND current_revision=?)';
const conflict = () => new AppError('Board or draft has changed. Refresh and retry.', 409);

async function sha256(bytes) {
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
}
const hashToken = token => sha256(new TextEncoder().encode(token));
export async function actorFromShare(db, token) {
  if (!/^[a-f0-9]{64}$/.test(token)) return null;
  const row = await db.prepare('SELECT id,board_id,recipient,role FROM ap_shares WHERE token_hash=? AND revoked_at IS NULL').bind(await hashToken(token)).first();
  return row ? { id: `share:${row.id}`, label: row.recipient, role: row.role, boardId: row.board_id } : null;
}

function event(db, actor, id, revision, type, date, { targetId = null, detail = {}, guard = '1', args = [] } = {}) {
  return db.prepare(`INSERT INTO ap_events (board_id,revision,type,target_id,actor_id,actor_label,detail,created_at)
    SELECT ?,?,?,?,?,?,?,? WHERE ${guard}`).bind(id, revision, type, targetId, actor.id, actor.label, encode(detail), date, ...args);
}
// D1 batch statements share SQLite changes(), so the event and timestamp only follow a successful mutation.
function touch(db, id, date) {
  return db.prepare('UPDATE ap_boards SET updated_at=? WHERE id=? AND changes()=1').bind(date, id);
}
function checkChanged(results) {
  if (!results[0].meta.changes) throw conflict();
}
function actionStateMap(rows, document) {
  const stored = new Map(rows.map(row => [row.target_id, { status: row.status, note: row.note, updatedAt: row.updated_at }]));
  return Object.fromEntries(actionsOf(document).map(item => [item.id, stored.get(item.id) ?? { status: item.defaultStatus ?? 'todo', note: '', updatedAt: null }]));
}

function verificationMap(rows, document) {
  const stored = new Map(rows.map(row => [row.entry_id, {
    observed: row.observed, status: row.status, evidenceRef: row.evidence_ref, actorLabel: row.actor_label, updatedAt: row.updated_at
  }]));
  return Object.fromEntries(entriesOf(document).map(entry => [entry.id, stored.get(entry.id) ?? {
    observed: entry.observed ?? '', status: entry.status, evidenceRef: entry.evidenceRef ?? '', actorLabel: null, updatedAt: null
  }]));
}

function receiptMap(rows, document, revision) {
  const targets = targetsOf(document);
  const grouped = new Map();
  for (const row of rows) {
    if (!targets.has(row.target_id)) continue;
    if (!grouped.has(row.target_id)) grouped.set(row.target_id, new Map());
    grouped.get(row.target_id).set(row.actor_id, {
      id: row.receipt_id, actorId: row.actor_id, actorLabel: row.actor_label, action: row.action, note: row.note,
      revision: row.revision, stale: row.revision !== revision, createdAt: row.created_at,
      ...(row.action_status === null ? {} : { actionStatus: row.action_status })
    });
  }
  return Object.fromEntries([...grouped].map(([target, actors]) => [target, [...actors.values()]]));
}

function computePulse(document, actionStates, verifications, receipts, commentCounts) {
  const actionSummary = { total: 0, done: 0, inProgress: 0, blocked: 0, todo: 0 };
  for (const { status } of Object.values(actionStates)) {
    actionSummary.total++;
    actionSummary[status === 'in_progress' ? 'inProgress' : status]++;
  }
  const verificationSummary = { total: 0, passed: 0, failed: 0, blocked: 0, untested: 0 };
  for (const { status } of Object.values(verifications)) {
    verificationSummary.total++;
    verificationSummary[status]++;
  }
  const agreementSummary = { total: 0, approved: 0, changesRequested: 0, pending: 0 };
  for (const clause of clausesOf(document)) {
    agreementSummary.total++;
    const current = (receipts[clause.id] ?? []).filter(receipt => !receipt.stale);
    const approved = current.filter(receipt => ['approved', 'waived'].includes(receipt.action));
    const required = clause.requiredApprovers ?? [];
    if (current.some(receipt => receipt.action === 'changes_requested')) agreementSummary.changesRequested++;
    else if (required.length ? required.every(label => approved.some(receipt => receipt.actorLabel === label)) : approved.length > 0) agreementSummary.approved++;
    else agreementSummary.pending++;
  }
  const openCommentCount = Object.values(commentCounts).reduce((sum, count) => sum + count, 0);
  const staleReceiptCount = Object.values(receipts).flat().filter(receipt => receipt.stale).length;
  const blockers = [
    [agreementSummary.pending, '条约定待确认'],
    [agreementSummary.changesRequested, '条约定需修改'],
    [actionSummary.total - actionSummary.done, '项行动未完成'],
    [verificationSummary.total - verificationSummary.passed, '项核验未通过'],
    [openCommentCount, '条批注待解决'],
    [staleReceiptCount, '条回执待重新确认']
  ].filter(([count]) => count > 0);
  const canSignOff = blockers.length === 0;
  return {
    canSignOff, headline: canSignOff ? '可以签收' : '暂不能签收 · ' + blockers[0].join(' '),
    actionSummary, verificationSummary, agreementSummary, openCommentCount, staleReceiptCount
  };
}

function projectCollaboration(document, revision, states, observations, attestations, comments) {
  const actionStates = actionStateMap(states, document);
  const verifications = verificationMap(observations, document);
  const receipts = receiptMap(attestations, document, revision);
  const commentCounts = countComments(comments);
  return { actionStates, verifications, receipts, commentCounts, pulse: computePulse(document, actionStates, verifications, receipts, commentCounts) };
}
function commentView(row) {
  return { id: row.id, boardId: row.board_id, targetId: row.target_id, parentId: row.parent_id, revision: row.revision, body: row.body,
    attachmentIds: decode(row.attachment_ids),
    actorId: row.actor_id, actorLabel: row.actor_label, status: row.status, resolvedBy: row.resolved_by, resolvedAt: row.resolved_at, createdAt: row.created_at };
}
function attachmentView(row) {
  return { id: row.id, boardId: row.board_id, targetId: row.target_id, filename: row.filename, contentType: row.content_type,
    sizeBytes: row.size_bytes, sha256: row.sha256, actorId: row.actor_id, actorLabel: row.actor_label, createdAt: row.created_at,
    url: `/api/boards/${row.board_id}/attachments/${row.id}` };
}
const allowedAttachmentTypes = new Set([
  'image/png', 'image/jpeg', 'image/webp', 'image/gif', 'application/pdf', 'text/csv',
  'text/plain', 'text/markdown', 'application/json', 'application/zip'
]);
const allowedBinaryExtension = /\.(csv|log|sql|json|zip|md|txt|pdf)$/i;

async function attachmentForm(request) {
  if (!/^multipart\/form-data(?:\s*;|$)/i.test(request.headers.get('content-type') ?? '')) {
    throw new AppError('Expected multipart/form-data.');
  }
  let form;
  try { form = await request.formData(); } catch { throw new AppError('Invalid multipart payload.'); }
  const file = form.get('file');
  if (!(file instanceof File) || !file.name) throw new AppError('A file is required.');
  if (file.size > 10 * 1024 * 1024) throw new AppError('File exceeds 10 MiB.');
  if (!allowedAttachmentTypes.has(file.type) && !(file.type === 'application/octet-stream' && allowedBinaryExtension.test(file.name))) {
    throw new AppError('Unsupported attachment type.');
  }
  const targetId = parseInput(attachmentTargetSchema, form.get('targetId') ?? undefined);
  return { file, targetId };
}
function countComments(rows) {
  const counts = Object.create(null);
  for (const row of rows) if (!row.parent_id && row.status === 'open') counts[row.target_id] = (counts[row.target_id] ?? 0) + 1;
  return counts;
}
function patchDocument(document, operations) {
  const cards = document.cards;
  for (const operation of operations) {
    if (operation.op === 'update_meta') {
      const { op, ...fields } = operation;
      Object.assign(document, fields);
      continue;
    }
    const id = operation.cardId ?? operation.card.id;
    const index = cards.findIndex(card => card.id === id);
    if (operation.op === 'remove_card') {
      if (index === -1) throw new AppError('Card not found.', 404);
      cards.splice(index, 1);
      continue;
    }
    if (index !== -1 && !operation.afterId) {
      cards[index] = operation.card;
      continue;
    }
    if (index !== -1) cards.splice(index, 1);
    const anchor = operation.afterId ? cards.findIndex(card => card.id === operation.afterId) : cards.length - 1;
    if (operation.afterId && anchor === -1) throw new AppError('Anchor card not found.', 400);
    cards.splice(anchor + 1, 0, operation.card);
  }
  return parseInput(documentSchema, document);
}

export class BoardService {
  constructor(db, actor, origin, files) {
    this.db = db;
    this.actor = actor;
    this.origin = origin;
    this.files = files;
  }

  recordQuery(id) {
    return this.db.prepare(`SELECT a.*,d.document AS draft_document,d.base_revision,d.draft_version,d.actor_label AS draft_actor_label,d.updated_at AS draft_updated_at,
      r.document AS published_document FROM ap_boards a JOIN ap_drafts d ON d.board_id=a.id
      LEFT JOIN ap_revisions r ON r.board_id=a.id AND r.revision=a.current_revision WHERE a.id=?`).bind(id);
  }

  requireRecord(row) {
    if (!row || (!row.current_revision && !hasPermission(this.actor, 'draft'))) throw new AppError('Board not found.', 404);
    return row;
  }

  async record(id, operation = 'read') {
    authorize(this.actor, id, operation);
    return this.requireRecord(await this.recordQuery(id).first());
  }

  attachmentQuery(id, targetId) {
    const sql = 'SELECT * FROM ap_attachments WHERE board_id=?';
    return (targetId === undefined
      ? this.db.prepare(sql + ' ORDER BY created_at,id').bind(id)
      : this.db.prepare(sql + ' AND target_id=? ORDER BY created_at,id').bind(id, targetId));
  }

  async listAttachments({ boardId: id, targetId }) {
    await this.record(id);
    return (await this.attachmentQuery(id, targetId).all()).results.map(attachmentView);
  }

  async uploadAttachment(id, request) {
    const board = await this.record(id, 'collaborate');
    const { file, targetId } = await attachmentForm(request);
    const { db, actor, files } = this;
    if (!files && file.size > 750 * 1024) {
      throw new AppError('Attachments larger than 750 KiB require Cloudflare R2.', 413);
    }
    const attachmentId = uid(), date = now(), key = `${id}/${attachmentId}`;
    const bytes = await file.arrayBuffer();
    const digest = await sha256(bytes);
    const row = {
      id: attachmentId, board_id: id, target_id: targetId, filename: file.name, content_type: file.type,
      size_bytes: file.size, sha256: digest, r2_key: key, actor_id: actor.id, actor_label: actor.label, created_at: date
    };
    const insertMeta = db.prepare(`INSERT INTO ap_attachments(id,board_id,target_id,filename,content_type,size_bytes,sha256,r2_key,actor_id,actor_label,created_at)
      VALUES (?,?,?,?,?,?,?,?,?,?,?)`).bind(attachmentId, id, targetId, file.name, file.type, file.size, digest, key, actor.id, actor.label, date);
    if (files) {
      try {
        await files.put(key, bytes, { httpMetadata: { contentType: file.type } });
        await db.batch([
          insertMeta,
          event(db, actor, id, board.current_revision, 'attachment_uploaded', date, { targetId, detail: { attachmentId } }),
          touch(db, id, date)
        ]);
      } catch (error) {
        // A failed D1 batch rolls back metadata and the audit event together, but R2 is outside that transaction.
        try { await files.delete(key); } catch (cleanupError) { console.error('Attachment cleanup failed.', key, cleanupError); }
        throw error;
      }
    } else {
      await db.batch([
        insertMeta,
        db.prepare('INSERT INTO ap_attachment_blobs(attachment_id,data) VALUES (?,?)').bind(attachmentId, new Uint8Array(bytes)),
        event(db, actor, id, board.current_revision, 'attachment_uploaded', date, { targetId, detail: { attachmentId } }),
        touch(db, id, date)
      ]);
    }
    return attachmentView(row);
  }

  async downloadAttachment({ boardId: id, attachmentId }) {
    await this.record(id);
    const row = await this.db.prepare('SELECT * FROM ap_attachments WHERE board_id=? AND id=?').bind(id, attachmentId).first();
    if (!row) throw new AppError('Attachment not found.', 404);
    if (this.files) {
      const object = await this.files.get(row.r2_key);
      if (object) return { attachment: attachmentView(row), body: object.body };
    }
    const blob = await this.db.prepare('SELECT data FROM ap_attachment_blobs WHERE attachment_id=?').bind(attachmentId).first();
    if (!blob?.data) throw new AppError('Attachment not found.', 404);
    const body = blob.data instanceof Uint8Array ? blob.data : new Uint8Array(blob.data);
    return { attachment: attachmentView(row), body };
  }

  async list({ project } = {}) {
    const { db, actor } = this;
    const canDraft = hasPermission(actor, 'draft');
    const conditions = [], args = [];
    if (actor.role !== 'owner') { conditions.push('a.id=?'); args.push(actor.boardId); }
    if (!canDraft) conditions.push('a.current_revision>0');
    if (project !== undefined) { conditions.push('a.project=?'); args.push(project); }
    const { results } = await db.prepare(`SELECT a.*,d.document AS draft_document,d.draft_version,r.document AS published_document,
      (SELECT json_group_array(json_object('target_id',c.target_id,'parent_id',c.parent_id,'status',c.status)) FROM ap_comments c WHERE c.board_id=a.id AND c.parent_id IS NULL AND c.status='open') AS comments,
      (SELECT json_group_array(json_object('target_id',s.target_id,'status',s.status,'note',s.note,'updated_at',s.updated_at)) FROM ap_action_states s WHERE s.board_id=a.id AND s.revision=a.current_revision) AS states,
      (SELECT json_group_array(json_object('entry_id',v.entry_id,'status',v.status,'observed',v.observed,'evidence_ref',v.evidence_ref,'actor_label',v.actor_label,'updated_at',v.updated_at)) FROM ap_verifications v WHERE v.board_id=a.id AND v.revision=a.current_revision) AS observations,
      (SELECT json_group_array(json_object('receipt_id',t.receipt_id,'target_id',t.target_id,'actor_id',t.actor_id,'actor_label',t.actor_label,'action',t.action,'note',t.note,'revision',t.revision,'action_status',t.action_status,'created_at',t.created_at) ORDER BY t.revision,t.id) FROM ap_receipts t WHERE t.board_id=a.id AND t.revision<=a.current_revision) AS attestations,
      (SELECT created_at FROM ap_events e WHERE e.board_id=a.id AND ${draftEventFilter} ORDER BY id DESC LIMIT 1) AS published_updated_at
      FROM ap_boards a JOIN ap_drafts d ON d.board_id=a.id LEFT JOIN ap_revisions r ON r.board_id=a.id AND r.revision=a.current_revision
      ${conditions.length ? 'WHERE ' + conditions.join(' AND ') : ''} ORDER BY ${canDraft ? 'a.updated_at' : 'published_updated_at'} DESC`).bind(...args).all();
    return results.map(row => {
      const document = decode(row.published_document ?? row.draft_document);
      const { pulse } = projectCollaboration(document, row.current_revision, decode(row.states), decode(row.observations), decode(row.attestations), decode(row.comments));
      return { id: row.id, project: row.project, title: document.title, summary: document.summary, owner: document.owner ?? '', dueDate: document.dueDate ?? '',
        currentRevision: row.current_revision, hasDraft: canDraft, hasUnpublishedChanges: canDraft && row.draft_document !== row.published_document,
        draftVersion: canDraft ? row.draft_version : null, cardCount: document.cards.length, pulse, updatedAt: canDraft ? row.updated_at : row.published_updated_at };
    });
  }

  async create({ document, publishImmediately, changelog }) {
    authorize(this.actor, null, 'manage');
    const { db, actor } = this, id = uid(), date = now(), revision = publishImmediately ? 1 : 0;
    const body = encode(document);
    const statements = [
      db.prepare('INSERT INTO ap_boards(id,project,current_revision,created_at,updated_at) VALUES (?,?,?,?,?)').bind(id, projectOf(document), revision, date, date),
      db.prepare('INSERT INTO ap_drafts(board_id,base_revision,draft_version,document,actor_id,actor_label,updated_at) VALUES (?,?,1,?,?,?,?)').bind(id, revision, body, actor.id, actor.label, date),
      event(db, actor, id, 0, 'draft_created', date, { detail: { draftVersion: 1 } })
    ];
    if (publishImmediately) statements.push(
      db.prepare('INSERT INTO ap_revisions(board_id,revision,revision_id,document,changelog,actor_id,actor_label,created_at) VALUES (?,1,?,?,?,?,?,?)').bind(id, uid(), body, changelog, actor.id, actor.label, date),
      event(db, actor, id, 1, 'published', date, { detail: { previousRevision: 0, changelog } })
    );
    await db.batch(statements);
    return this.get({ boardId: id, ref: publishImmediately ? 'published' : 'draft' });
  }

  async get({ boardId: id, ref = 'published', includeHistory = false }) {
    const { db, actor } = this;
    const isDraft = ref === 'draft';
    authorize(actor, id, isDraft ? 'draft' : 'read');
    const selected = 'COALESCE(?, (SELECT current_revision FROM ap_boards WHERE id=?))';
    const selectedArgs = [id, isDraft ? 0 : ref === 'published' ? null : ref, id];
    const canDraft = hasPermission(actor, 'draft');
    const queries = [
      this.recordQuery(id),
      db.prepare(`SELECT * FROM ap_revisions WHERE board_id=? AND revision=${selected}`).bind(...selectedArgs),
      db.prepare(`SELECT * FROM ap_action_states WHERE board_id=? AND revision=${selected}`).bind(...selectedArgs),
      db.prepare(`SELECT * FROM ap_verifications WHERE board_id=? AND revision=${selected}`).bind(...selectedArgs),
      db.prepare(`SELECT * FROM ap_receipts WHERE board_id=? AND revision<=${selected} ORDER BY revision,id`).bind(...selectedArgs),
      db.prepare('SELECT * FROM ap_comments WHERE board_id=? ORDER BY created_at,id').bind(id),
      this.attachmentQuery(id),
      db.prepare('SELECT revision,revision_id AS revisionId,changelog,actor_label AS actorLabel,created_at AS createdAt FROM ap_revisions WHERE board_id=? ORDER BY revision DESC').bind(id),
      db.prepare(`SELECT created_at FROM ap_events WHERE board_id=? AND ${draftEventFilter} ORDER BY id DESC LIMIT 1`).bind(id)
    ];
    if (includeHistory) queries.push(db.prepare(`SELECT * FROM ap_events WHERE board_id=? ${canDraft ? '' : 'AND ' + draftEventFilter} ORDER BY id DESC`).bind(id));
    const [record, release, states, observations, attestations, comments, attachments, revisions, lastEvent, history] = await db.batch(queries);
    const row = this.requireRecord(record.results[0]);
    const version = isDraft ? row.base_revision : ref === 'published' ? row.current_revision : ref;
    if (!isDraft && !version) throw new AppError('No published revision.', 404);
    const releaseRow = release.results[0];
    if (!isDraft && !releaseRow) throw new AppError('Revision not found.', 404);
    const document = decode(isDraft ? row.draft_document : releaseRow.document);
    const board = {
      id, project: projectOf(document), ref: isDraft ? 'draft' : 'published', revision: version, currentRevision: row.current_revision,
      revisionId: isDraft ? null : releaseRow.revision_id, document,
      ...projectCollaboration(document, version, states.results, observations.results, attestations.results, comments.results),
      comments: comments.results.map(commentView), attachments: attachments.results.map(attachmentView), revisions: revisions.results,
      history: history ? history.results.map(event => ({ ...event, detail: decode(event.detail) })) : [],
      role: actor.role, createdAt: row.created_at,
      updatedAt: canDraft ? row.updated_at : lastEvent.results[0]?.created_at,
      canInteract: !isDraft && version === row.current_revision && hasPermission(actor, 'collaborate')
    };
    if (canDraft) board.draftMeta = { baseRevision: row.base_revision, draftVersion: row.draft_version,
      hasUnpublishedChanges: row.draft_document !== row.published_document, actorLabel: row.draft_actor_label, updatedAt: row.draft_updated_at };
    return { ...board, a2ui: buildSurface(board) };
  }

  async writeDraft(row, document, type, detail = {}) {
    const { db, actor } = this, id = row.id, date = now(), next = row.draft_version + 1;
    const results = await db.batch([
      db.prepare(`UPDATE ap_drafts SET document=?,base_revision=?,draft_version=?,actor_id=?,actor_label=?,updated_at=?
        WHERE board_id=? AND draft_version=? AND ${currentGuard}`).bind(encode(document), row.current_revision, next, actor.id, actor.label, date, id, row.draft_version, id, row.current_revision),
      event(db, actor, id, row.current_revision, type, date, { detail: { ...detail, draftVersion: next }, guard: 'changes()=1' }),
      db.prepare(`UPDATE ap_boards SET updated_at=?,project=CASE WHEN current_revision=0 THEN ? ELSE project END WHERE id=? AND changes()=1`).bind(date, projectOf(document), id)
    ]);
    checkChanged(results);
    return this.get({ boardId: id, ref: 'draft' });
  }

  async saveDraft(input) {
    return input.boardId === undefined ? this.create(input) : this.updateDraft(input);
  }

  async updateDraft({ boardId: id, expectedDraftVersion, mode, document, operations }) {
    const row = await this.record(id, 'draft');
    if (row.draft_version !== expectedDraftVersion) throw conflict();
    return this.writeDraft(row, mode === 'replace' ? document : patchDocument(decode(row.draft_document), operations), 'draft_updated');
  }

  async publish({ boardId: id, expectedDraftVersion, expectedRevision, changelog }) {
    const row = await this.record(id, 'manage');
    if ((expectedDraftVersion !== undefined && expectedDraftVersion !== row.draft_version) || (expectedRevision !== undefined && expectedRevision !== row.current_revision)) throw conflict();
    return this.release(row, decode(row.draft_document), changelog);
  }

  async release(row, document, changelog, targetRevision) {
    const { db, actor } = this, id = row.id, revision = row.current_revision + 1, revisionId = uid(), date = now(), body = encode(document);
    const oldItems = new Map((row.published_document ? actionsOf(decode(row.published_document)) : []).map(item => [item.id, item]));
    const unchanged = actionsOf(document).filter(item => {
      const old = oldItems.get(item.id);
      return old && encode(old) === encode(item);
    }).map(item => item.id);
    const guard = 'EXISTS (SELECT 1 FROM ap_revisions WHERE revision_id=?)';
    const results = await db.batch([
      db.prepare(`INSERT INTO ap_revisions(board_id,revision,revision_id,document,changelog,actor_id,actor_label,created_at)
        SELECT ?,?,?,?,?,?,?,? WHERE ${currentGuard} AND EXISTS (SELECT 1 FROM ap_drafts WHERE board_id=? AND draft_version=?)`)
        .bind(id, revision, revisionId, body, changelog, actor.id, actor.label, date, id, row.current_revision, id, row.draft_version),
      db.prepare(`INSERT INTO ap_action_states(board_id,revision,target_id,status,note,updated_at)
        SELECT board_id,?,target_id,status,note,updated_at FROM ap_action_states WHERE board_id=? AND revision=? AND target_id IN (SELECT value FROM json_each(?)) AND ${guard}`)
        .bind(revision, id, row.current_revision, encode(unchanged), revisionId),
      targetRevision === undefined
        ? db.prepare(`UPDATE ap_drafts SET base_revision=? WHERE board_id=? AND ${guard}`).bind(revision, id, revisionId)
        : db.prepare(`UPDATE ap_drafts SET base_revision=?,draft_version=?,document=?,actor_id=?,actor_label=?,updated_at=? WHERE board_id=? AND ${guard}`)
          .bind(revision, row.draft_version + 1, body, actor.id, actor.label, date, id, revisionId),
      db.prepare(`UPDATE ap_boards SET current_revision=?,project=?,updated_at=? WHERE id=? AND ${guard}`).bind(revision, projectOf(document), date, id, revisionId),
      event(db, actor, id, revision, targetRevision === undefined ? 'published' : 'rollback_published', date, { detail: { previousRevision: row.current_revision, changelog, ...(targetRevision === undefined ? {} : { targetRevision }) }, guard, args: [revisionId] })
    ]);
    checkChanged(results);
    return this.get({ boardId: id, ref: revision });
  }

  async rollback({ boardId: id, targetRevision, mode, changelog }) {
    const row = await this.record(id, 'manage');
    const target = await this.db.prepare('SELECT document FROM ap_revisions WHERE board_id=? AND revision=?').bind(id, targetRevision).first();
    if (!target || targetRevision > row.current_revision) throw new AppError('Revision not found.', 404);
    const document = decode(target.document);
    return mode === 'publish' ? this.release(row, document, changelog, targetRevision) : this.writeDraft(row, document, 'draft_restored', { targetRevision, changelog });
  }

  async current(id, revision, operation = 'collaborate') {
    const row = await this.record(id, operation);
    if (!row.current_revision) throw new AppError('No published revision.', 404);
    if (row.current_revision !== revision) throw conflict();
    return decode(row.published_document);
  }

  async recordReceipt({ boardId: id, revision, targetId, action, note, actionStatus }) {
    const document = await this.current(id, revision);
    if (!targetsOf(document).has(targetId)) throw new AppError('Receipt target not found.', 404);
    if (actionStatus !== undefined && !actionsOf(document).some(item => item.id === targetId)) throw new AppError('Action status requires an action item.');
    const { db, actor } = this, date = now(), receiptId = uid();
    const statements = [
      db.prepare(`INSERT INTO ap_receipts(receipt_id,board_id,revision,target_id,actor_id,actor_label,action,note,action_status,created_at)
        SELECT ?,?,?,?,?,?,?,?,?,? WHERE ${currentGuard}`).bind(receiptId, id, revision, targetId, actor.id, actor.label, action, note, actionStatus ?? null, date, id, revision)
    ];
    const guard = 'EXISTS (SELECT 1 FROM ap_receipts WHERE receipt_id=?)';
    if (actionStatus !== undefined) statements.push(
      db.prepare(`INSERT INTO ap_action_states(board_id,revision,target_id,status,note,updated_at) SELECT ?,?,?,?,?,? WHERE ${guard}
        ON CONFLICT(board_id,revision,target_id) DO UPDATE SET status=excluded.status,note=excluded.note,updated_at=excluded.updated_at`)
        .bind(id, revision, targetId, actionStatus, note, date, receiptId)
    );
    statements.push(event(db, actor, id, revision, 'receipt_recorded', date, { targetId, detail: { receiptId, action, note, ...(actionStatus === undefined ? {} : { actionStatus }) }, guard, args: [receiptId] }), touch(db, id, date));
    checkChanged(await db.batch(statements));
    return this.get({ boardId: id, ref: revision });
  }

  async recordVerification({ boardId: id, revision, entryId, status, observed, evidenceRef }) {
    const document = await this.current(id, revision);
    const entry = entriesOf(document).find(entry => entry.id === entryId);
    if (!entry) throw new AppError('Verification entry not found.', 404);
    const { db, actor } = this, date = now();
    const results = await db.batch([
      db.prepare(`INSERT INTO ap_verifications(board_id,revision,entry_id,observed,status,evidence_ref,actor_label,updated_at)
        SELECT ?,?,?,?,?,?,?,? WHERE ${currentGuard}
        ON CONFLICT(board_id,revision,entry_id) DO UPDATE SET observed=COALESCE(?,ap_verifications.observed),status=excluded.status,
        evidence_ref=COALESCE(?,ap_verifications.evidence_ref),actor_label=excluded.actor_label,updated_at=excluded.updated_at`)
        .bind(id, revision, entryId, observed ?? entry.observed ?? '', status, evidenceRef ?? entry.evidenceRef ?? '', actor.label, date, id, revision, observed ?? null, evidenceRef ?? null),
      event(db, actor, id, revision, 'verification_recorded', date, { targetId: entryId, detail: { status, observed, evidenceRef }, guard: 'changes()=1' }), touch(db, id, date)
    ]);
    checkChanged(results);
    return this.get({ boardId: id, ref: revision });
  }

  async comment({ op, ...input }) {
    return op === 'add' ? this.addComment(input) : this.resolveComment({ ...input, status: op === 'resolve' ? 'resolved' : 'open' });
  }

  async addComment({ boardId: id, revision, targetId, parentId, body, attachmentIds = [] }) {
    const document = await this.current(id, revision);
    const { db, actor } = this, date = now(), commentId = uid();
    if (parentId) {
      const parent = await db.prepare('SELECT * FROM ap_comments WHERE id=? AND board_id=?').bind(parentId, id).first();
      if (!parent || parent.target_id !== targetId) throw new AppError('Parent comment not found for target.', 404);
    } else if (!targetsOf(document).has(targetId)) throw new AppError('Comment target not found.', 404);
    if (attachmentIds.length) {
      const { count } = await db.prepare('SELECT COUNT(*) AS count FROM ap_attachments WHERE board_id=? AND id IN (SELECT value FROM json_each(?))')
        .bind(id, encode(attachmentIds)).first();
      if (count !== new Set(attachmentIds).size) throw new AppError('All attachments must belong to this board.');
    }
    const results = await db.batch([
      db.prepare(`INSERT INTO ap_comments(id,board_id,target_id,parent_id,revision,body,actor_id,actor_label,created_at,attachment_ids)
        SELECT ?,?,?,?,?,?,?,?,?,? WHERE ${currentGuard}`).bind(commentId, id, targetId, parentId ?? null, revision, body, actor.id, actor.label, date, encode(attachmentIds), id, revision),
      event(db, actor, id, revision, 'comment_added', date, { targetId, detail: { commentId, parentId: parentId ?? null }, guard: 'changes()=1' }), touch(db, id, date)
    ]);
    checkChanged(results);
    return commentView(await db.prepare('SELECT * FROM ap_comments WHERE id=?').bind(commentId).first());
  }

  async resolveComment({ boardId: id, commentId, status }) {
    const row = await this.record(id, 'collaborate');
    const { db, actor } = this, date = now();
    const comment = await db.prepare('SELECT * FROM ap_comments WHERE board_id=? AND id=? AND parent_id IS NULL').bind(id, commentId).first();
    if (!comment) throw new AppError('Comment thread not found.', 404);
    const resolved = status === 'resolved';
    const results = await db.batch([
      db.prepare(`UPDATE ap_comments SET status=?,resolved_by=?,resolved_at=? WHERE id=? AND board_id=? AND ${currentGuard}`).bind(status, resolved ? actor.id : null, resolved ? date : null, commentId, id, id, row.current_revision),
      event(db, actor, id, row.current_revision, resolved ? 'comment_resolved' : 'comment_reopened', date, { targetId: comment.target_id, detail: { commentId }, guard: 'changes()=1' }), touch(db, id, date)
    ]);
    checkChanged(results);
    return commentView(await db.prepare('SELECT * FROM ap_comments WHERE id=?').bind(commentId).first());
  }

  async ping({ boardId: id }) {
    authorize(this.actor, id);
    const canDraft = hasPermission(this.actor, 'draft');
    const [record, events] = await this.db.batch([
      this.db.prepare(`SELECT a.current_revision,a.updated_at,d.draft_version,(d.document IS NOT r.document) AS has_unpublished_changes
        FROM ap_boards a JOIN ap_drafts d ON d.board_id=a.id LEFT JOIN ap_revisions r ON r.board_id=a.id AND r.revision=a.current_revision WHERE a.id=?`).bind(id),
      this.db.prepare(`SELECT id,created_at FROM ap_events WHERE board_id=? ${canDraft ? '' : 'AND ' + draftEventFilter} ORDER BY id DESC LIMIT 1`).bind(id)
    ]);
    const row = this.requireRecord(record.results[0]), last = events.results[0];
    return { currentRevision: row.current_revision, draftVersion: canDraft ? row.draft_version : null,
      hasUnpublishedChanges: canDraft && Boolean(row.has_unpublished_changes),
      lastEventId: last?.id ?? 0, updatedAt: canDraft ? row.updated_at : last?.created_at };
  }

  async share({ boardId: id, recipient, role }) {
    const row = await this.record(id, 'manage');
    const { db, actor } = this, date = now(), shareId = uid();
    const token = Array.from(crypto.getRandomValues(new Uint8Array(32)), byte => byte.toString(16).padStart(2, '0')).join('');
    const results = await db.batch([
      db.prepare(`INSERT INTO ap_shares(id,board_id,token_hash,recipient,role,created_at) SELECT ?,?,?,?,?,? WHERE ${currentGuard}`).bind(shareId, id, await hashToken(token), recipient, role, date, id, row.current_revision),
      event(db, actor, id, row.current_revision, 'shared', date, { detail: { shareId, recipient, role }, guard: 'changes()=1' }), touch(db, id, date)
    ]);
    checkChanged(results);
    return { id: shareId, boardId: id, recipient, role, url: this.origin + '/review#' + token, mcpUrl: this.origin + '/mcp', mcpToken: token };
  }

  async listShares({ boardId: id }) {
    await this.record(id, 'manage');
    return (await this.db.prepare('SELECT id,board_id AS boardId,recipient,role,created_at AS createdAt,revoked_at AS revokedAt FROM ap_shares WHERE board_id=? ORDER BY created_at DESC').bind(id).all()).results;
  }

  async revoke({ boardId: id, shareId }) {
    const row = await this.record(id, 'manage');
    const { db, actor } = this, date = now();
    const results = await db.batch([
      db.prepare('UPDATE ap_shares SET revoked_at=? WHERE board_id=? AND id=? AND revoked_at IS NULL').bind(date, id, shareId),
      event(db, actor, id, row.current_revision, 'share_revoked', date, { detail: { shareId }, guard: 'changes()=1' }), touch(db, id, date)
    ]);
    if (!results[0].meta.changes) throw new AppError('Active share not found.', 404);
    return { ok: true };
  }
}
