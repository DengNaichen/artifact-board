import { AppError, parseInput } from '../core/errors.js';
import { now, uid, touch, event } from '../core/storage.js';
import { attachmentTargetSchema } from '../schema.js';
import { sha256Hex } from '../members.js';
import { attachmentView } from './views.js';
import { MAX_ATTACHMENT_BYTES, supportedAttachment } from '../shared/attachments.ts';

async function attachmentForm(request) {
  if (!/^multipart\/form-data(?:\s*;|$)/i.test(request.headers.get('content-type') ?? ''))
    throw new AppError('Expected multipart/form-data.');
  let form;
  try {
    form = await request.formData();
  } catch {
    throw new AppError('Invalid multipart payload.');
  }
  const file = form.get('file');
  if (!(file instanceof File) || !file.name) throw new AppError('A file is required.');
  if (file.size > MAX_ATTACHMENT_BYTES) throw new AppError('File exceeds 10 MiB.');
  if (!supportedAttachment(file.type, file.name)) throw new AppError('Unsupported attachment type.');
  return { file, targetId: parseInput(attachmentTargetSchema, form.get('targetId') ?? undefined) };
}

export function attachmentQuery(db, id, targetId) {
  return targetId === undefined
    ? db.prepare('SELECT * FROM ap_attachments WHERE board_id=? ORDER BY created_at,id').bind(id)
    : db
        .prepare('SELECT * FROM ap_attachments WHERE board_id=? AND target_id=? ORDER BY created_at,id')
        .bind(id, targetId);
}
export function attachments({ db, actor, files, record }) {
  async function listAttachments({ boardId: id, targetId }) {
    await record(id);
    return (await attachmentQuery(db, id, targetId).all()).results.map(attachmentView);
  }

  async function uploadAttachment(id, request) {
    const board = await record(id),
      { file, targetId } = await attachmentForm(request);
    if (!files && file.size > 750 * 1024)
      throw new AppError('Attachments larger than 750 KiB require Cloudflare R2.', 413);
    const attachmentId = uid(),
      date = now(),
      key = `${id}/${attachmentId}`,
      bytes = await file.arrayBuffer(),
      digest = await sha256Hex(bytes);
    const row = {
      id: attachmentId,
      board_id: id,
      target_id: targetId,
      filename: file.name,
      content_type: file.type,
      size_bytes: file.size,
      sha256: digest,
      r2_key: key,
      actor_id: actor.id,
      actor_label: actor.label,
      created_at: date,
    };
    const insertMeta = db
      .prepare(
        'INSERT INTO ap_attachments(id,board_id,target_id,filename,content_type,size_bytes,sha256,r2_key,actor_id,actor_label,created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)',
      )
      .bind(attachmentId, id, targetId, file.name, file.type, file.size, digest, key, actor.id, actor.label, date);
    const tail = [
      event(db, actor, id, board.current_revision, 'attachment_uploaded', date, {
        targetId,
        detail: { attachmentId },
      }),
      touch(db, id, date),
    ];
    if (files) {
      try {
        await files.put(key, bytes, { httpMetadata: { contentType: file.type } });
        await db.batch([insertMeta, ...tail]);
      } catch (err) {
        try {
          await files.delete(key);
        } catch (e) {
          console.error('Attachment cleanup failed.', key, e);
        }
        throw err;
      }
    } else
      await db.batch([
        insertMeta,
        db
          .prepare('INSERT INTO ap_attachment_blobs(attachment_id,data) VALUES (?,?)')
          .bind(attachmentId, new Uint8Array(bytes)),
        ...tail,
      ]);
    return attachmentView(row);
  }

  async function downloadAttachment({ boardId: id, attachmentId }) {
    await record(id);
    const row = await db
      .prepare('SELECT * FROM ap_attachments WHERE board_id=? AND id=?')
      .bind(id, attachmentId)
      .first();
    if (!row) throw new AppError('Attachment not found.', 404);
    if (files) {
      const obj = await files.get(row.r2_key);
      if (obj) return { attachment: attachmentView(row), body: obj.body };
    }
    const blob = await db
      .prepare('SELECT data FROM ap_attachment_blobs WHERE attachment_id=?')
      .bind(attachmentId)
      .first();
    if (!blob?.data) throw new AppError('Attachment not found.', 404);
    return {
      attachment: attachmentView(row),
      body: blob.data instanceof Uint8Array ? blob.data : new Uint8Array(blob.data),
    };
  }

  return { listAttachments, uploadAttachment, downloadAttachment };
}
