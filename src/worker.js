import { challenge, oauthMember, oauthRoute } from './mcp-oauth.js';
import { fromToken, listMembers, localDemo, register, setToken } from './members.js';
import { createBoardService } from './board-service.js';
import { AppError, errorResponse } from './core/errors.js';
import { createBoardMcp } from './mcp.js';
import { actorFromSessionCookie, handleGoogleCallback, handleGoogleStart, handleLogout, isGoogleOAuthEnabled } from './oauth.js';
import { supportedCatalog } from './schema.js';
import { routeApi, json } from './board-api.js';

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
      const service = createBoardService({ db: env.DB, member: actor, listMembers: () => listMembers(env, local), files: env.FILES, viaMcp: path === '/mcp' });
      return headersFor(path === '/mcp' ? await createBoardMcp(service)(request, env, ctx) : await routeApi(request, url, service), origin);
    } catch (error) {
      const failure = errorResponse(error);
      return headersFor(json(failure, failure.status), origin);
    }
  }
};
