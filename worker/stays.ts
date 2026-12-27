/** Adding and changing places to stay. The site never opens the links: booking sites don't allow it. */
import { stopFor, type TripPlan } from '../shared/itinerary';
import { shareOut } from '../shared/money';
import { MAX_STAYS, MAX_STAYS_EACH, buildStay, linkKey, listedPrice, mattersToVoters, mayEdit, nightsIn, pricedFor, sameLink, type StayDetails, type StayInput } from '../shared/stay';
import type { CityId, Stay } from '../shared/types';
import { log } from './admins';
import { loadTrip, type TripRows } from './db';
import type { Env } from './env';
import { Problem, readJson } from './problem';
import { badForm, type Trip } from './trips';

interface Body {
  city: CityId;
  revision: string;
  /** The currency and dates the person saw while typing the price. */
  pricedFor: string;
  stay: StayInput;
}

const today = (): string => new Date().toISOString().slice(0, 10);
const gone = () => new Problem(404, 'That stay is not on the list any more. Refresh the page.');
const moved = () => new Problem(409, 'Something changed while you were typing. Close this and open it again to see the latest.');
const STILL_SAME_TRIP = 'EXISTS (SELECT 1 FROM trips WHERE id = ? AND version = ?)';

/** Hidden stays count here too, but only an admin hears about them. */
function refuseTwin(url: string, city: CityId, { stays, hiddenStays }: TripRows, except: string | null, admin: boolean): void {
  const [shown, hidden] = [sameLink(url, city, stays, except), sameLink(url, city, hiddenStays, except)];
  if (shown) throw badForm({ url: `${shown.name} is already on the list with this link.` });
  if (hidden) throw badForm({ url: admin ? `${hidden.name} has this link. It was taken off the list, so put it back instead.` : 'An admin has taken this one off the list.' });
}

function read(body: Partial<Body>, plan: TripPlan, city: CityId): StayDetails {
  const { stay, fields } = buildStay(body.stay ?? null, plan.priceCurrency);
  if (!stay) throw badForm(fields);
  // Otherwise 5,000 baht for two nights could be saved as 5,000 euros for three.
  if (stay.price !== null && body.pricedFor !== pricedFor(plan, city)) throw moved();
  return stay;
}

/** The price of each night, only if the stay was saved with this revision. One statement, because a free account allows few in one request. */
function saveRates(env: Env, trip: Trip, city: CityId, id: string, revision: string, price: number | null): D1PreparedStatement[] {
  const nights = nightsIn(trip.plan, city);
  const saved = 'EXISTS (SELECT 1 FROM stays WHERE id = ?1 AND revision = ?2)';
  const rates = price === null ? {} : Object.fromEntries(shareOut(price, nights.length).map((amount, i) => [nights[i]!, amount]));
  return [
    env.DB.prepare(`DELETE FROM stay_rates WHERE stay_id = ?1 AND ${saved}`).bind(id, revision),
    env.DB.prepare(`INSERT INTO stay_rates (stay_id, night, amount_minor) SELECT ?1, key, value FROM json_each(?3) WHERE ${saved}`).bind(id, revision, JSON.stringify(rates)),
  ];
}

export async function addStay(request: Request, env: Env, trip: Trip, me: string, admin: boolean): Promise<{ id: string }> {
  const body = await readJson<Body>(request);
  const stop = trip.plan.stops.find((s) => s.city === body.city);
  if (!stop) throw badForm({ city: 'Pick a place.' });
  const rows = await loadTrip(env.DB, trip, me, true);
  if (!rows.people.some((p) => p.id === me && p.approved)) throw new Problem(403, 'You can add places to stay once an admin has approved you.');
  if (rows.stops.some((s) => s.city === stop.city && s.bookedCount !== null)) throw new Problem(409, `${stop.name} is already booked.`);
  const stay = read(body, trip.plan, stop.city);
  refuseTwin(stay.url, stop.city, rows, null, admin);
  if (rows.stays.length >= MAX_STAYS) throw new Problem(409, `The list is full at ${MAX_STAYS} stays. An admin can take some off.`);
  const mine = [...rows.stays, ...rows.hiddenStays].filter((s) => s.addedBy === me).length;
  if (!admin && mine >= MAX_STAYS_EACH) throw new Problem(409, `You can add up to ${MAX_STAYS_EACH} stays. Remove one of yours, or ask an admin.`);

  const [id, revision] = [crypto.randomUUID(), crypto.randomUUID()];
  const [added] = await env.DB.batch([
    // The limits are checked again here, for people adding at the same moment.
    env.DB.prepare(
      `INSERT INTO stays (id, trip_id, city, position, name, area, url, sleeps, double_beds, single_beds, bed_note, min_nights, checked_on, good_to_know, watch_out, added_by, checked_by, revision)
       SELECT ?1, ?2, ?3, (SELECT COALESCE(MAX(position), 0) + 1 FROM stays WHERE trip_id = ?2), ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?15, ?16
       WHERE EXISTS (SELECT 1 FROM trips WHERE id = ?2 AND version = ?17)
         AND (SELECT COUNT(*) FROM stays WHERE trip_id = ?2 AND hidden = 0) < ?18
         AND (SELECT COUNT(*) FROM stays WHERE trip_id = ?2 AND added_by = ?15) < ?19
         AND (?6 = '' OR NOT EXISTS (SELECT 1 FROM stays WHERE trip_id = ?2 AND city = ?3 AND url = ?6))`,
    ).bind(
      id, trip.id, stop.city, stay.name, stay.area, stay.url, stay.sleeps, stay.doubleBeds, stay.singleBeds, stay.bedNote, stay.minNights, today(),
      JSON.stringify(stay.goodToKnow), JSON.stringify(stay.watchOut), me, revision, trip.version, MAX_STAYS, admin ? Number.MAX_SAFE_INTEGER : MAX_STAYS_EACH,
    ),
    ...saveRates(env, trip, stop.city, id, revision, stay.price),
  ]);
  if (added!.meta.changes !== 1) throw moved();
  if (admin) await log(env, trip, me, `added ${stay.name} to the stays in ${stop.name}`);
  return { id };
}

