/** Who the admins are, how someone becomes one, and the list of what admins changed. */
import type { Activity } from '../shared/api';
import { clearOwnerCookie, inviteMac, newInviteCode } from './auth';
import type { Env } from './env';
import { keepAdminKey, type Visitor } from './phones';
import { Problem, readJson } from './problem';
import type { Trip } from './trips';

/** Someone signed in to this trip. */
export interface Member extends Visitor {
  me: string;
  phone: string;
}

const INVITE_LASTS = 48 * 60 * 60 * 1000;
const KEEP_ACTIVITY = 200;
const SHOW_ACTIVITY = 50;

/** Adds a line to the activity list. Never pass it a code, a link or booking details. */
export async function log(env: Env, trip: Trip, by: string, what: string): Promise<void> {
  await env.DB.batch([
    env.DB.prepare('INSERT INTO activity (trip_id, at, who, what) SELECT trip_id, ?, name, ? FROM members WHERE id = ? AND trip_id = ?').bind(Date.now(), what, by, trip.id),
    env.DB.prepare('DELETE FROM activity WHERE trip_id = ?1 AND id <= (SELECT id FROM activity WHERE trip_id = ?1 ORDER BY id DESC LIMIT 1 OFFSET ?2)').bind(trip.id, KEEP_ACTIVITY),
  ]);
}

export async function nameOf(env: Env, trip: Trip, id: string): Promise<string> {
  const row = await env.DB.prepare('SELECT name FROM members WHERE id = ? AND trip_id = ?').bind(id, trip.id).first<{ name: string }>();
  if (!row) throw new Problem(404, 'That person is not on the list any more.');
  return row.name;
}

export async function recentActivity(env: Env, trip: Trip): Promise<Activity[]> {
  return (await env.DB.prepare('SELECT id, at, who, what FROM activity WHERE trip_id = ? ORDER BY id DESC LIMIT ?').bind(trip.id, SHOW_ACTIVITY).all<Activity>()).results;
}

async function welcome(request: Request, env: Env, { me, phone }: Member, key: string): Promise<Response> {
  await keepAdminKey(env, phone, me, key);
  const reply = Response.json({ ok: true }, { headers: { 'Cache-Control': 'no-store' } });
  reply.headers.append('Set-Cookie', clearOwnerCookie(request));
  return reply;
}

/** The site owner makes themselves an admin: the first one, or again after losing access. */
export async function becomeAdmin(request: Request, env: Env, trip: Trip, who: Member): Promise<Response> {
  const [, added] = await env.DB.batch<{ key: string }>([
    env.DB.prepare('UPDATE members SET approved = 1 WHERE id = ? AND trip_id = ?').bind(who.me, trip.id),
    // Someone who is already an admin keeps their key, so their other devices stay signed in.
    env.DB.prepare('INSERT INTO admins (member_id, key, added_at) VALUES (?, ?, ?) ON CONFLICT (member_id) DO UPDATE SET key = key RETURNING key').bind(who.me, crypto.randomUUID(), Date.now()),
  ]);
  await log(env, trip, who.me, "became an admin with the owner's link");
  return welcome(request, env, who, added!.results[0]!.key);
}

/** Makes a one-time link for someone who has signed in, or for an admin's own new device. */
export async function inviteAdmin(request: Request, env: Env, trip: Trip, me: string): Promise<{ code: string }> {
  const { personId } = await readJson<{ personId: string }>(request);
  const id = typeof personId === 'string' ? personId : '';
  const name = await nameOf(env, trip, id);
  const code = newInviteCode();
  const done = await env.DB.prepare(
    `INSERT OR REPLACE INTO admin_invites (member_id, mac, made_by, expires)
     SELECT id, ?, ?, ? FROM members WHERE id = ? AND trip_id = ? AND approved = 1 AND profile_id IS NOT NULL`,
  )
    .bind(await inviteMac(env, code), me, Date.now() + INVITE_LASTS, id, trip.id)
    .run();
  if (done.meta.changes < 1) throw new Problem(409, `${name} has to pick their name, set a PIN and be approved first.`);
  await log(env, trip, me, id === me ? 'made a link to be an admin on another device' : `made an admin link for ${name}`);
  return { code };
}

export async function acceptInvite(request: Request, env: Env, trip: Trip, who: Member): Promise<Response> {
  const { me } = who;
  const { code } = await readJson<{ code: string }>(request);
  const mac = await inviteMac(env, typeof code === 'string' ? code.slice(0, 100) : '');
  const invite = await env.DB.prepare('SELECT p.id, p.name FROM admin_invites i JOIN members p ON p.id = i.member_id WHERE i.mac = ? AND p.trip_id = ?').bind(mac, trip.id).first<{ id: string; name: string }>();
  if (invite && invite.id !== me) throw new Problem(403, `This link is for ${invite.name}. Only they can accept it.`);
  // Both happen together, so a link used twice at once works only once.
  const [added] = await env.DB.batch<{ key: string }>([
    env.DB.prepare(
      `INSERT INTO admins (member_id, key, added_at) SELECT member_id, ?1, ?2 FROM admin_invites WHERE mac = ?3 AND member_id = ?4 AND expires > ?2
         AND made_by IN (SELECT member_id FROM admins)
       ON CONFLICT (member_id) DO UPDATE SET key = key RETURNING key`,
    ).bind(crypto.randomUUID(), Date.now(), mac, me),
    env.DB.prepare('DELETE FROM admin_invites WHERE mac = ? AND member_id = ?').bind(mac, me),
  ]);
  const row = added!.results[0];
  if (!row) throw new Problem(403, 'That link no longer works. Ask an admin for a new one.');
  await log(env, trip, me, 'accepted an admin link');
  return welcome(request, env, who, row.key);
}

/** Ends someone's admin access at once, on every device, along with any links they made. The last admin always stays. */
export async function removeAdmin(env: Env, trip: Trip, me: string, id: string): Promise<void> {
  const name = await nameOf(env, trip, id);
  const [gone] = await env.DB.batch([
    env.DB.prepare('DELETE FROM admins WHERE member_id = ? AND (SELECT COUNT(*) FROM admins a JOIN members m ON m.id = a.member_id WHERE m.trip_id = ?) > 1').bind(id, trip.id),
    env.DB.prepare('DELETE FROM admin_invites WHERE (member_id = ?1 OR made_by = ?1) AND NOT EXISTS (SELECT 1 FROM admins WHERE member_id = ?1)').bind(id),
  ]);
  if (gone!.meta.changes < 1) {
    if (await isListed(env, id)) throw new Problem(409, 'There has to be at least one admin. Add someone else first.');
    throw new Problem(404, `${name} is not an admin any more.`);
  }
  await log(env, trip, me, id === me ? 'stopped being an admin' : `removed ${name} as an admin`);
}

export const isListed = async (env: Env, id: string): Promise<boolean> => (await env.DB.prepare('SELECT 1 FROM admins WHERE member_id = ?').bind(id).first()) !== null;

