/** What a trip is: its places, nights and airports. Every rule takes one of these, so none of them knows a real place. */
import type { CityId } from './types';

export interface Stop {
  city: CityId;
  name: string;
  checkIn: string;
  checkOut: string;
  /** Which photos to show: public/photos/<picture>-card.webp and so on. */
  picture: string;
}

/** A flight, train or bus the whole group takes from one place to the next. */
export interface Together {
  date: string;
  /** A flight number, or any name: "the 09:40 train". */
  flightNo: string;
  /** Airport codes, or place names. */
  from: string;
  to: string;
  fromCity: CityId;
  toCity: CityId;
  leaves: string;
  lands: string;
  beThereBy: string | null;
  setOffBy: string | null;
}

export interface ChecklistItem {
  id: string;
  label: string;
  hint: string;
  /** An https address for more, or null. */
  link: string | null;
}

/** This item ticks itself when someone's ticket shows the journey the group takes together. */
export const TOGETHER_ITEM = 'group-journey';

/** Never changed once made: a new version of a trip is a new object. */
export interface TripPlan {
  name: string;
  /** In order, with no gaps. Each night belongs to one place. */
  stops: readonly Stop[];
  /** Airports people may use, and the place on the route each one serves. */
  airports: Readonly<Record<string, { name: string; city: CityId | null }>>;
  /** Where someone arrives if they don't say. Null when that can't be assumed. */
  arrivesIn: CityId | null;
  together: Together | null;
  /** What stays are priced in, and what the group settles in. Often the same. */
  priceCurrency: string;
  payCurrency: string;
  /** Things for each person to tick off before they go. */
  checklist: readonly ChecklistItem[];
  /** The most each person wants to pay a night, in the smallest coin of the price currency. */
  budgetEachPerNight: number | null;
}

/** Moves a YYYY-MM-DD date by whole days. No time zone is involved. */
export function addDays(date: string, days: number): string {
  const [y, m, d] = date.split('-').map(Number) as [number, number, number];
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

export function nightsOf(stop: Stop): string[] {
  const nights: string[] = [];
  for (let day = stop.checkIn; day < stop.checkOut; day = addDays(day, 1)) nights.push(day);
  return nights;
}

const knownNights = new WeakMap<TripPlan, readonly string[]>();

/** Every evening of the trip. Worked out once per plan, because every rule asks for it. */
export function nightsOfTrip(plan: TripPlan): readonly string[] {
  const nights = knownNights.get(plan) ?? plan.stops.flatMap(nightsOf);
  knownNights.set(plan, nights);
  return nights;
}

export const firstDay = (plan: TripPlan): string => plan.stops[0]!.checkIn;
export const lastDay = (plan: TripPlan): string => plan.stops[plan.stops.length - 1]!.checkOut;

/** Every calendar day of the trip: the nights, and the day everyone leaves. */
export const daysOf = (plan: TripPlan): string[] => [...nightsOfTrip(plan), lastDay(plan)];

/** Ticket files are deleted a week after everyone leaves. */
export const ticketsDeletedOn = (plan: TripPlan): string => addDays(lastDay(plan), 7);

/** Flights are accepted from the day before the trip to the day after it. */
export const flightWindow = (plan: TripPlan): [string, string] => [addDays(firstDay(plan), -1), addDays(lastDay(plan), 1)];

/** Whether anyone flies on this trip. Without airports, people just arrive and leave. */
export const hasFlights = (plan: TripPlan): boolean => Object.keys(plan.airports).length > 0;

export function stopFor(plan: TripPlan, city: CityId): Stop {
  const stop = plan.stops.find((s) => s.city === city);
  if (!stop) throw new RangeError(`${city} is not on this trip`);
  return stop;
}

export function cityOn(plan: TripPlan, night: string): CityId {
  const stop = plan.stops.find((s) => s.checkIn <= night && night < s.checkOut);
  if (!stop) throw new RangeError(`${night} is not a night of this trip`);
  return stop.city;
}
