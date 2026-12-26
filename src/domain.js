import { sha256Hex } from './members.js';
import { actionsOf, attachmentTargetSchema, clausesOf, entriesOf, documentSchema, targetsOf } from './schema.js';
import { buildSurface } from './surface.js';
import { understandingMap } from './understanding.js';

export class AppError extends Error {
  constructor(message, status = 400, details) { super(message); this.status = status; this.details = details; }
}
export function parseInput(schema, input) {
  const result = schema.safeParse(input);
  if (!result.success) throw new AppError('Invalid input.', 400, result.error.issues);
  return result.data;
}

const now = () => new Date().toISOString(), uid = () => crypto.randomUUID(), encode = JSON.stringify, decode = JSON.parse;
const projectOf = d => d.project ?? 'default';
const currentGuard = 'EXISTS (SELECT 1 FROM ap_boards WHERE id=? AND current_revision=?)';
const conflict = () => new AppError('Board or draft has changed. Refresh and retry.', 409);
const checkChanged = res => { if (!res[0].meta.changes) throw conflict(); };
const touch = (db, id, date) => db.prepare('UPDATE ap_boards SET updated_at=? WHERE id=? AND changes()=1').bind(date, id);
const event = (db, actor, id, revision, type, date, { targetId = null, detail = {}, guard = '1', args = [] } = {}) =>
  db.prepare(`INSERT INTO ap_events (board_id,revision,type,target_id,actor_id,actor_label,detail,created_at) SELECT ?,?,?,?,?,?,?,? WHERE ${guard}`)
    .bind(id, revision, type, targetId, actor.id, actor.label, encode({ ...detail, via: actor.viaMcp ? 'mcp' : 'http' }), date, ...args);

function projectCollaboration(document, revision, states, observations, attestations, comments) {
  const stateById = new Map(states.map(r => [r.target_id, { status: r.status, note: r.note, updatedAt: r.updated_at }]));
  const actionStates = Object.fromEntries(actionsOf(document).map(i => [i.id, stateById.get(i.id) ?? { status: i.defaultStatus ?? 'todo', note: '', updatedAt: null }]));
  const obsById = new Map(observations.map(r => [r.entry_id, { actorId: r.actor_id, observed: r.observed, status: r.status, evidenceRef: r.evidence_ref, actorLabel: r.actor_label, updatedAt: r.updated_at }]));
  const verifications = Object.fromEntries(entriesOf(document).map(e => [e.id, obsById.get(e.id) ?? { observed: e.observed ?? '', status: e.status, evidenceRef: e.evidenceRef ?? '', actorLabel: null, updatedAt: null }]));

  const targets = targetsOf(document), grouped = new Map();
  for (const r of attestations) {
    if (!targets.has(r.target_id)) continue;
    if (!grouped.has(r.target_id)) grouped.set(r.target_id, new Map());
    grouped.get(r.target_id).set(r.actor_id, { id: r.receipt_id, actorId: r.actor_id, actorLabel: r.actor_label, action: r.action, note: r.note, revision: r.revision, stale: r.revision !== revision, createdAt: r.created_at, ...(r.action_status === null ? {} : { actionStatus: r.action_status }) });
  }
  const receipts = Object.fromEntries([...grouped].map(([t, m]) => [t, [...m.values()]]));
  const commentCounts = Object.create(null);
  for (const r of comments) if (!r.parent_id && r.status === 'open') commentCounts[r.target_id] = (commentCounts[r.target_id] ?? 0) + 1;

  const actionSummary = { total: 0, done: 0, inProgress: 0, blocked: 0, todo: 0 };
  for (const { status } of Object.values(actionStates)) { actionSummary.total++; actionSummary[status === 'in_progress' ? 'inProgress' : status]++; }
  const verificationSummary = { total: 0, passed: 0, failed: 0, blocked: 0, untested: 0 };
  for (const { status } of Object.values(verifications)) { verificationSummary.total++; verificationSummary[status]++; }
  const agreementSummary = { total: 0, approved: 0, changesRequested: 0, pending: 0 };
  for (const c of clausesOf(document)) {
    agreementSummary.total++;
    const cur = (receipts[c.id] ?? []).filter(r => !r.stale), ok = cur.filter(r => ['approved', 'waived'].includes(r.action));
    const req = c.requiredApproverIds ?? c.requiredApprovers ?? [];
    if (cur.some(r => r.action === 'changes_requested')) agreementSummary.changesRequested++;
    else if (req.length ? req.every(l => ok.some(r => (c.requiredApproverIds ? r.actorId : r.actorLabel) === l)) : ok.length > 0) agreementSummary.approved++;
    else agreementSummary.pending++;
  }
  const openCommentCount = Object.values(commentCounts).reduce((s, n) => s + n, 0);
  const staleReceiptCount = Object.values(receipts).flat().filter(r => r.stale).length;
  const blockers = [
    [agreementSummary.pending, '条约定待确认'], [agreementSummary.changesRequested, '条约定需修改'],
    [actionSummary.total - actionSummary.done, '项行动未完成'], [verificationSummary.total - verificationSummary.passed, '项核验未通过'],
    [openCommentCount, '条批注待解决'], [staleReceiptCount, '条回执待重新确认']
  ].filter(([n]) => n > 0);
  return {
    actionStates, verifications, receipts, commentCounts,
    pulse: { canSignOff: !blockers.length, headline: !blockers.length ? '可以签收' : '暂不能签收 · ' + blockers[0].join(' '), actionSummary, verificationSummary, agreementSummary, openCommentCount, staleReceiptCount }
  };
}

