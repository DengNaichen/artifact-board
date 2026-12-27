import { projectReceipts } from '../shared/agreements.ts';
import { AppError } from '../core/errors.js';
import { decode, projectOf } from '../core/storage.js';
import { actionsOf, clausesOf, entriesOf, targetsOf } from '../schema.js';
import { buildSurface } from '../surface.js';
import { understandingMap } from '../understanding.js';
import { computePulse, countOpenThreads } from '../shared/pulse.ts';
import { commentView, attachmentView, agentContextSummaryView } from './views.js';
import { attachmentQuery } from './attachments.js';
import { requireRecord, recordQuery } from './records.js';

function projectCollaboration(document, revision, states, observations, attestations, comments) {
  const stateById = new Map(
    states.map((r) => [r.target_id, { status: r.status, note: r.note, updatedAt: r.updated_at }]),
  );
  const actionStates = Object.fromEntries(
    actionsOf(document).map((i) => [
      i.id,
      stateById.get(i.id) ?? { status: i.defaultStatus ?? 'todo', note: '', updatedAt: null },
    ]),
  );
  const obsById = new Map(
    observations.map((r) => [
      r.entry_id,
      {
        actorId: r.actor_id,
        observed: r.observed,
        status: r.status,
        evidenceRef: r.evidence_ref,
        actorLabel: r.actor_label,
        updatedAt: r.updated_at,
      },
    ]),
  );
  const verifications = Object.fromEntries(
    entriesOf(document).map((e) => [
      e.id,
      obsById.get(e.id) ?? {
        observed: e.observed ?? '',
        status: e.status,
        evidenceRef: e.evidenceRef ?? '',
        actorLabel: null,
        updatedAt: null,
      },
    ]),
  );

  const receipts = projectReceipts(
    targetsOf(document),
    revision,
    attestations.map((r) => [
      r.target_id,
      {
        id: r.receipt_id,
        actorId: r.actor_id,
        actorLabel: r.actor_label,
        action: r.action,
        note: r.note,
        revision: r.revision,
        createdAt: r.created_at,
        ...(r.action_status === null ? {} : { actionStatus: r.action_status }),
      },
    ]),
  );
  const commentCounts = countOpenThreads(
    comments.map((r) => ({ targetId: r.target_id, parentId: r.parent_id, status: r.status })),
  );
  return {
    actionStates,
    verifications,
    receipts,
    commentCounts,
    pulse: computePulse(document, actionStates, verifications, receipts, commentCounts),
  };
}
export function boardQueries({ db, listMembers }) {
  async function list({ project } = {}) {
    const args = project !== undefined ? [project] : [];
    const { results } = await db
      .prepare(
        `SELECT a.*,d.document AS draft_document,d.draft_version,r.document AS published_document,
      (SELECT json_group_array(json_object('target_id',c.target_id,'parent_id',c.parent_id,'status',c.status)) FROM ap_comments c WHERE c.board_id=a.id AND c.parent_id IS NULL AND c.status='open') AS comments,
      (SELECT json_group_array(json_object('target_id',s.target_id,'status',s.status,'note',s.note,'updated_at',s.updated_at)) FROM ap_action_states s WHERE s.board_id=a.id AND s.revision=a.current_revision) AS states,
      (SELECT json_group_array(json_object('entry_id',v.entry_id,'status',v.status,'observed',v.observed,'evidence_ref',v.evidence_ref,'actor_label',v.actor_label,'updated_at',v.updated_at)) FROM ap_verifications v WHERE v.board_id=a.id AND v.revision=a.current_revision) AS observations,
      (SELECT json_group_array(json_object('receipt_id',t.receipt_id,'target_id',t.target_id,'actor_id',t.actor_id,'actor_label',t.actor_label,'action',t.action,'note',t.note,'revision',t.revision,'action_status',t.action_status,'created_at',t.created_at) ORDER BY t.revision,t.id) FROM ap_receipts t WHERE t.board_id=a.id AND t.revision<=a.current_revision) AS attestations
      FROM ap_boards a JOIN ap_drafts d ON d.board_id=a.id LEFT JOIN ap_revisions r ON r.board_id=a.id AND r.revision=a.current_revision ${args.length ? 'WHERE a.project=?' : ''} ORDER BY a.updated_at DESC`,
      )
      .bind(...args)
      .all();
    return results.map((row) => {
      const doc = decode(row.published_document ?? row.draft_document);
      const { pulse } = projectCollaboration(
        doc,
        row.current_revision,
        decode(row.states),
        decode(row.observations),
        decode(row.attestations),
        decode(row.comments),
      );
      return {
        id: row.id,
        project: row.project,
        title: doc.title,
        summary: doc.summary,
        ownerId: doc.ownerId,
        owner: doc.owner ?? '',
        dueDate: doc.dueDate ?? '',
        currentRevision: row.current_revision,
        hasDraft: true,
        hasUnpublishedChanges: row.draft_document !== row.published_document,
        draftVersion: row.draft_version,
        cardCount: doc.cards.length,
        pulse,
        updatedAt: row.updated_at,
      };
    });
  }

  async function get({ boardId: id, ref = 'published', includeHistory = false }) {
    const isDraft = ref === 'draft',
      sel = 'COALESCE(?, (SELECT current_revision FROM ap_boards WHERE id=?))',
      selArgs = [id, isDraft ? 0 : ref === 'published' ? null : ref, id];
    const [record, release, states, obs, attests, comments, atts, unds, creation, revisions, agentCtx, history] =
      await db.batch([
        recordQuery(db, id),
        db.prepare(`SELECT * FROM ap_revisions WHERE board_id=? AND revision=${sel}`).bind(...selArgs),
        db.prepare(`SELECT * FROM ap_action_states WHERE board_id=? AND revision=${sel}`).bind(...selArgs),
        db.prepare(`SELECT * FROM ap_verifications WHERE board_id=? AND revision=${sel}`).bind(...selArgs),
        db
          .prepare(`SELECT * FROM ap_receipts WHERE board_id=? AND revision<=${sel} ORDER BY revision,id`)
          .bind(...selArgs),
        db.prepare('SELECT * FROM ap_comments WHERE board_id=? ORDER BY created_at,id').bind(id),
        attachmentQuery(db, id),
        db
          .prepare(
            `SELECT e.target_id,e.actor_id,e.actor_label,e.revision,e.type,e.created_at,json_extract(e.detail,'$.key') AS content_key,m.picture FROM ap_events e LEFT JOIN ap_members m ON m.id=e.actor_id WHERE e.board_id=? AND e.type IN ('card_understood','card_understanding_removed') ORDER BY e.id`,
          )
          .bind(id),
        db
          .prepare(
            "SELECT actor_id AS id,actor_label AS label FROM ap_events WHERE board_id=? AND type='draft_created' ORDER BY id LIMIT 1",
          )
          .bind(id),
        db
          .prepare(
            'SELECT revision,revision_id AS revisionId,changelog,actor_id AS actorId,actor_label AS actorLabel,created_at AS createdAt FROM ap_revisions WHERE board_id=? ORDER BY revision DESC',
          )
          .bind(id),
        db
          .prepare(
            'SELECT target_id,context_key,summary,revision,size_bytes,actor_id,actor_label,created_at,updated_at FROM ap_agent_context WHERE board_id=? ORDER BY updated_at DESC,target_id,context_key',
          )
          .bind(id),
        ...(includeHistory
          ? [db.prepare('SELECT * FROM ap_events WHERE board_id=? ORDER BY id DESC').bind(id)]
          : []),
      ]);
    const row = requireRecord(record.results[0]),
      version = isDraft ? row.base_revision : ref === 'published' ? row.current_revision : ref,
      releaseRow = release.results[0];
    if (!isDraft && !version) throw new AppError('No published revision.', 404);
    if (!isDraft && !releaseRow) throw new AppError('Revision not found.', 404);
    const document = decode(isDraft ? row.draft_document : releaseRow.document);
    const legacyNames = new Set(
      clausesOf(document).flatMap((c) => (c.requiredApproverIds?.length ? [] : (c.requiredApprovers ?? []))),
    );
    const members = legacyNames.size || document.recipientIds?.length ? await listMembers() : [];
    const board = {
      legacySignerIds: Object.fromEntries(
        members.filter((m) => m.alias && legacyNames.has(m.alias)).map((m) => [m.alias, m.id]),
      ),
      createdBy: creation.results[0] ?? null,
      recipients: (document.recipientIds ?? []).map((rid) => ({
        id: rid,
        label: members.find((m) => m.id === rid)?.label ?? null,
      })),
      id,
      project: projectOf(document),
      ref: isDraft ? 'draft' : 'published',
      revision: version,
      currentRevision: row.current_revision,
      revisionId: isDraft ? null : releaseRow.revision_id,
      document,
      ...projectCollaboration(document, version, states.results, obs.results, attests.results, comments.results),
      comments: comments.results.map(commentView),
      attachments: atts.results.map(attachmentView),
      agentContext: agentCtx.results.map(agentContextSummaryView),
      revisions: revisions.results,
      history: history ? history.results.map((e) => ({ ...e, detail: decode(e.detail) })) : [],
      createdAt: row.created_at,
      updatedAt: row.updated_at,
      canInteract: !isDraft && version === row.current_revision,
      draftMeta: {
        baseRevision: row.base_revision,
        draftVersion: row.draft_version,
        hasUnpublishedChanges: row.draft_document !== row.published_document,
        actorId: row.draft_actor_id,
        actorLabel: row.draft_actor_label,
        updatedAt: row.draft_updated_at,
      },
    };
    board.understandings = await understandingMap(board, unds.results);
    return { ...board, a2ui: buildSurface(board) };
  }

  async function ping({ boardId: id }) {
    const [record, events] = await db.batch([
      db
        .prepare(
          'SELECT a.current_revision,a.updated_at,d.draft_version,(d.document IS NOT r.document) AS has_unpublished_changes FROM ap_boards a JOIN ap_drafts d ON d.board_id=a.id LEFT JOIN ap_revisions r ON r.board_id=a.id AND r.revision=a.current_revision WHERE a.id=?',
        )
        .bind(id),
      db.prepare('SELECT id,created_at FROM ap_events WHERE board_id=? ORDER BY id DESC LIMIT 1').bind(id),
    ]);
    const row = requireRecord(record.results[0]),
      last = events.results[0];
    return {
      currentRevision: row.current_revision,
      draftVersion: row.draft_version,
      hasUnpublishedChanges: Boolean(row.has_unpublished_changes),
      lastEventId: last?.id ?? 0,
      updatedAt: row.updated_at,
    };
  }

  return { list, get, ping };
}
