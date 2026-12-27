import { AppError } from '../core/errors.js';
import { decode, conflict } from '../core/storage.js';

export function recordQuery(db, id) {
  return db
    .prepare(
      `SELECT a.*,d.document AS draft_document,d.base_revision,d.draft_version,d.actor_id AS draft_actor_id,d.actor_label AS draft_actor_label,d.updated_at AS draft_updated_at,
      r.document AS published_document FROM ap_boards a JOIN ap_drafts d ON d.board_id=a.id LEFT JOIN ap_revisions r ON r.board_id=a.id AND r.revision=a.current_revision WHERE a.id=?`,
    )
    .bind(id);
}
export function requireRecord(row) {
  if (!row) throw new AppError('Board not found.', 404);
  return row;
}
export function boardRecords({ db }) {
  async function record(id) {
    return requireRecord(await recordQuery(db, id).first());
  }
  async function current(id, revision) {
    const row = await record(id);
    if (!row.current_revision) throw new AppError('No published revision.', 404);
    if (row.current_revision !== revision) throw conflict();
    return decode(row.published_document);
  }

  return { record, current };
}
