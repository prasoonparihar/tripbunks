/** Reads the trip from D1 and shapes it for the rules and the site. */
import { nightsOf, nightsOfTrip, type TripPlan } from '../shared/itinerary';
import type { Booking, PersonView, Prefs, StopState, TicketInfo } from '../shared/api';
import type { ArrivalChoice, CityId, Flight, Leg, Need, NightAnswer, Sharing, Stay, Traveller, Vote } from '../shared/types';

interface PersonRow {
  id: string;
  name: string;
  sheet_land_date: string | null;
  sheet_land_time: string | null;
  sheet_leave_date: string | null;
  sheet_leave_time: string | null;
  pin_mac: string | null;
  locked_until: number | null;
  arrival_choice: string | null;
  nights_confirmed: number;
  approved: number;
  lock_level: number;
  resetting: number;
  admin: number;
}
interface FlightRow {
  person_id: string;
  leg: Leg;
  date: string;
  time: string | null;
  flight_no: string | null;
  airport: string | null;
  source: 'typed' | 'ticket';
}
interface NightRow {
  person_id: string;
  night: string;
  answer: Need;
  set_by: NightAnswer['by'];
}
interface PrefsRow {
  person_id: string;
  sharing: Sharing;
  note: string;
  passport: number;
  visa: number;
  phuket_flight: number;
  arrival_card: number;
}
interface TicketRow extends TicketInfo {
  person_id: string;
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
  quote_satang: number | null;
}

interface StopRow {
  city: CityId;
  start_count: number;
  booked_by: string | null;
  chosen_stay_id: string | null;
  booked_count: number | null;
  paid_paise: number | null;
  join_url: string | null;
  address: string | null;
  check_in: string | null;
  check_out: string | null;
  house_note: string | null;
}

const bookingFrom = (s: StopRow): Booking => ({
  paidPaise: s.paid_paise,
  joinUrl: s.join_url,
  address: s.address,
  checkIn: s.check_in,
  checkOut: s.check_out,
  note: s.house_note,
});

const PERSON_COLUMNS =
  'id, name, sheet_land_date, sheet_land_time, sheet_leave_date, sheet_leave_time, pin_mac, locked_until, arrival_choice, nights_confirmed, approved, lock_level, reset_mac IS NOT NULL AS resetting, EXISTS (SELECT 1 FROM admins WHERE person_id = people.id) AS admin';

const sheetFlight = (date: string, time: string | null): Flight => ({ date, time, flightNo: null, airport: null, source: 'sheet' });

/** The table still says "bangkok" for a bed near where someone lands. */
export const choiceToStore = (choice: ArrivalChoice | null): string | null => (choice === 'near' ? 'bangkok' : choice);
const choiceFromStore = (stored: string | null) => (stored === 'bangkok' ? 'near' : stored) as ArrivalChoice | null;

function toTraveller(plan: TripPlan, row: PersonRow, flights: FlightRow[], nights: NightRow[]): Traveller {
  const confirmed = (leg: Leg): Flight | null => {
    const f = flights.find((x) => x.person_id === row.id && x.leg === leg);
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
      .filter((n) => n.person_id === row.id && nightsOfTrip(plan).includes(n.night))
      .map((n) => ({ night: n.night, answer: n.answer, by: n.set_by })),
    arrivalChoice: choiceFromStore(row.arrival_choice),
    nightsConfirmed: row.nights_confirmed === 1,
    approved: row.approved === 1,
  };
}

/** One person, as the rules see them. */
export async function loadTraveller(db: D1Database, plan: TripPlan, id: string): Promise<Traveller | null> {
  const [people, flights, nights] = await db.batch<never>([
    db.prepare(`SELECT ${PERSON_COLUMNS} FROM people WHERE id = ?`).bind(id),
    db.prepare('SELECT * FROM flights WHERE person_id = ?').bind(id),
    db.prepare('SELECT * FROM nights WHERE person_id = ? ORDER BY night').bind(id),
  ]);
  const row = (people!.results as unknown as PersonRow[])[0];
  return row ? toTraveller(plan, row, flights!.results as unknown as FlightRow[], nights!.results as unknown as NightRow[]) : null;
}

