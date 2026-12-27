/**
 * The API. Every call needs the group's code, except opening a ticket: that is a plain link, so it goes by the
 * sign-in cookie alone. Changes also need a signed-in person, or an admin.
 */
import { currentFlight, planFor } from '../shared/beds';
import { DEMO } from '../shared/demo';
import { nightsOf, nightsOfTrip, stopFor, type TripPlan } from '../shared/itinerary';
import { checkFlight, isDate, isTime, tidyFlightNo, tidyName } from '../shared/trip';
import { listOf } from '../shared/words';
import { MAX_NOTE, isWebLink, type ApiProblem, type Booking, type FlightBody, type NightsBody, type Prefs, type TripState } from '../shared/api';
import type { ArrivalChoice, CityId, Flight, Leg, Need, Traveller, VoteValue } from '../shared/types';
import { acceptInvite, becomeAdmin, inviteAdmin, isListed, log, nameOf, recentActivity, removeAdmin } from './admins';
import { clearPersonCookie, isAdmin, isOwner, isSetUp, newResetCode, ownerCookie, personCookie, pinMac, readPerson, resetMac, sameSecret } from './auth';
import { CSP } from './csp';
import { choiceToStore, loadTraveller, loadTrip } from './db';
import type { Env } from './env';
import { Problem, readJson } from './problem';
import { currentRate } from './rate';
import { addTicket, openTicket, removeAllTickets, removeTicket } from './tickets';

const MAX_PIN_TRIES = 5;
const MINUTE = 60 * 1000;
/** Each round of wrong PINs locks the name for longer. After the last, it stays at 24 hours. */
const LOCKS = [15 * MINUTE, 60 * MINUTE, 6 * 60 * MINUTE, 24 * 60 * MINUTE] as const;
const MAX_RESET_TRIES = 10;
const RESET_LASTS = 48 * 60 * MINUTE;
const MAX_PEOPLE = 20;
/** So made-up names can't fill the list. */
const MAX_WAITING = 5;

/** The only trip for now. It will come from the database. */
const PLAN: TripPlan = DEMO;
const CITIES: readonly CityId[] = PLAN.stops.map((s) => s.city);
const NEEDS: readonly Need[] = ['in', 'maybe', 'out'];
const CHOICES: readonly ArrivalChoice[] = ['straight', 'rest', 'near', 'late-ride'];
const VOTES: readonly VoteValue[] = ['love', 'happy', 'no'];
const SHARING: readonly Prefs['sharing'][] = ['double', 'own-bed', 'own-room'];

const oneOf = <T extends string>(options: readonly T[], value: unknown): value is T => options.includes(value as T);
const refuse = (): never => {
  throw new Problem(400, 'That request did not make sense. Refresh the page and try again.');
};

