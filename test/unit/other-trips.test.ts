import { describe, expect, it } from 'vitest';
import { headcounts, planFor } from '../../shared/beds';
import { DEMO } from '../../shared/demo';
import { daysOf, flightWindow, nightsOfTrip, ticketsDeletedOn, type TripPlan } from '../../shared/itinerary';
import { reasonFor } from '../../shared/reasons';
import { readTicketText } from '../../shared/ticket';
import { checkFlight, stayWarnings, whosWhere } from '../../shared/trip';
import type { Flight, Stay, Traveller } from '../../shared/types';
import { dateRange, monthOf } from '../../shared/words';

/** One place, reached without a flight. */
const HILLS: TripPlan = {
  name: 'Hill weekend',
  stops: [{ city: 'hills', name: 'Coorg', checkIn: '2027-08-14', checkOut: '2027-08-16', picture: 'hills' }],
  airports: {},
  arrivesIn: null,
  together: null,
  priceCurrency: 'JPY',
  payCurrency: 'INR',
  checklist: [],
  budgetEachPerNight: null,
};

/** Two places over New Year, with nobody travelling together. */
const SNOW: TripPlan = {
  name: 'Japan',
  stops: [
    { city: 'tokyo', name: 'Tokyo', checkIn: '2027-12-29', checkOut: '2028-01-01', picture: 'city' },
    { city: 'kyoto', name: 'Kyoto', checkIn: '2028-01-01', checkOut: '2028-01-03', picture: 'old-town' },
  ],
  airports: { NRT: { name: 'Tokyo Narita', city: 'tokyo' }, HND: { name: 'Tokyo Haneda', city: 'tokyo' }, KIX: { name: 'Osaka Kansai', city: 'kyoto' } },
  arrivesIn: 'tokyo',
  together: null,
  priceCurrency: 'JPY',
  payCurrency: 'INR',
  checklist: [],
  budgetEachPerNight: 10_000,
};

const flight = (date: string, time: string | null, airport: string | null = null): Flight => ({ date, time, flightNo: null, airport, source: 'typed' });
const traveller = (name: string, into: Flight | null, out: Flight | null, more: Partial<Traveller> = {}): Traveller => ({
  id: name, name, sheet: null, confirmed: { in: into, out }, answers: [], arrivalChoice: null, nightsConfirmed: false, approved: true, ...more,
});
const cities = (plan: TripPlan, p: Traveller) => planFor(plan, p).nights.filter((n) => n.need !== 'out').map((n) => n.city);

describe('one place with no airport', () => {
  const p = traveller('Asha', flight('2027-08-14', '13:00'), flight('2027-08-16', '10:00'));

  it('gives everyone there a bed each night, with nothing to ask', () => {
    expect(cities(HILLS, p)).toEqual(['hills', 'hills']);
    expect(planFor(HILLS, p)).toMatchObject({ flags: [], questions: [] });
    expect(headcounts(HILLS, [p], { hills: 1 }).map((c) => c.beds)).toEqual([1, 1]);
    expect(whosWhere(HILLS, [p]).map((d) => d.sleeping.length)).toEqual([1, 1, 0]);
  });

  it('starts from no beds when nobody has set a number', () => {
    expect(headcounts(HILLS, [], {}).map((c) => c.beds)).toEqual([0, 0]);
  });

  it('has no budget warning without a budget, and no airports to pick', () => {
    const stay = { id: 's', city: 'hills', sleeps: 9, doubleBeds: 9, singleBeds: 0, minNights: 1, rates: [9_999_999, 9_999_999], quote: null } as unknown as Stay;
    expect(stayWarnings(HILLS, stay, [1, 1])).toEqual([]);
    expect(checkFlight(HILLS, 'in', { date: '2027-08-14', time: null, flightNo: null, airport: 'BLR' }, null).airport).toBeDefined();
    expect(checkFlight(HILLS, 'in', { date: '2027-08-14', time: null, flightNo: null, airport: 'constructor' }, null).airport).toBeDefined();
  });
});

