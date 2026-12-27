import { AppError } from './errors.js';
export const now = () => new Date().toISOString(),
  uid = () => crypto.randomUUID(),
  encode = JSON.stringify,
  decode = JSON.parse;
export const projectOf = (d) => d.project ?? 'default';
export const currentGuard = 'EXISTS (SELECT 1 FROM ap_boards WHERE id=? AND current_revision=?)';
export const conflict = () => new AppError('Board or draft has changed. Refresh and retry.', 409);
export const checkChanged = (res) => {
  if (!res[0].meta.changes) throw conflict();
};
export const touch = (db, id, date) =>
  db.prepare('UPDATE ap_boards SET updated_at=? WHERE id=? AND changes()=1').bind(date, id);
export const event = (
  db,
  actor,
  id,
  revision,
  type,
  date,
  { targetId = null, detail = {}, guard = '1', args = [] } = {},
) =>
  db
    .prepare(
      `INSERT INTO ap_events (board_id,revision,type,target_id,actor_id,actor_label,detail,created_at) SELECT ?,?,?,?,?,?,?,? WHERE ${guard}`,
    )
    .bind(
      id,
      revision,
      type,
      targetId,
      actor.id,
      actor.label,
      encode({ ...detail, via: actor.viaMcp ? 'mcp' : 'http' }),
      date,
      ...args,
    );