const commentView = r => ({ id: r.id, boardId: r.board_id, targetId: r.target_id, parentId: r.parent_id, revision: r.revision, body: r.body, attachmentIds: decode(r.attachment_ids), actorId: r.actor_id, actorLabel: r.actor_label, status: r.status, resolvedBy: r.resolved_by, resolvedAt: r.resolved_at, createdAt: r.created_at });
const attachmentView = r => ({ id: r.id, boardId: r.board_id, targetId: r.target_id, filename: r.filename, contentType: r.content_type, sizeBytes: r.size_bytes, sha256: r.sha256, actorId: r.actor_id, actorLabel: r.actor_label, createdAt: r.created_at, url: `/api/boards/${r.board_id}/attachments/${r.id}` });
const agentContextSummaryView = r => ({ targetId: r.target_id, key: r.context_key, summary: r.summary, revision: r.revision, sizeBytes: r.size_bytes, actorId: r.actor_id, actorLabel: r.actor_label, createdAt: r.created_at, updatedAt: r.updated_at });
const agentContextView = r => ({ boardId: r.board_id, ...agentContextSummaryView(r), body: r.body });
const allowedAttachmentTypes = new Set(['image/png', 'image/jpeg', 'image/webp', 'image/gif', 'application/pdf', 'text/csv', 'text/plain', 'text/markdown', 'application/json', 'application/zip']);

async function attachmentForm(request) {
  if (!/^multipart\/form-data(?:\s*;|$)/i.test(request.headers.get('content-type') ?? '')) throw new AppError('Expected multipart/form-data.');
  let form;
  try { form = await request.formData(); } catch { throw new AppError('Invalid multipart payload.'); }
  const file = form.get('file');
  if (!(file instanceof File) || !file.name) throw new AppError('A file is required.');
  if (file.size > 10 * 1024 * 1024) throw new AppError('File exceeds 10 MiB.');
  if (!allowedAttachmentTypes.has(file.type) && !(file.type === 'application/octet-stream' && /\.(csv|log|sql|json|zip|md|txt|pdf)$/i.test(file.name))) throw new AppError('Unsupported attachment type.');
  return { file, targetId: parseInput(attachmentTargetSchema, form.get('targetId') ?? undefined) };
}

function patchDocument(document, operations) {
  const { cards } = document;
  for (const op of operations) {
    if (op.op === 'update_meta') {
      const { op: _, ...fields } = op;
      if (fields.owner !== undefined && fields.ownerId === undefined) delete document.ownerId;
      Object.assign(document, fields);
      continue;
    }
    const idx = cards.findIndex(c => c.id === (op.cardId ?? op.card.id));
    if (op.op === 'remove_card') { if (idx === -1) throw new AppError('Card not found.', 404); cards.splice(idx, 1); continue; }
    if (idx !== -1 && !op.afterId) { cards[idx] = op.card; continue; }
    if (idx !== -1) cards.splice(idx, 1);
    const anchor = op.afterId ? cards.findIndex(c => c.id === op.afterId) : cards.length - 1;
    if (op.afterId && anchor === -1) throw new AppError('Anchor card not found.', 400);
    cards.splice(anchor + 1, 0, op.card);
  }
  return parseInput(documentSchema, document);
}

export class BoardService {
  constructor(db, actor, listMembers, files, viaMcp) { Object.assign(this, { db, member: actor, actor: { ...actor, viaMcp }, listMembers, files }); }
  whoami() { return this.member; }

