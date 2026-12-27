/** Which trip a link opens. Every other query takes the trip from here, never from what someone sent. */
import { DEMO } from '../shared/demo';
import { addDays, firstDay, type TripPlan } from '../shared/itinerary';
import { buildPlan, mustCheckAgain, type PlanInput } from '../shared/plan';
import { isOwner, sameSecret, sign } from './auth';
import { loadTrip } from './db';
import type { Env } from './env';
import { whoIsThis, type Visitor } from './phones';
import { Problem } from './problem';

export interface Trip {
  id: string;
  plan: TripPlan;
  replyBy: string;
  bookBy: string;
  version: number;
  archived: boolean;
  /** The secret part of the group link, as it is now. */
  link: string;
}

export interface TripRow {
  id: string;
  plan: string | null;
  reply_by: string;
  book_by: string;
  link_version: number;
  version: number;
  is_first: number;
  archived_at: number | null;
}

/** A trip from before plans were stored still uses the one in the code. */
export const planOf = (text: string | null): TripPlan => (text === null ? DEMO : (JSON.parse(text) as TripPlan));

const signature = async (env: Env, id: string, version: number) => (await sign(env.SESSION_SECRET, `join:${id}:${version}`)).slice(0, 32);

/** The secret part of a trip's group link. It is worked out, never stored. */
export const linkCode = async (env: Env, id: string, version: number): Promise<string> => `${id}-${await signature(env, id, version)}`;

/** The first trip keeps the site's own link until an admin changes it. */
export const linkOf = async (env: Env, row: Pick<TripRow, 'id' | 'link_version' | 'is_first'>): Promise<string> =>
  row.is_first === 1 && row.link_version === 1 ? env.GROUP_CODE : linkCode(env, row.id, row.link_version);

const toTrip = async (env: Env, row: TripRow): Promise<Trip> => ({
  id: row.id,
  plan: planOf(row.plan),
  replyBy: row.reply_by,
  bookBy: row.book_by,
  version: row.version,
  archived: row.archived_at !== null,
  link: await linkOf(env, row),
});

/**
 * The trip a link opens, and who is asking. Null when it is this site's own link and there is no trip yet.
 * A phone that is signed in to the trip gets in with an old link too, so changing the link only stops newcomers.
 * The refusal is the same for a wrong code, a changed link, a deleted trip and one that never was.
 */
export async function openTrip(request: Request, env: Env, code: string): Promise<{ trip: Trip; visitor: Visitor } | null> {
  const isSiteLink = await sameSecret(code, env.GROUP_CODE);
  const [, id, given] = /^([a-z0-9]{1,40})(?:-([0-9a-f]{32}))?$/.exec(code) ?? [];
  const row = isSiteLink
    ? await env.DB.prepare('SELECT * FROM trips WHERE is_first = 1').first<TripRow>()
    : id
      ? await env.DB.prepare('SELECT * FROM trips WHERE id = ? AND deleted_at IS NULL').bind(id).first<TripRow>()
      : null;
  if (isSiteLink && !row) return null;
  // Checked even when there is no such trip, so the time taken doesn't tell.
  const signed = await sameSecret(given ?? '', await signature(env, id ?? '', row?.link_version ?? 0));
  const right = isSiteLink ? row!.link_version === 1 || (await isOwner(request, env)) : signed;
  const visitor = row && (await whoIsThis(request, env, row.id));
  if (!row || !visitor || !(right || visitor.me)) throw new Problem(401, 'This page needs the group link. Ask whoever sent it to you.');
  return { trip: await toTrip(env, row), visitor };
}

export const newId = (): string => crypto.randomUUID().slice(0, 8);

export const badForm = (fields: Record<string, string>) => new Problem(400, 'Check the highlighted details.', fields);

/** Two weeks to reply and one more to book, but never after the trip has started. */
export function firstDeadlines(plan: TripPlan, today: string): [string, string] {
  const before = (date: string) => (date < firstDay(plan) ? date : firstDay(plan));
  return [before(addDays(today, 14)), before(addDays(today, 21))];
}

