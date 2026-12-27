/** Turns the demo plan and seed/trip.json into SQL for an empty database. Run on any other, it fails and changes nothing. */
import { DEMO } from '../shared/demo.ts';
import { parseAmount, type Rate } from '../shared/money.ts';

/** The trip that GROUP_CODE opens. */
const FIRST = 'first';

export interface SeedData {
  replyBy: string;
  bookBy: string;
  rate: Rate;
  people: {
    id: string;
    name: string;
    /** What the group's sheet said. */
    land: [string, string | null];
    leave: [string, string | null];
    /** Details from a ticket the person has already handed over. */
    ticket?: Record<'in' | 'out', { date: string; time: string; flightNo: string; airport: string }>;
  }[];
  stops: Record<string, { startCount: number }>;
  stays: {
    id: string;
    city: string;
    name: string;
    area: string;
    url: string;
    sleeps: number;
    doubleBeds: number;
    singleBeds: number;
    bedNote: string;
    minNights: number;
    checkedOn: string;
    /** Listed price per night, by date, in the plan's price currency. */
    prices: Record<string, number>;
    goodToKnow: string[];
    watchOut: string[];
  }[];
}

const q = (value: string | number | null): string =>
  value === null ? 'NULL' : typeof value === 'number' ? String(value) : `'${value.replace(/'/g, "''")}'`;
const row = (...values: (string | number | null)[]) => `(${values.map(q).join(', ')})`;

function price(amount: number): number {
  const value = parseAmount(String(amount), DEMO.priceCurrency);
  if (!value) throw new RangeError(`Not a price: ${amount}`);
  return value;
}

/** The demo trip is only for a database with nobody in it, so nobody's answers or votes are ever touched. */
export const COUNT_PEOPLE = 'SELECT COUNT(*) AS people FROM members';

export function seedStatements(data: SeedData): string[] {
  return [
    `INSERT INTO settings (key, value) VALUES ${row(`rate:${data.rate.from}:${data.rate.to}`, JSON.stringify({ ...data.rate, fetchedAt: 0 }))}`,
    `INSERT INTO trips (id, plan, reply_by, book_by, is_first, created_at) VALUES ${row(FIRST, JSON.stringify(DEMO), data.replyBy, data.bookBy, 1, Date.now())}`,
    ...data.people.map(
      (p, i) =>
        `INSERT INTO members (id, trip_id, name, position, sheet_land_date, sheet_land_time, sheet_leave_date, sheet_leave_time) VALUES ${row(p.id, FIRST, p.name, i + 1, ...p.land, ...p.leave)}`,
    ),
    ...data.people.flatMap((p) =>
      Object.entries(p.ticket ?? {}).map(
        ([leg, f]) => `INSERT INTO flights (member_id, leg, date, time, flight_no, airport, source) VALUES ${row(p.id, leg, f.date, f.time, f.flightNo, f.airport, 'ticket')}`,
      ),
    ),
    ...Object.entries(data.stops).map(([city, s]) => `INSERT INTO stops (trip_id, city, start_count) VALUES ${row(FIRST, city, s.startCount)}`),
    ...data.stays.map((s, i) => {
      const values = row(s.id, FIRST, s.city, i + 1, s.name, s.area, s.url, s.sleeps, s.doubleBeds, s.singleBeds, s.bedNote, s.minNights, s.checkedOn, JSON.stringify(s.goodToKnow), JSON.stringify(s.watchOut));
      const columns = ['id', 'trip_id', 'city', 'position', 'name', 'area', 'url', 'sleeps', 'double_beds', 'single_beds', 'bed_note', 'min_nights', 'checked_on', 'good_to_know', 'watch_out'];
      return `INSERT INTO stays (${columns.join(', ')}) VALUES ${values}`;
    }),
    ...data.stays.flatMap((s) => Object.entries(s.prices).map(([night, amount]) => `INSERT INTO stay_rates (stay_id, night, amount_minor) VALUES ${row(s.id, night, price(amount))}`)),
  ];
}