  async bindMembers(document) {
    const members = await this.listMembers(), byId = new Map(members.map(m => [m.id, m]));
    const matching = name => { const v = members.find(m => m.alias === name); return v ? [v] : members.filter(m => m.label === name); };
    const display = id => {
      const p = byId.get(id);
      if (!p) throw new AppError('Unknown member ID. Check list_members.');
      return members.some(o => o.id !== id && o.label === p.label) ? `${p.label} (${p.email})` : p.label;
    };
    if (document.recipientIds) { document.recipientIds = [...new Set(document.recipientIds)]; document.recipientIds.forEach(display); }
    for (const item of [document, ...actionsOf(document)]) {
      if (!item.ownerId && item.owner) { const m = matching(item.owner); if (m.length === 1) item.ownerId = m[0].id; }
      if (item.ownerId) item.owner = display(item.ownerId);
    }
    for (const clause of clausesOf(document)) {
      for (const item of [clause, clause.proposed]) {
        if (!item || typeof item !== 'object') continue;
        if (!item.requiredApproverIds && item.requiredApprovers?.length) {
          item.requiredApproverIds = item.requiredApprovers.map(label => {
            const m = matching(label);
            if (m.length !== 1) throw new AppError('Specify requiredApproverIds from list_members for unknown or ambiguous signers.');
            return m[0].id;
          });
        }
        const ids = item.requiredApproverIds;
        if (!ids) continue;
        if (new Set(ids).size !== ids.length) throw new AppError('Duplicate approver ID.');
        item.requiredApprovers = ids.map(display);
      }
    }
    return parseInput(documentSchema, document);
  }

  recordQuery(id) {
    return this.db.prepare(`SELECT a.*,d.document AS draft_document,d.base_revision,d.draft_version,d.actor_id AS draft_actor_id,d.actor_label AS draft_actor_label,d.updated_at AS draft_updated_at,
      r.document AS published_document FROM ap_boards a JOIN ap_drafts d ON d.board_id=a.id LEFT JOIN ap_revisions r ON r.board_id=a.id AND r.revision=a.current_revision WHERE a.id=?`).bind(id);
  }
  requireRecord(row) { if (!row) throw new AppError('Board not found.', 404); return row; }
  async record(id) { return this.requireRecord(await this.recordQuery(id).first()); }
  attachmentQuery(id, targetId) {
    return targetId === undefined
      ? this.db.prepare('SELECT * FROM ap_attachments WHERE board_id=? ORDER BY created_at,id').bind(id)
      : this.db.prepare('SELECT * FROM ap_attachments WHERE board_id=? AND target_id=? ORDER BY created_at,id').bind(id, targetId);
  }
  async listAttachments({ boardId: id, targetId }) { await this.record(id); return (await this.attachmentQuery(id, targetId).all()).results.map(attachmentView); }

  async uploadAttachment(id, request) {
    const board = await this.record(id), { file, targetId } = await attachmentForm(request), { db, actor, files } = this;
    if (!files && file.size > 750 * 1024) throw new AppError('Attachments larger than 750 KiB require Cloudflare R2.', 413);
    const attachmentId = uid(), date = now(), key = `${id}/${attachmentId}`, bytes = await file.arrayBuffer(), digest = await sha256Hex(bytes);
    const row = { id: attachmentId, board_id: id, target_id: targetId, filename: file.name, content_type: file.type, size_bytes: file.size, sha256: digest, r2_key: key, actor_id: actor.id, actor_label: actor.label, created_at: date };
    const insertMeta = db.prepare('INSERT INTO ap_attachments(id,board_id,target_id,filename,content_type,size_bytes,sha256,r2_key,actor_id,actor_label,created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)').bind(attachmentId, id, targetId, file.name, file.type, file.size, digest, key, actor.id, actor.label, date);
    const tail = [event(db, actor, id, board.current_revision, 'attachment_uploaded', date, { targetId, detail: { attachmentId } }), touch(db, id, date)];
    if (files) {
      try { await files.put(key, bytes, { httpMetadata: { contentType: file.type } }); await db.batch([insertMeta, ...tail]); }
      catch (err) { try { await files.delete(key); } catch (e) { console.error('Attachment cleanup failed.', key, e); } throw err; }
    } else await db.batch([insertMeta, db.prepare('INSERT INTO ap_attachment_blobs(attachment_id,data) VALUES (?,?)').bind(attachmentId, new Uint8Array(bytes)), ...tail]);
    return attachmentView(row);
  }

  async downloadAttachment({ boardId: id, attachmentId }) {
    await this.record(id);
    const row = await this.db.prepare('SELECT * FROM ap_attachments WHERE board_id=? AND id=?').bind(id, attachmentId).first();
    if (!row) throw new AppError('Attachment not found.', 404);
    if (this.files) { const obj = await this.files.get(row.r2_key); if (obj) return { attachment: attachmentView(row), body: obj.body }; }
    const blob = await this.db.prepare('SELECT data FROM ap_attachment_blobs WHERE attachment_id=?').bind(attachmentId).first();
    if (!blob?.data) throw new AppError('Attachment not found.', 404);
    return { attachment: attachmentView(row), body: blob.data instanceof Uint8Array ? blob.data : new Uint8Array(blob.data) };
  }

