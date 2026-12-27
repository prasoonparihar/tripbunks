/** Everything the tabs show that is worked out rather than stored. */
import { travelWords } from './travelWords';
import { approvedOnly, currentFlight, planFor } from './beds';
import { cityOn, daysOf, flightWindow, lastDay, nightsOf, stopFor, type TripPlan } from './itinerary';
import { divideRound, eachForAllNights, shareByWeight, shareOut, splitStay } from './money';
import type { StopState } from './api';
import type { CityId, Leg, Stay, Traveller, Vote } from './types';
import { dateRange } from './words';

// ---------- Who's where ----------

export interface NameTag {
  id: string;
  name: string;
  confirmed: boolean;
  unsure: boolean;
}

export interface Movement {
  time: string | null;
  people: NameTag[];
}

export interface DayView {
  date: string;
  /** Where people sleep that night, the group's city first. Empty on the last day. */
  sleeping: { city: CityId; people: NameTag[] }[];
  landing: Movement[];
  leaving: Movement[];
  /** True on the day everyone travels on together. */
  groupFlight: boolean;
}

const byName = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name, 'en', { sensitivity: 'base' });

export function whosWhere(plan: TripPlan, people: Traveller[]): DayView[] {
  const sorted = approvedOnly(people).sort(byName).map((person) => ({ person, mine: planFor(plan, person) }));

  const movements = (leg: Leg, date: string): Movement[] => {
    const byTime = new Map<string | null, NameTag[]>();
    for (const { person } of sorted) {
      const flight = currentFlight(person, leg);
      if (flight?.date !== date) continue;
      const tag = { id: person.id, name: person.name, confirmed: person.confirmed[leg] !== null, unsure: false };
      byTime.set(flight.time, [...(byTime.get(flight.time) ?? []), tag]);
    }
    // Earliest first, missing times last.
    return [...byTime].map(([time, tags]) => ({ time, people: tags })).sort((a, b) => (a.time ?? '99').localeCompare(b.time ?? '99'));
  };

  return daysOf(plan).map((date) => {
    const cities = new Map<CityId, NameTag[]>();
    for (const { person, mine } of sorted) {
      const night = mine.nights.find((n) => n.night === date);
      if (!night || night.need === 'out') continue;
      const tag = { id: person.id, name: person.name, confirmed: night.confirmed, unsure: night.need === 'maybe' };
      cities.set(night.city, [...(cities.get(night.city) ?? []), tag]);
    }
    const main = date < lastDay(plan) ? cityOn(plan, date) : null;
    return {
      date,
      sleeping: [...cities].map(([city, tags]) => ({ city, people: tags })).sort((a, b) => Number(b.city === main) - Number(a.city === main)),
      landing: movements('in', date),
      leaving: movements('out', date),
      groupFlight: date === plan.together?.date,
    };
  });
}

// ---------- Stays ----------

/** The cost of each night, from a real quote if there is one, otherwise the listed prices. */
export function nightlyCosts(stay: Stay): number[] | null {
  const listed = stay.rates.every((r) => r !== null) ? (stay.rates as number[]) : null;
  if (stay.quote !== null) return shareByWeight(stay.quote, listed ?? stay.rates.map(() => 1));
  return listed;
}

export interface StayCost {
  total: number;
  /** For someone staying every night. */
  each: number;
  eachPerNight: number;
  isQuote: boolean;
}

export function stayCost(stay: Stay, beds: number[]): StayCost | null {
  const nightly = nightlyCosts(stay);
  if (!nightly || beds.some((n) => n <= 0)) return null;
  const each = eachForAllNights(nightly, beds);
  return {
    total: nightly.reduce((a, b) => a + b, 0),
    each,
    eachPerNight: divideRound(each, nightly.length),
    isQuote: stay.quote !== null,
  };
}

/** Shares what was really paid for a booked stay. In the currency it was paid in. */
export interface PaidShare {
  total: number;
  /** For someone staying every night. */
  each: number;
  /** Exact amounts by person, which add up to the total. Null if a night has nobody in it. */
  owed: Map<string, number> | null;
}

