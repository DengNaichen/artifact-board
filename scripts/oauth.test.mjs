import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import test from 'node:test';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';

const origin = new URL(process.env.ARTIFACT_URL || 'http://127.0.0.1:19486').origin;
assert.ok(['localhost', '127.0.0.1'].includes(new URL(origin).hostname), 'Test only on a local demo');
const resource = origin + '/mcp';
const loopback = 'http://127.0.0.1:35481/callback';
const antigravity = 'https://antigravity.google/oauth-callback';
const form = (path, data, headers) => fetch(origin + path, {
  method: 'POST', body: new URLSearchParams(data), headers, redirect: 'manual'
});
const connections = async () => (await fetch(origin + '/api/me/connections')).json();
const revoke = id => fetch(origin + '/api/me/connections/' + id, { method: 'DELETE', headers: { Origin: origin } });
const bearer = token => ({ Authorization: 'Bearer ' + token });

async function checkIdentity(token) {
  const client = new Client({ name: 'oauth-test', version: '1' });
  try {
    await client.connect(new StreamableHTTPClientTransport(new URL(resource), { requestInit: { headers: bearer(token) } }));
    const me = await client.callTool({ name: 'whoami', arguments: {} });
    assert.equal(me.structuredContent.result.id, 'demo:local');
  } finally {
    await client.close();
  }
}

test('OAuth discovery, consent, identities, refresh and per-connection revocation', async () => {
  const denied = await fetch(resource, { headers: bearer('expired') });
  assert.equal(denied.status, 401);
  const metadata = denied.headers.get('www-authenticate').match(/resource_metadata="([^"]+)"/)[1];
  const protectedResource = await (await fetch(metadata)).json();
  assert.equal(protectedResource.resource, resource);
  assert.deepEqual(protectedResource.authorization_servers, [origin]);
  const as = await (await fetch(origin + '/.well-known/oauth-authorization-server')).json();
  assert.equal(as.issuer, origin);
  const name = 'Test ' + randomBytes(6).toString('hex');
  const registration = await fetch(as.registration_endpoint, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ client_name: name, redirect_uris: [loopback, antigravity, antigravity + '/other'], grant_types: ['authorization_code', 'refresh_token'],
      response_types: ['code'], token_endpoint_auth_method: 'none' })
  });
  assert.equal(registration.status, 201);
  const { client_id } = await registration.json();
  const authorize = async (decision, wrongVerifier = false, redirect = loopback) => {
    const verifier = randomBytes(32).toString('base64url');
    const state = randomBytes(24).toString('base64url');
    const query = new URLSearchParams({ client_id, resource, state, response_type: 'code', scope: 'board offline_access',
      redirect_uri: redirect, code_challenge: createHash('sha256').update(verifier).digest('base64url'), code_challenge_method: 'S256' });
    const consent = await fetch(as.authorization_endpoint + '?' + query);
    if (redirect.endsWith('/other')) return assert.equal(consent.status, 400);
    assert.equal(consent.status, 200);
    assert.equal(consent.headers.get('x-frame-options'), 'DENY');
    const page = await consent.text();
    assert.ok(page.includes(name) && page.includes(new URL(redirect).host));
    const handle = page.match(/name="handle" value="([^"]+)"/)[1];
    const headers = { Origin: origin, Cookie: consent.headers.get('set-cookie').split(';')[0] };
    const input = { handle, account: 'demo:local', decision };
    assert.equal((await form('/authorize', input, { Origin: origin })).status, 400);
    assert.equal((await form('/authorize', { ...input, account: 'demo:peer' }, headers)).status, 403);
    const response = await form('/authorize', input, headers);
    assert.equal(response.status, 303);
    const callback = new URL(response.headers.get('location'));
    assert.equal(callback.origin + callback.pathname, redirect);
    assert.equal(callback.searchParams.get('state'), state);
    assert.equal((await form('/authorize', input, headers)).status, 400);
    if (decision === 'deny') {
      assert.equal(callback.searchParams.get('error'), 'access_denied');
      return;
    }
    const token = await form('/oauth/token', { client_id, grant_type: 'authorization_code', redirect_uri: redirect, resource,
      code: callback.searchParams.get('code'), code_verifier: wrongVerifier ? randomBytes(32).toString('base64url') : verifier });
    if (wrongVerifier) return assert.equal(token.status, 400);
    assert.equal(token.status, 200);
    return token.json();
  };
  await authorize('deny');
  await authorize('allow', true);
  const first = await authorize('allow');
  const findApps = async () => (await connections()).filter(app => app.name === name);
  const [app] = await findApps();
  assert.ok(app);
  await checkIdentity(first.access_token);
  assert.equal((await fetch(origin + '/api/me/connections', { headers: bearer(first.access_token) })).status, 403);
  assert.equal((await fetch(origin + '/api/session', { headers: bearer(first.access_token) })).status, 401);
  const refresh = refresh_token => form('/oauth/token', { grant_type: 'refresh_token', refresh_token, client_id, resource });
  const renewed = await refresh(first.refresh_token);
  assert.equal(renewed.status, 200);
  const rotated = await renewed.json();
  assert.ok(rotated.refresh_token && rotated.refresh_token !== first.refresh_token);
  await checkIdentity(rotated.access_token);
  await authorize('allow', false, antigravity + '/other');
  const other = await authorize('allow', false, antigravity);
  assert.equal((await findApps()).length, 2);
  assert.equal((await revoke(app.id)).status, 200);
  assert.equal((await fetch(resource, { headers: bearer(rotated.access_token) })).status, 401);
  assert.equal((await refresh(rotated.refresh_token)).status, 400);
  await checkIdentity(other.access_token);
  await checkIdentity('local-demo-token');
  const remaining = await findApps();
  assert.equal(remaining.length, 1);
  assert.equal((await revoke(remaining[0].id)).status, 200);
});
