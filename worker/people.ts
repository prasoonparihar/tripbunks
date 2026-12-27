/** Names, PINs and places on a trip. */
import { tidyName } from '../shared/trip';
import { pinMac } from './auth';
import type { Env } from './env';
import { Problem } from './problem';
import type { Trip } from './trips';

export const MAX_PEOPLE = 20;
/** So made-up names can't fill the list. */
export const MAX_WAITING = 5;

/** Removes profiles that no longer belong to anyone's place on a trip. */
export const tidyProfiles = (env: Env) => env.DB.prepare('DELETE FROM profiles WHERE NOT EXISTS (SELECT 1 FROM members WHERE profile_id = profiles.id)');

type When = 'nobody has the name' | 'the code matches' | 'always';
const WHEN: Record<When, string> = {
  'nobody has the name': 'profile_id IS NULL AND reset_mac IS NULL AND ?4 IS NULL',
  'the code matches': 'reset_mac = ?4',
  always: '?4 IS NULL',
};

/**
 * Gives a place on a trip a new profile with this PIN, and signs out every phone that had it.
 * Whoever does this gets this trip only: an older profile keeps its own PIN and its other trips.
 */
export async function newProfile(env: Env, trip: Trip, memberId: string, pin: string, when: When, code: string | null = null): Promise<boolean> {
  const id = crypto.randomUUID();
  const mac = await pinMac(env, id, pin);
  const [, taken] = await env.DB.batch([
    env.DB.prepare(`INSERT INTO profiles (id, name, pin_mac, created_at) SELECT ?3, name, ?5, ?6 FROM members WHERE id = ?1 AND trip_id = ?2 AND ${WHEN[when]}`).bind(memberId, trip.id, id, code, mac, Date.now()),
    env.DB.prepare(
      `UPDATE members SET profile_id = ?3, reset_mac = NULL, reset_expires = NULL, reset_fails = 0, pin_fails = 0, locked_until = NULL, lock_level = 0, old_session = NULL
       WHERE id = ?1 AND trip_id = ?2 AND ${WHEN[when]}`,
    ).bind(memberId, trip.id, id, code),
    env.DB.prepare('DELETE FROM phone_members WHERE member_id = (SELECT id FROM members WHERE profile_id = ?)').bind(id),
    tidyProfiles(env),
  ]);
  return taken!.meta.changes === 1;
}

export function readPin(pin: unknown): string {
  if (typeof pin !== 'string' || !/^\d{4}$/.test(pin)) throw new Problem(400, 'Choose a 4-digit PIN.', { pin: 'Use 4 digits.' });
  return pin;
}

export function readName(text: unknown): string {
  const name = typeof text === 'string' ? tidyName(text) : null;
  if (!name) throw new Problem(400, 'Use letters, up to 24 characters.', { name: 'Use letters, up to 24 characters.' });
  return name;
}

/** Adds someone to the list. With a PIN, the name is theirs already. Without, it waits for whoever picks it. */
export async function addMember(env: Env, trip: Trip, name: string, pin: string | null, approved: boolean, mostWaiting: number): Promise<string> {
  const [id, profile] = [crypto.randomUUID(), pin === null ? null : crypto.randomUUID()];
  const results = await env.DB.batch([
    ...(profile ? [env.DB.prepare('INSERT INTO profiles (id, name, pin_mac, created_at) VALUES (?, ?, ?, ?)').bind(profile, name, await pinMac(env, profile, pin!), Date.now())] : []),
    env.DB.prepare(
      `INSERT OR IGNORE INTO members (id, trip_id, profile_id, name, position, approved)
       SELECT ?1, ?2, ?3, ?4, (SELECT COALESCE(MAX(position), 0) + 1 FROM members WHERE trip_id = ?2), ?7
       WHERE (SELECT COUNT(*) FROM members WHERE trip_id = ?2) < ?5 AND (SELECT COUNT(*) FROM members WHERE trip_id = ?2 AND approved = 0) < ?6`,
    ).bind(id, trip.id, profile, name, MAX_PEOPLE, mostWaiting, approved ? 1 : 0),
    tidyProfiles(env),
  ]);
  if (results[profile ? 1 : 0]!.meta.changes === 1) return id;
  const taken = await env.DB.prepare('SELECT name FROM members WHERE name = ? AND trip_id = ?').bind(name, trip.id).first<{ name: string }>();
  if (taken) throw new Problem(409, `${taken.name} is already on the list. Pick that name instead.`);
  throw new Problem(409, approved ? `A trip can have up to ${MAX_PEOPLE} people.` : 'No more names can be added right now. Ask an admin.');
}
