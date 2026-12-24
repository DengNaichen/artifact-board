export const memberFields = 'id,COALESCE(alias,label) AS label,label AS profileName,alias,email,picture';
export function localDemo(env, url) {
  return env.LOCAL_DEMO === 'true' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
}

export function allowed(member, env, local) {
  if (member.id.startsWith('demo:')) return local;
  // Existing deployments can keep their owner allowlist until the new secret is set.
  const emails = env.ALLOWED_EMAILS ?? env.ALLOWED_OWNER_EMAILS ?? '';
  return emails.toLowerCase().split(/[\s,;]+/).some(entry =>
    entry.startsWith('@') ? member.email.endsWith(entry) : entry === member.email);
}

export async function register(db, member) {
  const { id, label, email, picture } = member;
  await db.prepare(`INSERT INTO ap_members(id,label,email,picture) VALUES (?,?,?,?)
    ON CONFLICT(id) DO UPDATE SET label=excluded.label,email=excluded.email,picture=excluded.picture
    WHERE label<>excluded.label OR email<>excluded.email OR picture IS NOT excluded.picture`)
    .bind(id, label, email, picture).run();
  return db.prepare(`SELECT ${memberFields} FROM ap_members WHERE id=?`).bind(id).first();
}

export async function listMembers(env, local) {
  const { results } = await env.DB.prepare(`SELECT ${memberFields} FROM ap_members ORDER BY label,email`).all();
  return results.filter(member => allowed(member, env, local));
}

async function digest(token) {
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token));
  return btoa(String.fromCharCode(...new Uint8Array(bytes)));
}

export async function setToken(db, id, create) {
  const token = create ? 'ab_' + crypto.randomUUID() + crypto.randomUUID() : null;
  await db.prepare('UPDATE ap_members SET token_hash=? WHERE id=?').bind(token ? await digest(token) : null, id).run();
  return { token };
}

export async function fromToken(env, token, local) {
  if (!/^ab_[0-9a-f-]{72}$/.test(token)) return null;
  const member = await env.DB.prepare(`SELECT ${memberFields} FROM ap_members WHERE token_hash=?`).bind(await digest(token)).first();
  return member && allowed(member, env, local) ? member : null;
}
