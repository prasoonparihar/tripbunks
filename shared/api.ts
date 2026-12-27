/** What the Worker sends to the site. */
import type { TripPlan } from './itinerary';
import type { Rate } from './money';
import type { ArrivalChoice, CityId, Need, Sharing, Stay, Traveller, Vote } from './types';

export interface Prefs {
  sharing: Sharing;
  note: string;
  /** Ids of the checklist items they have ticked. */
  done: string[];
}

export interface TicketInfo {
  id: string;
  mime: string;
  bytes: number;
}

export interface PersonView extends Traveller {
  /** Everyone can see who the admins are. */
  admin: boolean;
  /** Someone has picked this name and set a PIN. */
  claimed: boolean;
  /** Their PIN was reset, so they need an admin's one-time code to choose a new one. */
  resetting: boolean;
  steps: { flights: boolean; nights: boolean; prefs: boolean };
  /** Only sent to the person themselves and to admins. */
  private: { prefs: Prefs | null; tickets: TicketInfo[]; locked: boolean; /** Times in a row that wrong PINs have locked this name. */ lockouts: number } | null;
}

/** What people need to find and pay for a booked stay. */
export interface Booking {
  /** In the currency the group settles in. */
  paid: number | null;
  /** The booking site's own invitation for guests. Anyone who opens it can join, so it is private. */
  joinUrl: string | null;
  /** The exact address, or a link to it on a map. */
  address: string | null;
  checkIn: string | null;
  checkOut: string | null;
  note: string | null;
}

export interface StopState {
  city: CityId;
  startCount: number;
  bookedBy: string | null;
  chosenStayId: string | null;
  /** How many people the booking was made for. Null until it is booked. */
  bookedCount: number | null;
  /** Only sent to approved people who have signed in, and to admins. */
  booking: Booking | null;
}

export interface TripState {
  plan: TripPlan;
  /** Goes up with every change to the plan. */
  version: number;
  people: PersonView[];
  stays: Stay[];
  /** Taken off the list by an admin. Only sent to admins. */
  hiddenStays: Stay[];
  stops: StopState[];
  votes: Vote[];
  replyBy: string;
  bookBy: string;
  /** Null while it isn't known, or when prices are already in the currency the group settles in. */
  rate: Rate | null;
  me: string | null;
  /** Whether you are an admin on this device. */
  admin: boolean;
  /** Whether the owner's link was opened here in the last hour, so you may become an admin. */
  owner: boolean;
}

/** One line of what admins changed. */
export interface Activity {
  id: number;
  at: number;
  who: string;
  what: string;
}

export interface FlightBody {
  date: string;
  time: string | null;
  flightNo: string | null;
  airport: string | null;
  source: 'typed' | 'ticket';
}

export interface NightsBody {
  answers: Record<string, Need>;
  arrivalChoice: ArrivalChoice | null;
}

export interface ApiProblem {
  error: string;
  fields?: Record<string, string>;
}

/** Until someone is an admin, the group link says the trip isn't ready. A trip people already use stays open. */
export const isReady = (people: readonly PersonView[]): boolean => people.some((p) => p.admin || p.claimed);

export const isFinished = (p: PersonView): boolean => p.steps.flights && p.steps.nights && p.steps.prefs;

export const MAX_TICKET_BYTES = 10 * 1024 * 1024;
export const MAX_TICKETS_EACH = 4;
export const MAX_NOTE = 300;

/** A web address that is safe to use as a link: https only, never javascript or data. */
export function isWebLink(text: string): boolean {
  try {
    return new URL(text).protocol === 'https:' && text.length <= 600;
  } catch {
    return false;
  }
}
