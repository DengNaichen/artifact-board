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

const json = (body, status = 200) => Response.json(body, { status });
const loopback = h => ['localhost', '127.0.0.1', '[::1]'].includes(h);

function allowedOrigin(request, env) {
  const origin = request.headers.get('origin');
  if (!origin || origin === new URL(request.url).origin) return origin;
  if (env.LOCAL_DEMO === 'true') {
    try {
      const u = new URL(origin);
      if (u.origin === origin && ['http:', 'https:'].includes(u.protocol) && loopback(u.hostname)) return origin;
    } catch {}
  }
  throw new AppError('Origin is not allowed.', 403);
}

function headersFor(response, origin) {
  const h = new Headers(response.headers);
  if (h.get('cache-control') !== 'private, no-store') h.set('cache-control', 'no-store');
  if (!h.has('referrer-policy')) h.set('referrer-policy', 'no-referrer');
  h.set('x-content-type-options', 'nosniff');
  h.append('vary', 'Origin');
  if (origin) {
    h.set('access-control-allow-origin', origin);
    h.set('access-control-allow-methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
    h.set('access-control-allow-headers', 'Authorization, Content-Type, Accept, MCP-Session-Id, MCP-Protocol-Version, Last-Event-ID');
    h.set('access-control-expose-headers', 'MCP-Session-Id, MCP-Protocol-Version, Content-Disposition');
  }
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers: h });
}

async function authenticate(request, env, local) {
  const auth = request.headers.get('authorization');
  if (auth && !auth.startsWith('Bearer ')) return null;
  const token = auth?.slice(7);
  if (!auth) { const actor = await actorFromSessionCookie(request, env); if (actor) return actor; }
  if (local && (!auth || token === 'local-demo-token' || token === 'local-peer-token')) {
    const peer = token === 'local-peer-token', name = peer ? 'peer' : 'local';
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
  const name = attachment.filename.replace(/[\x00-\x1f\x7f/\\]/g, '_');
  const fallback = name.replace(/[^\x20-\x7e]|["%]/g, '_');
  const encoded = encodeURIComponent(name).replace(/['()*]/g, c => '%' + c.charCodeAt(0).toString(16).toUpperCase());
  return new Response(body, { headers: {
    'Content-Type': attachment.contentType,
    'Content-Disposition': `${inlineTypes.has(attachment.contentType) ? 'inline' : 'attachment'}; filename="${fallback}"; filename*=UTF-8''${encoded}`,
    'Content-Security-Policy': 'sandbox', 'Cache-Control': 'private, no-store'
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
  const { boardId } = parseInput(idSchema, { boardId: match[1] }), action = match[2];
  if (method === 'GET') {
    if (!action) return json(await service.get(query(url, getSchema, boardId)));
    if (action === 'ping') return json(await service.ping(query(url, idSchema, boardId)));
    if (action === 'attachments') return json(await service.listAttachments(query(url, attachmentListSchema, boardId)));
    if (action === 'agent-context') return json(await service.getAgentContext(query(url, agentContextListSchema, boardId)));
    const dl = action.match(/^attachments\/([^/]+)$/);
    if (dl) return attachmentResponse(await service.downloadAttachment(parseInput(attachmentDownloadSchema, { boardId, attachmentId: dl[1] })));
  }
  if (action === 'agent-context') {
    if (method === 'POST' || method === 'PUT') return json(await service.saveAgentContext(await payload(request, agentContextSaveSchema, boardId)));
    if (method === 'DELETE') {
      const hasQ = url.searchParams.has('key') || url.searchParams.has('targetId');
      return json(await service.deleteAgentContext(hasQ ? query(url, agentContextDeleteSchema, boardId) : await payload(request, agentContextDeleteSchema, boardId)));
    }
    throw new AppError('Method not allowed.', 405);
  }
  if (method === 'POST' && action === 'understanding') {
    if (request.headers.has('authorization') || request.headers.get('origin') !== url.origin) throw new AppError('Use your browser session.', 403);
    return json(await service.markUnderstanding(await payload(request, understandingSchema, boardId)));
  }
  if (method === 'POST' && action === 'attachments') return json(await service.uploadAttachment(boardId, request), 201);
  if ((method === 'POST' || (action === 'draft' && ['PUT', 'PATCH'].includes(method))) && Object.hasOwn(writeRoutes, action)) {
    const [schema, op] = writeRoutes[action];
    return json(await service[op](await payload(request, schema, boardId)));
  }
  throw new AppError('Method not allowed.', 405);
}

const health = extra => json({ service: 'Artifact Board', status: 'ok', protocol: 'MCP Streamable HTTP', mcp: '/mcp', api: '/api/boards', ...extra });

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url), path = url.pathname, { method } = request;
    let origin = null;
    try {
      origin = allowedOrigin(request, env);
      if (method === 'OPTIONS' && origin) return headersFor(new Response(null, { status: 204 }), origin);
      if (method === 'GET' && path === '/api/health') return headersFor(health({ googleOAuth: isGoogleOAuthEnabled(env) }), origin);
      if (method === 'GET' && path === '/auth/status') return headersFor(json({ googleEnabled: isGoogleOAuthEnabled(env) }), origin);
      if (method === 'GET' && path === '/auth/google/start') return handleGoogleStart(request, env);
      if (method === 'GET' && path === '/auth/google/callback') return handleGoogleCallback(request, env);
      if (method === 'POST' && path === '/auth/logout') return headersFor(handleLogout(request), origin);
      if (path === '/authorize' || path.startsWith('/oauth/') || path.startsWith('/.well-known/oauth-') || path.startsWith('/api/me/connections')) {
        const interactive = path === '/authorize' || path.startsWith('/api/me/connections');
        const actor = interactive && !request.headers.has('authorization') ? await authenticate(request, env, localDemo(env, url)) : null;
        return headersFor(await oauthRoute(request, url, env, ctx, actor), origin);
      }
      const wantsHtml = (request.headers.get('accept') ?? '').includes('text/html');
      if (method === 'GET' && env.ASSETS && !/^\/(api|mcp|a2ui|auth)(\/|$)/.test(path) && (path !== '/' || wantsHtml)) {
        return headersFor(await env.ASSETS.fetch(new Request(url, request)), origin);
      }
      if (method === 'GET' && path === '/') return headersFor(health(), origin);
      if (method === 'GET' && path === '/a2ui/v1_0/catalog.json') return headersFor(json(supportedCatalog), origin);
      if (path !== '/mcp' && !path.startsWith('/api/')) throw new AppError('Not found.', 404);
      const local = localDemo(env, url);
      const actor = await authenticate(request, env, local) ?? (path === '/mcp' && await oauthMember(request, env, url));
      if (!actor && path === '/mcp') return headersFor(challenge(url), origin);
      if (!actor) throw new AppError('Sign in with Google or use a personal token.', 401);
      if (path === '/api/me/token' && ['POST', 'DELETE'].includes(method)) {
        if (request.headers.has('authorization') || origin !== url.origin) throw new AppError('Use your browser session.', 403);
        return headersFor(json(await setToken(env.DB, actor.id, method === 'POST')), origin);
      }
      const service = new BoardService(env.DB, actor, () => listMembers(env, local), env.FILES, path === '/mcp');
      return headersFor(path === '/mcp' ? await createBoardMcp(service)(request, env, ctx) : await routeApi(request, url, service), origin);
    } catch (error) {
      if (!error.status) console.error(error);
      const status = error.status ?? 500;
      return headersFor(json({ error: error.status ? error.message : 'Unable to complete the request.', status, ...(error.details ? { details: error.details } : {}) }, status), origin);
    }
  }
};
