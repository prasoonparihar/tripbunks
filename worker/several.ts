/** What a site with several trips needs: the list on a phone, joining without a new PIN, new trips, and finishing with old ones. */
import { MAX_OPEN_TRIPS, MAX_TRIPS, type JoinAs, type TripCard } from '../shared/api';
import { firstDay, lastDay } from '../shared/itinerary';
import { buildPlan, type PlanInput } from '../shared/plan';
import { log, type Member } from './admins';
import { pinMac } from './auth';
import type { Env } from './env';
import { MAX_PEOPLE, MAX_WAITING, readName, readPin, tidyProfiles } from './people';
import type { Visitor } from './phones';
import { Problem, readJson } from './problem';
import { removeTripTickets } from './tickets';
import { badForm, firstDeadlines, linkOf, newId, planOf, type Trip, type TripRow } from './trips';

const KEPT_AFTER_DELETE = 7 * 24 * 60 * 60 * 1000;

// ---------- This phone's trips ----------

/** Every trip this phone is signed in to. A deleted one is listed only where its admin can undo that. */
export async function tripsOnPhone(env: Env, phone: string | null): Promise<TripCard[]> {
  if (!phone) return [];
  const { results } = await env.DB.prepare(
    `SELECT t.*, m.name AS me, m.approved, EXISTS (SELECT 1 FROM admins a WHERE a.member_id = m.id AND a.key = pm.admin_key) AS admin
     FROM phone_members pm JOIN members m ON m.id = pm.member_id JOIN trips t ON t.id = m.trip_id WHERE pm.phone_id = ? AND pm.signed_in = 1`,
  )
    .bind(phone)
    .all<TripRow & { me: string; approved: number; admin: number; deleted_at: number | null }>();
  const cards = await Promise.all(
    results
      .filter((r) => r.deleted_at === null || r.admin === 1)
      .map(async (r): Promise<TripCard> => {
        const plan = planOf(r.plan);
        return {
          id: r.id,
          // The id alone opens it on this phone. Only approved people get the link that lets others in.
          code: r.approved === 1 ? await linkOf(env, r) : r.id,
          name: plan.name,
          first: firstDay(plan),
          last: lastDay(plan),
          picture: plan.stops[0]!.picture,
          me: r.me,
          admin: r.admin === 1,
          archived: r.archived_at !== null,
          erasedAt: r.deleted_at === null ? null : r.deleted_at + KEPT_AFTER_DELETE,
        };
      }),
  );
  return cards.sort((a, b) => a.first.localeCompare(b.first) || a.name.localeCompare(b.name));
}

/** Who this phone is signed in as on other trips. Only ever sent to that phone. */
export async function whoCanJoin(env: Env, trip: Trip, phone: string): Promise<JoinAs[]> {
  const { results } = await env.DB.prepare(
    `SELECT MIN(m.id) AS "from", p.name, (SELECT id FROM members WHERE trip_id = ?2 AND profile_id = p.id) AS here
     FROM phone_members pm JOIN members m ON m.id = pm.member_id JOIN profiles p ON p.id = m.profile_id JOIN trips t ON t.id = m.trip_id
     WHERE pm.phone_id = ?1 AND pm.signed_in = 1 AND t.deleted_at IS NULL AND m.trip_id <> ?2 GROUP BY p.id ORDER BY p.name`,
  )
    .bind(phone, trip.id)
    .all<JoinAs>();
  return results;
}

