import { describe, expect, it } from 'vitest';
import { DEMO } from '../../shared/demo';
import { eachForAllNights, formatBaht, formatRupees, parseAmount, shareByWeight, shareOut, splitStay, toPaise } from '../../shared/money';
import { checkFlight, countVotes, stayCost, stayWarnings, tidyFlightNo, tidyName, whosWhere } from '../../shared/trip';
import type { Stay, Vote } from '../../shared/types';
import { day, group, person } from './people';

const rate = { inrPerThbE4: 27394, date: '2026-12-24' };
const stay = (over: Partial<Stay> = {}): Stay => ({
  id: 'patong', city: 'phuket', name: 'Villa', area: 'Patong', url: 'https://example.com', sleeps: 8, doubleBeds: 4, singleBeds: 0,
  bedNote: '', rates: [1_092_600, 1_092_600, 1_092_600], quote: null, minNights: 3, checkedOn: '2026-12-25', goodToKnow: [], watchOut: [], ...over,
});

describe('money', () => {
  it('splits a ฿10,926 villa between 8, 8 and 6 people', () => {
    const names = (n: number) => Array.from({ length: n }, (_, i) => `p${i}`);
    const owed = splitStay([1_092_600, 1_092_600, 1_092_600], [names(8), names(8), names(6)]);
    expect(eachForAllNights([1_092_600, 1_092_600, 1_092_600], [8, 8, 6])).toBe(455_250); // ฿4,552.50
    expect(owed.get('p0')).toBe(455_250);
    expect(owed.get('p7')).toBe(273_150); // ฿2,731.50
    expect([...owed.values()].reduce((a, b) => a + b, 0)).toBe(3_277_800); // ฿32,778
  });

  it('never loses or invents a satang', () => {
    for (const [total, n] of [[100, 3], [1, 8], [0, 5], [999_999, 7]] as const) {
      const shares = shareOut(total, n);
      expect(shares.reduce((a, b) => a + b, 0)).toBe(total);
      expect(Math.max(...shares) - Math.min(...shares)).toBeLessThanOrEqual(1);
    }
    expect(shareByWeight(1_600_000, [730_000, 830_000]).reduce((a, b) => a + b, 0)).toBe(1_600_000);
  });

  it('refuses to split between nobody', () => {
    expect(() => shareOut(100, 0)).toThrow('Nobody');
    expect(() => eachForAllNights([100], [0])).toThrow('Nobody');
  });

  it('shows baht and rupees', () => {
    expect(formatBaht(136_575)).toBe('฿1,366');
    expect(formatRupees(toPaise(136_575, rate))).toBe('₹3,741');
    expect(formatRupees(toPaise(5_000_000, rate))).toBe('₹1,36,970');
  });

  it('reads amounts people type', () => {
    expect(parseAmount('27,315')).toBe(2_731_500);
    expect(parseAmount('฿ 27315.5')).toBe(2_731_550);
    for (const bad of ['', 'abc', '-5', '1.234', '12345678']) expect(parseAmount(bad)).toBeNull();
  });
});

describe("who's where", () => {
  const days = whosWhere(DEMO, group());

  it('has one row per day from 13 to 19 October', () => {
    expect(days.map((d) => d.date)).toEqual([13, 14, 15, 16, 17, 18, 19].map(day));
    expect(days.map((d) => d.sleeping[0]?.people.length ?? 0)).toEqual([4, 7, 8, 8, 8, 5, 0]);
  });

  it('sorts names A to Z, ignoring capitals', () => {
    expect(days[0]!.sleeping[0]!.people.map((p) => p.name)).toEqual(['Asha', 'Maya', 'Noor', 'Rohan']);
    expect(days[2]!.sleeping[0]!.people.map((p) => p.name)).toEqual(['AJ', 'Asha', 'Avi', 'Maya', 'Noor', 'Priya', 'Rohan', 'Vikram']);
  });

  it('lists landings by time, with missing times last', () => {
    expect(days[0]!.landing.map((m) => [m.time, m.people.map((p) => p.name)])).toEqual([
      ['09:20', ['Asha', 'Rohan']], ['18:10', ['Noor']], [null, ['Maya']],
    ]);
    expect(days[5]!.leaving[0]!.people.map((p) => p.name)).toEqual(['AJ', 'Maya', 'Rohan']);
    expect(days.filter((d) => d.groupFlight).map((d) => d.date)).toEqual(['2027-10-16']);
  });

  it('shows a separate Bangkok group on the 14th when someone stays there', () => {
    const split = whosWhere(DEMO, group({ AJ: { choice: 'near', nights: true } }))[1]!;
    expect(split.sleeping.map((s) => [s.city, s.people.length])).toEqual([['pattaya', 6], ['bangkok', 1]]);
    expect(split.sleeping[1]!.people[0]).toMatchObject({ name: 'AJ', confirmed: true });
  });
});