  async list({ project } = {}) {
    const args = project !== undefined ? [project] : [];
    const { results } = await this.db.prepare(`SELECT a.*,d.document AS draft_document,d.draft_version,r.document AS published_document,
      (SELECT json_group_array(json_object('target_id',c.target_id,'parent_id',c.parent_id,'status',c.status)) FROM ap_comments c WHERE c.board_id=a.id AND c.parent_id IS NULL AND c.status='open') AS comments,
      (SELECT json_group_array(json_object('target_id',s.target_id,'status',s.status,'note',s.note,'updated_at',s.updated_at)) FROM ap_action_states s WHERE s.board_id=a.id AND s.revision=a.current_revision) AS states,
      (SELECT json_group_array(json_object('entry_id',v.entry_id,'status',v.status,'observed',v.observed,'evidence_ref',v.evidence_ref,'actor_label',v.actor_label,'updated_at',v.updated_at)) FROM ap_verifications v WHERE v.board_id=a.id AND v.revision=a.current_revision) AS observations,
      (SELECT json_group_array(json_object('receipt_id',t.receipt_id,'target_id',t.target_id,'actor_id',t.actor_id,'actor_label',t.actor_label,'action',t.action,'note',t.note,'revision',t.revision,'action_status',t.action_status,'created_at',t.created_at) ORDER BY t.revision,t.id) FROM ap_receipts t WHERE t.board_id=a.id AND t.revision<=a.current_revision) AS attestations
      FROM ap_boards a JOIN ap_drafts d ON d.board_id=a.id LEFT JOIN ap_revisions r ON r.board_id=a.id AND r.revision=a.current_revision ${args.length ? 'WHERE a.project=?' : ''} ORDER BY a.updated_at DESC`).bind(...args).all();
    return results.map(row => {
      const doc = decode(row.published_document ?? row.draft_document);
      const { pulse } = projectCollaboration(doc, row.current_revision, decode(row.states), decode(row.observations), decode(row.attestations), decode(row.comments));
      return { id: row.id, project: row.project, title: doc.title, summary: doc.summary, ownerId: doc.ownerId, owner: doc.owner ?? '', dueDate: doc.dueDate ?? '', currentRevision: row.current_revision, hasDraft: true, hasUnpublishedChanges: row.draft_document !== row.published_document, draftVersion: row.draft_version, cardCount: doc.cards.length, pulse, updatedAt: row.updated_at };
    });
  }

  async create({ document, publishImmediately, changelog }) {
    const { db, actor } = this, id = uid(), date = now(), rev = publishImmediately ? 1 : 0;
    if (!document.owner && !document.ownerId) document.ownerId = actor.id;
    document = await this.bindMembers(document);
    const body = encode(document);
    await db.batch([
      db.prepare('INSERT INTO ap_boards(id,project,current_revision,created_at,updated_at) VALUES (?,?,?,?,?)').bind(id, projectOf(document), rev, date, date),
      db.prepare('INSERT INTO ap_drafts(board_id,base_revision,draft_version,document,actor_id,actor_label,updated_at) VALUES (?,?,1,?,?,?,?)').bind(id, rev, body, actor.id, actor.label, date),
      event(db, actor, id, 0, 'draft_created', date, { detail: { draftVersion: 1 } }),
      ...(publishImmediately ? [
        db.prepare('INSERT INTO ap_revisions(board_id,revision,revision_id,document,changelog,actor_id,actor_label,created_at) VALUES (?,1,?,?,?,?,?,?)').bind(id, uid(), body, changelog, actor.id, actor.label, date),
        event(db, actor, id, 1, 'published', date, { detail: { previousRevision: 0, changelog } })
      ] : [])
    ]);
    return this.get({ boardId: id, ref: publishImmediately ? 'published' : 'draft' });
  }