/** Joins with the profile this phone already has: into the place kept for it, a name nobody has taken, or a new name that waits for approval. */
export async function joinTrip(request: Request, env: Env, trip: Trip, { phone }: Visitor): Promise<string> {
  const body = await readJson<{ from: string; personId: string; name: string }>(request);
  const known = await env.DB.prepare(
    'SELECT m.profile_id AS id FROM phone_members pm JOIN members m ON m.id = pm.member_id JOIN trips t ON t.id = m.trip_id WHERE pm.phone_id = ? AND pm.signed_in = 1 AND m.id = ? AND m.profile_id IS NOT NULL AND t.deleted_at IS NULL',
  )
    .bind(phone ?? '', typeof body.from === 'string' ? body.from : '')
    .first<{ id: string }>();
  if (!known || !phone) throw new Problem(401, 'This phone is not signed in to that trip any more. Pick your name and use your PIN instead.');

  const nobodyYet = 'NOT EXISTS (SELECT 1 FROM members WHERE trip_id = ?2 AND profile_id = ?1)';
  const place = () => env.DB.prepare('SELECT id FROM members WHERE trip_id = ? AND profile_id = ?').bind(trip.id, known.id).first<{ id: string }>();
  let mine = await place();
  if (!mine && typeof body.personId === 'string') {
    await env.DB.prepare(`UPDATE members SET profile_id = ?1 WHERE trip_id = ?2 AND id = ?3 AND profile_id IS NULL AND reset_mac IS NULL AND ${nobodyYet}`).bind(known.id, trip.id, body.personId).run();
    mine = await place();
    if (!mine) throw new Problem(409, 'Someone has already taken that name. Go back and pick another.');
  } else if (!mine) {
    const name = readName(body.name);
    await env.DB.prepare(
      `INSERT OR IGNORE INTO members (id, trip_id, profile_id, name, position, approved)
       SELECT ?3, ?2, ?1, ?4, (SELECT COALESCE(MAX(position), 0) + 1 FROM members WHERE trip_id = ?2), 0
       WHERE ${nobodyYet} AND (SELECT COUNT(*) FROM members WHERE trip_id = ?2) < ?5 AND (SELECT COUNT(*) FROM members WHERE trip_id = ?2 AND approved = 0) < ?6`,
    )
      .bind(known.id, trip.id, crypto.randomUUID(), name, MAX_PEOPLE, MAX_WAITING)
      .run();
    mine = await place();
    if (!mine) {
      const taken = await env.DB.prepare('SELECT 1 FROM members WHERE trip_id = ? AND name = ?').bind(trip.id, name).first();
      if (taken) throw new Problem(409, `There's already a ${name} here. What should this trip call you?`, { name: 'Already on this trip.' });
      throw new Problem(409, 'No more names can be added right now. Ask an admin.');
    }
  }
  await env.DB.batch([
    env.DB.prepare('UPDATE phone_members SET signed_in = 0 WHERE phone_id = ? AND member_id IN (SELECT id FROM members WHERE trip_id = ?)').bind(phone, trip.id),
    env.DB.prepare('INSERT INTO phone_members (phone_id, member_id) VALUES (?, ?) ON CONFLICT DO UPDATE SET signed_in = 1').bind(phone, mine.id),
  ]);
  return mine.id;
}

/** Someone's own new PIN, for all their trips. Every other phone is signed out of those trips. */
export async function changeMyPin(request: Request, env: Env, trip: Trip, me: string, phone: string): Promise<{ ok: true }> {
  const pin = readPin((await readJson<{ pin: string }>(request)).pin);
  const mine = await env.DB.prepare('SELECT profile_id AS id FROM members WHERE id = ? AND trip_id = ?').bind(me, trip.id).first<{ id: string }>();
  if (!mine?.id) throw new Problem(401, 'Pick your name and enter your PIN first.');
  await env.DB.batch([
    env.DB.prepare('UPDATE profiles SET pin_mac = ?, pin_fails = 0 WHERE id = ?').bind(await pinMac(env, mine.id, pin), mine.id),
    env.DB.prepare('UPDATE members SET pin_fails = 0, locked_until = NULL, lock_level = 0 WHERE profile_id = ?').bind(mine.id),
    env.DB.prepare('DELETE FROM phone_members WHERE phone_id <> ? AND member_id IN (SELECT id FROM members WHERE profile_id = ?)').bind(phone, mine.id),
  ]);
  return { ok: true };
}

// ---------- New trips ----------

/**
 * Starts a trip with the caller as its admin. Friends from the open trip can be brought along: they keep their PIN and need no approval.
 * Nothing private is copied: no flights, nights, notes, tickets, votes, payments, prices or links.
 */
