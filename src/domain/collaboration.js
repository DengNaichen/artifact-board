import { AppError } from '../core/errors.js';
import { now, uid, currentGuard, conflict, checkChanged, touch, event } from '../core/storage.js';
import { actionsOf, clausesOf, entriesOf, targetsOf } from '../schema.js';
import { canSignClause } from '../shared/agreements.ts';

export function collaboration({ db, actor, get, current }) {
  async function markUnderstanding({ boardId, cardId, key, revision, draftVersion, understood }) {
    const ref = draftVersion === undefined ? 'published' : 'draft',
      board = await get({ boardId, ref });
    if (revision !== board.revision || (ref === 'draft' && draftVersion !== board.draftMeta.draftVersion))
      throw conflict();
    const state = board.understandings[cardId];
    if (!state) throw new AppError('Card not found or empty.', 404);
    if (state.key !== key) throw conflict();
    if (state.people.some((p) => p.actorId === actor.id) === understood) return state;
    const guard =
      ref === 'draft' ? 'EXISTS (SELECT 1 FROM ap_drafts WHERE board_id=? AND draft_version=?)' : currentGuard;
    checkChanged(
      await db.batch([
        event(db, actor, boardId, revision, understood ? 'card_understood' : 'card_understanding_removed', now(), {
          targetId: cardId,
          detail: { key, draftVersion },
          guard,
          args: [boardId, draftVersion ?? revision],
        }),
      ]),
    );
    const updated = (await get({ boardId, ref })).understandings[cardId];
    if (updated?.key !== key) throw conflict();
    return updated;
  }

  async function recordReceipt({ boardId: id, revision, targetId, action, note, actionStatus }) {
    const doc = await current(id, revision);
    if (!targetsOf(doc).has(targetId)) throw new AppError('Receipt target not found.', 404);
    const clause = clausesOf(doc).find((i) => i.id === targetId);
    if (clause) {
      const legacy = actor.alias ? { [actor.alias]: actor.id } : undefined;
      if (!canSignClause(clause, actor.id, legacy))
        throw new AppError('Only designated members can submit a receipt for this clause.', 403);
    }
    if (actionStatus !== undefined && !actionsOf(doc).some((i) => i.id === targetId))
      throw new AppError('Action status requires an action item.');
    const date = now(),
      receiptId = uid(),
      guard = 'EXISTS (SELECT 1 FROM ap_receipts WHERE receipt_id=?)';
    checkChanged(
      await db.batch([
        db
          .prepare(
            `INSERT INTO ap_receipts(receipt_id,board_id,revision,target_id,actor_id,actor_label,action,note,action_status,created_at) SELECT ?,?,?,?,?,?,?,?,?,? WHERE ${currentGuard}`,
          )
          .bind(
            receiptId,
            id,
            revision,
            targetId,
            actor.id,
            actor.label,
            action,
            note,
            actionStatus ?? null,
            date,
            id,
            revision,
          ),
        ...(actionStatus === undefined
          ? []
          : [
              db
                .prepare(
                  `INSERT INTO ap_action_states(board_id,revision,target_id,status,note,updated_at) SELECT ?,?,?,?,?,? WHERE ${guard} ON CONFLICT(board_id,revision,target_id) DO UPDATE SET status=excluded.status,note=excluded.note,updated_at=excluded.updated_at`,
                )
                .bind(id, revision, targetId, actionStatus, note, date, receiptId),
            ]),
        event(db, actor, id, revision, 'receipt_recorded', date, {
          targetId,
          detail: { receiptId, action, note, ...(actionStatus === undefined ? {} : { actionStatus }) },
          guard,
          args: [receiptId],
        }),
        touch(db, id, date),
      ]),
    );
    return get({ boardId: id, ref: revision });
  }

  async function recordVerification({ boardId: id, revision, entryId, status, observed, evidenceRef }) {
    const entry = entriesOf(await current(id, revision)).find((e) => e.id === entryId);
    if (!entry) throw new AppError('Verification entry not found.', 404);
    const date = now();
    checkChanged(
      await db.batch([
        db
          .prepare(
            `INSERT INTO ap_verifications(board_id,revision,entry_id,observed,status,evidence_ref,actor_id,actor_label,updated_at) SELECT ?,?,?,?,?,?,?,?,? WHERE ${currentGuard} ON CONFLICT(board_id,revision,entry_id) DO UPDATE SET observed=COALESCE(?,ap_verifications.observed),status=excluded.status,evidence_ref=COALESCE(?,ap_verifications.evidence_ref),actor_id=excluded.actor_id,actor_label=excluded.actor_label,updated_at=excluded.updated_at`,
          )
          .bind(
            id,
            revision,
            entryId,
            observed ?? entry.observed ?? '',
            status,
            evidenceRef ?? entry.evidenceRef ?? '',
            actor.id,
            actor.label,
            date,
            id,
            revision,
            observed ?? null,
            evidenceRef ?? null,
          ),
        event(db, actor, id, revision, 'verification_recorded', date, {
          targetId: entryId,
          detail: { status, observed, evidenceRef },
          guard: 'changes()=1',
        }),
        touch(db, id, date),
      ]),
    );
    return get({ boardId: id, ref: revision });
  }

  return { markUnderstanding, recordReceipt, recordVerification };
}
