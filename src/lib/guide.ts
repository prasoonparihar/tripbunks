/** For the demo trip only. Public facts about getting to a place and finding your way around. Nothing about our own booking belongs here. */
import type { CityId } from '../../shared/types';

export interface Guide {
  from: string;
  /** What to search for on a map until the exact address is known. */
  area: string;
  steps: { time: string; text: string }[];
  rides: { name: string; text: string; satang: [number, number] }[];
  tips: string[];
  /** The way home: how long before a flight to set off, and why. */
  home: { leave: string; airport: string; minutes: number; why: string };
  nearby: { name: string; query: string }[];
}

/** Checked 25 December 2026 against two Phuket transport guides. Prices are for the whole vehicle. */
export const GUIDES: Partial<Record<CityId, Guide>> = {
  phuket: {
    from: 'Phuket International Airport',
    area: 'Patong, Phuket, Thailand',
    steps: [
      { time: '15:35', text: 'Land at Phuket airport' },
      { time: '17:15', text: 'About when you reach the villa. It is 35 km, and evening traffic can make that 1 h 15 min' },
    ],
    rides: [
      { name: 'Minivan', text: 'Book it ahead and say you are 8 people with luggage. Some only fit 6 with bags', satang: [120_000, 150_000] },
      { name: 'Taxi, Grab or Bolt', text: 'Up to 4 people a car. The official taxi counter is in the arrivals hall', satang: [57_000, 100_000] },
    ],
    tips: ['Walk past anyone offering a ride before you reach the counter.', 'Say no if the driver wants to stop at a tour office.'],
    home: { leave: 'Patong', airport: 'HKT', minutes: 75 + 180, why: 'That allows 1 h 15 min on the road and 3 hours at the airport.' },
    nearby: [
      { name: 'Patong Beach', query: 'Patong Beach, Phuket' },
      { name: 'Bangla Road', query: 'Bangla Road, Patong, Phuket' },
      { name: 'Jungceylon mall', query: 'Jungceylon, Patong, Phuket' },
      { name: 'Supermarkets', query: 'supermarket near Patong, Phuket' },
      { name: 'Pharmacies', query: 'pharmacy near Patong, Phuket' },
    ],
  },
};

export const mapSearch = (query: string): string => `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query)}`;

export const mapRoute = (from: string, to: string): string =>
  `https://www.google.com/maps/dir/?api=1&origin=${encodeURIComponent(from)}&destination=${encodeURIComponent(to)}&travelmode=driving`;