export async function newTrip(request: Request, env: Env, from: Trip, who: Member): Promise<{ code: string }> {
  const body = await readJson<{ plan: Partial<PlanInput>; bring: string[]; stays: boolean }>(request);
  const me = await env.DB.prepare('SELECT name, profile_id FROM members WHERE id = ? AND trip_id = ? AND approved = 1').bind(who.me, from.id).first<{ name: string; profile_id: string | null }>();
  if (!me?.profile_id) throw new Problem(403, 'You can start a trip once an admin has approved you.');
  const { plan, fields } = buildPlan(body.plan ?? null, null, newId);
  if (!plan) throw badForm(fields);

  const [id, now] = [crypto.randomUUID().replaceAll('-', ''), Date.now()];
  const [replyBy, bookBy] = firstDeadlines(plan, new Date(now).toISOString().slice(0, 10));
  const boss = crypto.randomUUID();
  const key = crypto.randomUUID();
  const bring = Array.isArray(body.bring) ? [...new Set(body.bring.filter((b) => typeof b === 'string' && b !== who.me))].slice(0, MAX_PEOPLE - 1) : [];
  // Which place each new one was copied from. An id that isn't on the open trip finds no stays there.
  const places = (body.stays === true && Array.isArray(body.plan?.places) ? body.plan.places : []).slice(0, plan.stops.length).map((p) => p?.city);
  const made = 'EXISTS (SELECT 1 FROM trips WHERE id = ?1)';
  const [added] = await env.DB.batch([
    env.DB.prepare(
      `INSERT INTO trips (id, plan, reply_by, book_by, created_at) SELECT ?, ?, ?, ?, ?
       WHERE (SELECT COUNT(*) FROM trips WHERE archived_at IS NULL AND deleted_at IS NULL) < ? AND (SELECT COUNT(*) FROM trips) < ?`,
    ).bind(id, JSON.stringify(plan), replyBy, bookBy, now, MAX_OPEN_TRIPS, MAX_TRIPS),
    ...plan.stops.map((s) => env.DB.prepare(`INSERT INTO stops (trip_id, city) SELECT ?1, ?2 WHERE ${made}`).bind(id, s.city)),
    env.DB.prepare(`INSERT INTO members (id, trip_id, profile_id, name, position, approved) SELECT ?2, ?1, ?3, ?4, 1, 1 WHERE ${made}`).bind(id, boss, me.profile_id, me.name),
    // One statement for everyone: a free account allows few queries in one request.
    env.DB.prepare(
      `INSERT OR IGNORE INTO members (id, trip_id, profile_id, name, position, approved)
       SELECT lower(hex(randomblob(16))), ?1, m.profile_id, m.name, 2 + b.key, 1 FROM json_each(?2) b JOIN members m ON m.id = b.value WHERE m.trip_id = ?3 AND m.approved = 1 AND ${made}`,
    ).bind(id, JSON.stringify(bring), from.id),
    ...places.map((city, i) =>
      env.DB.prepare(
        `INSERT INTO stays (id, trip_id, city, position, name, area, url, sleeps, double_beds, single_beds, bed_note, min_nights, checked_on, good_to_know, watch_out)
         SELECT lower(hex(randomblob(16))), ?1, ?2, position, name, area, url, sleeps, double_beds, single_beds, bed_note, min_nights, ?3, good_to_know, watch_out
         FROM stays WHERE trip_id = ?4 AND city = ?5 AND hidden = 0 AND ${made}`,
      ).bind(id, plan.stops[i]!.city, new Date(now).toISOString().slice(0, 10), from.id, typeof city === 'string' ? city : ''),
    ),
    env.DB.prepare(`INSERT INTO admins (member_id, key, added_at) SELECT ?2, ?3, ?4 WHERE ${made}`).bind(id, boss, key, now),
    env.DB.prepare(`INSERT INTO phone_members (phone_id, member_id, admin_key) SELECT ?2, ?3, ?4 WHERE ${made}`).bind(id, who.phone, boss, key),
    env.DB.prepare(`INSERT INTO activity (trip_id, at, who, what) SELECT ?1, ?2, ?3, 'started this trip' WHERE ${made}`).bind(id, now, me.name),
  ]);
  if (added!.meta.changes < 1) throw new Problem(409, `This site can hold ${MAX_OPEN_TRIPS} open trips and ${MAX_TRIPS} in all. Archive or delete an old one first.`);
  return { code: await linkOf(env, { id, link_version: 1, is_first: 0 }) };
}

// ---------- Looking after a trip ----------

/** Ends the old group link for newcomers. Phones that are signed in carry on. */
export async function changeLink(env: Env, trip: Trip, me: string): Promise<{ code: string }> {
  const row = await env.DB.prepare('UPDATE trips SET link_version = link_version + 1 WHERE id = ? RETURNING id, link_version, is_first').bind(trip.id).first<Pick<TripRow, 'id' | 'link_version' | 'is_first'>>();
  await log(env, trip, me, 'changed the group link');
  return { code: await linkOf(env, row!) };
}

