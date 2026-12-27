/** The made-up demo trip. Its people and stays are in seed/trip.json. */
import type { TripPlan } from './itinerary';

export const DEMO: TripPlan = {
  name: 'Thailand',
  stops: [
    { city: 'bangkok', name: 'Bangkok', checkIn: '2027-10-13', checkOut: '2027-10-14', picture: 'bangkok' },
    { city: 'pattaya', name: 'Pattaya', checkIn: '2027-10-14', checkOut: '2027-10-16', picture: 'pattaya' },
    { city: 'phuket', name: 'Phuket', checkIn: '2027-10-16', checkOut: '2027-10-19', picture: 'phuket' },
  ],
  airports: {
    BKK: { name: 'Bangkok Suvarnabhumi', city: 'bangkok' },
    DMK: { name: 'Bangkok Don Mueang', city: 'bangkok' },
    HKT: { name: 'Phuket', city: 'phuket' },
    UTP: { name: 'U-Tapao, near Pattaya', city: 'pattaya' },
    KBV: { name: 'Krabi', city: null },
    USM: { name: 'Koh Samui', city: null },
    CNX: { name: 'Chiang Mai', city: null },
  },
  arrivesIn: 'bangkok',
  // The number and times are made up.
  together: {
    date: '2027-10-16',
    flightNo: 'FD3001',
    from: 'DMK',
    to: 'HKT',
    fromCity: 'pattaya',
    toCity: 'phuket',
    leaves: '14:10',
    lands: '15:35',
    beThereBy: '12:10',
    setOffBy: '09:40',
  },
  budgetEachPerNight: 150_000,
};