/** Makes the trip that this site's own link opens. Whoever makes it still has to be given a place on it. */
export async function makeFirstTrip(env: Env, input: Partial<PlanInput> | null): Promise<Trip> {
  const { plan, fields } = buildPlan(input, null, newId);
  if (!plan) throw badForm(fields);
  const [id, now] = [crypto.randomUUID().replaceAll('-', ''), Date.now()];
  const [replyBy, bookBy] = firstDeadlines(plan, new Date(now).toISOString().slice(0, 10));
  // The table allows only one first trip, so two people pressing at once can't make two.
  const [made] = await env.DB.batch([
    env.DB.prepare('INSERT OR IGNORE INTO trips (id, plan, reply_by, book_by, is_first, created_at) VALUES (?, ?, ?, ?, 1, ?)').bind(id, JSON.stringify(plan), replyBy, bookBy, now),
    ...plan.stops.map((s) => env.DB.prepare('INSERT INTO stops (trip_id, city) SELECT id, ? FROM trips WHERE id = ?').bind(s.city, id)),
  ]);
  if (made!.meta.changes !== 1) throw new Problem(409, 'This site already has a trip. Refresh the page.');
  return { id, plan, replyBy, bookBy, version: 1, archived: false, link: env.GROUP_CODE };
}

/** Saves a changed plan. People whose nights are different are asked to check them again. Deadlines never fall after the trip has started. */
export async function changePlan(env: Env, trip: Trip, body: { version: number; plan: Partial<PlanInput> }): Promise<{ again: string[] }> {
  const stale = new Problem(409, 'Another admin has just changed the trip. Close this and open it again to see their changes.');
  if (body.version !== trip.version) throw stale;
  const { plan, fields } = buildPlan(body.plan ?? null, trip.plan, newId);
  if (!plan) throw badForm(fields);

  const { people, stays, hiddenStays, stops } = await loadTrip(env.DB, trip, null, true);
  const gone = trip.plan.stops.filter((s) => !plan.stops.some((n) => n.city === s.city));
  const booked = gone.find((s) => stops.some((x) => x.city === s.city && x.bookedCount !== null));
  if (booked) throw new Problem(409, `${booked.name} is booked, so it can't be removed. Undo the booking first.`);
  // A typed 5,000 would silently become 5,000 of something else.
  if (plan.priceCurrency !== trip.plan.priceCurrency && [...stays, ...hiddenStays].some((s) => s.quote !== null || s.rates.some((r) => r !== null))) {
    throw badForm({ priceCurrency: `Some stays already have prices in ${trip.plan.priceCurrency}.` });
  }
  if (plan.payCurrency !== trip.plan.payCurrency && stops.some((s) => s.booking?.paid)) throw badForm({ payCurrency: `Someone has already paid in ${trip.plan.payCurrency}.` });

  const newMoney = plan.payCurrency !== trip.plan.payCurrency;
  const noMoneyYet = 'NOT EXISTS (SELECT 1 FROM expenses WHERE trip_id = trips.id) AND NOT EXISTS (SELECT 1 FROM payments WHERE trip_id = trips.id)';
  if (newMoney && !(await env.DB.prepare(`SELECT 1 FROM trips WHERE id = ? AND ${noMoneyYet}`).bind(trip.id).first())) throw badForm({ payCurrency: `There are already expenses in ${trip.plan.payCurrency}.` });

  const again = mustCheckAgain(trip.plan, plan, people);
  const text = JSON.stringify(plan);
  // Everything after the first line happens only if that line saved this very plan.
  const saved = 'EXISTS (SELECT 1 FROM trips WHERE id = ? AND version = ? AND plan = ?)';
  const now = [trip.id, trip.version + 1, text] as const;
  const [changed] = await env.DB.batch([
    env.DB.prepare(`UPDATE trips SET plan = ?, version = version + 1, reply_by = MIN(reply_by, ?), book_by = MIN(book_by, ?) WHERE id = ? AND version = ?${newMoney ? ` AND ${noMoneyYet}` : ''}`).bind(text, firstDay(plan), firstDay(plan), trip.id, trip.version),
    ...gone.map((s) => env.DB.prepare(`DELETE FROM stops WHERE trip_id = ? AND city = ? AND ${saved}`).bind(trip.id, s.city, ...now)),
    ...plan.stops.map((s) => env.DB.prepare(`INSERT OR IGNORE INTO stops (trip_id, city) SELECT ?, ? WHERE ${saved}`).bind(trip.id, s.city, ...now)),
    ...again.map((p) => env.DB.prepare(`UPDATE members SET nights_confirmed = 0 WHERE id = ? AND ${saved}`).bind(p.id, ...now)),
  ]);
  if (changed!.meta.changes !== 1) throw stale;
  return { again: again.map((p) => p.id) };
}
