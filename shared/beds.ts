/**
 * The bed rule: works out who needs a bed, on which night and in which city,
 * from landing and leaving times. A person's own answer always wins, then their
 * confirmed flights, then the original sheet.
 */
import { addDays, cityOn, firstDay, nightsOfTrip, stopFor, type TripPlan } from './itinerary';
import type { CityId, Flight, Leg, Need, Traveller } from './types';

/** Landing or leaving before this belongs to the night before. */
export const SMALL_HOURS_END = '06:00';
/** Landing before this means the room is probably not ready. Rooms usually open at 14:00. */
export const EARLY_CHECK_IN_BEFORE = '12:00';
/** Landing from this time is too late to assume they will travel on to the next city. */
export const LATE_LANDING_FROM = '20:00';

export type Why =
  | 'answer' // they told us
  | 'organiser' // an admin set it
  | 'before-landing'
  | 'after-leaving'
  | 'lands-elsewhere' // lands in a place the group hasn't reached yet
  | 'staying' // there that night
  | 'no-flights'; // nothing to go on yet

export type Flag =
  | 'early-check-in'
  | 'landing-time-missing'
  | 'leaving-time-missing'
  | 'lands-before-trip'
  | 'no-landing'
  | 'no-leaving';

export type Question =
  | 'arrival-choice' // lands where the group no longer is: straight on, rest first, or a bed there? Has a default.
  | 'late-arrival' // the same, but late: a bed there or a late ride? Has no default.
  | 'last-bed' // leaves in the small hours: still want the bed the evening before?
  | 'outside-flights'; // asked for a bed on a night they are not there

export interface NightPlan {
  night: string;
  city: CityId;
  need: Need;
  confirmed: boolean;
  why: Why;
}

export interface TravellerPlan {
  nights: NightPlan[];
  flags: Flag[];
  questions: { kind: Question; night: string }[];
}

/** The flight we currently believe: confirmed if there is one, otherwise the sheet's. */
export function currentFlight(person: Traveller, leg: Leg): Flight | null {
  return person.confirmed[leg] ?? person.sheet?.[leg] ?? null;
}

/** Whether the group sleeps somewhere new that night, and isn't travelling there together: others can join from where they land. */
const movesOn = (plan: TripPlan, night: string): boolean => stopFor(plan, cityOn(plan, night)).checkIn === night && plan.together?.date !== night;

/** The first night someone needs a bed, given when they land. */
export function firstNightAfter(landing: Flight): string {
  return landing.time !== null && landing.time < SMALL_HOURS_END ? addDays(landing.date, -1) : landing.date;
}

/** The place on the route where someone lands, or null when it isn't near any of them. */
export function landsIn(plan: TripPlan, flight: Flight | null): CityId | null {
  return flight?.airport ? (plan.airports[flight.airport]?.city ?? null) : plan.arrivesIn;
}

/** The place someone lands in when the group has already moved on from it. */
export function landsBehind(plan: TripPlan, person: Traveller): CityId | null {
  const landing = currentFlight(person, 'in');
  const first = landing && firstNightAfter(landing);
  const place = landsIn(plan, landing);
  if (!first || !place || !nightsOfTrip(plan).includes(first)) return null;
  return cityOn(plan, first) !== place && stopFor(plan, place).checkIn <= first ? place : null;
}

export function planFor(plan: TripPlan, person: Traveller): TravellerPlan {
  const landing = currentFlight(person, 'in');
  const leaving = currentFlight(person, 'out');
  const flags: Flag[] = [];
  const questions: TravellerPlan['questions'] = [];

  const first = landing ? firstNightAfter(landing) : null;
  const allNights = nightsOfTrip(plan);
  const place = landsIn(plan, landing);
  const firstCity = first && allNights.includes(first) ? cityOn(plan, first) : null;
  const leavesInSmallHours = leaving?.time != null && leaving.time < SMALL_HOURS_END;
  const lastNight = leaving ? addDays(leaving.date, -1) : null;

  if (!landing) flags.push('no-landing');
  else {
    if (landing.time === null) flags.push('landing-time-missing');
    if (first! < firstDay(plan)) flags.push('lands-before-trip');
    const { time } = landing;
    if (time !== null && time >= SMALL_HOURS_END && time < EARLY_CHECK_IN_BEFORE && firstCity === place) {
      flags.push('early-check-in');
    }
  }
  if (!leaving) flags.push('no-leaving');
  else if (leaving.time === null) flags.push('leaving-time-missing');

  const behind = landsBehind(plan, person);
  const landsLate = behind !== null && landing!.time !== null && landing!.time >= LATE_LANDING_FROM;
  const choice = person.arrivalChoice;
  let lateUnanswered = false;
  if (landsLate) {
    lateUnanswered = choice !== 'near' && choice !== 'late-ride';
    if (lateUnanswered) questions.push({ kind: 'late-arrival', night: first! });
  } else if (behind !== null && movesOn(plan, first!) && choice !== 'straight' && choice !== 'rest' && choice !== 'near') {
    questions.push({ kind: 'arrival-choice', night: first! });
  }

  const nights = allNights.map((night): NightPlan => {
    const city = behind !== null && night === first && choice === 'near' ? behind : cityOn(plan, night);

    let need: Need;
    let why: Why;
    let confirmed: boolean;
    if (!landing || !leaving) {
      [need, why, confirmed] = ['out', 'no-flights', false];
    } else if (night < first!) {
      [need, why, confirmed] = ['out', 'before-landing', person.confirmed.in !== null || person.nightsConfirmed];
    } else if (night >= leaving.date) {
      [need, why, confirmed] = ['out', 'after-leaving', person.confirmed.out !== null || person.nightsConfirmed];
    } else if (place !== null && city !== place && night < stopFor(plan, place).checkIn) {
      [need, why, confirmed] = ['out', 'lands-elsewhere', person.confirmed.in !== null || person.nightsConfirmed];
    } else {
      [need, why, confirmed] = ['in', 'staying', person.nightsConfirmed];
    }

    const answer = person.answers.find((a) => a.night === night);
    if (answer) {
      const isOutside = why === 'before-landing' || why === 'after-leaving';
      if (isOutside && answer.answer !== 'out' && answer.by === 'self') questions.push({ kind: 'outside-flights', night });
      return {
        night,
        city,
        need: answer.answer,
        why: answer.by === 'organiser' ? 'organiser' : 'answer',
        confirmed: answer.answer !== 'maybe',
      };
    }

    if (need === 'in' && leavesInSmallHours && night === lastNight) {
      questions.push({ kind: 'last-bed', night });
      confirmed = false;
    }
    if (need === 'in' && lateUnanswered && night === first) confirmed = false;
    return { night, city, need, why, confirmed };
  });

  return { nights, flags, questions };
}