  async get({ boardId: id, ref = 'published', includeHistory = false }) {
    const { db } = this, isDraft = ref === 'draft', sel = 'COALESCE(?, (SELECT current_revision FROM ap_boards WHERE id=?))', selArgs = [id, isDraft ? 0 : ref === 'published' ? null : ref, id];
    const [record, release, states, obs, attests, comments, atts, unds, creation, revisions, agentCtx, history] = await db.batch([
      this.recordQuery(id),
      db.prepare(`SELECT * FROM ap_revisions WHERE board_id=? AND revision=${sel}`).bind(...selArgs),
      db.prepare(`SELECT * FROM ap_action_states WHERE board_id=? AND revision=${sel}`).bind(...selArgs),
      db.prepare(`SELECT * FROM ap_verifications WHERE board_id=? AND revision=${sel}`).bind(...selArgs),
      db.prepare(`SELECT * FROM ap_receipts WHERE board_id=? AND revision<=${sel} ORDER BY revision,id`).bind(...selArgs),
      db.prepare('SELECT * FROM ap_comments WHERE board_id=? ORDER BY created_at,id').bind(id),
      this.attachmentQuery(id),
      db.prepare(`SELECT e.target_id,e.actor_id,e.actor_label,e.revision,e.type,e.created_at,json_extract(e.detail,'$.key') AS content_key,m.picture FROM ap_events e LEFT JOIN ap_members m ON m.id=e.actor_id WHERE e.board_id=? AND e.type IN ('card_understood','card_understanding_removed') ORDER BY e.id`).bind(id),
      db.prepare("SELECT actor_id AS id,actor_label AS label FROM ap_events WHERE board_id=? AND type='draft_created' ORDER BY id LIMIT 1").bind(id),
      db.prepare('SELECT revision,revision_id AS revisionId,changelog,actor_id AS actorId,actor_label AS actorLabel,created_at AS createdAt FROM ap_revisions WHERE board_id=? ORDER BY revision DESC').bind(id),
      db.prepare('SELECT target_id,context_key,summary,revision,size_bytes,actor_id,actor_label,created_at,updated_at FROM ap_agent_context WHERE board_id=? ORDER BY updated_at DESC,target_id,context_key').bind(id),
      ...(includeHistory ? [db.prepare('SELECT * FROM ap_events WHERE board_id=? ORDER BY id DESC').bind(id)] : [])
    ]);
    const row = this.requireRecord(record.results[0]), version = isDraft ? row.base_revision : ref === 'published' ? row.current_revision : ref, releaseRow = release.results[0];
    if (!isDraft && !version) throw new AppError('No published revision.', 404);
    if (!isDraft && !releaseRow) throw new AppError('Revision not found.', 404);
    const document = decode(isDraft ? row.draft_document : releaseRow.document);
    const legacyNames = new Set(clausesOf(document).flatMap(c => c.requiredApproverIds?.length ? [] : c.requiredApprovers ?? []));
    const members = legacyNames.size || document.recipientIds?.length ? await this.listMembers() : [];
    const board = {
      legacySignerIds: Object.fromEntries(members.filter(m => m.alias && legacyNames.has(m.alias)).map(m => [m.alias, m.id])),
      createdBy: creation.results[0] ?? null, recipients: (document.recipientIds ?? []).map(rid => ({ id: rid, label: members.find(m => m.id === rid)?.label ?? null })),
      id, project: projectOf(document), ref: isDraft ? 'draft' : 'published', revision: version, currentRevision: row.current_revision, revisionId: isDraft ? null : releaseRow.revision_id, document,
      ...projectCollaboration(document, version, states.results, obs.results, attests.results, comments.results),
      comments: comments.results.map(commentView), attachments: atts.results.map(attachmentView), agentContext: agentCtx.results.map(agentContextSummaryView),
      revisions: revisions.results, history: history ? history.results.map(e => ({ ...e, detail: decode(e.detail) })) : [],
      createdAt: row.created_at, updatedAt: row.updated_at, canInteract: !isDraft && version === row.current_revision,
      draftMeta: { baseRevision: row.base_revision, draftVersion: row.draft_version, hasUnpublishedChanges: row.draft_document !== row.published_document, actorId: row.draft_actor_id, actorLabel: row.draft_actor_label, updatedAt: row.draft_updated_at }
    };
    board.understandings = await understandingMap(board, unds.results);
    return { ...board, a2ui: buildSurface(board) };
  }

  async writeDraft(row, document, type, detail = {}) {
    const { db, actor } = this, id = row.id, date = now(), next = row.draft_version + 1;
    checkChanged(await db.batch([
      db.prepare(`UPDATE ap_drafts SET document=?,base_revision=?,draft_version=?,actor_id=?,actor_label=?,updated_at=? WHERE board_id=? AND draft_version=? AND ${currentGuard}`).bind(encode(document), row.current_revision, next, actor.id, actor.label, date, id, row.draft_version, id, row.current_revision),
      event(db, actor, id, row.current_revision, type, date, { detail: { ...detail, draftVersion: next }, guard: 'changes()=1' }),
      db.prepare('UPDATE ap_boards SET updated_at=?,project=CASE WHEN current_revision=0 THEN ? ELSE project END WHERE id=? AND changes()=1').bind(date, projectOf(document), id)
    ]));
    return this.get({ boardId: id, ref: 'draft' });
  }

  saveDraft(input) { return input.boardId === undefined ? this.create({ document: input.document, publishImmediately: false, changelog: '' }) : this.updateDraft(input); }
  async updateDraft({ boardId: id, expectedDraftVersion, mode, document, operations }) {
    const row = await this.record(id);
    if (row.draft_version !== expectedDraftVersion) throw conflict();
    return this.writeDraft(row, await this.bindMembers(mode === 'replace' ? document : patchDocument(decode(row.draft_document), operations)), 'draft_updated');
  }
  async publish({ boardId: id, expectedDraftVersion, expectedRevision, changelog }) {
    const row = await this.record(id);
    if ((expectedDraftVersion !== undefined && expectedDraftVersion !== row.draft_version) || (expectedRevision !== undefined && expectedRevision !== row.current_revision)) throw conflict();
    return this.release(row, decode(row.draft_document), changelog);
  }

