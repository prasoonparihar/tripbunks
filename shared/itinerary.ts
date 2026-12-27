import type { CityId } from './types';

export interface Stop {
  city: CityId;
  name: string;
  checkIn: string;
  checkOut: string;
}

/** The group's route. Each night belongs to one city. */
export const STOPS: readonly Stop[] = [
  { city: 'bangkok', name: 'Bangkok', checkIn: '2027-10-13', checkOut: '2027-10-14' },
  { city: 'pattaya', name: 'Pattaya', checkIn: '2027-10-14', checkOut: '2027-10-16' },
  { city: 'phuket', name: 'Phuket', checkIn: '2027-10-16', checkOut: '2027-10-19' },
];

/** The flight everyone takes together. The number and times are made up. */
export const GROUP_FLIGHT = {
  date: '2027-10-16',
  flightNo: 'FD3001',
  from: 'DMK',
  to: 'HKT',
  leaves: '14:10',
  lands: '15:35',
  /** Two hours before take-off. */
  beThereBy: '12:10',
  /** About 150 km from Pattaya: 1 h 40 min on a clear road, so allow 2 h 30 min. */
  leavePattayaBy: '09:40',
} as const;

/** Flights are accepted from the day before the trip to the day after it. */
export const EARLIEST_FLIGHT = '2027-10-12';
export const LATEST_FLIGHT = '2027-10-20';

/** Thai airports, and the city on our route each one serves. */
export const THAI_AIRPORTS: Readonly<Record<string, { name: string; city: CityId | null }>> = {
  BKK: { name: 'Bangkok Suvarnabhumi', city: 'bangkok' },
  DMK: { name: 'Bangkok Don Mueang', city: 'bangkok' },
  HKT: { name: 'Phuket', city: 'phuket' },
  UTP: { name: 'U-Tapao, near Pattaya', city: 'pattaya' },
  KBV: { name: 'Krabi', city: null },
  USM: { name: 'Koh Samui', city: null },
  CNX: { name: 'Chiang Mai', city: null },
};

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

/** The evenings of the trip: 13 to 18 October. */
export const NIGHTS: readonly string[] = STOPS.flatMap(nightsOf);

/** The calendar days of the trip: 13 to 19 October. */
export const DAYS: readonly string[] = [...NIGHTS, addDays(NIGHTS[NIGHTS.length - 1]!, 1)];

export function stopFor(city: CityId): Stop {
  return STOPS.find((s) => s.city === city)!;
}

export function cityOn(night: string): CityId {
  const stop = STOPS.find((s) => s.checkIn <= night && night < s.checkOut);
  if (!stop) throw new RangeError(`${night} is not a night of this trip`);
  return stop.city;
}
