const SESSION_COOKIE = 'ab_session';
const STATE_COOKIE = 'ab_oauth_state';
const SESSION_TTL_SEC = 60 * 60 * 24 * 7; // 7 days
const STATE_TTL_SEC = 60 * 10; // 10 minutes

const enc = new TextEncoder();
const dec = new TextDecoder();

function b64uEncode(bytes) {
  let binary = '';
  const arr = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  for (let i = 0; i < arr.length; i++) binary += String.fromCharCode(arr[i]);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function b64uDecode(str) {
  const padded = str.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (str.length % 4)) % 4);
  const binary = atob(padded);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i);
  return out;
}

function randomBase64Url(byteLen = 32) {
  const buf = new Uint8Array(byteLen);
  crypto.getRandomValues(buf);
  return b64uEncode(buf);
}

async function hmacKey(secret) {
  return crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']);
}

async function signPayload(payload, secret) {
  const body = b64uEncode(enc.encode(JSON.stringify(payload)));
  const key = await hmacKey(secret);
  const sig = await crypto.subtle.sign('HMAC', key, enc.encode(body));
  return `${body}.${b64uEncode(sig)}`;
}

async function verifyPayload(token, secret) {
  if (!token || !secret) return null;
  const dot = token.indexOf('.');
  if (dot <= 0 || dot !== token.lastIndexOf('.')) return null;
  const body = token.slice(0, dot);
  const sigStr = token.slice(dot + 1);
  try {
    const key = await hmacKey(secret);
    const ok = await crypto.subtle.verify('HMAC', key, b64uDecode(sigStr), enc.encode(body));
    if (!ok) return null;
    const data = JSON.parse(dec.decode(b64uDecode(body)));
    if (!data || typeof data !== 'object' || typeof data.exp !== 'number' || data.exp < Date.now()) return null;
    return data;
  } catch {
    return null;
  }
}

function parseCookies(request) {
  const header = request.headers.get('cookie') ?? '';
  const map = new Map();
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (key) map.set(key, val);
  }
  return map;
}

function serializeCookie(name, value, { maxAge, path = '/', secure = true } = {}) {
  const parts = [`${name}=${value}`, `Path=${path}`, 'HttpOnly', 'SameSite=Lax'];
  if (secure) parts.push('Secure');
  if (typeof maxAge === 'number') parts.push(`Max-Age=${maxAge}`);
  return parts.join('; ');
}

function parseEmailList(raw) {
  if (!raw || typeof raw !== 'string') return [];
  return raw
    .split(/[\s,;]+/)
    .map(item => item.trim().toLowerCase())
    .filter(Boolean);
}

function matchesAllowEntry(email, entry) {
  if (entry.startsWith('@')) return email.endsWith(entry) && email.length > entry.length;
  return email === entry;
}

export function roleForEmail(email, env) {
  if (!email || typeof email !== 'string') return null;
  const normalized = email.trim().toLowerCase();
  const tiers = [
    ['owner', env.ALLOWED_OWNER_EMAILS],
    ['editor', env.ALLOWED_EDITOR_EMAILS],
    ['reviewer', env.ALLOWED_REVIEWER_EMAILS],
    ['viewer', env.ALLOWED_VIEWER_EMAILS],
  ];
  for (const [role, raw] of tiers) {
    if (parseEmailList(raw).some(entry => matchesAllowEntry(normalized, entry))) {
      return role;
    }
  }
  return null;
}

export function isGoogleOAuthEnabled(env) {
  return Boolean(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET && env.SESSION_SECRET);
}

function sanitizeNext(raw) {
  if (!raw || typeof raw !== 'string') return '/';
  if (!raw.startsWith('/') || raw.startsWith('//')) return '/';
  return raw;
}

function redirectWithCookies(location, cookies = []) {
  const headers = new Headers({
    Location: location,
    'Cache-Control': 'no-store',
    'Referrer-Policy': 'no-referrer',
    'X-Content-Type-Options': 'nosniff',
  });
  for (const cookie of cookies) headers.append('Set-Cookie', cookie);
  return new Response(null, { status: 302, headers });
}

export async function actorFromSessionCookie(request, env) {
  if (!env.SESSION_SECRET) return null;
  const cookies = parseCookies(request);
  const raw = cookies.get(SESSION_COOKIE);
  if (!raw) return null;
  const payload = await verifyPayload(raw, env.SESSION_SECRET);
  if (!payload?.email) return null;
  const role = roleForEmail(payload.email, env);
  if (!role) return null;
  return {
    id: `google:${payload.email}`,
    label: payload.name || payload.email,
    role,
    email: payload.email,
  };
}