export function sharePaid(plan: TripPlan, paid: number, city: CityId, beds: number[], people: Traveller[]): PaidShare | null {
  const nights = nightsOf(stopFor(plan, city));
  if (beds.length !== nights.length || beds.some((n) => n <= 0)) return null;
  const nightly = shareOut(paid, nights.length);
  const plans = approvedOnly(people).map((p) => ({ id: p.id, nights: planFor(plan, p).nights }));
  const sleepers = nights.map((night) => plans.filter((p) => p.nights.some((n) => n.night === night && n.city === city && n.need !== 'out')).map((p) => p.id));
  return { total: paid, each: eachForAllNights(nightly, beds), owed: sleepers.every((s) => s.length > 0) ? splitStay(nightly, sleepers) : null };
}

/** When to set off for a flight, rounded down to a quarter of an hour. Null if that would be the day before. */
export function leaveBy(takeOff: string, minutesBefore: number): string | null {
  const [h, m] = takeOff.split(':').map(Number) as [number, number];
  const minutes = Math.floor((h * 60 + m - minutesBefore) / 15) * 15;
  if (minutes < 0) return null;
  return `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;
}

export type StayWarning = 'too-small' | 'over-budget' | 'minimum-stay' | 'sharing' | 'price-missing';

export function stayWarnings(plan: TripPlan, stay: Stay, beds: number[]): StayWarning[] {
  const warnings: StayWarning[] = [];
  const most = Math.max(0, ...beds);
  const cost = stayCost(stay, beds);
  if (stay.sleeps < most) warnings.push('too-small');
  if (stay.minNights > nightsOf(stopFor(plan, stay.city)).length) warnings.push('minimum-stay');
  if (cost && plan.budgetEachPerNight !== null && cost.eachPerNight > plan.budgetEachPerNight) warnings.push('over-budget');
  if (stay.doubleBeds + stay.singleBeds < most) warnings.push('sharing');
  if (!cost && nightlyCosts(stay) === null) warnings.push('price-missing');
  return warnings;
}

export interface BedPlan {
  /** People in each double bed, then in each single. */
  doubles: number[];
  singles: number[];
  /** Double beds with two people in them. */
  shared: number;
  /** People left over once every bed is full. */
  without: number;
}

/** Gives everyone their own bed while there are enough, then pairs people up in the doubles. */
export function bedPlan(people: number, doubleBeds: number, singleBeds: number): BedPlan {
  let left = people;
  const doubles: number[] = Array.from({ length: doubleBeds }, () => (left > 0 ? (left--, 1) : 0));
  const singles: number[] = Array.from({ length: singleBeds }, () => (left > 0 ? (left--, 1) : 0));
  for (let i = 0; i < doubles.length && left > 0; i += 1, left -= 1) doubles[i] = 2;
  return { doubles, singles, shared: doubles.filter((n) => n === 2).length, without: left };
}

// ---------- Votes ----------

export interface Tally {
  stayId: string;
  love: number;
  happy: number;
  no: number;
}

export interface CityVotes {
  /** Best first: fewest "Not for me", then most "Love it", then most "Happy with it". */
  tallies: Tally[];
  /** The leading stay, or null when there is a tie or no votes yet. */
  leader: string | null;
  tied: string[];
  votersLeft: number;
}

/** Counts votes for one city. Only people sleeping there have a say. */
export function countVotes(plan: TripPlan, city: CityId, stays: Stay[], votes: Vote[], people: Traveller[]): CityVotes {
  const voters = new Set(
    approvedOnly(people).filter((p) => planFor(plan, p).nights.some((n) => n.need !== 'out' && cityOn(plan, n.night) === city)).map((p) => p.id),
  );
  const options = stays.filter((s) => s.city === city);
  const ids = new Set(options.map((s) => s.id));
  const counted = votes.filter((v) => voters.has(v.personId) && ids.has(v.stayId));

  const tallies = options
    .map((stay): Tally => {
      const mine = counted.filter((v) => v.stayId === stay.id);
      const count = (value: Vote['value']) => mine.filter((v) => v.value === value).length;
      return { stayId: stay.id, love: count('love'), happy: count('happy'), no: count('no') };
    })
    .sort((a, b) => a.no - b.no || b.love - a.love || b.happy - a.happy);

  const best = tallies[0];
  const same = (t: Tally) => best && t.no === best.no && t.love === best.love && t.happy === best.happy;
  const tied = counted.length > 0 ? tallies.filter(same).map((t) => t.stayId) : [];
  const voted = new Set(counted.map((v) => v.personId));
  return { tallies, leader: tied.length === 1 ? tied[0]! : null, tied: tied.length > 1 ? tied : [], votersLeft: voters.size - voted.size };
}

/** Stays this person can still vote on: cities they sleep in that are not booked yet. */
export function openVotes(plan: TripPlan, person: Traveller, trip: { stays: Stay[]; stops: StopState[]; votes: Vote[] }): Stay[] {
  if (!person.approved) return [];
  const sleepsIn = new Set(planFor(plan, person).nights.filter((n) => n.need !== 'out').map((n) => n.city));
  const booked = new Set(trip.stops.filter((s) => s.bookedCount !== null).map((s) => s.city));
  const voted = new Set(trip.votes.filter((v) => v.personId === person.id).map((v) => v.stayId));
  return trip.stays.filter((s) => sleepsIn.has(s.city) && !booked.has(s.city) && !voted.has(s.id));
}

// ---------- Checking what people type ----------

export interface FlightInput {
  date: string;
  time: string | null;
  flightNo: string | null;
  airport: string | null;
}

export type FlightField = keyof FlightInput;
export type FlightErrors = Partial<Record<FlightField, string>>;

const FLIGHT_NO = /^(?:[A-Z]{2}|[A-Z]\d|\d[A-Z])\d{1,4}[A-Z]?$/;

/** "tg 917" and "TG-917" both become "TG917". Null when empty. */
export function tidyFlightNo(text: string | null): string | null {
  const clean = (text ?? '').toUpperCase().replace(/[\s-]/g, '');
  return clean === '' ? null : clean;
}

export function isDate(text: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return false;
  const [y, m, d] = text.split('-').map(Number) as [number, number, number];
  const date = new Date(Date.UTC(y, m - 1, d));
  return date.getUTCFullYear() === y && date.getUTCMonth() === m - 1 && date.getUTCDate() === d;
}

export function isTime(text: string): boolean {
  return /^([01]\d|2[0-3]):[0-5]\d$/.test(text);
}

/** Checks one flight, and that leaving comes after arriving. Returns plain-English problems by field. */
export function checkFlight(plan: TripPlan, leg: Leg, input: FlightInput, other: { date: string; time: string | null } | null): FlightErrors {
  const errors: FlightErrors = {};
  const say = travelWords(plan);
  const action = leg === 'in' ? say.land : 'leave';
  const [earliest, latest] = flightWindow(plan);
  if (!isDate(input.date)) errors.date = `Add the date you ${action}.`;
  else if (input.date < earliest || input.date > latest) {
    errors.date = `Pick a date from ${dateRange(earliest, latest)}.`;
  }
  if (input.time !== null && !isTime(input.time)) errors.time = 'Use a 24-hour time, such as 07:00.';
  if (input.flightNo !== null && !FLIGHT_NO.test(input.flightNo)) {
    errors.flightNo = 'Use the airline code and number, such as TG917.';
  }
  if (input.airport !== null && !Object.hasOwn(plan.airports, input.airport)) errors.airport = 'Pick an airport from the list.';

  if (!errors.date && !errors.time && other) {
    const [landing, leaving] = leg === 'in' ? [input, other] : [other, input];
    const wrongDay = leaving.date < landing.date;
    const wrongTime = leaving.date === landing.date && landing.time !== null && leaving.time !== null && leaving.time <= landing.time;
    if (wrongDay || wrongTime) {
      errors[wrongDay ? 'date' : 'time'] = leg === 'in' ? say.afterHome : `This is before you ${say.land}.`;
    }
  }
  return errors;
}

/** Names are shown to the whole group, so keep them short and plain. */
export function tidyName(text: string): string | null {
  const name = text.normalize('NFC').replace(/\s+/g, ' ').trim();
  return name.length >= 1 && name.length <= 24 && /^[\p{L}\p{M}][\p{L}\p{M}\p{N} .'’-]*$/u.test(name) ? name : null;
}