  async release(row, document, changelog, targetRevision) {
    const { db, actor } = this, id = row.id, revision = row.current_revision + 1, revisionId = uid(), date = now(), body = encode(document);
    const oldItems = new Map((row.published_document ? actionsOf(decode(row.published_document)) : []).map(i => [i.id, encode(i)]));
    const unchanged = actionsOf(document).filter(i => oldItems.get(i.id) === encode(i)).map(i => i.id);
    const guard = 'EXISTS (SELECT 1 FROM ap_revisions WHERE revision_id=?)';
    checkChanged(await db.batch([
      db.prepare(`INSERT INTO ap_revisions(board_id,revision,revision_id,document,changelog,actor_id,actor_label,created_at) SELECT ?,?,?,?,?,?,?,? WHERE ${currentGuard} AND EXISTS (SELECT 1 FROM ap_drafts WHERE board_id=? AND draft_version=?)`).bind(id, revision, revisionId, body, changelog, actor.id, actor.label, date, id, row.current_revision, id, row.draft_version),
      db.prepare(`INSERT INTO ap_action_states(board_id,revision,target_id,status,note,updated_at) SELECT board_id,?,target_id,status,note,updated_at FROM ap_action_states WHERE board_id=? AND revision=? AND target_id IN (SELECT value FROM json_each(?)) AND ${guard}`).bind(revision, id, row.current_revision, encode(unchanged), revisionId),
      targetRevision === undefined
        ? db.prepare(`UPDATE ap_drafts SET base_revision=? WHERE board_id=? AND ${guard}`).bind(revision, id, revisionId)
        : db.prepare(`UPDATE ap_drafts SET base_revision=?,draft_version=?,document=?,actor_id=?,actor_label=?,updated_at=? WHERE board_id=? AND ${guard}`).bind(revision, row.draft_version + 1, body, actor.id, actor.label, date, id, revisionId),
      db.prepare(`UPDATE ap_boards SET current_revision=?,project=?,updated_at=? WHERE id=? AND ${guard}`).bind(revision, projectOf(document), date, id, revisionId),
      event(db, actor, id, revision, targetRevision === undefined ? 'published' : 'rollback_published', date, { detail: { previousRevision: row.current_revision, changelog, ...(targetRevision === undefined ? {} : { targetRevision }) }, guard, args: [revisionId] })
    ]));
    return this.get({ boardId: id, ref: revision });
  }

  async rollback({ boardId: id, targetRevision, mode, changelog }) {
    const row = await this.record(id), target = await this.db.prepare('SELECT document FROM ap_revisions WHERE board_id=? AND revision=?').bind(id, targetRevision).first();
    if (!target || targetRevision > row.current_revision) throw new AppError('Revision not found.', 404);
    const doc = decode(target.document);
    return mode === 'publish' ? this.release(row, doc, changelog, targetRevision) : this.writeDraft(row, doc, 'draft_restored', { targetRevision, changelog });
  }

  async current(id, revision) {
    const row = await this.record(id);
    if (!row.current_revision) throw new AppError('No published revision.', 404);
    if (row.current_revision !== revision) throw conflict();
    return decode(row.published_document);
  }

  async markUnderstanding({ boardId, cardId, key, revision, draftVersion, understood }) {
    const { db, actor } = this, ref = draftVersion === undefined ? 'published' : 'draft', board = await this.get({ boardId, ref });
    if (revision !== board.revision || (ref === 'draft' && draftVersion !== board.draftMeta.draftVersion)) throw conflict();
    const state = board.understandings[cardId];
    if (!state) throw new AppError('Card not found or empty.', 404);
    if (state.key !== key) throw conflict();
    if (state.people.some(p => p.actorId === actor.id) === understood) return state;
    const guard = ref === 'draft' ? 'EXISTS (SELECT 1 FROM ap_drafts WHERE board_id=? AND draft_version=?)' : currentGuard;
    checkChanged(await db.batch([event(db, actor, boardId, revision, understood ? 'card_understood' : 'card_understanding_removed', now(), { targetId: cardId, detail: { key, draftVersion }, guard, args: [boardId, draftVersion ?? revision] })]));
    const updated = (await this.get({ boardId, ref })).understandings[cardId];
    if (updated?.key !== key) throw conflict();
    return updated;
  }

