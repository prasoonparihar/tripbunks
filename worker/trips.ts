/** Which trip a link opens. Every other query takes the trip from here, never from what someone sent. */
import { DEMO } from '../shared/demo';
import type { TripPlan } from '../shared/itinerary';
import { sameSecret, sign } from './auth';
import type { Env } from './env';
import { Problem } from './problem';

export interface Trip {
  id: string;
  plan: TripPlan;
  replyBy: string;
  bookBy: string;
}

interface TripRow {
  id: string;
  plan: string | null;
  reply_by: string;
  book_by: string;
  link_version: number;
}

const toTrip = (row: TripRow): Trip => ({
  id: row.id,
  // A trip from before plans were stored still uses the one in the code.
  plan: row.plan === null ? DEMO : (JSON.parse(row.plan) as TripPlan),
  replyBy: row.reply_by,
  bookBy: row.book_by,
});

const signature = async (env: Env, id: string, version: number) => (await sign(env.SESSION_SECRET, `join:${id}:${version}`)).slice(0, 32);

/** The secret part of a trip's group link. It is worked out, never stored. */
export const linkCode = async (env: Env, id: string, version: number): Promise<string> => `${id}-${await signature(env, id, version)}`;

/** The trip a group link opens. The same refusal for a wrong code, a changed link and a trip that never was. */
export async function openTrip(env: Env, code: string): Promise<Trip> {
  if (await sameSecret(code, env.GROUP_CODE)) {
    const first = await env.DB.prepare('SELECT * FROM trips WHERE is_first = 1').first<TripRow>();
    // A new live database starts empty, so nobody's real site opens with the made-up demo.
    if (!first) throw new Problem(503, 'This site is running, but it has no trip in it yet. The setup guide says how to add one.');
    return toTrip(first);
  }
  const [, id, given] = /^([a-z0-9]{1,40})-([0-9a-f]{32})$/.exec(code) ?? [];
  const row = id ? await env.DB.prepare('SELECT * FROM trips WHERE id = ?').bind(id).first<TripRow>() : null;
  // Checked even when there is no such trip, so the time taken doesn't tell.
  const right = await sameSecret(given ?? '', await signature(env, id ?? '', row?.link_version ?? 0));
  if (!row || !right) throw new Problem(401, 'This page needs the group link. Ask whoever sent it to you.');
  return toTrip(row);
}
