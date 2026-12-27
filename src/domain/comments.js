import { AppError } from '../core/errors.js';
import { now, uid, encode, currentGuard, checkChanged, touch, event } from '../core/storage.js';
import { targetsOf } from '../schema.js';
import { commentView } from './views.js';

export function comments({ db, actor, record, current }) {
  function comment({ op, ...input }) {
    return op === 'add'
      ? addComment(input)
      : resolveComment({ ...input, status: op === 'resolve' ? 'resolved' : 'open' });
  }

  async function addComment({ boardId: id, revision, targetId, parentId, body, attachmentIds = [] }) {
    const doc = await current(id, revision),
      date = now(),
      commentId = uid();
    if (parentId) {
      const parent = await db
        .prepare('SELECT target_id FROM ap_comments WHERE id=? AND board_id=?')
        .bind(parentId, id)
        .first();
      if (!parent || parent.target_id !== targetId)
        throw new AppError('Parent comment not found for target.', 404);
    } else if (!targetsOf(doc).has(targetId)) throw new AppError('Comment target not found.', 404);
    if (attachmentIds.length) {
      const { count } = await db
        .prepare(
          'SELECT COUNT(*) AS count FROM ap_attachments WHERE board_id=? AND id IN (SELECT value FROM json_each(?))',
        )
        .bind(id, encode(attachmentIds))
        .first();
      if (count !== new Set(attachmentIds).size) throw new AppError('All attachments must belong to this board.');
    }
    checkChanged(
      await db.batch([
        db
          .prepare(
            `INSERT INTO ap_comments(id,board_id,target_id,parent_id,revision,body,actor_id,actor_label,created_at,attachment_ids) SELECT ?,?,?,?,?,?,?,?,?,? WHERE ${currentGuard}`,
          )
          .bind(
            commentId,
            id,
            targetId,
            parentId ?? null,
            revision,
            body,
            actor.id,
            actor.label,
            date,
            encode(attachmentIds),
            id,
            revision,
          ),
        event(db, actor, id, revision, 'comment_added', date, {
          targetId,
          detail: { commentId, parentId: parentId ?? null },
          guard: 'changes()=1',
        }),
        touch(db, id, date),
      ]),
    );
    return commentView(await db.prepare('SELECT * FROM ap_comments WHERE id=?').bind(commentId).first());
  }

  async function resolveComment({ boardId: id, commentId, status }) {
    const row = await record(id),
      date = now(),
      resolved = status === 'resolved';
    const c = await db
      .prepare('SELECT target_id FROM ap_comments WHERE board_id=? AND id=? AND parent_id IS NULL')
      .bind(id, commentId)
      .first();
    if (!c) throw new AppError('Comment thread not found.', 404);
    checkChanged(
      await db.batch([
        db
          .prepare(
            `UPDATE ap_comments SET status=?,resolved_by=?,resolved_at=? WHERE id=? AND board_id=? AND ${currentGuard}`,
          )
          .bind(
            status,
            resolved ? actor.id : null,
            resolved ? date : null,
            commentId,
            id,
            id,
            row.current_revision,
          ),
        event(db, actor, id, row.current_revision, resolved ? 'comment_resolved' : 'comment_reopened', date, {
          targetId: c.target_id,
          detail: { commentId },
          guard: 'changes()=1',
        }),
        touch(db, id, date),
      ]),
    );
    return commentView(await db.prepare('SELECT * FROM ap_comments WHERE id=?').bind(commentId).first());
  }

  return { comment, addComment, resolveComment };
}