describe('a trip over New Year', () => {
  it('counts nights across the year', () => {
    expect(nightsOfTrip(SNOW)).toEqual(['2027-12-29', '2027-12-30', '2027-12-31', '2028-01-01', '2028-01-02']);
    expect(daysOf(SNOW)).toHaveLength(6);
    expect(flightWindow(SNOW)).toEqual(['2027-12-28', '2028-01-04']);
    expect(checkFlight(SNOW, 'in', { date: '2028-01-05', time: null, flightNo: null, airport: null }, null).date).toBe('Pick a date from 28 December 2027 to 4 January 2028.');
  });

  it('asks someone landing in Tokyo after the group has left where they want to sleep', () => {
    const early = traveller('Avi', flight('2028-01-01', '10:00', 'HND'), flight('2028-01-03', '18:00', 'KIX'));
    expect(planFor(SNOW, early).questions.map((q) => q.kind)).toEqual(['arrival-choice']);
    expect(cities(SNOW, { ...early, arrivalChoice: 'near' })).toEqual(['tokyo', 'kyoto']);
    const late = traveller('Noor', flight('2028-01-02', '21:00', 'NRT'), flight('2028-01-03', '18:00'));
    expect(planFor(SNOW, late).questions.map((q) => q.kind)).toEqual(['late-arrival']);
  });

  it('gives no bed to someone who lands where the group is not yet', () => {
    const p = traveller('Maya', flight('2027-12-30', '10:00', 'KIX'), flight('2028-01-03', '18:00', 'KIX'));
    expect(cities(SNOW, p)).toEqual(['kyoto', 'kyoto']);
    expect(reasonFor(SNOW, planFor(SNOW, p).nights[1]!, p)).toBe("You land at Osaka Kansai, and the group isn't there yet.");
  });

  it('counts beds separately when people sleep in different places away from the group', () => {
    const three: TripPlan = { ...SNOW, stops: [...SNOW.stops, { city: 'nara', name: 'Nara', checkIn: '2028-01-03', checkOut: '2028-01-05', picture: 'old-town' }] };
    const near = (name: string, airport: string) => traveller(name, flight('2028-01-03', '22:00', airport), flight('2028-01-05', null), { arrivalChoice: 'near' });
    const counts = headcounts(three, [near('A', 'NRT'), near('B', 'KIX')], {}).filter((c) => c.night === '2028-01-03');
    expect(counts.map((c) => [c.city, c.beds])).toEqual([['nara', 0], ['tokyo', 1], ['kyoto', 1]]);
  });

  it('reads a ticket with no year on it, on either side of midnight on the 31st', () => {
    expect(readTicketText(SNOW, 'JL 740\nBLR 30 Dec 20:10\nNRT 31 Dec 07:45').in).toEqual({ date: '2027-12-31', time: '07:45', flightNo: 'JL740', airport: 'NRT' });
    expect(readTicketText(SNOW, 'TG 623 W 03JAN KIXBKK HK1 1100 1530').out).toEqual({ date: '2028-01-03', time: '11:00', flightNo: 'TG623', airport: 'KIX' });
  });

  it('ignores flights at other times and places', () => {
    expect(readTicketText(SNOW, 'JL 740\nBLR 12 Oct 20:10\nNRT 13 Oct 07:45')).toEqual({ in: null, out: null, within: null });
    expect(readTicketText(SNOW, 'TG 324\nDEL 30 Dec 23:55\nBKK 31 Dec 05:40')).toEqual({ in: null, out: null, within: null });
  });
});

describe('dates in words', () => {
  it.each([
    ['2027-10-13', '2027-10-19', '13 to 19 October 2027'],
    ['2027-10-30', '2027-11-02', '30 October to 2 November 2027'],
    ['2027-12-30', '2028-01-03', '30 December 2027 to 3 January 2028'],
  ])('writes %s to %s as "%s"', (first, last, text) => expect(dateRange(first, last)).toBe(text));
  it('names a month', () => expect(monthOf('2027-10-13')).toBe('October 2027'));
});

it('deletes tickets a week after the last day, across a new month', () => {
  expect(ticketsDeletedOn(DEMO)).toBe('2027-10-26');
  expect(ticketsDeletedOn({ ...DEMO, stops: [{ ...DEMO.stops[0]!, checkIn: '2027-12-27', checkOut: '2027-12-30' }] })).toBe('2028-01-06');
});
