/**
 * The API. Every call needs the group's code, except opening a ticket: that is a plain link, so it goes by the
 * sign-in cookie alone. Changes also need a signed-in person, or an admin.
 */
import { currentFlight, planFor } from '../shared/beds';
import { nightsOf, nightsOfTrip, stopFor, type TripPlan } from '../shared/itinerary';
import type { PlanInput } from '../shared/plan';
import { checkFlight, isDate, isTime, tidyFlightNo } from '../shared/trip';
import { MOST_MONEY } from '../shared/money';
import { listOf } from '../shared/words';
import { MAX_NOTE, isWebLink, type ApiProblem, type Booking, type FlightBody, type NightsBody, type Prefs, type TripState } from '../shared/api';
import type { ArrivalChoice, CityId, Flight, Leg, Need, Traveller, VoteValue } from '../shared/types';
import { acceptInvite, becomeAdmin, inviteAdmin, isListed, log, nameOf, recentActivity, removeAdmin, type Member } from './admins';
import { isOwner, missingCodes, newResetCode, ownerCookie, pinMac, resetMac, sameSecret, withCodes } from './auth';
import { CSP } from './csp';
import { loadTraveller, loadTrip } from './db';
import type { Env } from './env';
import { MAX_PEOPLE, MAX_WAITING, addMember, newProfile, readName, readPin, tidyProfiles } from './people';
import { signIn, signOut, whoIsThis, type Visitor } from './phones';
import { Problem, readJson } from './problem';
import { currentRate } from './rate';
import { enterPassword, makeBackup, restoreBackup, siteState } from './site';
import { COUNTS_IN_MONEY, addExpense, addPayment, cancelExpense, cancelPayment, changeExpense, confirmPayment, forgetCancelled, loadMoney } from './money';
import { NO_TALK, addComment, loadComments, loadTalk, markAnswered, markSeen, postUpdate, removeComment, removeUpdate, saveChat } from './talk';
import { addStay, changeStay, hideStay, removeStay } from './stays';
import { addTicket, openTicket, removeAllTickets, removeTicket, tripOfTicket } from './tickets';
import { changePlan, makeFirstTrip, openTrip, type Trip } from './trips';
import { archiveTrip, changeLink, changeMyPin, deleteTrip, eraseOldTrips, joinTrip, newTrip, tripsOnPhone, undoDelete, whoCanJoin } from './several';

const MAX_PIN_TRIES = 5;
const MINUTE = 60 * 1000;
/** Each round of wrong PINs locks the name for longer. After the last, it stays at 24 hours. */
const LOCKS = [15 * MINUTE, 60 * MINUTE, 6 * 60 * MINUTE, 24 * 60 * MINUTE] as const;
/** After this many locks in a row, or wrong PINs on all their trips together, only a reset opens the name on a new phone. */
const MOST_LOCKS = 6;
const MOST_WRONG_PINS = 40;
const MAX_RESET_TRIES = 10;
const RESET_LASTS = 48 * 60 * MINUTE;
const isPlace = (plan: TripPlan, city: unknown): city is CityId => plan.stops.some((s) => s.city === city);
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

const isArchived = () => new Problem(409, 'This trip is archived, so it can only be read. An admin can open it again.');

const refusal = ({ message, status, fields }: Problem): Response => json({ error: message, ...(fields ? { fields } : {}) } satisfies ApiProblem, status);

// ---------- Signing in ----------

async function enterTrip(request: Request, env: Env, trip: Trip, visitor: Visitor, me: string): Promise<Member> {
  const { phone, cookies } = await signIn(request, env, trip.id, visitor.phone, me);
  visitor.cookies.push(...cookies);
  return { ...visitor, me, phone };
}

/** The owner's first visit to an empty site: makes the trip, their place on it, and them its admin. */
async function setUp(request: Request, env: Env): Promise<Response> {
  const body = await readJson<{ plan: Partial<PlanInput>; name: string; pin: string }>(request);
  const [name, pin] = [readName(body.name), readPin(body.pin)];
  const trip = await makeFirstTrip(env, body.plan ?? null);
  const visitor = await whoIsThis(request, env, trip.id);
  const who = await enterTrip(request, env, trip, visitor, await addMember(env, trip, name, pin, true, MAX_PEOPLE));
  const reply = await becomeAdmin(request, env, trip, who);
  for (const line of visitor.cookies) reply.headers.append('Set-Cookie', line);
  return reply;
}