export async function handleGoogleStart(request, env) {
  const url = new URL(request.url);
  if (!isGoogleOAuthEnabled(env)) {
    return redirectWithCookies('/?auth_error=oauth_unconfigured');
  }
  const next = sanitizeNext(url.searchParams.get('next'));
  const state = randomBase64Url(24);
  const verifier = randomBase64Url(32);
  const challengeBytes = await crypto.subtle.digest('SHA-256', enc.encode(verifier));
  const codeChallenge = b64uEncode(challengeBytes);

  const stateToken = await signPayload(
    { state, verifier, next, exp: Date.now() + STATE_TTL_SEC * 1000 },
    env.SESSION_SECRET,
  );
  const isHttps = url.protocol === 'https:';
  const redirectUri = `${url.origin}/auth/google/callback`;

  const authUrl = new URL('https://accounts.google.com/o/oauth2/v2/auth');
  authUrl.searchParams.set('client_id', env.GOOGLE_CLIENT_ID);
  authUrl.searchParams.set('redirect_uri', redirectUri);
  authUrl.searchParams.set('response_type', 'code');
  authUrl.searchParams.set('scope', 'openid email profile');
  authUrl.searchParams.set('state', state);
  authUrl.searchParams.set('code_challenge', codeChallenge);
  authUrl.searchParams.set('code_challenge_method', 'S256');
  authUrl.searchParams.set('prompt', 'select_account');

  return redirectWithCookies(authUrl.toString(), [
    serializeCookie(STATE_COOKIE, stateToken, { maxAge: STATE_TTL_SEC, path: '/auth/google', secure: isHttps }),
  ]);
}

export async function handleGoogleCallback(request, env) {
  const url = new URL(request.url);
  const isHttps = url.protocol === 'https:';
  const clearState = serializeCookie(STATE_COOKIE, '', { maxAge: 0, path: '/auth/google', secure: isHttps });

  if (!isGoogleOAuthEnabled(env)) {
    return redirectWithCookies('/?auth_error=oauth_unconfigured', [clearState]);
  }
  if (url.searchParams.get('error')) {
    return redirectWithCookies('/?auth_error=google_denied', [clearState]);
  }

  const code = url.searchParams.get('code');
  const state = url.searchParams.get('state');
  const cookies = parseCookies(request);
  const saved = await verifyPayload(cookies.get(STATE_COOKIE), env.SESSION_SECRET);
  if (!code || !state || !saved || saved.state !== state) {
    return redirectWithCookies('/?auth_error=invalid_state', [clearState]);
  }

  const redirectUri = `${url.origin}/auth/google/callback`;
  const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      code,
      client_id: env.GOOGLE_CLIENT_ID,
      client_secret: env.GOOGLE_CLIENT_SECRET,
      redirect_uri: redirectUri,
      grant_type: 'authorization_code',
      code_verifier: saved.verifier,
    }),
  });
  if (!tokenRes.ok) {
    console.error('Google token exchange failed:', tokenRes.status);
    return redirectWithCookies('/?auth_error=token_exchange_failed', [clearState]);
  }
  const tokenData = await tokenRes.json();
  if (!tokenData.access_token) {
    return redirectWithCookies('/?auth_error=token_exchange_failed', [clearState]);
  }

  const userRes = await fetch('https://openidconnect.googleapis.com/v1/userinfo', {
    headers: { Authorization: `Bearer ${tokenData.access_token}` },
  });
  if (!userRes.ok) {
    console.error('Google userinfo failed:', userRes.status);
    return redirectWithCookies('/?auth_error=userinfo_failed', [clearState]);
  }
  const user = await userRes.json();
  const email = typeof user.email === 'string' ? user.email.trim().toLowerCase() : '';
  if (!email || !user.email_verified) {
    return redirectWithCookies('/?auth_error=unverified_email', [clearState]);
  }

  const role = roleForEmail(email, env);
  if (!role) {
    return redirectWithCookies(`/?auth_error=not_allowed&email=${encodeURIComponent(email)}`, [clearState]);
  }

  const sessionToken = await signPayload(
    {
      sub: user.sub || email,
      email,
      name: typeof user.name === 'string' && user.name.trim() ? user.name.trim() : email,
      exp: Date.now() + SESSION_TTL_SEC * 1000,
    },
    env.SESSION_SECRET,
  );

  const next = sanitizeNext(saved.next);
  return redirectWithCookies(next, [
    clearState,
    serializeCookie(SESSION_COOKIE, sessionToken, { maxAge: SESSION_TTL_SEC, path: '/', secure: isHttps }),
  ]);
}

export function handleLogout(request) {
  const url = new URL(request.url);
  const isHttps = url.protocol === 'https:';
  return new Response(JSON.stringify({ ok: true }), {
    status: 200,
    headers: {
      'Content-Type': 'application/json',
      'Cache-Control': 'no-store',
      'Set-Cookie': serializeCookie(SESSION_COOKIE, '', { maxAge: 0, path: '/', secure: isHttps }),
    },
  });
}
