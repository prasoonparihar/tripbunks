import type { TripPlan } from '../shared/itinerary';
import { readTicketText } from '../shared/ticket';

// The reader needs to know the trip, so it can tell "there" from "home".
const plan: TripPlan = {
  name: 'Bangkok', arrivesIn: 'bkk', together: null, checklist: [],
  priceCurrency: 'THB', payCurrency: 'INR', budgetEachPerNight: null,
  stops: [{ city: 'bkk', name: 'Bangkok', checkIn: '2027-10-13', checkOut: '2027-10-19', picture: 'bangkok' }],
  airports: { BKK: { name: 'Bangkok', city: 'bkk' } },
};
const text = 'Tue, 12 Oct\n11:55 PM - 5:40 AM+1\nIndiGo 6E 1053\nBOM - BKK\n4 hr 15 min  Nonstop';

export const landing = readTicketText(plan, text).in;
// { date: '2027-10-13', time: '05:40', flightNo: '6E1053', airport: 'BKK' }