/** The stay, if this person may change it. */
function findMine(rows: TripRows, me: string, admin: boolean, id: string): Stay {
  const stay = [...rows.stays, ...(admin ? rows.hiddenStays : [])].find((s) => s.id === id);
  if (!stay) throw gone();
  const chosen = rows.stops.find((s) => s.city === stay.city)?.chosenStayId ?? null;
  const who = { id: me, admin, approved: rows.people.some((p) => p.id === me && p.approved) };
  if (mayEdit(stay, who, chosen)) return stay;
  throw new Problem(403, chosen === id && stay.addedBy === me ? 'The group has picked this one, so only an admin can change it.' : 'Only the person who added this stay, or an admin, can change it.');
}

export async function changeStay(request: Request, env: Env, trip: Trip, me: string, admin: boolean, id: string): Promise<{ ok: true }> {
  const body = await readJson<Body>(request);
  const rows = await loadTrip(env.DB, trip, me, true);
  const before = findMine(rows, me, admin, id);
  if (body.revision !== before.revision) throw moved();
  const stay = read(body, trip.plan, before.city);
  if (linkKey(stay.url) !== linkKey(before.url)) refuseTwin(stay.url, before.city, rows, id, admin);

  const newPrice = stay.price !== listedPrice(before);
  const revision = crypto.randomUUID();
  const [changed] = await env.DB.batch([
    env.DB.prepare(
      `UPDATE stays SET name = ?, area = ?, url = ?, sleeps = ?, double_beds = ?, single_beds = ?, bed_note = ?, min_nights = ?, good_to_know = ?, watch_out = ?, revision = ?,
         checked_on = ?, checked_by = ?, changes = changes + ?
       WHERE id = ? AND trip_id = ? AND revision = ? AND ${STILL_SAME_TRIP}`,
    ).bind(
      stay.name, stay.area, stay.url, stay.sleeps, stay.doubleBeds, stay.singleBeds, stay.bedNote, stay.minNights, JSON.stringify(stay.goodToKnow), JSON.stringify(stay.watchOut), revision,
      newPrice ? today() : before.checkedOn, newPrice ? me : before.checkedBy, mattersToVoters(before, stay) ? 1 : 0,
      id, trip.id, before.revision, trip.id, trip.version,
    ),
    // Prices that differ by night are kept until someone types a new total.
    ...(newPrice ? saveRates(env, trip, before.city, id, revision, stay.price) : []),
  ]);
  if (changed!.meta.changes !== 1) throw moved();
  if (admin) await log(env, trip, me, `changed the details of ${stay.name}`);
  return { ok: true };
}

/** Deletes a stay for good, while nobody else has voted on it. After that an admin can only take it off the list. */
export async function removeStay(env: Env, trip: Trip, me: string, admin: boolean, id: string): Promise<{ ok: true }> {
  const stay = findMine(await loadTrip(env.DB, trip, me, true), me, admin, id);
  const done = await env.DB.prepare(
    `DELETE FROM stays WHERE id = ?1 AND trip_id = ?2
       AND NOT EXISTS (SELECT 1 FROM votes WHERE stay_id = ?1 AND member_id <> ?3) AND NOT EXISTS (SELECT 1 FROM stops WHERE chosen_stay_id = ?1)
       AND NOT EXISTS (SELECT 1 FROM comments WHERE stay_id = ?1 AND member_id IS NOT ?3)`,
  )
    .bind(id, trip.id, me)
    .run();
  if (done.meta.changes < 1) throw new Problem(409, `Others have voted or commented on ${stay.name}, or it has been picked, so it can't be deleted. An admin can take it off the list.`);
  if (admin) await log(env, trip, me, `deleted ${stay.name} from the stays in ${stopFor(trip.plan, stay.city).name}`);
  return { ok: true };
}

/** Takes a stay off the list, or puts it back with its votes. */
export async function hideStay(request: Request, env: Env, trip: Trip, me: string, id: string): Promise<{ ok: true }> {
  const { hidden } = await readJson<{ hidden: boolean }>(request);
  if (typeof hidden !== 'boolean') throw new Problem(400, 'That request did not make sense. Refresh the page and try again.');
  const stay = await env.DB.prepare('SELECT name FROM stays WHERE id = ? AND trip_id = ?').bind(id, trip.id).first<{ name: string }>();
  if (!stay) throw gone();
  const done = await env.DB.prepare(
    hidden
      ? 'UPDATE stays SET hidden = 1 WHERE id = ?1 AND trip_id = ?2 AND NOT EXISTS (SELECT 1 FROM stops WHERE chosen_stay_id = ?1)'
      : `UPDATE stays SET hidden = 0 WHERE id = ?1 AND trip_id = ?2 AND (SELECT COUNT(*) FROM stays WHERE trip_id = ?2 AND hidden = 0 AND id <> ?1) < ${MAX_STAYS}`,
  )
    .bind(id, trip.id)
    .run();
  if (done.meta.changes < 1) throw new Problem(409, hidden ? `${stay.name} is the one you picked. Pick another first.` : `The list is full at ${MAX_STAYS} stays. Take one off first.`);
  await log(env, trip, me, hidden ? `took ${stay.name} off the list` : `put ${stay.name} back on the list`);
  return { ok: true };
}
