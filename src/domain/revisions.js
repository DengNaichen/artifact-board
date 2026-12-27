import { AppError } from '../core/errors.js';
import {
  now,
  uid,
  encode,
  decode,
  projectOf,
  currentGuard,
  conflict,
  checkChanged,
  event,
} from '../core/storage.js';
import { unchangedActionIds } from '../shared/revisions.ts';

import { bindMembers, patchDocument } from './documents.js';
export function revisions({ db, actor, record, get, listMembers }) {
  async function create({ document, publishImmediately, changelog }) {
    const id = uid(),
      date = now(),
      rev = publishImmediately ? 1 : 0;
    if (!document.owner && !document.ownerId) document.ownerId = actor.id;
    document = await bindMembers(document, listMembers);
    const body = encode(document);
    await db.batch([
      db
        .prepare('INSERT INTO ap_boards(id,project,current_revision,created_at,updated_at) VALUES (?,?,?,?,?)')
        .bind(id, projectOf(document), rev, date, date),
      db
        .prepare(
          'INSERT INTO ap_drafts(board_id,base_revision,draft_version,document,actor_id,actor_label,updated_at) VALUES (?,?,1,?,?,?,?)',
        )
        .bind(id, rev, body, actor.id, actor.label, date),
      event(db, actor, id, 0, 'draft_created', date, { detail: { draftVersion: 1 } }),
      ...(publishImmediately
        ? [
            db
              .prepare(
                'INSERT INTO ap_revisions(board_id,revision,revision_id,document,changelog,actor_id,actor_label,created_at) VALUES (?,1,?,?,?,?,?,?)',
              )
              .bind(id, uid(), body, changelog, actor.id, actor.label, date),
            event(db, actor, id, 1, 'published', date, { detail: { previousRevision: 0, changelog } }),
          ]
        : []),
    ]);
    return get({ boardId: id, ref: publishImmediately ? 'published' : 'draft' });
  }

  async function writeDraft(row, document, type, detail = {}) {
    const id = row.id,
      date = now(),
      next = row.draft_version + 1;
    checkChanged(
      await db.batch([
        db
          .prepare(
            `UPDATE ap_drafts SET document=?,base_revision=?,draft_version=?,actor_id=?,actor_label=?,updated_at=? WHERE board_id=? AND draft_version=? AND ${currentGuard}`,
          )
          .bind(
            encode(document),
            row.current_revision,
            next,
            actor.id,
            actor.label,
            date,
            id,
            row.draft_version,
            id,
            row.current_revision,
          ),
        event(db, actor, id, row.current_revision, type, date, {
          detail: { ...detail, draftVersion: next },
          guard: 'changes()=1',
        }),
        db
          .prepare(
            'UPDATE ap_boards SET updated_at=?,project=CASE WHEN current_revision=0 THEN ? ELSE project END WHERE id=? AND changes()=1',
          )
          .bind(date, projectOf(document), id),
      ]),
    );
    return get({ boardId: id, ref: 'draft' });
  }

  function saveDraft(input) {
    return input.boardId === undefined
      ? create({ document: input.document, publishImmediately: false, changelog: '' })
      : updateDraft(input);
  }
  async function updateDraft({ boardId: id, expectedDraftVersion, mode, document, operations }) {
    const row = await record(id);
    if (row.draft_version !== expectedDraftVersion) throw conflict();
    return writeDraft(
      row,
      await bindMembers(
        mode === 'replace' ? document : patchDocument(decode(row.draft_document), operations),
        listMembers,
      ),
      'draft_updated',
    );
  }
  async function publish({ boardId: id, expectedDraftVersion, expectedRevision, changelog }) {
    const row = await record(id);
    if (
      (expectedDraftVersion !== undefined && expectedDraftVersion !== row.draft_version) ||
      (expectedRevision !== undefined && expectedRevision !== row.current_revision)
    )
      throw conflict();
    return release(row, decode(row.draft_document), changelog);
  }

  async function release(row, document, changelog, targetRevision) {
    const id = row.id,
      revision = row.current_revision + 1,
      revisionId = uid(),
      date = now(),
      body = encode(document);
    const unchanged = unchangedActionIds(
      row.published_document ? decode(row.published_document) : undefined,
      document,
    );
    const guard = 'EXISTS (SELECT 1 FROM ap_revisions WHERE revision_id=?)';
    checkChanged(
      await db.batch([
        db
          .prepare(
            `INSERT INTO ap_revisions(board_id,revision,revision_id,document,changelog,actor_id,actor_label,created_at) SELECT ?,?,?,?,?,?,?,? WHERE ${currentGuard} AND EXISTS (SELECT 1 FROM ap_drafts WHERE board_id=? AND draft_version=?)`,
          )
          .bind(
            id,
            revision,
            revisionId,
            body,
            changelog,
            actor.id,
            actor.label,
            date,
            id,
            row.current_revision,
            id,
            row.draft_version,
          ),
        db
          .prepare(
            `INSERT INTO ap_action_states(board_id,revision,target_id,status,note,updated_at) SELECT board_id,?,target_id,status,note,updated_at FROM ap_action_states WHERE board_id=? AND revision=? AND target_id IN (SELECT value FROM json_each(?)) AND ${guard}`,
          )
          .bind(revision, id, row.current_revision, encode(unchanged), revisionId),
        targetRevision === undefined
          ? db
              .prepare(`UPDATE ap_drafts SET base_revision=? WHERE board_id=? AND ${guard}`)
              .bind(revision, id, revisionId)
          : db
              .prepare(
                `UPDATE ap_drafts SET base_revision=?,draft_version=?,document=?,actor_id=?,actor_label=?,updated_at=? WHERE board_id=? AND ${guard}`,
              )
              .bind(revision, row.draft_version + 1, body, actor.id, actor.label, date, id, revisionId),
        db
          .prepare(`UPDATE ap_boards SET current_revision=?,project=?,updated_at=? WHERE id=? AND ${guard}`)
          .bind(revision, projectOf(document), date, id, revisionId),
        event(db, actor, id, revision, targetRevision === undefined ? 'published' : 'rollback_published', date, {
          detail: {
            previousRevision: row.current_revision,
            changelog,
            ...(targetRevision === undefined ? {} : { targetRevision }),
          },
          guard,
          args: [revisionId],
        }),
      ]),
    );
    return get({ boardId: id, ref: revision });
  }

  async function rollback({ boardId: id, targetRevision, mode, changelog }) {
    const row = await record(id),
      target = await db
        .prepare('SELECT document FROM ap_revisions WHERE board_id=? AND revision=?')
        .bind(id, targetRevision)
        .first();
    if (!target || targetRevision > row.current_revision) throw new AppError('Revision not found.', 404);
    const doc = decode(target.document);
    return mode === 'publish'
      ? release(row, doc, changelog, targetRevision)
      : writeDraft(row, doc, 'draft_restored', { targetRevision, changelog });
  }

  return { create, saveDraft, updateDraft, publish, rollback };
}