export interface TripRows {
  people: PersonView[];
  stays: Stay[];
  stops: StopState[];
  votes: Vote[];
  settings: Map<string, string>;
}

/** Everything the site needs in one round trip. Private details only reach their owner and to admins. */
export async function loadTrip(db: D1Database, plan: TripPlan, me: string | null, admin: boolean): Promise<TripRows> {
  const results = await db.batch<never>([
    db.prepare(`SELECT ${PERSON_COLUMNS} FROM people ORDER BY position, name`),
    db.prepare('SELECT * FROM flights'),
    db.prepare('SELECT * FROM nights ORDER BY night'),
    db.prepare('SELECT * FROM prefs'),
    db.prepare('SELECT id, person_id, mime, bytes FROM tickets ORDER BY added_at'),
    db.prepare('SELECT * FROM stays ORDER BY city, position'),
    db.prepare('SELECT * FROM stay_rates'),
    db.prepare('SELECT * FROM stops'),
    db.prepare('SELECT person_id AS personId, stay_id AS stayId, value FROM votes'),
    db.prepare('SELECT key, value FROM settings'),
  ]);
  const rows = <T>(i: number) => results[i]!.results as unknown as T[];
  const flights = rows<FlightRow>(1);
  const nights = rows<NightRow>(2);
  const prefs = rows<PrefsRow>(3);
  const tickets = rows<TicketRow>(4);
  const rates = rows<{ stay_id: string; night: string; amount_satang: number }>(6);

  const people = rows<PersonRow>(0).map((row): PersonView => {
    const person = toTraveller(plan, row, flights, nights);
    const p = prefs.find((x) => x.person_id === row.id);
    const mine = row.id === me || admin;
    const steps = { flights: person.confirmed.in !== null && person.confirmed.out !== null, nights: person.nightsConfirmed, prefs: p !== undefined };
    if (!mine) {
      // Friends see when someone lands and leaves, not which flight they are on.
      if (person.confirmed.in) person.confirmed.in = { ...person.confirmed.in, flightNo: null };
      if (person.confirmed.out) person.confirmed.out = { ...person.confirmed.out, flightNo: null };
    }
    const ownPrefs: Prefs | null = p
      ? { sharing: p.sharing, note: p.note, passport: p.passport === 1, visa: p.visa === 1, phuketFlight: p.phuket_flight === 1, arrivalCard: p.arrival_card === 1 }
      : null;
    return {
      ...person,
      admin: row.admin === 1,
      claimed: row.pin_mac !== null || row.resetting === 1,
      resetting: row.resetting === 1,
      steps,
      private: mine
        ? {
            prefs: ownPrefs,
            tickets: tickets.filter((t) => t.person_id === row.id).map(({ id, mime, bytes }) => ({ id, mime, bytes })),
            locked: (row.locked_until ?? 0) > Date.now(),
            lockouts: row.lock_level,
          }
        : null,
    };
  });

  const stays = plan.stops.flatMap((stop) => rows<StayRow>(5).filter((s) => s.city === stop.city).map(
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
      rates: nightsOf(stop).map((night) => rates.find((r) => r.stay_id === s.id && r.night === night)?.amount_satang ?? null),
      quote: s.quote_satang,
      minNights: s.min_nights,
      checkedOn: s.checked_on,
      goodToKnow: JSON.parse(s.good_to_know) as string[],
      watchOut: JSON.parse(s.watch_out) as string[],
    }),
  ));

  // Anyone with the link can add a name, so booking details wait until an admin has approved it.
  const maySeeBookings = admin || people.some((p) => p.id === me && p.approved);

  return {
    people,
    stays,
    stops: rows<StopRow>(7).map(
      (s): StopState => ({
        city: s.city,
        startCount: s.start_count,
        bookedBy: s.booked_by,
        chosenStayId: s.chosen_stay_id,
        bookedCount: s.booked_count,
        booking: maySeeBookings ? bookingFrom(s) : null,
      }),
    ),
    votes: rows<Vote>(8),
    settings: new Map(rows<{ key: string; value: string }>(9).map((r) => [r.key, r.value])),
  };
}
