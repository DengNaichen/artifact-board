import { challenge, oauthMember, oauthRoute } from './mcp-oauth.js';
import { fromToken, listMembers, localDemo, register, setToken } from './members.js';
import { BoardService, AppError, parseInput } from './domain.js';
import { createBoardMcp } from './mcp.js';
import { actorFromSessionCookie, handleGoogleCallback, handleGoogleStart, handleLogout, isGoogleOAuthEnabled } from './oauth.js';
import {
  supportedCatalog, createSchema, listSchema, getSchema, idSchema, updateDraftSchema, publishSchema, rollbackSchema,
  understandingSchema, receiptSchema, verificationSchema, commentSchema, resolveSchema, attachmentListSchema, attachmentDownloadSchema,
  agentContextListSchema, agentContextSaveSchema, agentContextDeleteSchema
} from './schema.js';

const loopback = hostname => ['localhost', '127.0.0.1', '[::1]'].includes(hostname);
function allowedOrigin(request, env) {
  const origin = request.headers.get('origin');
  if (!origin) return null;
  if (origin === new URL(request.url).origin) return origin;
  if (env.LOCAL_DEMO === 'true') {
    try {
      const url = new URL(origin);
      if (url.origin === origin && ['http:', 'https:'].includes(url.protocol) && loopback(url.hostname)) return origin;
    } catch {}
  }
  throw new AppError('Origin is not allowed.', 403);
}
function json(body, status = 200) {
  return Response.json(body, { status });
}
function headersFor(response, origin) {
  const headers = new Headers(response.headers);
  if (headers.get('cache-control') !== 'private, no-store') headers.set('cache-control', 'no-store');
  if (!headers.has('referrer-policy')) headers.set('referrer-policy', 'no-referrer');
  headers.set('x-content-type-options', 'nosniff');
  headers.append('vary', 'Origin');
  if (origin) {
    headers.set('access-control-allow-origin', origin);
    headers.set('access-control-allow-methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
    headers.set('access-control-allow-headers', 'Authorization, Content-Type, Accept, MCP-Session-Id, MCP-Protocol-Version, Last-Event-ID');
    headers.set('access-control-expose-headers', 'MCP-Session-Id, MCP-Protocol-Version, Content-Disposition');
  }
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
}
async function authenticate(request, env, local) {
  const auth = request.headers.get('authorization');
  if (auth && !auth.startsWith('Bearer ')) return null;
  const token = auth?.slice(7);
  if (!auth) {
    const actor = await actorFromSessionCookie(request, env);
    if (actor) return actor;
  }
  if (local && (!auth || token === 'local-demo-token' || token === 'local-peer-token')) {
    const peer = token === 'local-peer-token';
    const name = peer ? 'peer' : 'local';
    return register(env.DB, { id: 'demo:' + name, label: peer ? '演示同事' : '本地成员', email: name + '@demo.invalid', picture: null });
  }
  return token ? fromToken(env, token, local) : null;
}

async function payload(request, schema, boardId) {
  let input;
  try { input = await request.json(); } catch { throw new AppError('Invalid JSON payload.'); }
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
  if (input.includeHistory === '0' || input.includeHistory === '1') input.includeHistory = input.includeHistory === '1';
  return parseInput(schema, boardId === undefined ? input : { ...input, boardId });
}

const writeRoutes = {
  draft: [updateDraftSchema, 'updateDraft'], publish: [publishSchema, 'publish'], rollback: [rollbackSchema, 'rollback'],
  receipts: [receiptSchema, 'recordReceipt'], verifications: [verificationSchema, 'recordVerification'],
  comments: [commentSchema, 'addComment'], 'comments/resolve': [resolveSchema, 'resolveComment']
};
const inlineTypes = new Set(['image/png', 'image/jpeg', 'image/webp', 'image/gif']);
function attachmentResponse({ attachment, body }) {
  const filename = attachment.filename.replace(/[\x00-\x1f\x7f/\\]/g, '_');
  const fallback = filename.replace(/[^\x20-\x7e]|["%]/g, '_');
  const encoded = encodeURIComponent(filename).replace(/['()*]/g, char => '%' + char.charCodeAt(0).toString(16).toUpperCase());
  const disposition = inlineTypes.has(attachment.contentType) ? 'inline' : 'attachment';
  return new Response(body, { headers: {
    'Content-Type': attachment.contentType,
    'Content-Disposition': `${disposition}; filename="${fallback}"; filename*=UTF-8''${encoded}`,
    'Content-Security-Policy': 'sandbox',
    'Cache-Control': 'private, no-store'
  } });
}
async function routeApi(request, url, service) {
  const { method } = request, path = url.pathname;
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
  const [, id, action] = match;
  const { boardId } = parseInput(idSchema, { boardId: id });
  if (method === 'GET') {
    if (!action) return json(await service.get(query(url, getSchema, boardId)));
    if (action === 'ping') return json(await service.ping(query(url, idSchema, boardId)));
    if (action === 'attachments') return json(await service.listAttachments(query(url, attachmentListSchema, boardId)));
    if (action === 'agent-context') return json(await service.getAgentContext(query(url, agentContextListSchema, boardId)));
    const download = action.match(/^attachments\/([^/]+)$/);
    if (download) return attachmentResponse(await service.downloadAttachment(parseInput(attachmentDownloadSchema, { boardId, attachmentId: download[1] })));
  }
  if (action === 'agent-context') {
    if (method === 'POST' || method === 'PUT') return json(await service.saveAgentContext(await payload(request, agentContextSaveSchema, boardId)));
    if (method === 'DELETE') {
      const input = url.searchParams.has('key') || url.searchParams.has('targetId')
        ? query(url, agentContextDeleteSchema, boardId)
        : await payload(request, agentContextDeleteSchema, boardId);
      return json(await service.deleteAgentContext(input));
    }
    throw new AppError('Method not allowed.', 405);
  }
  if (method === 'POST' && action === 'understanding') {
    if (request.headers.has('authorization') || request.headers.get('origin') !== url.origin) {
      throw new AppError('Use your browser session.', 403);
    }
    return json(await service.markUnderstanding(await payload(request, understandingSchema, boardId)));
  }
  if (method === 'POST' && action === 'attachments') return json(await service.uploadAttachment(boardId, request), 201);
  if ((method === 'POST' || (action === 'draft' && ['PUT', 'PATCH'].includes(method))) && Object.hasOwn(writeRoutes, action)) {
    const [schema, operation] = writeRoutes[action];
    return json(await service[operation](await payload(request, schema, boardId)));
  }
  throw new AppError('Method not allowed.', 405);
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url), path = url.pathname;
    let origin = null;
    try {
      origin = allowedOrigin(request, env);
      if (request.method === 'OPTIONS' && origin) return headersFor(new Response(null, { status: 204 }), origin);
      if (request.method === 'GET' && path === '/api/health') return headersFor(json({ service: 'Artifact Board', status: 'ok', protocol: 'MCP Streamable HTTP', mcp: '/mcp', api: '/api/boards', googleOAuth: isGoogleOAuthEnabled(env) }), origin);
      if (request.method === 'GET' && path === '/auth/status') return headersFor(json({ googleEnabled: isGoogleOAuthEnabled(env) }), origin);
      if (request.method === 'GET' && path === '/auth/google/start') return handleGoogleStart(request, env);
      if (request.method === 'GET' && path === '/auth/google/callback') return handleGoogleCallback(request, env);
      if (request.method === 'POST' && path === '/auth/logout') return headersFor(handleLogout(request), origin);
      if (path === '/authorize' || path.startsWith('/oauth/') || path.startsWith('/.well-known/oauth-') ||
          path.startsWith('/api/me/connections')) {
        const interactive = path === '/authorize' || path.startsWith('/api/me/connections');
        const actor = interactive && !request.headers.has('authorization')
          ? await authenticate(request, env, localDemo(env, url)) : null;
        return headersFor(await oauthRoute(request, url, env, ctx, actor), origin);
      }
      const wantsHtml = (request.headers.get('accept') ?? '').includes('text/html');
      if (request.method === 'GET' && env.ASSETS && path !== '/api' && !path.startsWith('/api/') && path !== '/mcp' && path !== '/a2ui' && !path.startsWith('/a2ui/') && !path.startsWith('/auth/') && (path !== '/' || wantsHtml)) {
        return headersFor(await env.ASSETS.fetch(new Request(url, request)), origin);
      }
      if (request.method === 'GET' && path === '/') return headersFor(json({ service: 'Artifact Board', status: 'ok', protocol: 'MCP Streamable HTTP', mcp: '/mcp', api: '/api/boards' }), origin);
      if (request.method === 'GET' && path === '/a2ui/v1_0/catalog.json') return headersFor(json(supportedCatalog), origin);
      if (path !== '/mcp' && !path.startsWith('/api/')) throw new AppError('Not found.', 404);
      const local = localDemo(env, url);
      const actor = await authenticate(request, env, local) ?? (path === '/mcp' && await oauthMember(request, env, url));
      if (!actor && path === '/mcp') return headersFor(challenge(url), origin);
      if (!actor) throw new AppError('Sign in with Google or use a personal token.', 401);
      if (path === '/api/me/token' && ['POST', 'DELETE'].includes(request.method)) {
        if (request.headers.has('authorization') || origin !== url.origin) throw new AppError('Use your browser session.', 403);
        return headersFor(json(await setToken(env.DB, actor.id, request.method === 'POST')), origin);
      }
      const service = new BoardService(env.DB, actor, () => listMembers(env, local), env.FILES, path === '/mcp');
      const response = path === '/mcp' ? await createBoardMcp(service)(request, env, ctx) : await routeApi(request, url, service);
      return headersFor(response, origin);
    } catch (error) {
      if (!error.status) console.error(error);
      const status = error.status ?? 500;
      return headersFor(json({ error: error.status ? error.message : 'Unable to complete the request.', status, ...(error.details ? { details: error.details } : {}) }, status), origin);
    }
  }
};
