/** Who is signed in on a phone. A phone can open several trips, as one person in each. */
import { cookie, isCurrent, readCookie, sameSecret, sign } from './auth';
import type { Env } from './env';

const PHONE = 'trip_phone';
/** Counted from the last visit, so a phone in use stays signed in. */
export const PHONE_LASTS = 180 * 24 * 60 * 60 * 1000;

/** The two cookies used before a site could hold several trips. */
const OLD_ME = 'trip_me';
const OLD_ADMIN = 'trip_admin';

export interface Visitor {
  /** This phone's id in the database. Null until someone signs in on it. */
  phone: string | null;
  /** Their place on this trip, if they are signed in to it. */
  me: string | null;
  /** Whether they are an admin of this trip, on this phone. */
  admin: boolean;
  /** Cookies to send with the reply. */
  cookies: string[];
}

const phoneId = (env: Env, secret: string) => sign(env.SESSION_SECRET, `phone:${secret}`);

function addPhone(env: Env, request: Request): Promise<{ phone: string; cookies: string[]; save: D1PreparedStatement[] }> {
  const secret = Array.from(crypto.getRandomValues(new Uint8Array(32)), (b) => b.toString(16).padStart(2, '0')).join('');
  return phoneId(env, secret).then((phone) => ({
    phone,
    cookies: [cookie(request, PHONE, secret, PHONE_LASTS / 1000)],
    save: [env.DB.prepare('DELETE FROM phones WHERE expires <= ?').bind(Date.now()), env.DB.prepare('INSERT INTO phones (id, expires) VALUES (?, ?)').bind(phone, Date.now() + PHONE_LASTS)],
  }));
}

export async function whoIsThis(request: Request, env: Env, tripId: string): Promise<Visitor> {
  const secret = readCookie(request, PHONE);
  if (!secret) return fromOldCookies(request, env, tripId);
  const id = await phoneId(env, secret);
  const row = await env.DB.prepare(
    `SELECT p.expires, here.member_id AS me, EXISTS (SELECT 1 FROM admins a WHERE a.member_id = here.member_id AND a.key = here.admin_key) AS admin
     FROM phones p LEFT JOIN (
       SELECT pm.phone_id, pm.member_id, pm.admin_key FROM phone_members pm JOIN members m ON m.id = pm.member_id WHERE pm.phone_id = ?1 AND pm.signed_in = 1 AND m.trip_id = ?2
     ) here ON here.phone_id = p.id
     WHERE p.id = ?1 AND p.expires > ?3`,
  )
    .bind(id, tripId, Date.now())
    .first<{ expires: number; me: string | null; admin: number }>();
  if (!row) return { phone: null, me: null, admin: false, cookies: [] };
  const cookies: string[] = [];
  if (row.expires < Date.now() + PHONE_LASTS / 2) {
    await env.DB.prepare('UPDATE phones SET expires = ? WHERE id = ?').bind(Date.now() + PHONE_LASTS, id).run();
    cookies.push(cookie(request, PHONE, secret, PHONE_LASTS / 1000));
  }
  return { phone: id, me: row.me, admin: row.admin === 1, cookies };
}

/** Swaps a sign-in from before several trips for a new one, so nobody has to enter their PIN again after the update. */
async function fromOldCookies(request: Request, env: Env, tripId: string): Promise<Visitor> {
  const nobody: Visitor = { phone: null, me: null, admin: false, cookies: [] };
  const genuine = async (kind: string, [id, middle, expires, mac]: string[]) =>
    Boolean(id && middle && expires && mac) && isCurrent(expires!) && (await sameSecret(mac!, await sign(env.SESSION_SECRET, `${kind}:${id}.${middle}.${expires}`)));
  const old = (readCookie(request, OLD_ME) ?? '').split('.');
  if (!(await genuine('me', old))) return nobody;
  const [id, version] = old as [string, string];
  const member = await env.DB.prepare('SELECT old_session FROM members WHERE id = ? AND trip_id = ? AND profile_id IS NOT NULL').bind(id, tripId).first<{ old_session: number | null }>();
  if (!member || String(member.old_session) !== version) return nobody;

  const boss = (readCookie(request, OLD_ADMIN) ?? '').split('.');
  const key = boss[0] === id && (await genuine('admin', boss)) ? boss[1]! : null;
  const { phone, cookies, save } = await addPhone(env, request);
  await env.DB.batch([...save, env.DB.prepare('INSERT INTO phone_members (phone_id, member_id, admin_key) VALUES (?, ?, ?)').bind(phone, id, key)]);
  const admin = key !== null && (await env.DB.prepare('SELECT 1 FROM admins WHERE member_id = ? AND key = ?').bind(id, key).first()) !== null;
  return { phone, me: id, admin, cookies: [...cookies, cookie(request, OLD_ME, '', 0), cookie(request, OLD_ADMIN, '', 0)] };
}

/** Signs a phone in to one trip, in place of anyone else who was signed in to that trip on it. */
export async function signIn(request: Request, env: Env, tripId: string, phone: string | null, memberId: string): Promise<{ phone: string; cookies: string[] }> {
  const added = phone === null ? await addPhone(env, request) : null;
  const id = phone ?? added!.phone;
  await env.DB.batch([
    ...(added?.save ?? []),
    signOut(env, tripId, id),
    env.DB.prepare('INSERT INTO phone_members (phone_id, member_id) SELECT ?, id FROM members WHERE id = ? AND trip_id = ? ON CONFLICT DO UPDATE SET signed_in = 1').bind(id, memberId, tripId),
  ]);
  return { phone: id, cookies: added?.cookies ?? [] };
}

/** Signs a phone out of one trip. */
export const signOut = (env: Env, tripId: string, phone: string): D1PreparedStatement =>
  env.DB.prepare('UPDATE phone_members SET signed_in = 0 WHERE phone_id = ? AND member_id IN (SELECT id FROM members WHERE trip_id = ?)').bind(phone, tripId);

/** Makes this phone one where someone is an admin. A PIN alone never does. */
export const keepAdminKey = (env: Env, phone: string, memberId: string, key: string): Promise<unknown> =>
  env.DB.prepare('UPDATE phone_members SET admin_key = ? WHERE phone_id = ? AND member_id = ?').bind(key, phone, memberId).run();
