/** What to call people's journeys: flights when the trip has airports, plain words when it doesn't. */
import { hasFlights, type TripPlan } from './itinerary';

const FLYING = {
  step: 'Flights',
  stepInText: 'flights',
  inTitle: 'Flight there',
  outTitle: 'Flight home',
  inTime: 'Lands at',
  outTime: 'Takes off at',
  addInTime: 'Add landing time',
  addOutTime: 'Add take-off time',
  land: 'land',
  goHome: 'fly home',
  takeOff: 'take off',
  lands: 'lands',
  landing: 'landing',
  goesHome: 'Flies home',
  goingHome: 'flying home',
  goTo: 'Fly to',
  afterHome: 'This is after your flight home.',
  add: 'add your flights',
  from: 'your flights',
  flags: {
    'early-check-in': 'Lands before rooms open',
    'landing-time-missing': 'Landing time missing',
    'leaving-time-missing': 'Flight home time missing',
    'lands-before-trip': 'Lands before the trip starts',
    'no-landing': 'No flight in yet',
    'no-leaving': 'No flight home yet',
  },
};
export type TravelWords = typeof FLYING;

const TRAVELLING: TravelWords = {
  step: 'Travel',
  stepInText: 'travel times',
  inTitle: 'Getting there',
  outTitle: 'Going home',
  inTime: 'Arrives at',
  outTime: 'Leaves at',
  addInTime: 'Add arrival time',
  addOutTime: 'Add leaving time',
  land: 'arrive',
  goHome: 'head home',
  takeOff: 'leave',
  lands: 'arrives',
  landing: 'arriving',
  goesHome: 'Heads home',
  goingHome: 'heading home',
  goTo: 'Go to',
  afterHome: 'This is after you head home.',
  add: 'say when you arrive and leave',
  from: 'when you arrive and leave',
  flags: {
    'early-check-in': 'Arrives before rooms open',
    'landing-time-missing': 'Arrival time missing',
    'leaving-time-missing': 'Leaving time missing',
    'lands-before-trip': 'Arrives before the trip starts',
    'no-landing': 'No arrival yet',
    'no-leaving': 'No journey home yet',
  },
};

export const travelWords = (plan: TripPlan): TravelWords => (hasFlights(plan) ? FLYING : TRAVELLING);

/** "land" becomes "Land". */
export const capital = (text: string): string => `${text.charAt(0).toUpperCase()}${text.slice(1)}`;
