import { allowed, memberFields, register, sha256Bytes } from './members.js';

const SESSION_COOKIE = 'ab_session', STATE_COOKIE = 'ab_oauth_state';
const SESSION_TTL = 7 * 86400, STATE_TTL = 600;
const enc = new TextEncoder(), dec = new TextDecoder();

const b64u = bytes => btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const unb64u = str => Uint8Array.from(atob(str.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - str.length % 4) % 4)), c => c.charCodeAt(0));
const randB64u = (n = 32) => b64u(crypto.getRandomValues(new Uint8Array(n)));
const hmacKey = secret => crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']);

async function signPayload(payload, secret) {
  const body = b64u(enc.encode(JSON.stringify(payload)));
  return `${body}.${b64u(await crypto.subtle.sign('HMAC', await hmacKey(secret), enc.encode(body)))}`;
}

async function verifyPayload(token, secret) {
  const parts = token && secret ? token.split('.') : [];
  if (parts.length !== 2 || !parts[0]) return null;
  try {
    if (!await crypto.subtle.verify('HMAC', await hmacKey(secret), unb64u(parts[1]), enc.encode(parts[0]))) return null;
    const data = JSON.parse(dec.decode(unb64u(parts[0])));
    return data && typeof data === 'object' && typeof data.exp === 'number' && data.exp >= Date.now() ? data : null;
  } catch { return null; }
}

function getCookie(request, name) {
  for (const part of (request.headers.get('cookie') ?? '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0 && part.slice(0, i).trim() === name) return part.slice(i + 1).trim();
  }
  return null;
}

const cookie = (name, value, { maxAge, path = '/', secure = true } = {}) =>
  [`${name}=${value}`, `Path=${path}`, 'HttpOnly', 'SameSite=Lax', secure && 'Secure', typeof maxAge === 'number' && `Max-Age=${maxAge}`].filter(Boolean).join('; ');

const sanitizeNext = raw => (typeof raw === 'string' && raw.startsWith('/') && !raw.startsWith('//') && !raw.includes('\\') ? raw : '/');

function redirect(location, cookies = []) {
  const headers = new Headers({ Location: location, 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer', 'X-Content-Type-Options': 'nosniff' });
  for (const c of cookies) headers.append('Set-Cookie', c);
  return new Response(null, { status: 302, headers });
}

export const isGoogleOAuthEnabled = env => Boolean(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET && env.SESSION_SECRET);

export async function actorFromSessionCookie(request, env) {
  if (!env.SESSION_SECRET) return null;
  const payload = await verifyPayload(getCookie(request, SESSION_COOKIE), env.SESSION_SECRET);
  if (!payload?.sub || !payload.email) return null;
  const member = await env.DB.prepare(`SELECT ${memberFields} FROM ap_members WHERE id=? AND email=?`).bind('google:' + payload.sub, payload.email).first();
  return member && allowed(member, env, false) ? member : null;
}

export async function handleGoogleStart(request, env) {
  const url = new URL(request.url);
  if (!isGoogleOAuthEnabled(env)) return redirect('/?auth_error=oauth_unconfigured');
  const state = randB64u(24), verifier = randB64u(32);
  const stateToken = await signPayload({ state, verifier, next: sanitizeNext(url.searchParams.get('next')), exp: Date.now() + STATE_TTL * 1000 }, env.SESSION_SECRET);
  const authUrl = new URL('https://accounts.google.com/o/oauth2/v2/auth');
  authUrl.search = new URLSearchParams({
    client_id: env.GOOGLE_CLIENT_ID, redirect_uri: `${url.origin}/auth/google/callback`,
    response_type: 'code', scope: 'openid email profile', state,
    code_challenge: b64u(await sha256Bytes(verifier)), code_challenge_method: 'S256', prompt: 'select_account',
  }).toString();
  return redirect(authUrl.toString(), [cookie(STATE_COOKIE, stateToken, { maxAge: STATE_TTL, path: '/auth/google', secure: url.protocol === 'https:' })]);
}

export async function handleGoogleCallback(request, env) {
  const url = new URL(request.url), secure = url.protocol === 'https:';
  const clearState = cookie(STATE_COOKIE, '', { maxAge: 0, path: '/auth/google', secure });
  const fail = err => redirect(`/?auth_error=${err}`, [clearState]);

  if (!isGoogleOAuthEnabled(env)) return fail('oauth_unconfigured');
  if (url.searchParams.get('error')) return fail('google_denied');

  const code = url.searchParams.get('code'), state = url.searchParams.get('state');
  const saved = await verifyPayload(getCookie(request, STATE_COOKIE), env.SESSION_SECRET);
  if (!code || !state || !saved || saved.state !== state) return fail('invalid_state');

  const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      code, client_id: env.GOOGLE_CLIENT_ID, client_secret: env.GOOGLE_CLIENT_SECRET,
      redirect_uri: `${url.origin}/auth/google/callback`, grant_type: 'authorization_code', code_verifier: saved.verifier,
    }),
  });
  if (!tokenRes.ok) { console.error('Google token exchange failed:', tokenRes.status); return fail('token_exchange_failed'); }
  const { access_token } = await tokenRes.json();
  if (!access_token) return fail('token_exchange_failed');

  const userRes = await fetch('https://openidconnect.googleapis.com/v1/userinfo', { headers: { Authorization: `Bearer ${access_token}` } });
  if (!userRes.ok) { console.error('Google userinfo failed:', userRes.status); return fail('userinfo_failed'); }
  const user = await userRes.json();
  const email = typeof user.email === 'string' ? user.email.trim().toLowerCase() : '';
  if (!email || user.email_verified !== true || !user.sub) return fail('unverified_email');
  if (!allowed({ id: 'google:' + user.sub, email }, env, false)) return fail(`not_allowed&email=${encodeURIComponent(email)}`);

  await register(env.DB, {
    id: 'google:' + user.sub, email,
    label: typeof user.name === 'string' && user.name.trim() ? user.name.trim() : email,
    picture: typeof user.picture === 'string' && user.picture.startsWith('https://') ? user.picture : null,
  });
  const sessionToken = await signPayload({ sub: user.sub, email, exp: Date.now() + SESSION_TTL * 1000 }, env.SESSION_SECRET);
  return redirect(sanitizeNext(saved.next), [clearState, cookie(SESSION_COOKIE, sessionToken, { maxAge: SESSION_TTL, secure })]);
}

export function handleLogout(request) {
  return Response.json({ ok: true }, {
    headers: { 'Cache-Control': 'no-store', 'Set-Cookie': cookie(SESSION_COOKIE, '', { maxAge: 0, secure: new URL(request.url).protocol === 'https:' }) },
  });
}