  async recordReceipt({ boardId: id, revision, targetId, action, note, actionStatus }) {
    const doc = await this.current(id, revision);
    if (!targetsOf(doc).has(targetId)) throw new AppError('Receipt target not found.', 404);
    const clause = clausesOf(doc).find(i => i.id === targetId);
    if (clause) {
      const ids = clause.requiredApproverIds, names = clause.requiredApprovers ?? [];
      if (!(ids?.length ? ids.includes(this.actor.id) : !names.length || (this.actor.alias && names.includes(this.actor.alias)))) throw new AppError('Only designated members can submit a receipt for this clause.', 403);
    }
    if (actionStatus !== undefined && !actionsOf(doc).some(i => i.id === targetId)) throw new AppError('Action status requires an action item.');
    const { db, actor } = this, date = now(), receiptId = uid(), guard = 'EXISTS (SELECT 1 FROM ap_receipts WHERE receipt_id=?)';
    checkChanged(await db.batch([
      db.prepare(`INSERT INTO ap_receipts(receipt_id,board_id,revision,target_id,actor_id,actor_label,action,note,action_status,created_at) SELECT ?,?,?,?,?,?,?,?,?,? WHERE ${currentGuard}`).bind(receiptId, id, revision, targetId, actor.id, actor.label, action, note, actionStatus ?? null, date, id, revision),
      ...(actionStatus === undefined ? [] : [db.prepare(`INSERT INTO ap_action_states(board_id,revision,target_id,status,note,updated_at) SELECT ?,?,?,?,?,? WHERE ${guard} ON CONFLICT(board_id,revision,target_id) DO UPDATE SET status=excluded.status,note=excluded.note,updated_at=excluded.updated_at`).bind(id, revision, targetId, actionStatus, note, date, receiptId)]),
      event(db, actor, id, revision, 'receipt_recorded', date, { targetId, detail: { receiptId, action, note, ...(actionStatus === undefined ? {} : { actionStatus }) }, guard, args: [receiptId] }),
      touch(db, id, date)
    ]));
    return this.get({ boardId: id, ref: revision });
  }

  async recordVerification({ boardId: id, revision, entryId, status, observed, evidenceRef }) {
    const entry = entriesOf(await this.current(id, revision)).find(e => e.id === entryId);
    if (!entry) throw new AppError('Verification entry not found.', 404);
    const { db, actor } = this, date = now();
    checkChanged(await db.batch([
      db.prepare(`INSERT INTO ap_verifications(board_id,revision,entry_id,observed,status,evidence_ref,actor_id,actor_label,updated_at) SELECT ?,?,?,?,?,?,?,?,? WHERE ${currentGuard} ON CONFLICT(board_id,revision,entry_id) DO UPDATE SET observed=COALESCE(?,ap_verifications.observed),status=excluded.status,evidence_ref=COALESCE(?,ap_verifications.evidence_ref),actor_id=excluded.actor_id,actor_label=excluded.actor_label,updated_at=excluded.updated_at`)
        .bind(id, revision, entryId, observed ?? entry.observed ?? '', status, evidenceRef ?? entry.evidenceRef ?? '', actor.id, actor.label, date, id, revision, observed ?? null, evidenceRef ?? null),
      event(db, actor, id, revision, 'verification_recorded', date, { targetId: entryId, detail: { status, observed, evidenceRef }, guard: 'changes()=1' }),
      touch(db, id, date)
    ]));
    return this.get({ boardId: id, ref: revision });
  }

  comment({ op, ...input }) { return op === 'add' ? this.addComment(input) : this.resolveComment({ ...input, status: op === 'resolve' ? 'resolved' : 'open' }); }

  async addComment({ boardId: id, revision, targetId, parentId, body, attachmentIds = [] }) {
    const doc = await this.current(id, revision), { db, actor } = this, date = now(), commentId = uid();
    if (parentId) {
      const parent = await db.prepare('SELECT target_id FROM ap_comments WHERE id=? AND board_id=?').bind(parentId, id).first();
      if (!parent || parent.target_id !== targetId) throw new AppError('Parent comment not found for target.', 404);
    } else if (!targetsOf(doc).has(targetId)) throw new AppError('Comment target not found.', 404);
    if (attachmentIds.length) {
      const { count } = await db.prepare('SELECT COUNT(*) AS count FROM ap_attachments WHERE board_id=? AND id IN (SELECT value FROM json_each(?))').bind(id, encode(attachmentIds)).first();
      if (count !== new Set(attachmentIds).size) throw new AppError('All attachments must belong to this board.');
    }
    checkChanged(await db.batch([
      db.prepare(`INSERT INTO ap_comments(id,board_id,target_id,parent_id,revision,body,actor_id,actor_label,created_at,attachment_ids) SELECT ?,?,?,?,?,?,?,?,?,? WHERE ${currentGuard}`).bind(commentId, id, targetId, parentId ?? null, revision, body, actor.id, actor.label, date, encode(attachmentIds), id, revision),
      event(db, actor, id, revision, 'comment_added', date, { targetId, detail: { commentId, parentId: parentId ?? null }, guard: 'changes()=1' }),
      touch(db, id, date)
    ]));
    return commentView(await db.prepare('SELECT * FROM ap_comments WHERE id=?').bind(commentId).first());
  }