describe('stays', () => {
  it('works out the cost each from the headcount', () => {
    expect(stayCost(stay(), [8, 8, 8])).toMatchObject({ total: 3_277_800, each: 409_725, eachPerNight: 136_575, isQuote: false });
    expect(stayCost(stay({ city: 'pattaya', rates: [730_000, 830_000] }), [6, 6])).toMatchObject({ each: 260_000, eachPerNight: 130_000 });
  });

  it('uses the real quote once there is one', () => {
    expect(stayCost(stay({ quote: 2_950_020 }), [8, 8, 8])).toMatchObject({ total: 2_950_020, each: 368_753, isQuote: true });
    expect(stayCost(stay({ rates: [null, null, null], quote: 2_400_000 }), [8, 8, 8])).toMatchObject({ each: 300_000 });
    expect(stayCost(stay({ rates: [null, null, null] }), [8, 8, 8])).toBeNull();
  });

  it('warns about size, budget, sharing, minimum stays and missing prices', () => {
    expect(stayWarnings(DEMO, stay(), [8, 8, 8])).toEqual(['sharing']);
    expect(stayWarnings(DEMO, stay(), [8, 8, 6])).toEqual(['over-budget', 'sharing']); // ฿1,517.50 each a night
    expect(stayWarnings(DEMO, stay(), [9, 9, 7])).toContain('too-small');
    expect(stayWarnings(DEMO, stay({ minNights: 7 }), [8, 8, 8])).toContain('minimum-stay');
    expect(stayWarnings(DEMO, stay({ rates: [null, null, null] }), [4, 4, 4])).toEqual(['price-missing']);
  });
});

describe('votes', () => {
  const a = stay({ id: 'a' });
  const b = stay({ id: 'b' });
  const vote = (personId: string, stayId: string, value: Vote['value']): Vote => ({ personId, stayId, value });

  it('puts the option with fewest objections first', () => {
    const result = countVotes(DEMO, 'phuket', [a, b], [vote('rohan', 'a', 'love'), vote('asha', 'a', 'love'), vote('vikram', 'a', 'no'), vote('rohan', 'b', 'happy')], group());
    expect(result.tallies.map((t) => t.stayId)).toEqual(['b', 'a']);
    expect(result.leader).toBe('b');
    expect(result.votersLeft).toBe(5);
  });

  it('calls a tie a tie', () => {
    const result = countVotes(DEMO, 'phuket', [a, b], [vote('rohan', 'a', 'love'), vote('asha', 'b', 'love')], group());
    expect(result).toMatchObject({ leader: null, tied: ['a', 'b'] });
  });

  it('has no leader before anyone votes', () => {
    expect(countVotes(DEMO, 'phuket', [a, b], [], group())).toMatchObject({ leader: null, tied: [], votersLeft: 8 });
  });

  it('ignores votes from people who are not staying there', () => {
    const people = group({ Rohan: { answers: [16, 17, 18].map((d) => ({ night: day(d), answer: 'out' as const, by: 'self' as const })) } });
    expect(countVotes(DEMO, 'phuket', [a, b], [vote('rohan', 'a', 'love')], people).tallies[0]).toMatchObject({ love: 0 });
    expect(countVotes(DEMO, 'bangkok', [stay({ id: 'c', city: 'bangkok' })], [vote('vikram', 'c', 'no')], group()).tallies[0]).toMatchObject({ no: 0 });
  });
});

describe('checking flights', () => {
  const ok = { date: day(13), time: '07:00', flightNo: 'TG917', airport: 'BKK' };

  it('accepts a normal flight and tidies its number', () => {
    expect(checkFlight(DEMO, 'in', ok, null)).toEqual({});
    expect(tidyFlightNo(' 6e-1053 ')).toBe('6E1053');
    expect(checkFlight(DEMO, 'in', { ...ok, flightNo: '6E1053' }, null)).toEqual({});
    expect(tidyFlightNo('  ')).toBeNull();
  });

  it('explains what is wrong', () => {
    expect(checkFlight(DEMO, 'in', { ...ok, date: '2027-02-30' }, null).date).toBeDefined();
    expect(checkFlight(DEMO, 'in', { ...ok, date: '2027-10-11' }, null).date).toContain('12 to 20');
    expect(checkFlight(DEMO, 'in', { ...ok, time: '24:00' }, null).time).toBeDefined();
    expect(checkFlight(DEMO, 'in', { ...ok, flightNo: 'HELLO' }, null).flightNo).toBeDefined();
    expect(checkFlight(DEMO, 'in', { ...ok, airport: 'LHR' }, null).airport).toBeDefined();
  });

  it('makes sure leaving comes after landing', () => {
    expect(checkFlight(DEMO, 'out', { ...ok, date: day(12) }, { date: day(13), time: '07:00' }).date).toContain('before you land');
    expect(checkFlight(DEMO, 'out', { ...ok, time: '06:00' }, { date: day(13), time: '07:00' }).time).toContain('before you land');
    expect(checkFlight(DEMO, 'in', { ...ok, date: day(20) }, { date: day(19), time: null }).date).toContain('after your flight home');
    expect(checkFlight(DEMO, 'out', { ...ok, time: null }, { date: day(13), time: '07:00' })).toEqual({});
  });

  it('accepts real names and refuses markup', () => {
    expect(tidyName('  Ana  María ')).toBe('Ana María');
    expect(tidyName('अंकित')).toBe('अंकित');
    for (const bad of ['', '<b>x</b>', 'x'.repeat(25), '123']) expect(tidyName(bad)).toBeNull();
  });

  it('works for someone not in the sheet', () => {
    expect(whosWhere(DEMO, [person('New', null, null)]).every((d) => d.sleeping.length === 0)).toBe(true);
  });
});
