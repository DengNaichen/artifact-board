import { createBoardService } from '../src/board-service.js';
import assert from 'node:assert/strict';
import test from 'node:test';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync, readdirSync } from 'node:fs';
import { actorFromSessionCookie, handleGoogleStart, handleGoogleCallback } from '../src/oauth.js';
import { allowed, fromToken, listMembers, setToken } from '../src/members.js';
import { bindMembers } from '../src/domain/documents.js';
import { collaboration } from '../src/domain/collaboration.js';

function environment() {
  const db = new DatabaseSync(':memory:');
  const migrations = new URL('../migrations/', import.meta.url);
  for (const file of readdirSync(migrations).filter(f => f.endsWith('.sql')).sort()) {
    db.exec(readFileSync(new URL(file, migrations), 'utf8'));
  }
  const DB = {
    prepare(sql) {
      const stmt = db.prepare(sql);
      return {
        bind(...args) {
          return { run: () => stmt.run(...args), first: () => stmt.get(...args) };
        },
        all: () => ({ results: stmt.all() })
      };
    }
  };
  return { DB, ALLOWED_EMAILS: '@example.org', GOOGLE_CLIENT_ID: 'test', GOOGLE_CLIENT_SECRET: 'test', SESSION_SECRET: crypto.randomUUID() };
}

test('legacy owner list only applies when the new allowlist is absent', () => {
  const person = { id: 'google:123', email: 'sam@example.org' };
  const env = { ALLOWED_OWNER_EMAILS: 'Sam@Example.org' };
  assert.equal(allowed(person, env, false), true);
  assert.equal(allowed(person, { ALLOWED_EMAILS: 'other@example.org', ...env }, false), false);
  assert.equal(allowed(person, { ALLOWED_EMAILS: '', ...env }, false), false);
  assert.equal(allowed(person, { ALLOWED_EDITOR_EMAILS: '@example.org' }, false), false);
});

test('Google sign-in, member identity, name collisions, personal tokens and allowlist removal', async t => {
  const env = environment();
  const origin = 'https://board.example.org';
  let user;
  t.mock.method(globalThis, 'fetch', async url => {
    if (url === 'https://oauth2.googleapis.com/token') return Response.json({ access_token: 'test' });
    assert.equal(url, 'https://openidconnect.googleapis.com/v1/userinfo');
    return Response.json(user);
  });
  async function login(profile) {
    user = profile;
    const start = await handleGoogleStart(new Request(origin + '/auth/google/start'), env);
    const state = new URL(start.headers.get('location')).searchParams.get('state');
    const cookie = start.headers.get('set-cookie').split(';')[0];
    const request = new Request(origin + '/auth/google/callback?code=test&state=' + state, { headers: { cookie } });
    const response = await handleGoogleCallback(request, env);
    const session = response.headers.getSetCookie().find(value => value.startsWith('ab_session='));
    return new Request(origin, { headers: { cookie: session?.split(';')[0] ?? '' } });
  }
  const profile = { sub: '123', name: 'Sam', email: 'Sam@example.org', email_verified: true };
  await login({ ...profile, email_verified: false });
  await login({ ...profile, email: 'sam@other.org' });
  assert.deepEqual(await listMembers(env, false), []);
  const request = await login(profile);
  const member = await actorFromSessionCookie(request, env);
  assert.equal(member.id, 'google:123');
  await login({ ...profile, sub: '456', email: 'other@example.org' });
  const board = { title: 'Test', summary: '', cards: [{ type: 'agreement', id: 'terms', title: 'Terms', markdown: '', clauses: [
    { id: 'condition', title: 'Condition', condition: 'Done', requiredApprovers: ['Sam'] }
  ] }] };
  await assert.rejects(bindMembers(board, () => listMembers(env, false)), /ambiguous/);
  const clause = board.cards[0].clauses[0];
  clause.requiredApproverIds = [member.id, 'google:456'];
  await bindMembers(board, () => listMembers(env, false));
  assert.deepEqual(clause.requiredApprovers, ['Sam (sam@example.org)', 'Sam (other@example.org)']);
  const first = await setToken(env.DB, member.id, true);
  assert.deepEqual(await fromToken(env, first.token, false), member);
  const second = await setToken(env.DB, member.id, true);
  assert.equal(await fromToken(env, first.token, false), null);
  await login({ ...profile, name: 'Renamed' });
  assert.equal((await fromToken(env, second.token, false)).label, 'Renamed');
  assert.equal((await listMembers(env, false)).length, 2);
  env.DB.prepare('UPDATE ap_members SET alias=? WHERE id=?').bind('Daniel', member.id).run();
  assert.throws(() => env.DB.prepare('UPDATE ap_members SET alias=? WHERE id=?').bind('daniel', 'google:456').run(), /UNIQUE/);
  await login({ ...profile, name: 'New Google Name' });
  const identified = await actorFromSessionCookie(request, env);
  assert.equal(identified.label, 'Daniel');
  assert.equal(identified.alias, 'Daniel');
  assert.equal(identified.profileName, 'New Google Name');
  assert.deepEqual(await fromToken(env, second.token, false), identified);
  const legacy = { id: 'legacy', requiredApprovers: ['Daniel'] };
  const signer = collaboration({ actor: identified, current: async () => ({ cards: [{ type: 'agreement', id: 'terms', clauses: [legacy] }] }) });
  legacy.requiredApproverIds = ['google:456'];
  await assert.rejects(signer.recordReceipt({ targetId: 'legacy', action: 'approved' }), { status: 403 });
  env.ALLOWED_EMAILS = 'other@example.org';
  assert.equal(await actorFromSessionCookie(request, env), null);
  assert.equal(await fromToken(env, second.token, false), null);
  assert.equal((await listMembers(env, false)).length, 1);
  await setToken(env.DB, member.id, false);
  env.ALLOWED_EMAILS = '@example.org';
  assert.equal(await fromToken(env, second.token, false), null);
});

test('a matching display name cannot authorize a receipt on an unbound legacy clause', async () => {
  const actor = { id: 'google:123', label: 'Sam' };
  const service = collaboration({ actor, current: async () => ({ cards: [{
    type: 'agreement', id: 'agreement', clauses: [{ id: 'legacy', requiredApprovers: ['Sam'] }]
  }] }) });
  await assert.rejects(
    service.recordReceipt({ boardId: 'board', revision: 1, targetId: 'legacy', action: 'approved' }),
    { status: 403 }
  );
});

test('MCP service exposes draft writes without publishing or browser-only actions', () => {
  const service = createBoardService({ member: { id: 'member' }, listMembers: async () => [], viaMcp: true });
  assert.equal(typeof service.saveDraft, 'function');
  for (const name of ['create', 'updateDraft', 'publish', 'rollback', 'markUnderstanding', 'uploadAttachment']) {
    assert.equal(name in service, false, name);
  }
});
