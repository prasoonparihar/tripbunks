/**
 * Finds the landing and leaving details in the text of a ticket.
 *
 * Tickets have no common layout. An airport printed beside its own time is the
 * surest sign, so those are read first. Otherwise this looks for pairs of
 * airports and tries the ways times are usually set out around them. The person
 * always confirms the result, so when in doubt it leaves a field empty rather
 * than guessing.
 */
import { addDays, firstDay, flightWindow, lastDay, type TripPlan } from './itinerary';
import {
  findAirports, findDates, findFlightNos, findTimes, place, tidy, type Airport, type Clock, type Day, type FlightNo, type Mark,
} from './ticketMarks';
import type { Leg } from './types';

/** Into the trip, home again, or between two of its airports. */
type Kind = Leg | 'within';

export interface TicketLeg {
  date: string | null;
  time: string | null;
  flightNo: string | null;
  airport: string;
}

export interface TicketReading {
  in: TicketLeg | null;
  out: TicketLeg | null;
  /** A flight between the trip's own airports: when it takes off, from where and to where. */
  within: (TicketLeg & { to: string }) | null;
}

function kindOf(plan: TripPlan, from: string, to: string): Kind | null {
  const [a, b] = [Object.hasOwn(plan.airports, from), Object.hasOwn(plan.airports, to)];
  if (a && b) return place(from) === place(to) ? null : 'within';
  return a === b ? null : b ? 'in' : 'out';
}

/** Dates outside these are not part of this trip, such as the day it was booked. */
function windowFor(plan: TripPlan, kind: Kind): [string, string] {
  const [earliest, latest] = flightWindow(plan);
  if (kind === 'in') return [earliest, addDays(lastDay(plan), -1)];
  return kind === 'out' ? [addDays(firstDay(plan), 1), latest] : [firstDay(plan), lastDay(plan)];
}

/**
 * "Bangkok (BKK) Suvarnabhumi" is one mention, not three. But a return ticket
 * lists Bangkok twice on purpose, as the end of one flight and the start of the
 * next, so mentions with a flight number or a time between them stay apart.
 */
function dropRepeats(airports: Airport[], times: Mark[], flights: Mark[]): Airport[] {
  const kept: Airport[] = [];
  for (const a of airports) {
    const last = kept[kept.length - 1];
    const between = (marks: Mark[]) => marks.some((m) => m.at >= last!.end && m.end <= a.at);
    const repeat = last && place(last.code) === place(a.code) && !between(flights) && (a.isName || !between(times));
    if (!repeat) kept.push(a);
  }
  return kept;
}

/** The clock at the top of a phone screenshot is not a flight time. */
function dropStatusBar(text: string, times: Clock[], others: Mark[]): Clock[] {
  const firstLine = text.search(/\S/);
  const end = text.indexOf('\n', Math.max(0, firstLine));
  if (end === -1 || end - firstLine > 40) return times;
  const busy = others.some((o) => o.at < end);
  return busy ? times : times.filter((t) => t.at >= end);
}

interface Candidate extends TicketLeg {
  kind: Kind;
  to: string;
  score: number;
  uses: Mark[];
}

/** Travel agents' one-line format: "TG 324 W 12OCT DELBKK HK1 2355 0540+1". */
function readAgentLines(plan: TripPlan, text: string): Candidate[] {
  const found: Candidate[] = [];
  const pattern = /(?<![A-Z0-9])([A-Z0-9]{2})\s?(\d{1,4})\s+[A-Z]\s+(\d{1,2}(?:JAN|FEB|MAR|APR|MAY|JUN|JUL|AUG|SEP|OCT|NOV|DEC)(?:\d\d)?)\s+(?:\d\s?)?\*?([A-Z]{3})([A-Z]{3})\s+\S+\s+(\d{4})\s+(\d{4})\s?(\+1)?/g;
  for (const m of text.matchAll(pattern)) {
    const [from, to] = [m[4]!, m[5]!];
    const kind = kindOf(plan, from, to);
    const depDate = findDates(m[3]!, flightWindow(plan))[0]?.date;
    if (!kind || !depDate) continue;
    const clock = (hhmm: string) => `${hhmm.slice(0, 2)}:${hhmm.slice(2)}`;
    const overnight = Boolean(m[8]) || m[7]! < m[6]!;
    found.push({
      kind,
      date: kind === 'in' ? addDays(depDate, overnight ? 1 : 0) : depDate,
      time: clock(kind === 'in' ? m[7]! : m[6]!),
      flightNo: `${m[1]}${Number(m[2])}`,
      airport: kind === 'in' ? to : from,
      to,
      score: 100,
      uses: [{ at: m.index, end: m.index + m[0].length }],
    });
  }
  return found;
}

