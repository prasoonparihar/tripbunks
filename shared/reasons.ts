/** Says why someone does or doesn't have a bed on a night, in a sentence they can check. */
import { EARLY_CHECK_IN_BEFORE, SMALL_HOURS_END, currentFlight, firstNightAfter, landsIn, type NightPlan } from './beds';
import { addDays, type TripPlan } from './itinerary';
import { travelWords } from './travelWords';
import type { Traveller } from './types';
import { shortDay } from './words';

export function reasonFor(trip: TripPlan, plan: NightPlan, person: Traveller): string | null {
  const landing = currentFlight(person, 'in');
  const leaving = currentFlight(person, 'out');
  if (!landing || !leaving) return null;
  const say = travelWords(trip);
  const landsAt = landing.time ? ` at ${landing.time}` : '';

  switch (plan.why) {
    case 'answer':
      return { in: 'You asked for a bed.', maybe: "You're not sure yet.", out: "You said you don't need a bed." }[plan.need];
    case 'organiser':
      return "An admin set this. Change it if it's wrong.";
    case 'before-landing':
      return `You ${say.land} on ${shortDay(landing.date)}${landsAt}.`;
    case 'after-leaving':
      return `You ${say.goHome} on ${shortDay(leaving.date)}.`;
    case 'lands-elsewhere':
      return `You ${say.land} at ${trip.airports[landing.airport ?? '']?.name ?? 'another airport'}, and the group isn't there yet.`;
    case 'no-flights':
      return null;
    case 'staying':
      break;
  }

  if (plan.night === firstNightAfter(landing)) {
    if (landing.time === null) return `You ${say.land} on ${shortDay(landing.date)}. Add the time once you know it.`;
    if (landing.time < SMALL_HOURS_END) return `You ${say.land} at ${landing.time} on ${shortDay(landing.date)}, so your room will be ready when you arrive.`;
    if (plan.city === landsIn(trip, landing) && landing.time < EARLY_CHECK_IN_BEFORE) {
      return `You ${say.land} at ${landing.time}. Rooms usually open at 14:00, so we'll ask to check in early.`;
    }
    return `You ${say.land} at ${landing.time}.`;
  }
  if (plan.night === addDays(leaving.date, -1)) return `You ${say.goHome} the next day${leaving.time ? ` at ${leaving.time}` : ''}.`;
  return null;
}