function json(data: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return Response.json(data, { status, headers: { 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex', ...headers } });
}

// ---------- Signing in ----------

async function claim(request: Request, env: Env, owner: boolean): Promise<Response> {
  const body = await readJson<{ personId: string; name: string; pin: string; code: string; replacePin: boolean }>(request);
  const pin = body.pin;
  if (typeof pin !== 'string' || !/^\d{4}$/.test(pin)) throw new Problem(400, 'Choose a 4-digit PIN.', { pin: 'Use 4 digits.' });

  if (typeof body.name === 'string') {
    const name = tidyName(body.name);
    if (!name) throw new Problem(400, 'Use letters, up to 24 characters.', { name: 'Use letters, up to 24 characters.' });
    const id = crypto.randomUUID().slice(0, 8);
    const added = await env.DB.prepare(
      `INSERT OR IGNORE INTO people (id, name, position, pin_mac, approved)
       SELECT ?1, ?2, (SELECT COALESCE(MAX(position), 0) + 1 FROM people), ?3, 0
       WHERE (SELECT COUNT(*) FROM people) < ?4 AND (SELECT COUNT(*) FROM people WHERE approved = 0) < ?5`,
    )
      .bind(id, name, await pinMac(env, id, pin), MAX_PEOPLE, owner ? MAX_PEOPLE : MAX_WAITING)
      .run();
    if (added.meta.changes !== 1) {
      const taken = await env.DB.prepare('SELECT name FROM people WHERE name = ?').bind(name).first<{ name: string }>();
      if (taken) throw new Problem(409, `${taken.name} is already on the list. Pick that name instead.`);
      throw new Problem(409, 'No more names can be added right now. Ask an admin.');
    }
    return json({ me: id }, 200, { 'Set-Cookie': await personCookie(request, env, id, 1) });
  }

  const id = typeof body.personId === 'string' ? body.personId : refuse();
  const mac = await pinMac(env, id, pin);
  if (body.replacePin === true) {
    // The way back in when the only admin forgets their PIN. The owner could reset any PIN as an admin anyway.
    if (!owner) throw new Problem(403, "Open the owner's link again, then choose a new PIN.");
    const replaced = await env.DB.prepare(
      `UPDATE people SET pin_mac = ?, reset_mac = NULL, reset_expires = NULL, reset_fails = 0, pin_fails = 0, locked_until = NULL, lock_level = 0, session_version = session_version + 1
       WHERE id = ? RETURNING session_version`,
    )
      .bind(mac, id)
      .first<{ session_version: number }>();
    if (!replaced) throw new Problem(404, 'That name is not on the list any more. Refresh the page.');
    await log(env, id, "chose a new PIN with the owner's link");
    return json({ me: id }, 200, { 'Set-Cookie': await personCookie(request, env, id, replaced.session_version) });
  }
  const first = await env.DB.prepare('UPDATE people SET pin_mac = ? WHERE id = ? AND pin_mac IS NULL AND reset_mac IS NULL RETURNING session_version')
    .bind(mac, id)
    .first<{ session_version: number }>();
  if (first) return json({ me: id }, 200, { 'Set-Cookie': await personCookie(request, env, id, first.session_version) });

  const row = await env.DB.prepare('SELECT reset_mac FROM people WHERE id = ?').bind(id).first<{ reset_mac: string | null }>();
  if (!row) throw new Problem(404, 'That name is not on the list any more. Refresh the page.');
  if (row.reset_mac !== null) {
    const version = await redeemReset(env, id, typeof body.code === 'string' ? body.code.slice(0, 40) : '', mac);
    return json({ me: id }, 200, { 'Set-Cookie': await personCookie(request, env, id, version) });
  }

  // Each guess uses up a try before it is checked, so many guesses at once don't help.
  const now = Date.now();
  const attempt = await env.DB.prepare(
    `UPDATE people SET pin_fails = pin_fails + 1
     WHERE id = ?1 AND pin_mac IS NOT NULL AND pin_fails < ?2 AND (locked_until IS NULL OR locked_until <= ?3)
     RETURNING pin_mac, pin_fails, session_version, lock_level`,
  )
    .bind(id, MAX_PIN_TRIES, now)
    .first<{ pin_mac: string; pin_fails: number; session_version: number; lock_level: number }>();
  if (!attempt) {
    const locked = await env.DB.prepare('SELECT locked_until FROM people WHERE id = ?').bind(id).first<{ locked_until: number | null }>();
    throw lockedOut((locked?.locked_until ?? now + LOCKS[0]) - now);
  }
  if (await sameSecret(attempt.pin_mac, mac)) {
    await env.DB.prepare('UPDATE people SET pin_fails = 0, locked_until = NULL, lock_level = 0 WHERE id = ?').bind(id).run();
    return json({ me: id }, 200, { 'Set-Cookie': await personCookie(request, env, id, attempt.session_version) });
  }
  const left = MAX_PIN_TRIES - attempt.pin_fails;
  if (left <= 0) {
    const wait = LOCKS[Math.min(attempt.lock_level, LOCKS.length - 1)]!;
    await env.DB.prepare('UPDATE people SET pin_fails = 0, locked_until = ?, lock_level = lock_level + 1 WHERE id = ?').bind(now + wait, id).run();
    throw lockedOut(wait);
  }
  throw new Problem(403, `That PIN is not right. ${left} ${left === 1 ? 'try' : 'tries'} left.`, { pin: 'Wrong PIN.' });
}

function lockedOut(wait: number): Problem {
  const minutes = Math.max(1, Math.ceil(wait / MINUTE));
  const [n, unit] = minutes < 60 ? [minutes, 'minute'] : [Math.ceil(minutes / 60), 'hour'];
  return new Problem(423, `Too many wrong PINs. Try again in ${n} ${n === 1 ? unit : `${unit}s`}, or ask an admin to reset it.`);
}

/** Swaps a one-time code for a new PIN. It ignores PIN lockouts, so nobody can keep the owner out by guessing. */
async function redeemReset(env: Env, id: string, code: string, newPin: string): Promise<number> {
  if (code.trim() === '') throw new Problem(403, 'This PIN was reset. Refresh the page and enter the code an admin gave you.', { code: 'Enter the code.' });
  const attempt = await env.DB.prepare(
    `UPDATE people SET reset_fails = reset_fails + 1
     WHERE id = ?1 AND reset_mac IS NOT NULL AND reset_expires > ?2 AND reset_fails < ?3
     RETURNING reset_mac`,
  )
    .bind(id, Date.now(), MAX_RESET_TRIES)
    .first<{ reset_mac: string }>();
  if (!attempt) throw new Problem(403, 'That code no longer works. Ask an admin for a new one.', { code: 'No longer works.' });
  if (!(await sameSecret(attempt.reset_mac, await resetMac(env, id, code)))) throw new Problem(403, 'That code is not right. Check it and try again.', { code: 'Wrong code.' });
  // Only one of two people using the same code at once gets through.
  const done = await env.DB.prepare(
    `UPDATE people SET pin_mac = ?, reset_mac = NULL, reset_expires = NULL, reset_fails = 0, pin_fails = 0, locked_until = NULL, lock_level = 0
     WHERE id = ? AND reset_mac = ? RETURNING session_version`,
  )
    .bind(newPin, id, attempt.reset_mac)
    .first<{ session_version: number }>();
  if (!done) throw new Problem(403, 'That code no longer works. Ask an admin for a new one.', { code: 'No longer works.' });
  return done.session_version;
}

// ---------- A person's own answers ----------

function readFlight(body: unknown): FlightBody {
  const f = (body ?? {}) as Partial<FlightBody>;
  const text = (v: unknown) => (typeof v === 'string' && v.trim() !== '' ? v.trim() : null);
  if (f.source !== 'typed' && f.source !== 'ticket') refuse();
  return { date: text(f.date) ?? '', time: text(f.time), flightNo: tidyFlightNo(text(f.flightNo)), airport: text(f.airport), source: f.source! };
}

/** The nights worked out from flights alone, to spot when new flights change them. */
const worked = (person: Traveller) => JSON.stringify(planFor(PLAN, person).nights.map((n) => [n.city, n.need]));

async function saveFlights(request: Request, env: Env, me: string): Promise<Response> {
  const body = await readJson<Record<Leg, unknown>>(request);
  const legs = (['in', 'out'] as const).filter((leg) => body[leg] !== undefined);
  if (legs.length === 0) refuse();
  const before = (await loadTraveller(env.DB, PLAN, me))!;
  const given: Partial<Record<Leg, FlightBody>> = Object.fromEntries(legs.map((leg) => [leg, readFlight(body[leg])]));

  // Each flight on its own first. Then whether they are in order, which only makes sense once both are valid.
  const fields: Record<string, string> = {};
  const check = (leg: Leg, other: Flight | FlightBody | null) => {
    for (const [field, message] of Object.entries(checkFlight(PLAN, leg, given[leg]!, other))) fields[`${leg}.${field}`] = message;
  };
  for (const leg of legs) check(leg, null);
  if (Object.keys(fields).length === 0) {
    if (given.out) check('out', given.in ?? currentFlight(before, 'in'));
    else check('in', currentFlight(before, 'out'));
  }
  if (Object.keys(fields).length > 0) throw new Problem(400, 'Check the highlighted details.', fields);

  const saved: Record<Leg, Flight | null> = { ...before.confirmed };
  for (const leg of legs) saved[leg] = given[leg]!;
  const known = currentFlight(before, 'in');
  const landingMoved = given.in !== undefined && (known?.date !== given.in.date || known.time !== given.in.time || known.airport !== given.in.airport);
  const arrivalChoice = landingMoved ? null : before.arrivalChoice;
  const stillRight = worked(before) === worked({ ...before, confirmed: saved, arrivalChoice });

  await env.DB.batch([
    ...legs.map((leg) => {
      const f = given[leg]!;
      return env.DB.prepare(
        'INSERT OR REPLACE INTO flights (person_id, leg, date, time, flight_no, airport, source) VALUES (?, ?, ?, ?, ?, ?, ?)',
      ).bind(me, leg, f.date, f.time, f.flightNo, f.airport, f.source);
    }),
    // New flights can change which nights they need, so ask them to look again.
    env.DB.prepare('UPDATE people SET arrival_choice = ?, nights_confirmed = CASE WHEN ? THEN nights_confirmed ELSE 0 END WHERE id = ?').bind(
      choiceToStore(arrivalChoice),
      stillRight ? 1 : 0,
      me,
    ),
  ]);
  return json({ ok: true });
}

async function saveNights(request: Request, env: Env, me: string): Promise<Response> {
  const body = await readJson<NightsBody>(request);
  const given = Object.entries(body.answers ?? {});
  const choice = body.arrivalChoice ?? null;
  if (given.some(([night, need]) => !nightsOfTrip(PLAN).includes(night) || !oneOf(NEEDS, need))) refuse();
  if (choice !== null && !oneOf(CHOICES, choice)) refuse();

  const before = (await loadTraveller(env.DB, PLAN, me))!;
  if (!currentFlight(before, 'in') || !currentFlight(before, 'out')) throw new Problem(400, 'Add your flights first.');
  const after: Traveller = {
    ...before,
    arrivalChoice: choice,
    nightsConfirmed: true,
    answers: [
      ...before.answers.filter((a) => a.by === 'organiser' && !(a.night in (body.answers ?? {}))),
      ...given.map(([night, answer]) => ({ night, answer, by: 'self' as const })),
    ],
  };
  const open = planFor(PLAN, after).questions.map((q) => q.kind);
  if (open.includes('late-arrival')) throw new Problem(400, 'Choose a bed near where you land, or a late ride, for your first night.');
  if (open.includes('last-bed')) throw new Problem(400, 'Say whether you still want a bed the evening before your early flight.');

  await env.DB.batch([
    env.DB.prepare("DELETE FROM nights WHERE person_id = ? AND set_by = 'self'").bind(me),
    ...given.map(([night, answer]) =>
      env.DB.prepare("INSERT OR REPLACE INTO nights (person_id, night, answer, set_by) VALUES (?, ?, ?, 'self')").bind(me, night, answer),
    ),
    env.DB.prepare('UPDATE people SET arrival_choice = ?, nights_confirmed = 1 WHERE id = ?').bind(choiceToStore(choice), me),
  ]);
  return json({ ok: true });
}

async function savePrefs(request: Request, env: Env, me: string): Promise<Response> {
  const body = await readJson<Prefs>(request);
  if (!oneOf(SHARING, body.sharing)) throw new Problem(400, 'Choose how you want to share.', { sharing: 'Choose one.' });
  const note = typeof body.note === 'string' ? body.note.normalize('NFC').trim() : '';
  if (note.length > MAX_NOTE) throw new Problem(400, `Keep the note under ${MAX_NOTE} characters.`, { note: 'Too long.' });
  await env.DB.prepare('INSERT OR REPLACE INTO prefs (person_id, sharing, note, passport, visa, phuket_flight, arrival_card) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .bind(me, body.sharing!, note, ...[body.passport, body.visa, body.phuketFlight, body.arrivalCard].map((ticked) => (ticked === true ? 1 : 0)))
    .run();
  return json({ ok: true });
}

async function saveVote(request: Request, env: Env, me: string): Promise<Response> {
  const body = await readJson<{ stayId: string; value: VoteValue | null }>(request);
  const value = body.value ?? null;
  if (typeof body.stayId !== 'string' || (value !== null && !oneOf(VOTES, value))) refuse();
  const stay = await env.DB.prepare('SELECT city FROM stays WHERE id = ?').bind(body.stayId!).first<{ city: CityId }>();
  if (!stay) throw new Problem(404, 'That stay is not on the list any more. Refresh the page.');
  const stop = await env.DB.prepare('SELECT booked_count FROM stops WHERE city = ?').bind(stay.city).first<{ booked_count: number | null }>();
  if (stop?.booked_count != null) throw new Problem(409, `${stopFor(PLAN, stay.city).name} is booked, so voting has closed.`);
  if (value === null) {
    await env.DB.prepare('DELETE FROM votes WHERE person_id = ? AND stay_id = ?').bind(me, body.stayId!).run();
    return json({ ok: true });
  }
  const nights = nightsOf(stopFor(PLAN, stay.city));
  const person = (await loadTraveller(env.DB, PLAN, me))!;
  if (!person.approved) throw new Problem(403, 'You can vote once an admin has approved you.');
  if (!planFor(PLAN, person).nights.some((n) => n.need !== 'out' && nights.includes(n.night))) {
    throw new Problem(403, `You're not staying in ${stopFor(PLAN, stay.city).name}, so this one is up to the others.`);
  }
  await env.DB.prepare('INSERT OR REPLACE INTO votes (person_id, stay_id, value) VALUES (?, ?, ?)').bind(me, body.stayId!, value).run();
  return json({ ok: true });
}

// ---------- Admins ----------

async function saveStop(request: Request, env: Env, me: string, city: string): Promise<Response> {
  if (!oneOf(CITIES, city)) refuse();
  const body = await readJson<{ startCount: number; bookedBy: string | null; chosenStayId: string | null; bookedCount: number | null }>(request);
  const count = (v: unknown) => Number.isInteger(v) && (v as number) >= 0 && (v as number) <= MAX_PEOPLE;
  const changes: D1PreparedStatement[] = [];
  const done: string[] = [];
  const place = stopFor(PLAN, city as CityId).name;
  const set = (column: 'start_count' | 'booked_by' | 'chosen_stay_id' | 'booked_count', value: string | number | null) =>
    changes.push(env.DB.prepare(`UPDATE stops SET ${column} = ? WHERE city = ?`).bind(value, city));

  if (body.startCount !== undefined) {
    set('start_count', count(body.startCount) ? body.startCount : refuse());
    done.push(`planned for ${body.startCount} in ${place}`);
  }
  if (body.bookedCount !== undefined) {
    set('booked_count', body.bookedCount === null || count(body.bookedCount) ? body.bookedCount : refuse());
    // Choosing another stay clears the count too, and needs no line of its own.
    if (body.bookedCount !== null) done.push(`marked ${place} as booked for ${body.bookedCount}`);
    else if (body.chosenStayId === undefined) done.push(`marked ${place} as not booked`);
  }
  if (body.bookedBy !== undefined) {
    const known = body.bookedBy === null ? { name: 'nobody' } : await env.DB.prepare('SELECT name FROM people WHERE id = ? AND approved = 1').bind(body.bookedBy).first<{ name: string }>();
    set('booked_by', known ? body.bookedBy : refuse());
    done.push(`chose ${known!.name} to book ${place}`);
  }
  if (body.chosenStayId !== undefined) {
    const known = body.chosenStayId === null ? { name: 'no stay' } : await env.DB.prepare('SELECT name FROM stays WHERE id = ? AND city = ?').bind(body.chosenStayId, city).first<{ name: string }>();
    set('chosen_stay_id', known ? body.chosenStayId : refuse());
    done.push(`chose ${known!.name} for ${place}`);
  }
  if (changes.length === 0) refuse();
  await env.DB.batch(changes);
  await log(env, me, listOf(done));
  return json({ ok: true });
}

/** The details people need once a stay is booked. */
async function saveBooking(request: Request, env: Env, me: string, city: string): Promise<Response> {
  if (!oneOf(CITIES, city)) refuse();
  const body = await readJson<Booking>(request);
  const text = (value: unknown, longest: number) => (typeof value === 'string' && value.trim() !== '' ? value.normalize('NFC').trim().slice(0, longest) : null);
  const booking: Booking = {
    paidPaise: body.paidPaise ?? null,
    joinUrl: text(body.joinUrl, 600),
    address: text(body.address, 600),
    checkIn: text(body.checkIn, 5),
    checkOut: text(body.checkOut, 5),
    note: text(body.note, 600),
  };
  const fields: Record<string, string> = {};
  if (booking.paidPaise !== null && !(Number.isSafeInteger(booking.paidPaise) && booking.paidPaise > 0 && booking.paidPaise <= 1_000_000_000)) fields.paidPaise = 'Type the total you paid in rupees.';
  if (booking.joinUrl !== null && !isWebLink(booking.joinUrl)) fields.joinUrl = 'Paste a link that starts with https://';
  // An address is plain text, but if it looks like a link it has to be a safe one.
  if (booking.address !== null && /^[a-z][a-z0-9+.-]*:/i.test(booking.address) && !isWebLink(booking.address)) fields.address = 'Paste an address, or a link that starts with https://';
  if (booking.checkIn !== null && !isTime(booking.checkIn)) fields.checkIn = 'Use a time such as 15:00.';
  if (booking.checkOut !== null && !isTime(booking.checkOut)) fields.checkOut = 'Use a time such as 11:00.';
  if (Object.keys(fields).length > 0) throw new Problem(400, 'Check the highlighted details.', fields);
  await env.DB.prepare('UPDATE stops SET paid_paise = ?, join_url = ?, address = ?, check_in = ?, check_out = ?, house_note = ? WHERE city = ?')
    .bind(booking.paidPaise, booking.joinUrl, booking.address, booking.checkIn, booking.checkOut, booking.note, city)
    .run();
  await log(env, me, `changed the booking details for ${stopFor(PLAN, city as CityId).name}`);
  return json({ ok: true });
}

/** Takes someone off a city, or puts them back. */
async function saveGoing(request: Request, env: Env, me: string): Promise<Response> {
  const body = await readJson<{ personId: string; city: CityId; going: boolean }>(request);
  if (typeof body.personId !== 'string' || !oneOf(CITIES, body.city) || typeof body.going !== 'boolean') refuse();
  const person = await loadTraveller(env.DB, PLAN, body.personId!);
  if (!person) throw new Problem(404, 'That person is not on the list any more.');
  const nights = nightsOf(stopFor(PLAN, body.city!));
  const put = (night: string, answer: Need) =>
    env.DB.prepare("INSERT OR REPLACE INTO nights (person_id, night, answer, set_by) VALUES (?, ?, ?, 'organiser')").bind(person.id, night, answer);

  if (!body.going) {
    // Only the nights they would have been there: nights before landing or after leaving stay as they are.
    const there = planFor(PLAN, person).nights.filter((n) => nights.includes(n.night) && n.need !== 'out');
    if (there.length > 0) await env.DB.batch(there.map((n) => put(n.night, 'out')));
  } else {
    const without: Traveller = { ...person, answers: person.answers.filter((a) => !(a.by === 'organiser' && nights.includes(a.night))) };
    const plan = planFor(PLAN, without).nights.filter((n) => nights.includes(n.night));
    await env.DB.batch([
      env.DB.prepare(`DELETE FROM nights WHERE person_id = ? AND set_by = 'organiser' AND night IN (${nights.map(() => '?').join(', ')})`).bind(person.id, ...nights),
      // If they had said "out" themselves, the admin is overruling that.
      ...plan.filter((n) => n.need === 'out' && n.why === 'answer').map((n) => put(n.night, 'in')),
    ]);
  }
  await log(env, me, `marked ${person.name} as ${body.going ? 'coming' : 'not coming'} to ${stopFor(PLAN, body.city!).name}`);
  return json({ ok: true });
}

/** Clears a PIN and makes the one-time code for choosing the next. The code is only ever shown here. */
async function resetPin(request: Request, env: Env, me: string): Promise<Response> {
  const { personId } = await readJson<{ personId: string }>(request);
  const id = typeof personId === 'string' ? personId : refuse();
  const code = newResetCode();
  const done = await env.DB.prepare(
    `UPDATE people SET pin_mac = NULL, reset_mac = ?, reset_expires = ?, reset_fails = 0, session_version = session_version + 1
     WHERE id = ? AND (pin_mac IS NOT NULL OR reset_mac IS NOT NULL)`,
  )
    .bind(await resetMac(env, id, code), Date.now() + RESET_LASTS, id)
    .run();
  if (done.meta.changes !== 1) throw new Problem(404, 'That person has no PIN to reset. Refresh the page.');
  await log(env, me, `reset ${await nameOf(env, id)}'s PIN`);
  return json({ code });
}

async function approve(request: Request, env: Env, me: string): Promise<Response> {
  const { personId } = await readJson<{ personId: string }>(request);
  const done = await env.DB.prepare('UPDATE people SET approved = 1 WHERE id = ? RETURNING name').bind(typeof personId === 'string' ? personId : refuse()).first<{ name: string }>();
  if (!done) throw new Problem(404, 'That person is not on the list any more.');
  await log(env, me, `approved ${done.name}`);
  return json({ ok: true });
}

async function removePerson(env: Env, me: string, id: string): Promise<Response> {
  const row = await env.DB.prepare('SELECT name, sheet_land_date FROM people WHERE id = ?').bind(id).first<{ name: string; sheet_land_date: string | null }>();
  if (!row) throw new Problem(404, 'That person is not on the list any more.');
  if (row.sheet_land_date) throw new Problem(409, 'They are on the original sheet. Take them off each city instead.');
  // Otherwise removing a person could leave the trip with no admin.
  const isAdminToo = new Problem(409, `${row.name} is an admin. Remove them as an admin first.`);
  if (await isListed(env, id)) throw isAdminToo;
  await removeAllTickets(env, id);
  const gone = await env.DB.prepare('DELETE FROM people WHERE id = ?1 AND NOT EXISTS (SELECT 1 FROM admins WHERE person_id = ?1)').bind(id).run();
  if (gone.meta.changes < 1) throw isAdminToo;
  await log(env, me, `removed ${row.name} from the trip`);
  return json({ ok: true });
}

async function saveQuote(request: Request, env: Env, me: string, stayId: string): Promise<Response> {
  const { quote } = await readJson<{ quote: number | null }>(request);
  if (quote !== null && !(Number.isSafeInteger(quote) && quote! > 0 && quote! <= 100_000_000)) {
    throw new Problem(400, 'Type the total price in baht, such as 27,315.', { quote: 'Type an amount in baht.' });
  }
  const done = await env.DB.prepare('UPDATE stays SET quote_satang = ? WHERE id = ? RETURNING name').bind(quote, stayId).first<{ name: string }>();
  if (!done) throw new Problem(404, 'That stay is not on the list any more.');
  await log(env, me, `${quote === null ? 'cleared' : 'typed in'} the quote for ${done.name}`);
  return json({ ok: true });
}

async function saveDates(request: Request, env: Env, me: string): Promise<Response> {
  const { replyBy, bookBy } = await readJson<{ replyBy: string; bookBy: string }>(request);
  if (!isDate(replyBy ?? '') || !isDate(bookBy ?? '')) throw new Problem(400, 'Pick both dates.');
  if (bookBy! < replyBy!) throw new Problem(400, 'The booking date should be after the reply date.', { bookBy: 'Pick a later date.' });
  const put = (key: string, value: string) => env.DB.prepare('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)').bind(key, value);
  await env.DB.batch([put('reply_by', replyBy!), put('book_by', bookBy!)]);
  await log(env, me, 'changed the deadlines');
  return json({ ok: true });
}

// ---------- Routing ----------

async function readTrip(env: Env, ctx: ExecutionContext, me: string | null, admin: boolean, owner: boolean): Promise<Response> {
  const { settings, ...trip } = await loadTrip(env.DB, PLAN, me, admin);
  const [replyBy, bookBy] = [settings.get('reply_by'), settings.get('book_by')];
  // A new live database starts empty, so nobody's real site opens with the made-up demo.
  if (!replyBy || !bookBy) throw new Problem(503, 'This site is running, but it has no trip in it yet. The setup guide says how to add one.');
  const state: TripState = {
    ...trip,
    plan: PLAN,
    replyBy,
    bookBy,
    rate: currentRate(env, ctx, settings),
    me,
    admin,
    owner,
  };
  return json(state);
}

async function api(request: Request, env: Env, ctx: ExecutionContext, path: string[]): Promise<Response> {
  // A header, not a cookie, so another website can never make these calls for someone.
  const code = request.headers.get('X-Trip-Code') ?? '';
  const [route, id, extra] = path;
  const method = request.method;

  // Tickets open in a new tab, which cannot send the header. They check who is asking instead.
  if (route === 'tickets' && method === 'GET' && id) {
    const asker = await readPerson(request, env);
    return openTicket(env, id, asker, await isAdmin(request, env, asker));
  }
  if (!(await sameSecret(code, env.GROUP_CODE))) throw new Problem(401, 'This page needs the group link. Ask whoever sent it to you.');

  const me = await readPerson(request, env);
  const [admin, owner] = await Promise.all([isAdmin(request, env, me), isOwner(request, env)]);
  if (route === 'trip' && method === 'GET') return readTrip(env, ctx, me, admin, owner);
  if (route === 'claim' && method === 'POST') return claim(request, env, owner);
  if (route === 'leave' && method === 'POST') return json({ ok: true }, 200, { 'Set-Cookie': clearPersonCookie(request) });

  if (route === 'become-admin' && method === 'POST') {
    if (!me) throw new Problem(401, 'Pick your name and enter your PIN first.');
    if (!id) {
      if (!owner) throw new Problem(403, "Open the owner's link again. It works for an hour at a time.");
      return becomeAdmin(request, env, me);
    }
    if (id === 'accept') return acceptInvite(request, env, me);
  }

  if (route === 'organise') {
    if (!admin || !me) throw new Problem(403, 'Only an admin can do that.');
    if (id === 'stops' && extra && method === 'PUT') return saveStop(request, env, me, extra);
    if (id === 'booking' && extra && method === 'PUT') return saveBooking(request, env, me, extra);
    if (id === 'going' && method === 'PUT') return saveGoing(request, env, me);
    if (id === 'pin-reset' && method === 'POST') return resetPin(request, env, me);
    if (id === 'approve' && method === 'POST') return approve(request, env, me);
    if (id === 'people' && extra && method === 'DELETE') return removePerson(env, me, extra);
    if (id === 'quote' && extra && method === 'PUT') return saveQuote(request, env, me, extra);
    if (id === 'dates' && method === 'PUT') return saveDates(request, env, me);
    if (id === 'activity' && method === 'GET') return json(await recentActivity(env));
    if (id === 'admins' && method === 'POST' && !extra) return json(await inviteAdmin(request, env, me));
    if (id === 'admins' && method === 'DELETE' && extra) {
      await removeAdmin(env, me, extra);
      return json({ ok: true });
    }
  }

  if (route === 'me' || route === 'tickets') {
    if (!me) throw new Problem(401, 'Pick your name and enter your PIN first.');
    if (route === 'me' && method === 'PUT') {
      if (id === 'flights') return saveFlights(request, env, me);
      if (id === 'nights') return saveNights(request, env, me);
      if (id === 'prefs') return savePrefs(request, env, me);
      if (id === 'vote') return saveVote(request, env, me);
    }
    if (route === 'tickets' && method === 'POST' && !id) return json(await addTicket(request, env, PLAN, me), 201);
    if (route === 'tickets' && method === 'DELETE' && id) {
      await removeTicket(env, id, me);
      return json({ ok: true });
    }
  }
  throw new Problem(404, 'Nothing here.');
}

/** The page itself. WhatsApp needs the preview picture's full address, which only the live site knows. */
async function page(env: Env, url: URL): Promise<Response> {
  const html = await env.ASSETS.fetch(new URL('/', url.origin));
  const out = new HTMLRewriter()
    .on('meta[property="og:image"]', { element: (el) => void el.setAttribute('content', `${url.origin}/preview.jpg`) })
    .transform(new Response(html.body, html));
  out.headers.set('Cache-Control', 'no-store');
  out.headers.set('X-Robots-Tag', 'noindex, nofollow');
  out.headers.set('Referrer-Policy', 'no-referrer'); // the address holds the group's code
  out.headers.set('X-Content-Type-Options', 'nosniff');
  out.headers.set('Content-Security-Policy', CSP);
  return out;
}

export default {
  async fetch(request, env, ctx): Promise<Response> {
    const url = new URL(request.url);
    const [area, ...path] = url.pathname.split('/').filter(Boolean);
    try {
      // Without proper codes the site must open for nobody. A missing code must never match an empty one.
      if (!isSetUp(env)) throw new Problem(503, 'This site is not set up yet.');
      if (area === 'api') return await api(request, env, ctx, path);
      if (env.MOVED_TO) {
        return new Response(null, { status: 302, headers: { Location: `${env.MOVED_TO}${url.pathname}${url.search}`, 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' } });
      }
      if (area === 'o') {
        const known = await sameSecret(path[0] ?? '', env.ORGANISER_CODE);
        const headers = new Headers({ 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer', Location: known ? `/t/${env.GROUP_CODE}#organise` : '/' });
        if (known) headers.set('Set-Cookie', await ownerCookie(request, env));
        return new Response(null, { status: 302, headers });
      }
      return await page(env, url);
    } catch (error) {
      if (error instanceof Problem) {
        const body: ApiProblem = { error: error.message, ...(error.fields ? { fields: error.fields } : {}) };
        return json(body, error.status);
      }
      console.error('Unexpected problem', error instanceof Error ? error.stack : error);
      return json({ error: 'Something went wrong on our side. Try again in a moment.' } satisfies ApiProblem, 500);
    }
  },
} satisfies ExportedHandler<Env>;