async function claim(request: Request, env: Env, trip: Trip, visitor: Visitor, owner: boolean): Promise<Response> {
  const body = await readJson<{ personId: string; name: string; pin: string; code: string; replacePin: boolean }>(request);
  const pin = readPin(body.pin);
  const enter = async (me: string) => {
    await enterTrip(request, env, trip, visitor, me);
    return json({ me });
  };

  if (typeof body.name === 'string') {
    if (trip.archived) throw isArchived();
    return enter(await addMember(env, trip, readName(body.name), pin, false, owner ? MAX_PEOPLE : MAX_WAITING));
  }

  const id = typeof body.personId === 'string' ? body.personId : refuse();
  if (body.replacePin === true) {
    // The way back in when the only admin forgets their PIN. The owner could reset any PIN as an admin anyway.
    if (!owner) throw new Problem(403, "Open the owner's link again, then choose a new PIN.");
    if (!(await newProfile(env, trip, id, pin, 'always'))) throw new Problem(404, 'That name is not on the list any more. Refresh the page.');
    await log(env, trip, id, "chose a new PIN with the owner's link");
    return enter(id);
  }
  if (!trip.archived && (await newProfile(env, trip, id, pin, 'nobody has the name'))) return enter(id);

  const row = await env.DB.prepare('SELECT reset_mac FROM members WHERE id = ? AND trip_id = ?').bind(id, trip.id).first<{ reset_mac: string | null }>();
  if (!row) throw new Problem(404, 'That name is not on the list any more. Refresh the page.');
  if (row.reset_mac !== null) {
    await redeemReset(env, trip, id, typeof body.code === 'string' ? body.code.slice(0, 40) : '', pin);
    return enter(id);
  }

  // Each guess uses up a try before it is checked, so many guesses at once don't help.
  const now = Date.now();
  const attempt = await env.DB.prepare(
    `UPDATE members SET pin_fails = pin_fails + 1
     WHERE id = ?1 AND trip_id = ?4 AND profile_id IS NOT NULL AND pin_fails < ?2 AND (locked_until IS NULL OR locked_until <= ?3) AND lock_level < ?5
       AND (SELECT pin_fails FROM profiles WHERE id = profile_id) < ?6
     RETURNING profile_id, pin_fails, lock_level, (SELECT pin_mac FROM profiles WHERE id = profile_id) AS pin_mac`,
  )
    .bind(id, MAX_PIN_TRIES, now, trip.id, MOST_LOCKS, MOST_WRONG_PINS)
    .first<{ profile_id: string; pin_mac: string; pin_fails: number; lock_level: number }>();
  if (!attempt) {
    const locked = await env.DB.prepare('SELECT locked_until, profile_id, lock_level, (SELECT pin_fails FROM profiles WHERE id = profile_id) AS wrong FROM members WHERE id = ?')
      .bind(id)
      .first<{ locked_until: number | null; profile_id: string | null; lock_level: number; wrong: number | null }>();
    if (locked && !locked.profile_id) throw isArchived();
    if (locked && (locked.lock_level >= MOST_LOCKS || (locked.wrong ?? 0) >= MOST_WRONG_PINS)) throw new Problem(423, 'Too many wrong PINs. Ask an admin to reset it. Phones that are already signed in still work.');
    throw lockedOut((locked?.locked_until ?? now + LOCKS[0]) - now);
  }
  await env.DB.prepare('UPDATE profiles SET pin_fails = pin_fails + 1 WHERE id = ?').bind(attempt.profile_id).run();
  if (await sameSecret(attempt.pin_mac, await pinMac(env, attempt.profile_id, pin))) {
    await env.DB.batch([
      env.DB.prepare('UPDATE members SET pin_fails = 0, locked_until = NULL, lock_level = 0 WHERE id = ?').bind(id),
      env.DB.prepare('UPDATE profiles SET pin_fails = 0 WHERE id = ?').bind(attempt.profile_id),
    ]);
    return enter(id);
  }
  const left = MAX_PIN_TRIES - attempt.pin_fails;
  if (left <= 0) {
    const wait = LOCKS[Math.min(attempt.lock_level, LOCKS.length - 1)]!;
    await env.DB.prepare('UPDATE members SET pin_fails = 0, locked_until = ?, lock_level = lock_level + 1 WHERE id = ?').bind(now + wait, id).run();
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
async function redeemReset(env: Env, trip: Trip, id: string, code: string, pin: string): Promise<void> {
  if (code.trim() === '') throw new Problem(403, 'This PIN was reset. Refresh the page and enter the code an admin gave you.', { code: 'Enter the code.' });
  const spent = new Problem(403, 'That code no longer works. Ask an admin for a new one.', { code: 'No longer works.' });
  const attempt = await env.DB.prepare(
    `UPDATE members SET reset_fails = reset_fails + 1
     WHERE id = ?1 AND trip_id = ?4 AND reset_mac IS NOT NULL AND reset_expires > ?2 AND reset_fails < ?3
     RETURNING reset_mac`,
  )
    .bind(id, Date.now(), MAX_RESET_TRIES, trip.id)
    .first<{ reset_mac: string }>();
  if (!attempt) throw spent;
  if (!(await sameSecret(attempt.reset_mac, await resetMac(env, id, code)))) throw new Problem(403, 'That code is not right. Check it and try again.', { code: 'Wrong code.' });
  // Only one of two people using the same code at once gets through.
  if (!(await newProfile(env, trip, id, pin, 'the code matches', attempt.reset_mac))) throw spent;
}

// ---------- A person's own answers ----------

function readFlight(body: unknown): FlightBody {
  const f = (body ?? {}) as Partial<FlightBody>;
  const text = (v: unknown) => (typeof v === 'string' && v.trim() !== '' ? v.trim() : null);
  if (f.source !== 'typed' && f.source !== 'ticket') refuse();
  return { date: text(f.date) ?? '', time: text(f.time), flightNo: tidyFlightNo(text(f.flightNo)), airport: text(f.airport), source: f.source! };
}

/** The nights worked out from flights alone, to spot when new flights change them. */
const worked = (trip: Trip, person: Traveller) => JSON.stringify(planFor(trip.plan, person).nights.map((n) => [n.city, n.need]));

async function saveFlights(request: Request, env: Env, trip: Trip, me: string): Promise<Response> {
  const body = await readJson<Record<Leg, unknown>>(request);
  const legs = (['in', 'out'] as const).filter((leg) => body[leg] !== undefined);
  if (legs.length === 0) refuse();
  const before = (await loadTraveller(env.DB, trip, me))!;
  const given: Partial<Record<Leg, FlightBody>> = Object.fromEntries(legs.map((leg) => [leg, readFlight(body[leg])]));

  // Each flight on its own first. Then whether they are in order, which only makes sense once both are valid.
  const fields: Record<string, string> = {};
  const check = (leg: Leg, other: Flight | FlightBody | null) => {
    for (const [field, message] of Object.entries(checkFlight(trip.plan, leg, given[leg]!, other))) fields[`${leg}.${field}`] = message;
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
  const stillRight = worked(trip, before) === worked(trip, { ...before, confirmed: saved, arrivalChoice });

  await env.DB.batch([
    ...legs.map((leg) => {
      const f = given[leg]!;
      return env.DB.prepare(
        'INSERT OR REPLACE INTO flights (member_id, leg, date, time, flight_no, airport, source) VALUES (?, ?, ?, ?, ?, ?, ?)',
      ).bind(me, leg, f.date, f.time, f.flightNo, f.airport, f.source);
    }),
    // New flights can change which nights they need, so ask them to look again.
    env.DB.prepare('UPDATE members SET arrival_choice = ?, nights_confirmed = CASE WHEN ? THEN nights_confirmed ELSE 0 END WHERE id = ?').bind(
      arrivalChoice,
      stillRight ? 1 : 0,
      me,
    ),
  ]);
  return json({ ok: true });
}

async function saveNights(request: Request, env: Env, trip: Trip, me: string): Promise<Response> {
  const body = await readJson<NightsBody>(request);
  const given = Object.entries(body.answers ?? {});
  const choice = body.arrivalChoice ?? null;
  if (given.some(([night, need]) => !nightsOfTrip(trip.plan).includes(night) || !oneOf(NEEDS, need))) refuse();
  if (choice !== null && !oneOf(CHOICES, choice)) refuse();

  const before = (await loadTraveller(env.DB, trip, me))!;
  if (!currentFlight(before, 'in') || !currentFlight(before, 'out')) throw new Problem(400, 'Say when you arrive and leave first.');
  const after: Traveller = {
    ...before,
    arrivalChoice: choice,
    nightsConfirmed: true,
    answers: [
      ...before.answers.filter((a) => a.by === 'organiser' && !(a.night in (body.answers ?? {}))),
      ...given.map(([night, answer]) => ({ night, answer, by: 'self' as const })),
    ],
  };
  const open = planFor(trip.plan, after).questions.map((q) => q.kind);
  if (open.includes('late-arrival')) throw new Problem(400, 'Choose a bed near where you land, or a late ride, for your first night.');
  if (open.includes('last-bed')) throw new Problem(400, 'Say whether you still want a bed the evening before your early flight.');

  await env.DB.batch([
    env.DB.prepare("DELETE FROM nights WHERE member_id = ? AND set_by = 'self'").bind(me),
    ...given.map(([night, answer]) =>
      env.DB.prepare("INSERT OR REPLACE INTO nights (member_id, night, answer, set_by) VALUES (?, ?, ?, 'self')").bind(me, night, answer),
    ),
    env.DB.prepare('UPDATE members SET arrival_choice = ?, nights_confirmed = 1 WHERE id = ?').bind(choice, me),
  ]);
  return json({ ok: true });
}

async function savePrefs(request: Request, env: Env, trip: Trip, me: string): Promise<Response> {
  const body = await readJson<Prefs>(request);
  if (!oneOf(SHARING, body.sharing)) throw new Problem(400, 'Choose how you want to share.', { sharing: 'Choose one.' });
  const note = typeof body.note === 'string' ? body.note.normalize('NFC').trim() : '';
  if (note.length > MAX_NOTE) throw new Problem(400, `Keep the note under ${MAX_NOTE} characters.`, { note: 'Too long.' });
  const done = Array.isArray(body.done) ? trip.plan.checklist.map((item) => item.id).filter((id) => body.done!.includes(id)) : [];
  await env.DB.batch([
    env.DB.prepare('INSERT OR REPLACE INTO prefs (member_id, sharing, note) VALUES (?, ?, ?)').bind(me, body.sharing!, note),
    env.DB.prepare('DELETE FROM ticks WHERE member_id = ?').bind(me),
    ...done.map((id) => env.DB.prepare('INSERT INTO ticks (member_id, item) VALUES (?, ?)').bind(me, id)),
  ]);
  return json({ ok: true });
}

async function saveVote(request: Request, env: Env, trip: Trip, me: string): Promise<Response> {
  const body = await readJson<{ stayId: string; value: VoteValue | null }>(request);
  const value = body.value ?? null;
  if (typeof body.stayId !== 'string' || (value !== null && !oneOf(VOTES, value))) refuse();
  const stay = await env.DB.prepare('SELECT city FROM stays WHERE id = ? AND trip_id = ? AND hidden = 0').bind(body.stayId!, trip.id).first<{ city: CityId }>();
  if (!stay) throw new Problem(404, 'That stay is not on the list any more. Refresh the page.');
  const stop = await env.DB.prepare('SELECT booked_count FROM stops WHERE trip_id = ? AND city = ?').bind(trip.id, stay.city).first<{ booked_count: number | null }>();
  if (stop?.booked_count != null) throw new Problem(409, `${stopFor(trip.plan, stay.city).name} is booked, so voting has closed.`);
  if (value === null) {
    await env.DB.prepare('DELETE FROM votes WHERE member_id = ? AND stay_id = ?').bind(me, body.stayId!).run();
    return json({ ok: true });
  }
  const nights = nightsOf(stopFor(trip.plan, stay.city));
  const person = (await loadTraveller(env.DB, trip, me))!;
  if (!person.approved) throw new Problem(403, 'You can vote once an admin has approved you.');
  if (!planFor(trip.plan, person).nights.some((n) => n.need !== 'out' && nights.includes(n.night))) {
    throw new Problem(403, `You're not staying in ${stopFor(trip.plan, stay.city).name}, so this one is up to the others.`);
  }
  await env.DB.prepare('INSERT OR REPLACE INTO votes (trip_id, member_id, stay_id, value, changes_seen) SELECT trip_id, ?, id, ?, changes FROM stays WHERE id = ? AND trip_id = ?').bind(me, value, body.stayId!, trip.id).run();
  return json({ ok: true });
}

// ---------- Admins ----------

async function saveStop(request: Request, env: Env, trip: Trip, me: string, city: string): Promise<Response> {
  if (!isPlace(trip.plan, city)) refuse();
  const body = await readJson<{ startCount: number; bookedBy: string | null; chosenStayId: string | null; bookedCount: number | null }>(request);
  const count = (v: unknown) => Number.isInteger(v) && (v as number) >= 0 && (v as number) <= MAX_PEOPLE;
  const changes: D1PreparedStatement[] = [];
  const done: string[] = [];
  const place = stopFor(trip.plan, city).name;
  const set = (column: 'start_count' | 'booked_by' | 'chosen_stay_id' | 'booked_count', value: string | number | null) =>
    changes.push(env.DB.prepare(`UPDATE stops SET ${column} = ? WHERE trip_id = ? AND city = ?`).bind(value, trip.id, city));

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
    const known = body.bookedBy === null ? { name: 'nobody' } : await env.DB.prepare('SELECT name FROM members WHERE id = ? AND trip_id = ? AND approved = 1').bind(body.bookedBy, trip.id).first<{ name: string }>();
    set('booked_by', known ? body.bookedBy : refuse());
    done.push(`chose ${known!.name} to book ${place}`);
  }
  if (body.chosenStayId !== undefined) {
    const known = body.chosenStayId === null ? { name: 'no stay' } : await env.DB.prepare('SELECT name FROM stays WHERE id = ? AND trip_id = ? AND city = ? AND hidden = 0').bind(body.chosenStayId, trip.id, city).first<{ name: string }>();
    set('chosen_stay_id', known ? body.chosenStayId : refuse());
    done.push(`chose ${known!.name} for ${place}`);
  }
  if (changes.length === 0) refuse();
  await env.DB.batch(changes);
  await log(env, trip, me, listOf(done));
  return json({ ok: true });
}

/** The details people need once a stay is booked. */
async function saveBooking(request: Request, env: Env, trip: Trip, me: string, city: string): Promise<Response> {
  if (!isPlace(trip.plan, city)) refuse();
  const body = await readJson<Booking>(request);
  const text = (value: unknown, longest: number) => (typeof value === 'string' && value.trim() !== '' ? value.normalize('NFC').trim().slice(0, longest) : null);
  const booking: Booking = {
    paid: body.paid ?? null,
    joinUrl: text(body.joinUrl, 600),
    address: text(body.address, 600),
    checkIn: text(body.checkIn, 5),
    checkOut: text(body.checkOut, 5),
    note: text(body.note, 600),
  };
  const fields: Record<string, string> = {};
  if (booking.paid !== null && !(Number.isSafeInteger(booking.paid) && booking.paid > 0 && booking.paid <= MOST_MONEY)) fields.paid = 'Type the total you paid.';
  if (booking.joinUrl !== null && !isWebLink(booking.joinUrl)) fields.joinUrl = 'Paste a link that starts with https://';
  // An address is plain text, but if it looks like a link it has to be a safe one.
  if (booking.address !== null && /^[a-z][a-z0-9+.-]*:/i.test(booking.address) && !isWebLink(booking.address)) fields.address = 'Paste an address, or a link that starts with https://';
  if (booking.checkIn !== null && !isTime(booking.checkIn)) fields.checkIn = 'Use a time such as 15:00.';
  if (booking.checkOut !== null && !isTime(booking.checkOut)) fields.checkOut = 'Use a time such as 11:00.';
  if (Object.keys(fields).length > 0) throw new Problem(400, 'Check the highlighted details.', fields);
  await env.DB.prepare('UPDATE stops SET paid_minor = ?, join_url = ?, address = ?, check_in = ?, check_out = ?, house_note = ? WHERE trip_id = ? AND city = ?')
    .bind(booking.paid, booking.joinUrl, booking.address, booking.checkIn, booking.checkOut, booking.note, trip.id, city)
    .run();
  await log(env, trip, me, `changed the booking details for ${stopFor(trip.plan, city).name}`);
  return json({ ok: true });
}

/** Takes someone off a city, or puts them back. */
async function saveGoing(request: Request, env: Env, trip: Trip, me: string): Promise<Response> {
  const body = await readJson<{ personId: string; city: CityId; going: boolean }>(request);
  if (typeof body.personId !== 'string' || !isPlace(trip.plan, body.city) || typeof body.going !== 'boolean') refuse();
  const person = await loadTraveller(env.DB, trip, body.personId!);
  if (!person) throw new Problem(404, 'That person is not on the list any more.');
  const nights = nightsOf(stopFor(trip.plan, body.city!));
  const put = (night: string, answer: Need) =>
    env.DB.prepare("INSERT OR REPLACE INTO nights (member_id, night, answer, set_by) VALUES (?, ?, ?, 'organiser')").bind(person.id, night, answer);

  if (!body.going) {
    // Only the nights they would have been there: nights before landing or after leaving stay as they are.
    const there = planFor(trip.plan, person).nights.filter((n) => nights.includes(n.night) && n.need !== 'out');
    if (there.length > 0) await env.DB.batch(there.map((n) => put(n.night, 'out')));
  } else {
    const without: Traveller = { ...person, answers: person.answers.filter((a) => !(a.by === 'organiser' && nights.includes(a.night))) };
    const plan = planFor(trip.plan, without).nights.filter((n) => nights.includes(n.night));
    await env.DB.batch([
      env.DB.prepare(`DELETE FROM nights WHERE member_id = ? AND set_by = 'organiser' AND night IN (${nights.map(() => '?').join(', ')})`).bind(person.id, ...nights),
      // If they had said "out" themselves, the admin is overruling that.
      ...plan.filter((n) => n.need === 'out' && n.why === 'answer').map((n) => put(n.night, 'in')),
    ]);
  }
  await log(env, trip, me, `marked ${person.name} as ${body.going ? 'coming' : 'not coming'} to ${stopFor(trip.plan, body.city!).name}`);
  return json({ ok: true });
}

/** Closes someone's place on this trip and makes the one-time code that opens it again. The code is only ever shown here. */
async function resetPin(request: Request, env: Env, trip: Trip, me: string): Promise<Response> {
  const { personId } = await readJson<{ personId: string }>(request);
  const id = typeof personId === 'string' ? personId : refuse();
  const code = newResetCode();
  const [done] = await env.DB.batch([
    env.DB.prepare(
      `UPDATE members SET profile_id = NULL, reset_mac = ?, reset_expires = ?, reset_fails = 0, old_session = NULL
       WHERE id = ? AND trip_id = ? AND (profile_id IS NOT NULL OR reset_mac IS NOT NULL)`,
    ).bind(await resetMac(env, id, code), Date.now() + RESET_LASTS, id, trip.id),
    env.DB.prepare('DELETE FROM phone_members WHERE member_id IN (SELECT id FROM members WHERE id = ? AND trip_id = ?)').bind(id, trip.id),
    tidyProfiles(env),
  ]);
  if (done!.meta.changes !== 1) throw new Problem(404, 'That person has no PIN to reset. Refresh the page.');
  await log(env, trip, me, `reset ${await nameOf(env, trip, id)}'s PIN`);
  return json({ code });
}

async function approve(request: Request, env: Env, trip: Trip, me: string): Promise<Response> {
  const { personId } = await readJson<{ personId: string }>(request);
  const done = await env.DB.prepare('UPDATE members SET approved = 1 WHERE id = ? AND trip_id = ? RETURNING name').bind(typeof personId === 'string' ? personId : refuse(), trip.id).first<{ name: string }>();
  if (!done) throw new Problem(404, 'That person is not on the list any more.');
  await log(env, trip, me, `approved ${done.name}`);
  return json({ ok: true });
}

/** Puts a friend's name on the list, for them to pick. */
async function addName(request: Request, env: Env, trip: Trip, me: string): Promise<Response> {
  const { name: text } = await readJson<{ name: string }>(request);
  const name = readName(text);
  await addMember(env, trip, name, null, true, MAX_PEOPLE + 1);
  await log(env, trip, me, `added ${name} to the list`);
  return json({ ok: true });
}

async function savePlan(request: Request, env: Env, trip: Trip, me: string): Promise<Response> {
  const body = await readJson<{ version: number; plan: Partial<PlanInput> }>(request);
  const done = await changePlan(env, trip, { version: body.version ?? 0, plan: body.plan ?? {} });
  await log(env, trip, me, 'changed the trip');
  return json(done);
}

async function removePerson(env: Env, trip: Trip, me: string, id: string): Promise<Response> {
  const row = await env.DB.prepare('SELECT name, sheet_land_date FROM members WHERE id = ? AND trip_id = ?').bind(id, trip.id).first<{ name: string; sheet_land_date: string | null }>();
  if (!row) throw new Problem(404, 'That person is not on the list any more.');
  if (row.sheet_land_date) throw new Problem(409, 'They were on the trip from the start. Take them off each city instead.');
  // Otherwise removing a person could leave the trip with no admin.
  const isAdminToo = new Problem(409, `${row.name} is an admin. Remove them as an admin first.`);
  if (await isListed(env, id)) throw isAdminToo;
  const owes = new Problem(409, `${row.name} is part of an expense or a payment. Cancel or change those on the Money tab first.`);
  if (await env.DB.prepare(`SELECT 1 WHERE ${COUNTS_IN_MONEY}`).bind(id).first()) throw owes;
  await removeAllTickets(env, id);
  const cancelled = forgetCancelled(env, trip.id, id);
  const results = await env.DB.batch([
    ...cancelled,
    env.DB.prepare(`DELETE FROM members WHERE id = ?1 AND trip_id = ?2 AND NOT EXISTS (SELECT 1 FROM admins WHERE member_id = ?1) AND NOT ${COUNTS_IN_MONEY}`).bind(id, trip.id),
    // The safety copy from before this site held several trips goes too.
    env.DB.prepare('DELETE FROM old_people WHERE id = ?1 AND NOT EXISTS (SELECT 1 FROM members WHERE id = ?1)').bind(id),
    tidyProfiles(env),
  ]);
  if (results[cancelled.length]!.meta.changes < 1) throw (await isListed(env, id)) ? isAdminToo : owes;
  await log(env, trip, me, `removed ${row.name} from the trip`);
  return json({ ok: true });
}

async function saveQuote(request: Request, env: Env, trip: Trip, me: string, stayId: string): Promise<Response> {
  const { quote } = await readJson<{ quote: number | null }>(request);
  if (quote !== null && !(Number.isSafeInteger(quote) && quote! > 0 && quote! <= MOST_MONEY)) {
    throw new Problem(400, 'Type the total price as an amount.', { quote: 'Type an amount.' });
  }
  const done = await env.DB.prepare('UPDATE stays SET quote_minor = ?1, changes = changes + (quote_minor IS NOT ?1) WHERE id = ?2 AND trip_id = ?3 RETURNING name').bind(quote, stayId, trip.id).first<{ name: string }>();
  if (!done) throw new Problem(404, 'That stay is not on the list any more.');
  await log(env, trip, me, `${quote === null ? 'cleared' : 'typed in'} the quote for ${done.name}`);
  return json({ ok: true });
}

async function saveDates(request: Request, env: Env, trip: Trip, me: string): Promise<Response> {
  const { replyBy, bookBy } = await readJson<{ replyBy: string; bookBy: string }>(request);
  if (!isDate(replyBy ?? '') || !isDate(bookBy ?? '')) throw new Problem(400, 'Pick both dates.');
  if (bookBy! < replyBy!) throw new Problem(400, 'The booking date should be after the reply date.', { bookBy: 'Pick a later date.' });
  await env.DB.prepare('UPDATE trips SET reply_by = ?, book_by = ? WHERE id = ?').bind(replyBy!, bookBy!, trip.id).run();
  await log(env, trip, me, 'changed the deadlines');
  return json({ ok: true });
}

// ---------- Routing ----------

async function readTrip(env: Env, ctx: ExecutionContext, trip: Trip, { me, admin, phone }: Visitor, owner: boolean): Promise<Response> {
  const [rows, rate, talk] = await Promise.all([loadTrip(env.DB, trip, me, admin), currentRate(env, ctx, trip.plan), me ? loadTalk(env, trip, me) : NO_TALK]);
  const approved = admin || rows.people.some((p) => p.id === me && p.approved);
  const state: TripState = {
    ...rows, id: trip.id, plan: trip.plan, replyBy: trip.replyBy, bookBy: trip.bookBy, version: trip.version, rate, me, admin, owner,
    link: approved ? trip.link : null,
    ...(approved ? talk : NO_TALK),
    archived: trip.archived,
    joinAs: me === null && phone && !trip.archived ? await whoCanJoin(env, trip, phone) : [],
  };
  return json(state);
}

async function api(request: Request, env: Env, ctx: ExecutionContext, path: string[]): Promise<Response> {
  // Tickets open in a new tab, which cannot send the header. The ticket's own trip decides who may see it.
  if (path[0] === 'tickets' && request.method === 'GET' && path[1]) {
    const tripId = await tripOfTicket(env, path[1]);
    const { me, admin } = await whoIsThis(request, env, tripId ?? '');
    return openTicket(env, path[1], tripId, me, admin);
  }
  // A header, not a cookie, so another website can never make these calls for someone.
  const code = request.headers.get('X-Trip-Code');
  // This phone's own list, which needs no trip to be open.
  if (path[0] === 'trips' && code !== null) {
    const { phone, cookies } = await whoIsThis(request, env, '');
    const done = path[1] && path[2] === 'undo-delete' && request.method === 'POST' ? await undoDelete(env, phone, path[1]) : request.method === 'GET' && !path[1] ? await tripsOnPhone(env, phone) : null;
    if (done) return json(done, 200, cookies[0] ? { 'Set-Cookie': cookies[0] } : {});
  }
  if (path[0] === 'site' && code !== null) return site(request, env, path[1]);
  const opened = await openTrip(request, env, code ?? '');
  if (!opened) {
    if (!(await isOwner(request, env))) throw new Problem(503, "This site is running, but it has no trip in it yet. Whoever runs it can make one with the owner's link.");
    if (path[0] === 'set-up' && request.method === 'POST') return setUp(request, env);
    throw new Problem(503, 'This site has no trip in it yet.', { setUp: 'You can make it.' });
  }
  const { trip, visitor } = opened;
  let reply: Response;
  try {
    reply = await route(request, env, ctx, path, trip, visitor);
  } catch (error) {
    if (!(error instanceof Problem)) throw error;
    reply = refusal(error);
  }
  for (const line of visitor.cookies) reply.headers.append('Set-Cookie', line);
  return reply;
}

/** The owner's page. Everything but the password needs the owner's cookie, which lasts an hour. */
async function site(request: Request, env: Env, what: string | undefined): Promise<Response> {
  const method = request.method;
  if (what === 'enter' && method === 'POST') {
    const cookie = await enterPassword(request, env);
    return json(await siteState(env), 200, { 'Set-Cookie': cookie });
  }
  if (!(await isOwner(request, env))) throw new Problem(401, 'Enter the setup password.');
  if (!what && method === 'GET') return json(await siteState(env));
  if (what === 'backup' && method === 'GET') return json(await makeBackup(env));
  if (what === 'restore' && method === 'POST') return json(await restoreBackup(request, env));
  throw new Problem(404, 'Nothing here.');
}

async function route(request: Request, env: Env, ctx: ExecutionContext, [area, id, extra]: string[], trip: Trip, visitor: Visitor): Promise<Response> {
  const method = request.method;
  const { me, admin, phone } = visitor;
  const owner = await isOwner(request, env);
  if (area === 'trip' && method === 'GET') return readTrip(env, ctx, trip, visitor, owner);
  if (area === 'claim' && method === 'POST') return claim(request, env, trip, visitor, owner);
  if (area === 'leave' && method === 'POST') {
    if (phone) await signOut(env, trip.id, phone).run();
    return json({ ok: true });
  }

  if (area === 'new-trip' && method === 'POST') {
    if (!me || !phone) throw new Problem(401, 'Pick your name and enter your PIN first.');
    ctx.waitUntil(eraseOldTrips(env));
    return json(await newTrip(request, env, trip, { ...visitor, me, phone }), 201);
  }
  if (area === 'me' && id === 'pin' && method === 'PUT' && me && phone) return json(await changeMyPin(request, env, trip, me, phone));
  // Reading what the group wrote and paid works on an archived trip too.
  const isApproved = async () => {
    if (!me) throw new Problem(401, 'Pick your name and enter your PIN first.');
    if (!(await env.DB.prepare('SELECT 1 FROM members WHERE id = ? AND approved = 1').bind(me).first())) throw new Problem(403, 'You can do this once an admin has approved you.');
    return me;
  };
  if (area === 'money' && !id && method === 'GET') {
    await isApproved();
    return json(await loadMoney(env, trip));
  }
  if (area === 'stays' && id && extra === 'comments' && method === 'GET') {
    await isApproved();
    return json(await loadComments(env, trip, id, admin));
  }
  // Signing in, reading and tidying up still work on an archived trip. Everything below changes something.
  const worksArchived = area === 'organise' && ['archive', 'delete', 'pin-reset', 'activity'].includes(id ?? '');
  if (trip.archived && !worksArchived) throw isArchived();
  if (area === 'join' && method === 'POST') return json({ me: await joinTrip(request, env, trip, visitor) });

  if (area === 'become-admin' && method === 'POST') {
    if (!me || !phone) throw new Problem(401, 'Pick your name and enter your PIN first.');
    const who: Member = { ...visitor, me, phone };
    if (!id) {
      if (!owner) throw new Problem(403, "Open the owner's link again. It works for an hour at a time.");
      return becomeAdmin(request, env, trip, who);
    }
    if (id === 'accept') return acceptInvite(request, env, trip, who);
  }

  if (area === 'stays' && id && extra === 'comments' && method === 'POST') return json(await addComment(request, env, trip, await isApproved(), admin, id), 201);
  if (area === 'comments' && id && method === 'DELETE') return json(await removeComment(env, trip, await isApproved(), admin, id));
  if (area === 'comments' && id && method === 'PUT') return json(await markAnswered(request, env, trip, await isApproved(), admin, id));
  if (area === 'me' && id === 'seen' && method === 'PUT') return json(await markSeen(request, env, trip, await isApproved()));
  if (area === 'expenses') {
    const who = await isApproved();
    if (method === 'POST' && !id) return json(await addExpense(request, env, trip, await currentRate(env, ctx, trip.plan), who), 201);
    if (method === 'PUT' && id) return json(await changeExpense(request, env, trip, await currentRate(env, ctx, trip.plan), who, id));
    if (method === 'DELETE' && id) return json(await cancelExpense(env, trip, who, admin, id));
  }
  if (area === 'payments') {
    const who = await isApproved();
    if (method === 'POST' && !id) return json(await addPayment(request, env, trip, who), 201);
    if (method === 'PUT' && id) return json(await confirmPayment(env, trip, who, id));
    if (method === 'DELETE' && id) return json(await cancelPayment(env, trip, who, admin, id));
  }

  if (area === 'organise') {
    if (!admin || !me) throw new Problem(403, 'Only an admin can do that.');
    if (id === 'stops' && extra && method === 'PUT') return saveStop(request, env, trip, me, extra);
    if (id === 'booking' && extra && method === 'PUT') return saveBooking(request, env, trip, me, extra);
    if (id === 'going' && method === 'PUT') return saveGoing(request, env, trip, me);
    if (id === 'pin-reset' && method === 'POST') return resetPin(request, env, trip, me);
    if (id === 'approve' && method === 'POST') return approve(request, env, trip, me);
    if (id === 'plan' && method === 'PUT') return savePlan(request, env, trip, me);
    if (id === 'people' && !extra && method === 'POST') return addName(request, env, trip, me);
    if (id === 'people' && extra && method === 'DELETE') return removePerson(env, trip, me, extra);
    if (id === 'quote' && extra && method === 'PUT') return saveQuote(request, env, trip, me, extra);
    if (id === 'stays' && extra && method === 'PUT') return json(await hideStay(request, env, trip, me, extra));
    if (id === 'updates' && !extra && method === 'POST') return json(await postUpdate(request, env, trip, me), 201);
    if (id === 'updates' && extra && method === 'DELETE') return json(await removeUpdate(env, trip, me, extra));
    if (id === 'chat' && method === 'PUT') return json(await saveChat(request, env, trip, me));
    if (id === 'link' && method === 'POST') return json(await changeLink(env, trip, me));
    if (id === 'archive' && method === 'PUT') return json(await archiveTrip(request, env, trip, me));
    if (id === 'delete' && method === 'POST') return json(await deleteTrip(request, env, trip, me));
    if (id === 'dates' && method === 'PUT') return saveDates(request, env, trip, me);
    if (id === 'activity' && method === 'GET') return json(await recentActivity(env, trip));
    if (id === 'admins' && method === 'POST' && !extra) return json(await inviteAdmin(request, env, trip, me));
    if (id === 'admins' && method === 'DELETE' && extra) {
      await removeAdmin(env, trip, me, extra);
      return json({ ok: true });
    }
  }

  if (area === 'me' || area === 'tickets' || area === 'stays') {
    if (!me) throw new Problem(401, 'Pick your name and enter your PIN first.');
    if (area === 'me' && method === 'PUT') {
      if (id === 'flights') return saveFlights(request, env, trip, me);
      if (id === 'nights') return saveNights(request, env, trip, me);
      if (id === 'prefs') return savePrefs(request, env, trip, me);
      if (id === 'vote') return saveVote(request, env, trip, me);
    }
    if (area === 'stays' && method === 'POST' && !id) return json(await addStay(request, env, trip, me, admin), 201);
    if (area === 'stays' && method === 'PUT' && id) return json(await changeStay(request, env, trip, me, admin, id));
    if (area === 'stays' && method === 'DELETE' && id) return json(await removeStay(env, trip, me, admin, id));
    if (area === 'tickets' && method === 'POST' && !id) return json(await addTicket(request, env, trip.plan, me), 201);
    if (area === 'tickets' && method === 'DELETE' && id) {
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

/** For the owner, whose first deploy may have left a secret out. The names are public. Nothing here says what is in them. */
const notSetUp = (missing: string[]): Response =>
  new Response(
    `This site is not set up yet.\n\nIf you run it: open it in the Cloudflare dashboard, then Settings, then Variables and Secrets.\nMissing, too short or still an example: ${missing.join(' and ')}.\n${
      missing.includes('SESSION_SECRET') ? 'SESSION_SECRET is any random text of 24 characters or more. Never change it later: every PIN depends on it.\n' : ''
    }${missing.includes('SETUP_PASSWORD') ? 'SETUP_PASSWORD is yours to choose, with 12 characters or more.\n' : ''}`,
    { status: 503, headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex' } },
  );

export default {
  async fetch(request, given, ctx): Promise<Response> {
    const url = new URL(request.url);
    const [area, ...path] = url.pathname.split('/').filter(Boolean);
    try {
      // Without proper codes the site must open for nobody. A missing code must never match an empty one.
      const missing = missingCodes(given);
      if (missing.length > 0) return area === 'api' ? refusal(new Problem(503, 'This site is not set up yet.')) : notSetUp(missing);
      const env = await withCodes(given);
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
      if (error instanceof Problem) return refusal(error);
      console.error('Unexpected problem', error instanceof Error ? error.stack : error);
      return json({ error: 'Something went wrong on our side. Try again in a moment.' } satisfies ApiProblem, 500);
    }
  },
  /** Once a day: erases trips that were deleted a week ago. */
  async scheduled(_event, env): Promise<void> {
    await eraseOldTrips(env);
    await env.DB.prepare('DELETE FROM owner_tries').run();
  },
} satisfies ExportedHandler<Env>;
