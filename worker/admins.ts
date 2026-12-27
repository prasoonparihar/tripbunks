/** Who the admins are, how someone becomes one, and the list of what admins changed. */
import type { Activity } from '../shared/api';
import { adminCookie, clearOwnerCookie, inviteMac, newInviteCode } from './auth';
import type { Env } from './env';
import { Problem, readJson } from './problem';

const INVITE_LASTS = 48 * 60 * 60 * 1000;
const KEEP_ACTIVITY = 200;
const SHOW_ACTIVITY = 50;

/** Adds a line to the activity list. Never pass it a code, a link or booking details. */
export async function log(env: Env, by: string, what: string): Promise<void> {
  await env.DB.batch([
    env.DB.prepare('INSERT INTO activity (at, who, what) SELECT ?, name, ? FROM people WHERE id = ?').bind(Date.now(), what, by),
    env.DB.prepare('DELETE FROM activity WHERE id <= (SELECT MAX(id) FROM activity) - ?').bind(KEEP_ACTIVITY),
  ]);
}

export async function nameOf(env: Env, id: string): Promise<string> {
  const row = await env.DB.prepare('SELECT name FROM people WHERE id = ?').bind(id).first<{ name: string }>();
  if (!row) throw new Problem(404, 'That person is not on the list any more.');
  return row.name;
}

export async function recentActivity(env: Env): Promise<Activity[]> {
  return (await env.DB.prepare('SELECT id, at, who, what FROM activity ORDER BY id DESC LIMIT ?').bind(SHOW_ACTIVITY).all<Activity>()).results;
}

async function welcome(request: Request, env: Env, me: string, key: string): Promise<Response> {
  const reply = Response.json({ ok: true }, { headers: { 'Cache-Control': 'no-store' } });
  reply.headers.append('Set-Cookie', await adminCookie(request, env, me, key));
  reply.headers.append('Set-Cookie', clearOwnerCookie(request));
  return reply;
}

/** The site owner makes themselves an admin: the first one, or again after losing access. */
export async function becomeAdmin(request: Request, env: Env, me: string): Promise<Response> {
  const [, added] = await env.DB.batch<{ key: string }>([
    env.DB.prepare('UPDATE people SET approved = 1 WHERE id = ?').bind(me),
    // Someone who is already an admin keeps their key, so their other devices stay signed in.
    env.DB.prepare('INSERT INTO admins (person_id, key, added_at) VALUES (?, ?, ?) ON CONFLICT (person_id) DO UPDATE SET key = key RETURNING key').bind(me, crypto.randomUUID(), Date.now()),
  ]);
  await log(env, me, "became an admin with the owner's link");
  return welcome(request, env, me, added!.results[0]!.key);
}

/** Makes a one-time link for someone who has signed in, or for an admin's own new device. */
export async function inviteAdmin(request: Request, env: Env, me: string): Promise<{ code: string }> {
  const { personId } = await readJson<{ personId: string }>(request);
  const id = typeof personId === 'string' ? personId : '';
  const name = await nameOf(env, id);
  const code = newInviteCode();
  const done = await env.DB.prepare(
    `INSERT OR REPLACE INTO admin_invites (person_id, mac, made_by, expires)
     SELECT id, ?, ?, ? FROM people WHERE id = ? AND approved = 1 AND pin_mac IS NOT NULL`,
  )
    .bind(await inviteMac(env, code), me, Date.now() + INVITE_LASTS, id)
    .run();
  if (done.meta.changes < 1) throw new Problem(409, `${name} has to pick their name, set a PIN and be approved first.`);
  await log(env, me, id === me ? 'made a link to be an admin on another device' : `made an admin link for ${name}`);
  return { code };
}

export async function acceptInvite(request: Request, env: Env, me: string): Promise<Response> {
  const { code } = await readJson<{ code: string }>(request);
  const mac = await inviteMac(env, typeof code === 'string' ? code.slice(0, 100) : '');
  const invite = await env.DB.prepare('SELECT p.id, p.name FROM admin_invites i JOIN people p ON p.id = i.person_id WHERE i.mac = ?').bind(mac).first<{ id: string; name: string }>();
  if (invite && invite.id !== me) throw new Problem(403, `This link is for ${invite.name}. Only they can accept it.`);
  // Both happen together, so a link used twice at once works only once.
  const [added] = await env.DB.batch<{ key: string }>([
    env.DB.prepare(
      `INSERT INTO admins (person_id, key, added_at) SELECT person_id, ?1, ?2 FROM admin_invites WHERE mac = ?3 AND person_id = ?4 AND expires > ?2
         AND made_by IN (SELECT person_id FROM admins)
       ON CONFLICT (person_id) DO UPDATE SET key = key RETURNING key`,
    ).bind(crypto.randomUUID(), Date.now(), mac, me),
    env.DB.prepare('DELETE FROM admin_invites WHERE mac = ? AND person_id = ?').bind(mac, me),
  ]);
  const row = added!.results[0];
  if (!row) throw new Problem(403, 'That link no longer works. Ask an admin for a new one.');
  await log(env, me, 'accepted an admin link');
  return welcome(request, env, me, row.key);
}

/** Ends someone's admin access at once, on every device, along with any links they made. The last admin always stays. */
export async function removeAdmin(env: Env, me: string, id: string): Promise<void> {
  const name = await nameOf(env, id);
  const [gone] = await env.DB.batch([
    env.DB.prepare('DELETE FROM admins WHERE person_id = ? AND (SELECT COUNT(*) FROM admins) > 1').bind(id),
    env.DB.prepare('DELETE FROM admin_invites WHERE (person_id = ?1 OR made_by = ?1) AND NOT EXISTS (SELECT 1 FROM admins WHERE person_id = ?1)').bind(id),
  ]);
  if (gone!.meta.changes < 1) {
    if (await isListed(env, id)) throw new Problem(409, 'There has to be at least one admin. Add someone else first.');
    throw new Problem(404, `${name} is not an admin any more.`);
  }
  await log(env, me, id === me ? 'stopped being an admin' : `removed ${name} as an admin`);
}

export const isListed = async (env: Env, id: string): Promise<boolean> => (await env.DB.prepare('SELECT 1 FROM admins WHERE person_id = ?').bind(id).first()) !== null;