/** People who count towards beds, costs and votes. A name someone just added doesn't, until an admin approves it. */
export const approvedOnly = <T extends Traveller>(people: readonly T[]): T[] => people.filter((p) => p.approved);

/** The same person as the original sheet had them, before any answers. */
function asInSheet(person: Traveller): Traveller {
  return { ...person, confirmed: { in: null, out: null }, answers: [], arrivalChoice: null, nightsConfirmed: false };
}

export interface NightCount {
  night: string;
  city: CityId;
  /** Beds to book for. */
  beds: number;
  /** People who have confirmed they need a bed. */
  confirmed: number;
  /** People who said they are not sure. */
  unsure: number;
  /** People who have not confirmed this night either way. */
  waiting: number;
}

/**
 * How many beds to book for each night.
 *
 * An admin sets a starting number per city, which can differ from the
 * sheet: 6 for a place when the sheet has 8. That gap is an assumption about
 * people who have not replied, so it shrinks as they do. The result never drops
 * below the people confirmed, never rises above the people who could still
 * come, and is exact once everyone has replied.
 */
export function headcounts(plan: TripPlan, people: Traveller[], start: Readonly<Record<CityId, number>>): NightCount[] {
  const now = approvedOnly(people).map((person) => ({ mine: planFor(plan, person), sheet: person.sheet ? planFor(plan, asInSheet(person)) : null }));

  return nightsOfTrip(plan).flatMap((night, i): NightCount[] => {
    const city = cityOn(plan, night);
    const rows = now.map(({ mine, sheet }) => {
      const tonight = mine.nights[i]!;
      return {
        needsBed: tonight.need !== 'out',
        city: tonight.city,
        here: tonight.city === city,
        unsure: tonight.need === 'maybe',
        settled: tonight.confirmed,
        inSheet: sheet?.nights[i]!.need === 'in',
      };
    });

    const here = rows.filter((r) => r.needsBed && r.here);
    const notHere = rows.filter((r) => !(r.needsBed && r.here));
    const gap = (start[city] ?? 0) - rows.filter((r) => r.inSheet).length;
    let beds = here.length;
    if (gap < 0) {
      const alreadyOut = notHere.filter((r) => r.inSheet && r.settled).length;
      beds -= Math.min(Math.max(0, -gap - alreadyOut), here.filter((r) => !r.settled).length);
    } else if (gap > 0) {
      const alreadyIn = here.filter((r) => !r.inSheet && r.settled).length;
      beds += Math.min(Math.max(0, gap - alreadyIn), notHere.filter((r) => !r.settled).length);
    }

    const counts: NightCount[] = [
      {
        night,
        city,
        beds,
        confirmed: here.filter((r) => r.settled).length,
        unsure: here.filter((r) => r.unsure).length,
        waiting: rows.filter((r) => !r.settled).length,
      },
    ];

    // Anyone sleeping away from the group, such as near the airport after a late landing.
    const elsewhere = rows.filter((r) => r.needsBed && !r.here);
    for (const other of new Set(elsewhere.map((r) => r.city))) {
      const away = elsewhere.filter((r) => r.city === other);
      counts.push({
        night,
        city: other,
        beds: away.length,
        confirmed: away.filter((r) => r.settled).length,
        unsure: away.filter((r) => r.unsure).length,
        waiting: away.filter((r) => !r.settled).length,
      });
    }
    return counts;
  });
}

/** The nightly bed counts for the group's own stay in one city. */
export function bedsFor(plan: TripPlan, city: CityId, counts: NightCount[]): number[] {
  return counts.filter((c) => c.city === city && cityOn(plan, c.night) === city).map((c) => c.beds);
}
