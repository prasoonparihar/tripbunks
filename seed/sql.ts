/** Turns seed/trip.json into SQL for an empty database. Run on any other, it fails and changes nothing. */

export interface SeedData {
  replyBy: string;
  bookBy: string;
  rate: { inrPerThbE4: number; date: string };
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
    /** Listed price per night in baht, by date. */
    baht: Record<string, number>;
    goodToKnow: string[];
    watchOut: string[];
  }[];
}

const q = (value: string | number | null): string =>
  value === null ? 'NULL' : typeof value === 'number' ? String(value) : `'${value.replace(/'/g, "''")}'`;
const row = (...values: (string | number | null)[]) => `(${values.map(q).join(', ')})`;

function satang(baht: number): number {
  const value = Math.round(baht * 100);
  if (!Number.isSafeInteger(value) || value <= 0) throw new RangeError(`Not a price: ${baht}`);
  return value;
}

/** The demo trip is only for a database with nobody in it, so nobody's answers or votes are ever touched. */
export const COUNT_PEOPLE = 'SELECT COUNT(*) AS people FROM people';

export function seedStatements(data: SeedData): string[] {
  const setting = (key: string, value: string) => `INSERT INTO settings (key, value) VALUES ${row(key, value)}`;
  return [
    setting('reply_by', data.replyBy),
    setting('book_by', data.bookBy),
    setting('rate', JSON.stringify({ ...data.rate, fetchedAt: 0 })),
    ...data.people.map(
      (p, i) =>
        `INSERT INTO people (id, name, position, sheet_land_date, sheet_land_time, sheet_leave_date, sheet_leave_time) VALUES ${row(p.id, p.name, i + 1, ...p.land, ...p.leave)}`,
    ),
    ...data.people.flatMap((p) =>
      Object.entries(p.ticket ?? {}).map(
        ([leg, f]) => `INSERT INTO flights (person_id, leg, date, time, flight_no, airport, source) VALUES ${row(p.id, leg, f.date, f.time, f.flightNo, f.airport, 'ticket')}`,
      ),
    ),
    ...Object.entries(data.stops).map(([city, s]) => `INSERT INTO stops (city, start_count) VALUES ${row(city, s.startCount)}`),
    ...data.stays.map((s, i) => {
      const values = row(s.id, s.city, i + 1, s.name, s.area, s.url, s.sleeps, s.doubleBeds, s.singleBeds, s.bedNote, s.minNights, s.checkedOn, JSON.stringify(s.goodToKnow), JSON.stringify(s.watchOut));
      const columns = ['id', 'city', 'position', 'name', 'area', 'url', 'sleeps', 'double_beds', 'single_beds', 'bed_note', 'min_nights', 'checked_on', 'good_to_know', 'watch_out'];
      return `INSERT INTO stays (${columns.join(', ')}) VALUES ${values}`;
    }),
    ...data.stays.flatMap((s) => Object.entries(s.baht).map(([night, baht]) => `INSERT INTO stay_rates (stay_id, night, amount_satang) VALUES ${row(s.id, night, satang(baht))}`)),
  ];
}
