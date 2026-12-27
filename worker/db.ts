/** Reads the trip from D1 and shapes it for the rules and the site. */
import { nightsOf, nightsOfTrip, type TripPlan } from '../shared/itinerary';
import type { Booking, PersonView, Prefs, StopState, TicketInfo } from '../shared/api';
import type { Trip } from './trips';
import type { ArrivalChoice, CityId, Flight, Leg, Need, NightAnswer, Sharing, Stay, Traveller, Vote } from '../shared/types';

interface PersonRow {
  id: string;
  name: string;
  sheet_land_date: string | null;
  sheet_land_time: string | null;
  sheet_leave_date: string | null;
  sheet_leave_time: string | null;
  taken: number;
  locked_until: number | null;
  arrival_choice: ArrivalChoice | null;
  nights_confirmed: number;
  approved: number;
  lock_level: number;
  resetting: number;
  admin: number;
}
interface FlightRow {
  member_id: string;
  leg: Leg;
  date: string;
  time: string | null;
  flight_no: string | null;
  airport: string | null;
  source: 'typed' | 'ticket';
}
interface NightRow {
  member_id: string;
  night: string;
  answer: Need;
  set_by: NightAnswer['by'];
}
interface PrefsRow {
  member_id: string;
  sharing: Sharing;
  note: string;
}
interface TicketRow extends TicketInfo {
  member_id: string;
}
interface StayRow {
  id: string;
  city: CityId;
  name: string;
  area: string;
  url: string;
  sleeps: number;
  double_beds: number;
  single_beds: number;
  bed_note: string;
  min_nights: number;
  checked_on: string;
  good_to_know: string;
  watch_out: string;
  quote_minor: number | null;
  added_by: string | null;
  checked_by: string | null;
  revision: string;
  hidden: number;
}

interface StopRow {
  city: CityId;
  start_count: number;
  booked_by: string | null;
  chosen_stay_id: string | null;
  booked_count: number | null;
  paid_minor: number | null;
  join_url: string | null;
  address: string | null;
  check_in: string | null;
  check_out: string | null;
  house_note: string | null;
}

const bookingFrom = (s: StopRow): Booking => ({
  paid: s.paid_minor,
  joinUrl: s.join_url,
  address: s.address,
  checkIn: s.check_in,
  checkOut: s.check_out,
  note: s.house_note,
});

const PERSON_COLUMNS =
  'id, name, sheet_land_date, sheet_land_time, sheet_leave_date, sheet_leave_time, profile_id IS NOT NULL AS taken, locked_until, arrival_choice, nights_confirmed, approved, lock_level, reset_mac IS NOT NULL AS resetting, EXISTS (SELECT 1 FROM admins WHERE member_id = members.id) AS admin';

const sheetFlight = (date: string, time: string | null): Flight => ({ date, time, flightNo: null, airport: null, source: 'sheet' });

function toTraveller(plan: TripPlan, row: PersonRow, flights: FlightRow[], nights: NightRow[]): Traveller {
  const confirmed = (leg: Leg): Flight | null => {
    const f = flights.find((x) => x.member_id === row.id && x.leg === leg);
    return f ? { date: f.date, time: f.time, flightNo: f.flight_no, airport: f.airport, source: f.source } : null;
  };
  return {
    id: row.id,
    name: row.name,
    sheet:
      row.sheet_land_date && row.sheet_leave_date
        ? { in: sheetFlight(row.sheet_land_date, row.sheet_land_time), out: sheetFlight(row.sheet_leave_date, row.sheet_leave_time) }
        : null,
    confirmed: { in: confirmed('in'), out: confirmed('out') },
    answers: nights
      .filter((n) => n.member_id === row.id && nightsOfTrip(plan).includes(n.night))
      .map((n) => ({ night: n.night, answer: n.answer, by: n.set_by })),
    arrivalChoice: row.arrival_choice,
    nightsConfirmed: row.nights_confirmed === 1,
    approved: row.approved === 1,
  };
}

/** One person on this trip, as the rules see them. */
export async function loadTraveller(db: D1Database, trip: Trip, id: string): Promise<Traveller | null> {
  const [people, flights, nights] = await db.batch<never>([
    db.prepare(`SELECT ${PERSON_COLUMNS} FROM members WHERE id = ? AND trip_id = ?`).bind(id, trip.id),
    db.prepare('SELECT * FROM flights WHERE member_id = ?').bind(id),
    db.prepare('SELECT * FROM nights WHERE member_id = ? ORDER BY night').bind(id),
  ]);
  const row = (people!.results as unknown as PersonRow[])[0];
  return row ? toTraveller(trip.plan, row, flights!.results as unknown as FlightRow[], nights!.results as unknown as NightRow[]) : null;
}

export interface TripRows {
  people: PersonView[];
  stays: Stay[];
  hiddenStays: Stay[];
  stops: StopState[];
  votes: Vote[];
}

