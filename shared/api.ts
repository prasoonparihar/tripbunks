/** What the Worker sends to the site. */
import type { TripPlan } from './itinerary';
import type { Rate } from './money';
import type { Talk, Update } from './talk';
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
  id: string;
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
  /** The secret part of the group link, for sending to others. Null until you are approved. */
  link: string | null;
  /** Nobody can change anything until an admin opens it again. */
  archived: boolean;
  /** While you are not signed in to this trip: who you are on this phone's other trips. */
  joinAs: JoinAs[];
  /** Newest first. Like the three below, only sent to approved people who have signed in. */
  updates: Update[];
  newUpdate: boolean;
  /** The WhatsApp group's invite link. */
  chat: string | null;
  talk: Talk[];
  /** Whether the owner's link was opened here in the last hour, so you may become an admin. */
  owner: boolean;
}

/** Someone signed in to another trip on this phone. They can join without a new PIN. */
export interface JoinAs {
  /** Their place on that other trip. */
  from: string;
  name: string;
  /** Their place on this trip, if an admin has already added them. */
  here: string | null;
}

/** A trip this phone can open. */
export interface TripCard {
  id: string;
  /** Opens it: /t/<code> */
  code: string;
  name: string;
  first: string;
  last: string;
  picture: string;
  /** What this trip calls you. */
  me: string;
  admin: boolean;
  archived: boolean;
  /** The time it will be erased, if an admin has deleted it. Only admins still see it. */
  erasedAt: number | null;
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
export const MAX_OPEN_TRIPS = 10;
export const MAX_TRIPS = 50;

/** A web address that is safe to use as a link: https only, never javascript or data. */
export function isWebLink(text: string): boolean {
  try {
    return new URL(text).protocol === 'https:' && text.length <= 600;
  } catch {
    return false;
  }
}

/** What the site's owner sees after the setup password. */
export interface SiteState {
  /** Opens the first trip, or the form for making it. */
  code: string;
  trips: { id: string; name: string; code: string; archived: boolean }[];
}