/** What is printed before, between and after one pair of airports. */
interface Around<T> {
  before: T[];
  between: T[];
  after: T[];
}
interface Pair {
  from: Airport;
  to: Airport;
  times: Around<Clock>;
  dates: Around<Day>;
  flights: Around<FlightNo>;
}

const lastOf = <T>(items: T[]): T | undefined => items[items.length - 1];

/**
 * Whether this ticket prints something above its routes rather than below them.
 * One flight on its own can look either way, so every flight gets a say.
 */
function printedFirst(around: Around<Mark>[]): boolean {
  const loose = around.filter((a) => a.between.length === 0);
  return loose.filter((a) => a.before.length > 0).length >= loose.filter((a) => a.after.length > 0).length;
}

/** The same question for times, which come in twos when they are not beside an airport. */
function timesPrintedFirst(pairs: Pair[]): boolean {
  const loose = pairs.map((p) => p.times).filter((t) => t.between.length === 0);
  return loose.filter((t) => t.before.length >= 2).length > loose.filter((t) => t.after.length >= 2).length;
}

/** Works out which time is the departure and which the arrival. */
function timesFor({ from, to, times: { before, between, after } }: Pair, timesFirst: boolean): [Clock | null, Clock | null] {
  if (between.length >= 2) return [between[0]!, lastOf(between)!]; // DEL 23:55 - 05:40 BKK
  if (between.length === 1) {
    const middle = between[0]!;
    const next = after[0] ?? null;
    const previous = lastOf(before) ?? null;
    const belongsToFrom = middle.role === 'out' || (middle.role !== 'in' && middle.at - from.end <= to.at - middle.end);
    if (belongsToFrom && (next || !previous)) return [middle, next]; // DEL 23:55 ... BKK 05:40
    if (previous) return [previous, middle]; // 23:55 DEL ... 05:40 BKK
    return belongsToFrom ? [middle, next] : [null, middle];
  }
  const pair = timesFirst ? before.slice(-2) : after.slice(0, 2);
  if (pair.length === 2) {
    // 23:55 - 05:40, above or below DEL - BKK
    return pair[0]!.role === 'in' && pair[1]!.role === 'out' ? [pair[1]!, pair[0]!] : [pair[0]!, pair[1]!];
  }
  const only = pair[0] ?? null;
  return only?.role === 'in' ? [null, only] : [only, null];
}

/** Works out the departure and arrival dates. The arrival is null when the ticket doesn't settle it. */
function datesFor(pair: Pair, dep: Clock | null, arr: Clock | null, datesFirst: boolean): [string | null, string | null] {
  const { before, between, after } = pair.dates;
  const overnight = Boolean(arr?.nextDay) || Boolean(dep && arr && arr.time < dep.time);
  const fits = (a: Day | undefined, b: Day | undefined): a is Day => {
    if (!a || !b) return false;
    const sameDay = b.date === a.date;
    const dayAfter = b.date === addDays(a.date, 1);
    return dep && arr ? (overnight ? dayAfter : sameDay) : sameDay || dayAfter;
  };
  // Two dates, one for each end of the flight.
  if (between.length >= 2 && fits(between[0], lastOf(between))) return [between[0]!.date, lastOf(between)!.date];
  if (fits(between[0], after[0])) return [between[0]!.date, after[0]!.date];
  if (fits(lastOf(before), between[0])) return [lastOf(before)!.date, between[0]!.date];
  // One date: the day it departs.
  const only = between[0] ?? (datesFirst ? lastOf(before) ?? after[0] : after[0] ?? lastOf(before));
  if (!only) return [null, null];
  return [only.date, arr ? addDays(only.date, overnight ? 1 : 0) : null];
}

