import { AppError } from '../core/errors.js';
import { now, decode, touch, event } from '../core/storage.js';
import { targetsOf } from '../schema.js';
import { agentContextSummaryView } from './views.js';

const agentContextView = (r) => ({ boardId: r.board_id, ...agentContextSummaryView(r), body: r.body });
export function agentContext({ db, actor, record }) {
  async function getAgentContext({ boardId: id, targetId, key }) {
    await record(id);
    const conds = ['board_id=?'],
      args = [id];
    if (targetId !== undefined) {
      conds.push('target_id=?');
      args.push(targetId);
    }
    if (key !== undefined) {
      conds.push('context_key=?');
      args.push(key);
    }
    return (
      await db
        .prepare(
          `SELECT * FROM ap_agent_context WHERE ${conds.join(' AND ')} ORDER BY updated_at DESC,target_id,context_key`,
        )
        .bind(...args)
        .all()
    ).results.map(agentContextView);
  }

  async function saveAgentContext({ boardId: id, targetId, key, summary, body, revision }) {
    const row = await record(id),
      valid = new Set([
        ...targetsOf(decode(row.draft_document)),
        ...(row.published_document ? targetsOf(decode(row.published_document)) : []),
      ]);
    if (!valid.has(targetId)) throw new AppError('Agent context target not found.', 404);
    const refRev = revision ?? row.current_revision;
    if (refRev > row.current_revision) throw new AppError('Revision exceeds current board revision.');
    const date = now(),
      keyStmt = db
        .prepare('SELECT * FROM ap_agent_context WHERE board_id=? AND target_id=? AND context_key=?')
        .bind(id, targetId, key);
    const existing = await keyStmt.first();
    if (
      !existing &&
      (await db.prepare('SELECT COUNT(*) AS count FROM ap_agent_context WHERE board_id=?').bind(id).first())
        .count >= 50
    )
      throw new AppError('Board reached the 50 agent context entry limit.');
    const sizeBytes = new TextEncoder().encode(body).byteLength;
    await db.batch([
      db
        .prepare(
          'INSERT INTO ap_agent_context(board_id,target_id,context_key,summary,body,revision,size_bytes,actor_id,actor_label,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(board_id,target_id,context_key) DO UPDATE SET summary=excluded.summary,body=excluded.body,revision=excluded.revision,size_bytes=excluded.size_bytes,actor_id=excluded.actor_id,actor_label=excluded.actor_label,updated_at=excluded.updated_at',
        )
        .bind(id, targetId, key, summary, body, refRev, sizeBytes, actor.id, actor.label, date, date),
      event(db, actor, id, row.current_revision, 'agent_context_saved', date, {
        targetId,
        detail: { key, summary, sizeBytes, revision: refRev, updated: Boolean(existing) },
        guard: 'changes()=1',
      }),
      touch(db, id, date),
    ]);
    return agentContextView(await keyStmt.first());
  }

  async function deleteAgentContext({ boardId: id, targetId, key }) {
    const row = await record(id),
      date = now();
    const res = await db.batch([
      db
        .prepare('DELETE FROM ap_agent_context WHERE board_id=? AND target_id=? AND context_key=?')
        .bind(id, targetId, key),
      event(db, actor, id, row.current_revision, 'agent_context_deleted', date, {
        targetId,
        detail: { key },
        guard: 'changes()=1',
      }),
      touch(db, id, date),
    ]);
    if (!res[0].meta.changes) throw new AppError('Agent context entry not found.', 404);
    return { deleted: true, boardId: id, targetId, key };
  }

  return { getAgentContext, saveAgentContext, deleteAgentContext };
}