export async function archiveTrip(request: Request, env: Env, trip: Trip, me: string): Promise<{ ok: true }> {
  const { archived } = await readJson<{ archived: boolean }>(request);
  if (typeof archived !== 'boolean') throw new Problem(400, 'That request did not make sense. Refresh the page and try again.');
  const done = await env.DB.prepare(
    `UPDATE trips SET archived_at = CASE WHEN ?1 THEN COALESCE(archived_at, ?2) END
     WHERE id = ?3 AND (?1 OR archived_at IS NULL OR (SELECT COUNT(*) FROM trips WHERE archived_at IS NULL AND deleted_at IS NULL) < ?4)`,
  )
    .bind(archived ? 1 : 0, Date.now(), trip.id, MAX_OPEN_TRIPS)
    .run();
  if (done.meta.changes < 1) throw new Problem(409, `This site already has ${MAX_OPEN_TRIPS} open trips. Archive another one first.`);
  await log(env, trip, me, archived ? 'archived the trip' : 'opened the trip again');
  return { ok: true };
}

const sameName = (a: string, b: string) => a.normalize('NFC').trim().toLowerCase() === b.normalize('NFC').trim().toLowerCase();

/** Closes the trip for everyone at once. For a week, an admin can undo it from the list of trips on their phone. */
export async function deleteTrip(request: Request, env: Env, trip: Trip, me: string): Promise<{ ok: true }> {
  const { name } = await readJson<{ name: string }>(request);
  if (typeof name !== 'string' || !sameName(name, trip.plan.name)) throw new Problem(400, "Type the trip's name exactly.", { name: "That isn't the trip's name." });
  await log(env, trip, me, 'deleted the trip');
  await env.DB.prepare('UPDATE trips SET deleted_at = ?, was_first = is_first, is_first = 0 WHERE id = ? AND deleted_at IS NULL').bind(Date.now(), trip.id).run();
  await eraseOldTrips(env);
  return { ok: true };
}

export async function undoDelete(env: Env, phone: string | null, tripId: string): Promise<{ ok: true }> {
  const done = await env.DB.prepare(
    `UPDATE trips SET deleted_at = NULL, is_first = (was_first = 1 AND NOT EXISTS (SELECT 1 FROM trips WHERE is_first = 1)), was_first = 0
     WHERE id = ?1 AND deleted_at > ?2
       AND EXISTS (SELECT 1 FROM phone_members pm JOIN members m ON m.id = pm.member_id JOIN admins a ON a.member_id = m.id AND a.key = pm.admin_key
                   JOIN phones p ON p.id = pm.phone_id WHERE pm.phone_id = ?3 AND pm.signed_in = 1 AND m.trip_id = ?1 AND p.expires > ?4)`,
  )
    .bind(tripId, Date.now() - KEPT_AFTER_DELETE, phone ?? '', Date.now())
    .run();
  if (done.meta.changes < 1) throw new Problem(404, 'That trip is not here any more.');
  return { ok: true };
}

/** The safety copy from before a site could hold several trips. Children first. */
const OLD_TABLES = ['activity', 'admin_invites', 'admins', 'tickets', 'votes', 'stops', 'stay_rates', 'stays', 'prefs', 'nights', 'flights', 'people'] as const;

/** Erases trips deleted more than a week ago, with their ticket files. A few at a time, to stay within a free account's limits. */
export async function eraseOldTrips(env: Env): Promise<void> {
  const { results } = await env.DB.prepare('SELECT id FROM trips WHERE deleted_at <= ? LIMIT 3').bind(Date.now() - KEPT_AFTER_DELETE).all<{ id: string }>();
  for (const { id } of results) {
    // Files first: once the rows are gone, nothing says which files were theirs.
    await removeTripTickets(env, id);
    await env.DB.batch([
      env.DB.prepare('DELETE FROM trips WHERE id = ?').bind(id),
      tidyProfiles(env),
      ...(id === 'first' ? OLD_TABLES.map((t) => env.DB.prepare(`DELETE FROM old_${t}`)) : []),
    ]);
  }
}
