import { AppError, parseInput } from './core/errors.js';
import { IMAGE_MIMES } from './shared/attachments.ts';
import {
  supportedCatalog,
  createSchema,
  listSchema,
  getSchema,
  idSchema,
  updateDraftSchema,
  publishSchema,
  rollbackSchema,
  understandingSchema,
  receiptSchema,
  verificationSchema,
  commentSchema,
  resolveSchema,
  attachmentListSchema,
  attachmentDownloadSchema,
  agentContextListSchema,
  agentContextSaveSchema,
  agentContextDeleteSchema,
} from './schema.js';

export const json = (body, status = 200) => Response.json(body, { status });
async function payload(request, schema, boardId) {
  let input;
  try {
    input = await request.json();
  } catch {
    throw new AppError('Invalid JSON payload.');
  }
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new AppError('Expected a JSON object.');
  if (boardId !== undefined) {
    if (input.boardId !== undefined && input.boardId !== boardId) throw new AppError('Conflicting board ID.');
    input = { ...input, boardId };
  }
  return parseInput(schema, input);
}

function query(url, schema, boardId) {
  const input = Object.fromEntries(url.searchParams);
  if (input.ref !== undefined && /^\d+$/.test(input.ref)) input.ref = Number(input.ref);
  if (input.includeHistory === '0' || input.includeHistory === '1')
    input.includeHistory = input.includeHistory === '1';
  return parseInput(schema, boardId === undefined ? input : { ...input, boardId });
}

const writeRoutes = {
  draft: [updateDraftSchema, 'updateDraft'],
  publish: [publishSchema, 'publish'],
  rollback: [rollbackSchema, 'rollback'],
  receipts: [receiptSchema, 'recordReceipt'],
  verifications: [verificationSchema, 'recordVerification'],
  comments: [commentSchema, 'addComment'],
  'comments/resolve': [resolveSchema, 'resolveComment'],
};

function attachmentResponse({ attachment, body }) {
  const name = attachment.filename.replace(/[\x00-\x1f\x7f/\\]/g, '_');
  const fallback = name.replace(/[^\x20-\x7e]|["%]/g, '_');
  const encoded = encodeURIComponent(name).replace(
    /['()*]/g,
    (c) => '%' + c.charCodeAt(0).toString(16).toUpperCase(),
  );
  return new Response(body, {
    headers: {
      'Content-Type': attachment.contentType,
      'Content-Disposition': `${IMAGE_MIMES.has(attachment.contentType) ? 'inline' : 'attachment'}; filename="${fallback}"; filename*=UTF-8''${encoded}`,
      'Content-Security-Policy': 'sandbox',
      'Cache-Control': 'private, no-store',
    },
  });
}

export async function routeApi(request, url, service) {
  const { method } = request,
    path = url.pathname;
  if (method === 'GET' && path === '/api/members') return json(await service.listMembers());
  if (method === 'GET' && path === '/api/session') return json({ actor: service.whoami() });
  if (method === 'GET' && path === '/api/catalog') return json(supportedCatalog);
  if (path === '/api/boards') {
    if (method === 'GET') return json(await service.list(query(url, listSchema)));
    if (method === 'POST') return json(await service.create(await payload(request, createSchema)), 201);
    throw new AppError('Method not allowed.', 405);
  }
  const match = path.match(/^\/api\/boards\/([^/]+)(?:\/(.+))?$/);
  if (!match) throw new AppError('Not found.', 404);
  const { boardId } = parseInput(idSchema, { boardId: match[1] }),
    action = match[2];
  if (method === 'GET') {
    if (!action) return json(await service.get(query(url, getSchema, boardId)));
    if (action === 'ping') return json(await service.ping(query(url, idSchema, boardId)));
    if (action === 'attachments')
      return json(await service.listAttachments(query(url, attachmentListSchema, boardId)));
    if (action === 'agent-context')
      return json(await service.getAgentContext(query(url, agentContextListSchema, boardId)));
    const dl = action.match(/^attachments\/([^/]+)$/);
    if (dl)
      return attachmentResponse(
        await service.downloadAttachment(parseInput(attachmentDownloadSchema, { boardId, attachmentId: dl[1] })),
      );
  }
  if (action === 'agent-context') {
    if (method === 'POST' || method === 'PUT')
      return json(await service.saveAgentContext(await payload(request, agentContextSaveSchema, boardId)));
    if (method === 'DELETE') {
      const hasQ = url.searchParams.has('key') || url.searchParams.has('targetId');
      return json(
        await service.deleteAgentContext(
          hasQ
            ? query(url, agentContextDeleteSchema, boardId)
            : await payload(request, agentContextDeleteSchema, boardId),
        ),
      );
    }
    throw new AppError('Method not allowed.', 405);
  }
  if (method === 'POST' && action === 'understanding') {
    if (request.headers.has('authorization') || request.headers.get('origin') !== url.origin)
      throw new AppError('Use your browser session.', 403);
    return json(await service.markUnderstanding(await payload(request, understandingSchema, boardId)));
  }
  if (method === 'POST' && action === 'attachments')
    return json(await service.uploadAttachment(boardId, request), 201);
  if (
    (method === 'POST' || (action === 'draft' && ['PUT', 'PATCH'].includes(method))) &&
    Object.hasOwn(writeRoutes, action)
  ) {
    const [schema, op] = writeRoutes[action];
    return json(await service[op](await payload(request, schema, boardId)));
  }
  throw new AppError('Method not allowed.', 405);
}