function readPairs(plan: TripPlan, airports: Airport[], times: Clock[], dates: Day[], flights: FlightNo[], length: number): Candidate[] {
  const pairs = airports.slice(0, -1).flatMap((from, i): Pair[] => {
    const to = airports[i + 1]!;
    if (!kindOf(plan, from.code, to.code)) return [];
    const start = airports[i - 1]?.end ?? 0;
    const stop = airports[i + 2]?.at ?? length;
    const around = <T extends Mark>(items: T[]): Around<T> => ({
      before: items.filter((x) => x.at >= start && x.end <= from.at),
      between: items.filter((x) => x.at >= from.end && x.end <= to.at),
      after: items.filter((x) => x.at >= to.end && x.end <= stop),
    });
    return [{ from, to, times: around(times), dates: around(dates), flights: around(flights) }];
  });
  const timesFirst = timesPrintedFirst(pairs);
  const datesFirst = printedFirst(pairs.map((p) => p.dates));
  const flightsFirst = printedFirst(pairs.map((p) => p.flights));

  return pairs.flatMap((pair) => {
    const [dep, arr] = timesFor(pair, timesFirst);
    return toCandidate(plan, pair, dep, arr, datesFor(pair, dep, arr, datesFirst), flightsFirst);
  });
}

function toCandidate(
  plan: TripPlan,
  { from, to, flights: { before, between, after } }: Omit<Pair, 'times' | 'dates'>,
  dep: Clock | null,
  arr: Clock | null,
  [depDate, arrDate]: [string | null, string | null],
  flightsFirst: boolean,
): Candidate[] {
  const kind = kindOf(plan, from.code, to.code)!;
  const [earliest, latest] = windowFor(plan, kind);
  if (!depDate) return []; // no date near this trip: some other journey
  const date = kind === 'in' ? arrDate : depDate;
  const time = (kind === 'in' ? arr : dep)?.time ?? null;
  if (date && (date < earliest || date > latest)) return [];
  if (kind === 'within' && !time) return []; // two places near each other may just be an address
  const flight = between[0] ?? (flightsFirst ? lastOf(before) ?? after[0] : after[0] ?? lastOf(before));
  return [
    {
      kind,
      date,
      time,
      flightNo: flight?.no ?? null,
      airport: kind === 'in' ? to.code : from.code,
      to: to.code,
      score: (date ? 30 : 0) + (dep && arr ? 30 : time ? 12 : 0) + (flight ? 15 : 0),
      uses: [dep, arr].filter((x): x is Clock => x !== null),
    },
  ];
}

// ---------- Airports printed beside their own time ----------

/** One end of a flight: "HYD 01:10", "06:25 BKK", or a time on one line and its airport on the next. */
interface End extends Mark {
  airport: Airport;
  clock: Clock;
  date: string | null;
}

interface Line extends Mark {
  airports: Airport[];
  times: Clock[];
  dates: Day[];
}

function toLines(text: string, airports: Airport[], times: Clock[], dates: Day[]): Line[] {
  let at = 0;
  return text.split('\n').map((content) => {
    const line = { at, end: at + content.length };
    at = line.end + 1;
    const inside = <T extends Mark>(marks: T[]) => marks.filter((m) => m.at >= line.at && m.at < line.end);
    // "07:20 Bangkok, Suvarnabhumi" names one airport twice.
    const named = inside(airports).filter((a, i, all) => i === 0 || place(all[i - 1]!.code) !== place(a.code));
    return { ...line, airports: named, times: inside(times), dates: inside(dates) };
  });
}

function findEnds(lines: Line[]): End[] {
  const ends: End[] = [];
  for (const line of lines) {
    const n = line.airports.length;
    if (n === 0 || n > 2 || n !== line.times.length) continue;
    line.airports.forEach((airport, i) => {
      const date = line.dates.length === n ? line.dates[i]!.date : null;
      ends.push({ airport, clock: line.times[i]!, date, at: line.at, end: line.end });
    });
  }
  if (ends.length > 0) return ends;

  // A time on one line with its airport on the next, or the other way round. Go with the arrangement seen most.
  const single = lines.filter((l) => l.airports.length + l.times.length > 0);
  const stacked = (timeFirst: boolean): End[] =>
    lines.slice(0, -1).flatMap((upper, i) => {
      const lower = lines[i + 1]!;
      const [t, a] = timeFirst ? [upper, lower] : [lower, upper];
      const fits = t.times.length === 1 && t.airports.length === 0 && a.airports.length === 1 && a.times.length === 0;
      return fits ? [{ airport: a.airports[0]!, clock: t.times[0]!, date: (t.dates[0] ?? a.dates[0])?.date ?? null, at: upper.at, end: lower.end }] : [];
    });
  const [above, below] = [stacked(true), stacked(false)];
  if (above.length !== below.length) return above.length > below.length ? above : below;
  // A heading can make both fit. Headings come first, so the last thing printed decides.
  return lastOf(single)?.airports.length ? above : below;
}

