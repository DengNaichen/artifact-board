export const memberFields = 'id,COALESCE(alias,label) AS label,label AS profileName,alias,email,picture';
export const localDemo = (env, url) => env.LOCAL_DEMO === 'true' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);

export function allowed(member, env, local) {
  if (member.id.startsWith('demo:')) return local;
  const emails = env.ALLOWED_EMAILS ?? env.ALLOWED_OWNER_EMAILS ?? '';
  return emails.toLowerCase().split(/[\s,;]+/).some(e => e.startsWith('@') ? member.email.endsWith(e) : e === member.email);
}

export async function register(db, { id, label, email, picture }) {
  await db.prepare(`INSERT INTO ap_members(id,label,email,picture) VALUES (?,?,?,?)
    ON CONFLICT(id) DO UPDATE SET label=excluded.label,email=excluded.email,picture=excluded.picture
    WHERE label<>excluded.label OR email<>excluded.email OR picture IS NOT excluded.picture`)
    .bind(id, label, email, picture).run();
  return db.prepare(`SELECT ${memberFields} FROM ap_members WHERE id=?`).bind(id).first();
}

export async function listMembers(env, local) {
  const { results } = await env.DB.prepare(`SELECT ${memberFields} FROM ap_members ORDER BY label,email`).all();
  return results.filter(m => allowed(m, env, local));
}

export async function sha256Bytes(data) {
  return new Uint8Array(await crypto.subtle.digest('SHA-256', typeof data === 'string' ? new TextEncoder().encode(data) : data));
}
export const sha256Hex = async data => Array.from(await sha256Bytes(data), b => b.toString(16).padStart(2, '0')).join('');
const tokenHash = async token => btoa(String.fromCharCode(...await sha256Bytes(token)));

export async function setToken(db, id, create) {
  const token = create ? 'ab_' + crypto.randomUUID() + crypto.randomUUID() : null;
  await db.prepare('UPDATE ap_members SET token_hash=? WHERE id=?').bind(token ? await tokenHash(token) : null, id).run();
  return { token };
}

export async function fromToken(env, token, local) {
  if (!/^ab_[0-9a-f-]{72}$/.test(token)) return null;
  const member = await env.DB.prepare(`SELECT ${memberFields} FROM ap_members WHERE token_hash=?`).bind(await tokenHash(token)).first();
  return member && allowed(member, env, local) ? member : null;
}