  async resolveComment({ boardId: id, commentId, status }) {
    const row = await this.record(id), { db, actor } = this, date = now(), resolved = status === 'resolved';
    const c = await db.prepare('SELECT target_id FROM ap_comments WHERE board_id=? AND id=? AND parent_id IS NULL').bind(id, commentId).first();
    if (!c) throw new AppError('Comment thread not found.', 404);
    checkChanged(await db.batch([
      db.prepare(`UPDATE ap_comments SET status=?,resolved_by=?,resolved_at=? WHERE id=? AND board_id=? AND ${currentGuard}`).bind(status, resolved ? actor.id : null, resolved ? date : null, commentId, id, id, row.current_revision),
      event(db, actor, id, row.current_revision, resolved ? 'comment_resolved' : 'comment_reopened', date, { targetId: c.target_id, detail: { commentId }, guard: 'changes()=1' }),
      touch(db, id, date)
    ]));
    return commentView(await db.prepare('SELECT * FROM ap_comments WHERE id=?').bind(commentId).first());
  }

  async getAgentContext({ boardId: id, targetId, key }) {
    await this.record(id);
    const conds = ['board_id=?'], args = [id];
    if (targetId !== undefined) { conds.push('target_id=?'); args.push(targetId); }
    if (key !== undefined) { conds.push('context_key=?'); args.push(key); }
    return (await this.db.prepare(`SELECT * FROM ap_agent_context WHERE ${conds.join(' AND ')} ORDER BY updated_at DESC,target_id,context_key`).bind(...args).all()).results.map(agentContextView);
  }

  async saveAgentContext({ boardId: id, targetId, key, summary, body, revision }) {
    const row = await this.record(id), valid = new Set([...targetsOf(decode(row.draft_document)), ...(row.published_document ? targetsOf(decode(row.published_document)) : [])]);
    if (!valid.has(targetId)) throw new AppError('Agent context target not found.', 404);
    const refRev = revision ?? row.current_revision;
    if (refRev > row.current_revision) throw new AppError('Revision exceeds current board revision.');
    const { db, actor } = this, date = now(), keyStmt = db.prepare('SELECT * FROM ap_agent_context WHERE board_id=? AND target_id=? AND context_key=?').bind(id, targetId, key);
    const existing = await keyStmt.first();
    if (!existing && (await db.prepare('SELECT COUNT(*) AS count FROM ap_agent_context WHERE board_id=?').bind(id).first()).count >= 50) throw new AppError('Board reached the 50 agent context entry limit.');
    const sizeBytes = new TextEncoder().encode(body).byteLength;
    await db.batch([
      db.prepare('INSERT INTO ap_agent_context(board_id,target_id,context_key,summary,body,revision,size_bytes,actor_id,actor_label,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(board_id,target_id,context_key) DO UPDATE SET summary=excluded.summary,body=excluded.body,revision=excluded.revision,size_bytes=excluded.size_bytes,actor_id=excluded.actor_id,actor_label=excluded.actor_label,updated_at=excluded.updated_at')
        .bind(id, targetId, key, summary, body, refRev, sizeBytes, actor.id, actor.label, date, date),
      event(db, actor, id, row.current_revision, 'agent_context_saved', date, { targetId, detail: { key, summary, sizeBytes, revision: refRev, updated: Boolean(existing) }, guard: 'changes()=1' }),
      touch(db, id, date)
    ]);
    return agentContextView(await keyStmt.first());
  }

  async deleteAgentContext({ boardId: id, targetId, key }) {
    const row = await this.record(id), { db, actor } = this, date = now();
    const res = await db.batch([
      db.prepare('DELETE FROM ap_agent_context WHERE board_id=? AND target_id=? AND context_key=?').bind(id, targetId, key),
      event(db, actor, id, row.current_revision, 'agent_context_deleted', date, { targetId, detail: { key }, guard: 'changes()=1' }),
      touch(db, id, date)
    ]);
    if (!res[0].meta.changes) throw new AppError('Agent context entry not found.', 404);
    return { deleted: true, boardId: id, targetId, key };
  }

  async ping({ boardId: id }) {
    const [record, events] = await this.db.batch([
      this.db.prepare('SELECT a.current_revision,a.updated_at,d.draft_version,(d.document IS NOT r.document) AS has_unpublished_changes FROM ap_boards a JOIN ap_drafts d ON d.board_id=a.id LEFT JOIN ap_revisions r ON r.board_id=a.id AND r.revision=a.current_revision WHERE a.id=?').bind(id),
      this.db.prepare('SELECT id,created_at FROM ap_events WHERE board_id=? ORDER BY id DESC LIMIT 1').bind(id)
    ]);
    const row = this.requireRecord(record.results[0]), last = events.results[0];
    return { currentRevision: row.current_revision, draftVersion: row.draft_version, hasUnpublishedChanges: Boolean(row.has_unpublished_changes), lastEventId: last?.id ?? 0, updatedAt: row.updated_at };
  }
}