function readEnds(plan: TripPlan, text: string, airports: Airport[], times: Clock[], dates: Day[], flights: FlightNo[]): Candidate[] {
  const ends = findEnds(toLines(text, airports, times, dates));
  const found: [End, End][] = [];
  for (let i = 0; i + 1 < ends.length; i += 1) {
    const [a, b] = [ends[i]!, ends[i + 1]!];
    if (place(a.airport.code) === place(b.airport.code) || a.clock.role === 'in' || b.clock.role === 'out') continue;
    if (a.date && b.date && b.date !== a.date && b.date !== addDays(a.date, 1)) continue; // two flights, not one
    found.push([a, b]);
    i += 1; // both ends are used up
  }

  const arounds = found.map(([a, b], i) => {
    const start = found[i - 1]?.[1].end ?? 0;
    const stop = found[i + 1]?.[0].at ?? text.length;
    return <T extends Mark>(marks: T[]): Around<T> => ({
      before: marks.filter((m) => m.at >= start && m.end <= a.at),
      between: marks.filter((m) => m.at >= a.at && m.end <= b.end),
      after: marks.filter((m) => m.at >= b.end && m.end <= stop),
    });
  });
  const datesFirst = printedFirst(arounds.map((around) => around(dates)));
  const flightsFirst = printedFirst(arounds.map((around) => around(flights)));

  return found.flatMap(([a, b], i) => {
    if (!kindOf(plan, a.airport.code, b.airport.code)) return []; // a connection on the way
    const pair: Pair = { from: a.airport, to: b.airport, times: { before: [], between: [], after: [] }, dates: arounds[i]!(dates), flights: arounds[i]!(flights) };
    const own: [string | null, string | null] | null = a.date && b.date ? [a.date, b.date] : null;
    return toCandidate(plan, pair, a.clock, b.clock, own ?? datesFor(pair, a.clock, b.clock, datesFirst), flightsFirst);
  });
}

const strip = ({ date, time, flightNo, airport }: Candidate): TicketLeg => ({ date, time, flightNo, airport });

export function readTicketText(plan: TripPlan, raw: string): TicketReading {
  const text = tidy(raw);
  const mentions = findAirports(text);
  const dates = findDates(text, flightWindow(plan));
  const flights = findFlightNos(text);
  const times = dropStatusBar(text, findTimes(text), [...mentions, ...dates, ...flights]);
  const airports = dropRepeats(mentions, times, flights);

  const sure = readEnds(plan, text, mentions, times, dates, flights);
  const others = sure.length > 0 ? sure : readPairs(plan, airports, times, dates, flights, text.length);
  const candidates = [...readAgentLines(plan, text), ...others].sort((a, b) => b.score - a.score);
  const picked: Candidate[] = [];
  for (const c of candidates) {
    const legTaken = picked.some((p) => p.kind === c.kind);
    // One printed time cannot be both an arrival and a departure: the better match keeps it.
    const reused = picked.some((p) => p.uses.some((u) => c.uses.some((v) => u.at < v.end && v.at < u.end)));
    if (!legTaken && !reused && (c.date || c.time || c.flightNo)) picked.push(c);
  }
  const [into, out, within] = (['in', 'out', 'within'] as const).map((kind) => picked.find((p) => p.kind === kind));
  return { in: into ? strip(into) : null, out: out ? strip(out) : null, within: within ? { ...strip(within), to: within.to } : null };
}

/** The same ticket can be read more than one way. Takes each flight from whichever reading found the most. */
export function fullest(readings: readonly TicketReading[]): TicketReading {
  const found = (leg: TicketLeg | null) => (leg ? 1 + [leg.date, leg.time, leg.flightNo].filter(Boolean).length : 0);
  const pick = <K extends keyof TicketReading>(kind: K): TicketReading[K] =>
    readings.map((r) => r[kind]).reduce((best, next) => (found(next) > found(best) ? next : best), null as TicketReading[K]);
  return { in: pick('in'), out: pick('out'), within: pick('within') };
}

/** True once there is nothing left to gain from trying to read it another way. */
export const isComplete = (r: TicketReading): boolean => {
  const legs = [r.in, r.out, r.within].filter((leg) => leg !== null);
  return legs.length > 0 && legs.every((leg) => leg.date && leg.time && leg.flightNo);
};
