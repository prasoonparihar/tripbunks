import { describe, expect, it } from 'vitest';
import { DEMO } from '../../shared/demo';
import { nightsOf, stopFor } from '../../shared/itinerary';
import { headcounts, planFor } from '../../shared/beds';
import { checkFlight, whosWhere } from '../../shared/trip';
import type { CityId, Traveller } from '../../shared/types';
import { seedStatements, type SeedData } from '../../seed/sql';
import { parseRate } from '../../shared/money';
import json from '../../seed/trip.json';

const data = json as unknown as SeedData;

describe('the plan we load', () => {
  const people = data.people.map((p): Traveller => {
    const flight = ([date, time]: [string, string | null]) => ({ date, time, flightNo: null, airport: null, source: 'sheet' as const });
    return { id: p.id, name: p.name, sheet: { in: flight(p.land), out: flight(p.leave) }, confirmed: { in: null, out: null }, answers: [], arrivalChoice: null, nightsConfirmed: false, approved: true };
  });

  it('puts 4, 7, 8, 8, 8 and 5 people in the right places', () => {
    expect(whosWhere(DEMO, people).map((d) => d.sleeping.reduce((n, s) => n + s.people.length, 0))).toEqual([4, 7, 8, 8, 8, 5, 0]);
  });

  it('starts at 4 beds in Bangkok, 5 in Pattaya and 8 in Phuket', () => {
    const start = Object.fromEntries(Object.entries(data.stops).map(([city, s]) => [city, s.startCount])) as Record<CityId, number>;
    expect(headcounts(DEMO, people, start).map((c) => c.beds)).toEqual([4, 5, 5, 8, 8, 8]);
  });

  it('has valid flights from the tickets handed over, which keep the same nights as the sheet', () => {
    const given = data.people.filter((p) => p.ticket);
    expect(given.length).toBeGreaterThan(0);
    for (const p of given) {
      const { in: into, out } = p.ticket!;
      expect(checkFlight(DEMO, 'in', into, out)).toEqual({});
      expect(checkFlight(DEMO, 'out', out, into)).toEqual({});
      expect(into.airport in DEMO.airports && out.airport in DEMO.airports).toBe(true);
      const sheet = people.find((x) => x.id === p.id)!;
      const confirmed = { ...sheet, confirmed: { in: { ...into, source: 'ticket' as const }, out: { ...out, source: 'ticket' as const } } };
      expect(planFor(DEMO, confirmed).nights.map((n) => n.need)).toEqual(planFor(DEMO, sheet).nights.map((n) => n.need));
    }
  });

  it('has sound stays, with prices only for nights we are there', () => {
    expect(new Set(data.stays.map((s) => s.id)).size).toBe(data.stays.length);
    for (const s of data.stays) {
      const nights = nightsOf(stopFor(DEMO, s.city as CityId));
      expect(Object.keys(s.baht).every((night) => nights.includes(night))).toBe(true);
      expect(s.url).toMatch(/^https:\/\/example\.com\//); // the demo's stays are made up
      expect(s.sleeps).toBeGreaterThan(0);
    }
  });

  it('escapes quotes in text', () => {
    const [stay] = [{ id: 'x', city: 'phuket', name: "O'Brien's; DROP TABLE people", area: '', url: 'https://x.test', sleeps: 1, doubleBeds: 1, singleBeds: 0, bedNote: '', minNights: 1, checkedOn: '2026-12-25', baht: {}, goodToKnow: ["It's fine"], watchOut: [] }];
    const sql = seedStatements({ ...data, stays: [stay!] }).join('\n');
    expect(sql).toContain("'O''Brien''s; DROP TABLE people'");
    expect(sql).toContain(`'["It''s fine"]'`);
  });
});

describe('the exchange rate', () => {
  it('is kept as a whole number', () => {
    expect(parseRate({ base: 'THB', date: '2026-12-24', rates: { INR: 2.7394 } })).toEqual({ date: '2026-12-24', inrPerThbE4: 27394 });
  });
  it.each([null, {}, { date: '2026-12-24' }, { date: '2026-12-24', rates: { INR: '2.7' } }, { date: '2026-12-24', rates: { INR: 0 } }, { date: '2026-12-24', rates: { INR: 274 } }])('ignores a reply that looks wrong: %j', (reply) => {
    expect(parseRate(reply)).toBeNull();
  });
});
