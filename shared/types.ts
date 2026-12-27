/** Types shared by the Worker, the site and the tests. */

export type CityId = 'bangkok' | 'pattaya' | 'phuket';
export type Need = 'in' | 'maybe' | 'out';
export type Leg = 'in' | 'out';

/** Where a flight's details came from, weakest first. */
export type FlightSource = 'sheet' | 'typed' | 'ticket';

/**
 * Dates and times are Thai local wall-clock text, exactly as printed on the
 * ticket. They are never converted between time zones.
 */
export interface Flight {
  date: string; // YYYY-MM-DD
  time: string | null; // HH:MM, or null while it is missing
  flightNo: string | null;
  airport: string | null; // the Thai airport: where they land, or where they leave from
  source: FlightSource;
}

/** What someone landing on the 14th or later wants on the night they land. */
export type ArrivalChoice = 'straight' | 'rest' | 'bangkok' | 'late-ride';

export interface NightAnswer {
  night: string;
  answer: Need;
  by: 'self' | 'organiser';
}

export interface Traveller {
  id: string;
  name: string;
  /** What the original sheet said. Null for people added later. */
  sheet: { in: Flight; out: Flight } | null;
  /** What the person confirmed. Null until they do. */
  confirmed: { in: Flight | null; out: Flight | null };
  answers: NightAnswer[];
  arrivalChoice: ArrivalChoice | null;
  /** True once they have pressed "These are right" on their nights. */
  nightsConfirmed: boolean;
  /** False while someone who added themselves waits for the organiser. */
  approved: boolean;
}

export type Sharing = 'double' | 'own-bed' | 'own-room';
export type VoteValue = 'love' | 'happy' | 'no';

export interface Vote {
  personId: string;
  stayId: string;
  value: VoteValue;
}

export interface Stay {
  id: string;
  city: CityId;
  name: string;
  area: string;
  url: string;
  sleeps: number;
  doubleBeds: number;
  singleBeds: number;
  bedNote: string;
  /** Listed price for each night of our stay, in satang. Null means "to check". */
  rates: (number | null)[];
  /** A real quote for the whole stay, typed in by the organiser, in satang. */
  quote: number | null;
  minNights: number;
  checkedOn: string;
  goodToKnow: string[];
  watchOut: string[];
}
