import { AuthorizationError, CimdFetchError, OAuthAuthorizationServer, OAuthError } from '@cloudflare/workers-oauth-provider';
import { allowed, localDemo, memberFields } from './members.js';

const scope = 'board';
const antigravityCallback = 'https://antigravity.google/oauth-callback';
const lifetime = 30 * 86400;
const subject = id => encodeURIComponent(id);
const now = () => Math.floor(Date.now() / 1000);
const escape = value => String(value).replace(/[&<>"']/g, ch => `&#${ch.charCodeAt(0)};`);

async function member(env, id, local) {
  const row = await env.DB.prepare(`SELECT ${memberFields} FROM ap_members WHERE id=?`).bind(id).first();
  return row && allowed(row, env, local) ? row : null;
}

async function connected(env, props) {
  return env.DB.prepare('SELECT 1 FROM ap_agent_connections WHERE id=? AND member_id=? AND revoked_at IS NULL AND expires_at>?')
    .bind(props.connection, props.memberId, now()).first();
}

function server(issuer) {
  const resource = issuer + '/mcp';
  return new OAuthAuthorizationServer({
    issuer, resources: [resource], defaultResource: resource,
    scopesSupported: [scope, 'offline_access'],
    clientRegistrationEndpoint: '/oauth/register',
    clientIdMetadataDocumentEnabled: false,
    accessTokenTTL: 3600, refreshTokenTTL: lifetime,
    async tokenExchangeCallback({ grantType, props, userId, grantId, env, requestedScope }) {
      if (userId !== subject(props.memberId) || !requestedScope.includes(scope) ||
          !await member(env, props.memberId, localDemo(env, new URL(issuer)))) {
        throw new OAuthError('invalid_grant');
      }
      if (grantType === 'authorization_code') {
        const created = now();
        await env.DB.prepare(`INSERT INTO ap_agent_connections
          (id,member_id,grant_id,name,redirect_host,created_at,expires_at) VALUES (?,?,?,?,?,?,?)`)
          .bind(props.connection, props.memberId, grantId, props.name, props.host, created, created + lifetime).run();
      } else if (!await connected(env, props)) {
        throw new OAuthError('invalid_grant');
      }
    }
  });
}

export function challenge(url) {
  return Response.json({ error: 'Sign in to Artifact Board.', status: 401 }, {
    status: 401, headers: {
      'WWW-Authenticate': `Bearer resource_metadata="${url.origin}/.well-known/oauth-protected-resource/mcp", scope="${scope}"`
    }
  });
}

export async function oauthMember(request, env, url) {
  if (env.OAUTH_ISSUER && env.OAUTH_ISSUER !== url.origin) return null;
  const token = request.headers.get('authorization')?.match(/^Bearer ([^\s]{1,512})$/i)?.[1];
  if (!token || !token.includes(':')) return null;
  const auth = await server(url.origin).validateToken(url.origin + '/mcp', token, env);
  if (!auth || !auth.scope.includes(scope) || auth.userId !== subject(auth.props.memberId) ||
      !await connected(env, auth.props)) return null;
  return member(env, auth.props.memberId, localDemo(env, url));
}

function consentPage(details, actor, handle) {
  const name = escape(details.clientName);
  return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>连接应用 · Artifact Board</title>
<style>
*{box-sizing:border-box}body{margin:0;padding:24px;min-height:100svh;display:grid;place-items:center;background:#eff2f7;color:#0f172a;font:15px/1.65 system-ui,sans-serif}
main{max-width:460px;width:100%;background:white;padding:clamp(22px,5vw,36px);border-radius:24px;box-shadow:0 10px 40px #0f172a0c;overflow-wrap:anywhere}
header{font-weight:650;color:#2563eb}h1{font-size:23px;line-height:1.45;margin:22px 0 8px}
p{color:#475569;margin:10px 0}small{display:block;color:#586578}ul{padding-left:20px;margin:20px 0}li{margin:6px 0}
aside{background:#f5f7fb;padding:14px;border-radius:12px;font-size:13px}form{display:flex;justify-content:flex-end;gap:10px;margin-top:24px}
button{border:0;border-radius:10px;cursor:pointer;background:#eef2f7;font:inherit;padding:9px 20px}button:last-child{background:#2563eb;color:white}
</style></head><body><main><header>Artifact Board</header>
<h1>允许 <bdi>${name}</bdi> 连接工作区？</h1>
<p>当前账号　${escape(actor.label)}<small>${escape(actor.email)}</small></p>
<ul><li>读取成员、全部看板、草稿和批注</li>
<li>以你的身份编辑草稿、批注、提交回执和核验结果</li>
<li>不能代你发布版本、标记已理解或管理应用连接</li></ul>
<aside>${details.clientDomain ? '应用域名 ' + escape(details.clientDomain) : '应用名称由客户端提供，未经验证。'}
<br>${details.redirectIsLoopback
    ? `授权将返回本机 <bdi>${escape(new URL(details.redirectUri).origin)}</bdi>。`
    : '授权码将返回 <bdi>antigravity.google</bdi>，请仅将它粘贴到发起本次登录的 Antigravity 客户端。'}
仅在你刚刚从该应用发起登录时继续。</aside>
<p><small>授权有效期 30 天，期间应用可自动续期访问令牌。可在「成员」里随时断开连接。</small></p>
<form method="post" action="/authorize">
<input type="hidden" name="handle" value="${escape(handle)}">
<input type="hidden" name="account" value="${escape(actor.id)}">
<button name="decision" value="deny">取消</button><button name="decision" value="allow">允许连接</button>
</form></main></body></html>`;
}

async function authorize(request, url, api, actor) {
  if (request.method === 'GET') {
    const auth = await api.parseAuthRequest(request);
    const details = await api.describeConsent(auth);
    const allowedCallback = details.redirectIsLoopback || auth.redirectUri === antigravityCallback;
    if (!allowedCallback || !auth.codeChallenge || auth.codeChallengeMethod !== 'S256' ||
        auth.scope.some(s => s !== scope && s !== 'offline_access')) {
      return new Response('授权参数或回调地址不受支持，请从应用重新登录。', { status: 400 });
    }
    if (!actor) {
      const login = new URL('/auth/google/start', url);
      login.searchParams.set('next', url.pathname + url.search);
      return Response.redirect(login, 302);
    }
    const { headers, handle } = await api.beginConsent(auth);
    headers.set('Referrer-Policy', 'same-origin');
    headers.set('Content-Type', 'text/html; charset=utf-8');
    headers.set('Content-Security-Policy', `default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'; form-action 'self' http://localhost:* http://127.0.0.1:* ${antigravityCallback}`);
    return new Response(consentPage(details, actor, handle), { headers });
  }
  if (request.method !== 'POST' || !actor || request.headers.get('origin') !== url.origin) {
    return new Response('请重新登录。', { status: 403 });
  }
  const form = await request.formData();
  if (form.get('account') !== actor.id) return new Response('账号已切换，请重新授权。', { status: 403 });
  const handle = String(form.get('handle'));
  if (form.get('decision') !== 'allow') {
    const denied = await api.denyConsent(request, handle);
    return new Response(null, { status: 303, headers: denied.headers });
  }
  const approved = await api.approveConsent(request, handle, { scope: [scope, 'offline_access'] });
  const details = await api.describeConsent(approved.request);
  const { redirectTo } = await api.completeAuthorization({
    request: approved.request, userId: subject(actor.id), metadata: {},
    scope: approved.request.scope, revokeExistingGrants: false,
    props: { memberId: actor.id, connection: crypto.randomUUID(),
      name: details.clientName.slice(0, 100), host: new URL(details.redirectUri).host }
  });
  approved.headers.set('Location', redirectTo);
  return new Response(null, { status: 303, headers: approved.headers });
}

async function connections(request, url, env, api, actor) {
  if (!actor || request.headers.has('authorization')) return new Response(null, { status: 403 });
  if (request.method === 'GET' && url.pathname === '/api/me/connections') {
    const { results } = await env.DB.prepare(`SELECT id,name,redirect_host AS host,created_at AS createdAt,expires_at AS expiresAt
      FROM ap_agent_connections WHERE member_id=? AND revoked_at IS NULL AND expires_at>? ORDER BY created_at DESC`)
      .bind(actor.id, now()).all();
    return Response.json(results);
  }
  const id = url.pathname.match(/^\/api\/me\/connections\/([a-f0-9-]{36})$/)?.[1];
  if (!id || request.method !== 'DELETE' || request.headers.get('origin') !== url.origin) return new Response(null, { status: 403 });
  // Block locally before removing KV tokens, including while KV changes propagate.
  const row = await env.DB.prepare('UPDATE ap_agent_connections SET revoked_at=? WHERE id=? AND member_id=? RETURNING grant_id')
    .bind(now(), id, actor.id).first();
  if (!row) return new Response(null, { status: 404 });
  await api.revokeGrant(row.grant_id, subject(actor.id));
  return Response.json({ ok: true });
}

export async function oauthRoute(request, url, env, ctx, browserActor) {
  const path = url.pathname;
  if (env.OAUTH_ISSUER && env.OAUTH_ISSUER !== url.origin) return new Response(null, { status: 404 });
  if (path === '/.well-known/oauth-protected-resource/mcp' || path === '/.well-known/oauth-protected-resource') {
    return Response.json({ resource: url.origin + '/mcp', authorization_servers: [url.origin],
      scopes_supported: [scope], bearer_methods_supported: ['header'] });
  }
  const as = server(url.origin);
  if (path.startsWith('/api/me/connections')) return connections(request, url, env, as.getOAuthApi(env), browserActor);
  if (path !== '/authorize') return as.fetch(request, env, ctx);
  try {
    return await authorize(request, url, as.getOAuthApi(env), browserActor);
  } catch (error) {
    if (!(error instanceof AuthorizationError || error instanceof CimdFetchError)) throw error;
    return new Response('授权请求无效或已过期，请从应用重新登录。', { status: 400 });
  }
}