/** Everything the site needs in one round trip. Private details only reach their owner and to admins. */
export async function loadTrip(db: D1Database, { id: tripId, plan }: Trip, me: string | null, admin: boolean): Promise<TripRows> {
  const ours = 'member_id IN (SELECT id FROM members WHERE trip_id = ?)';
  const results = await db.batch<never>(
    [
      `SELECT ${PERSON_COLUMNS} FROM members WHERE trip_id = ? ORDER BY position, name`,
      `SELECT * FROM flights WHERE ${ours}`,
      `SELECT * FROM nights WHERE ${ours} ORDER BY night`,
      `SELECT * FROM prefs WHERE ${ours}`,
      `SELECT id, member_id, mime, bytes FROM tickets WHERE ${ours} ORDER BY added_at`,
      'SELECT * FROM stays WHERE trip_id = ? ORDER BY city, position',
      'SELECT * FROM stay_rates WHERE stay_id IN (SELECT id FROM stays WHERE trip_id = ?)',
      'SELECT * FROM stops WHERE trip_id = ?',
      'SELECT member_id AS personId, stay_id AS stayId, value, changes_seen < (SELECT changes FROM stays WHERE id = stay_id) AS outdated FROM votes WHERE trip_id = ? AND stay_id IN (SELECT id FROM stays WHERE hidden = 0)',
      `SELECT member_id, item FROM ticks WHERE ${ours}`,
    ].map((sql) => db.prepare(sql).bind(tripId)),
  );
  const rows = <T>(i: number) => results[i]!.results as unknown as T[];
  const flights = rows<FlightRow>(1);
  const nights = rows<NightRow>(2);
  const prefs = rows<PrefsRow>(3);
  const tickets = rows<TicketRow>(4);
  const ticks = rows<{ member_id: string; item: string }>(9);
  const rates = rows<{ stay_id: string; night: string; amount_minor: number }>(6);

  const people = rows<PersonRow>(0).map((row): PersonView => {
    const person = toTraveller(plan, row, flights, nights);
    const p = prefs.find((x) => x.member_id === row.id);
    const mine = row.id === me || admin;
    const steps = { flights: person.confirmed.in !== null && person.confirmed.out !== null, nights: person.nightsConfirmed, prefs: p !== undefined };
    if (!mine) {
      // Friends see when someone lands and leaves, not which flight they are on.
      if (person.confirmed.in) person.confirmed.in = { ...person.confirmed.in, flightNo: null };
      if (person.confirmed.out) person.confirmed.out = { ...person.confirmed.out, flightNo: null };
    }
    const ownPrefs: Prefs | null = p
      ? { sharing: p.sharing, note: p.note, done: plan.checklist.map((item) => item.id).filter((id) => ticks.some((t) => t.member_id === row.id && t.item === id)) }
      : null;
    return {
      ...person,
      admin: row.admin === 1,
      claimed: row.taken === 1 || row.resetting === 1,
      resetting: row.resetting === 1,
      steps,
      private: mine
        ? {
            prefs: ownPrefs,
            tickets: tickets.filter((t) => t.member_id === row.id).map(({ id, mime, bytes }) => ({ id, mime, bytes })),
            locked: (row.locked_until ?? 0) > Date.now(),
            lockouts: row.lock_level,
          }
        : null,
    };
  });

  const staysThat = (hidden: 0 | 1) => plan.stops.flatMap((stop) => rows<StayRow>(5).filter((s) => s.city === stop.city && s.hidden === hidden).map(
    (s): Stay => ({
      id: s.id,
      city: s.city,
      name: s.name,
      area: s.area,
      url: s.url,
      sleeps: s.sleeps,
      doubleBeds: s.double_beds,
      singleBeds: s.single_beds,
      bedNote: s.bed_note,
      rates: nightsOf(stop).map((night) => rates.find((r) => r.stay_id === s.id && r.night === night)?.amount_minor ?? null),
      quote: s.quote_minor,
      minNights: s.min_nights,
      checkedOn: s.checked_on,
      goodToKnow: JSON.parse(s.good_to_know) as string[],
      watchOut: JSON.parse(s.watch_out) as string[],
      addedBy: s.added_by,
      checkedBy: s.checked_by,
      revision: s.revision,
    }),
  ));

  // Anyone with the link can add a name, so booking details wait until an admin has approved it.
  const maySeeBookings = admin || people.some((p) => p.id === me && p.approved);

  return {
    people,
    stays: staysThat(0),
    hiddenStays: admin ? staysThat(1) : [],
    // In the order of the route.
    stops: plan.stops.flatMap(({ city }) => rows<StopRow>(7).filter((s) => s.city === city)).map(
      (s): StopState => ({
        city: s.city,
        startCount: s.start_count,
        bookedBy: s.booked_by,
        chosenStayId: s.chosen_stay_id,
        bookedCount: s.booked_count,
        booking: maySeeBookings ? bookingFrom(s) : null,
      }),
    ),
    votes: rows<Vote & { outdated: unknown }>(8).map(({ outdated, ...vote }): Vote => (outdated ? { ...vote, outdated: true } : vote)),
  };
}
