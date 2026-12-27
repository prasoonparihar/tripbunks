/** Messages an admin can paste into a chat. */
import type { TripPlan } from './itinerary';
import { travelWords } from './travelWords';
import type { StopState } from './api';
import type { Stay } from './types';
import { listOf, longDay } from './words';

export const inviteMessage = (plan: TripPlan, link: string, replyBy: string): string =>
  `Our ${plan.name} trip page is ready. Pick or add your name, ${travelWords(plan).add} and vote on where we stay. It takes about 3 minutes, and we need everyone's by ${longDay(replyBy)}:\n${link}`;

export const reminderMessage = (plan: TripPlan, link: string, replyBy: string, waiting: readonly string[]): string =>
  `${plan.name}: we're still waiting for ${listOf(waiting)}. Please finish your part by ${longDay(replyBy)} so we can book:\n${link}`;

/** An update, as it goes to the group chat. */
export const updateMessage = (plan: TripPlan, text: string, link: string): string => `${plan.name}: ${text}\n${link}`;

export const questionMessage = (plan: TripPlan, stay: string, text: string, link: string): string => `${plan.name}, about ${stay}: ${text}\n${link}`;

/** Ready-made updates to start from. They never hold a door code, an address, a joining link or what anyone owes. */
export function drafts(plan: TripPlan, stops: readonly StopState[], stays: readonly Stay[], replyBy: string, today: string): { label: string; text: string }[] {
  const booked = plan.stops.flatMap((stop) => {
    const state = stops.find((s) => s.city === stop.city);
    const stay = stays.find((s) => s.id === state?.chosenStayId);
    if (!stay || !state) return [];
    const dates = `${longDay(stop.checkIn)} to ${longDay(stop.checkOut)}`;
    return state.bookedCount !== null
      ? [{ label: `${stop.name} is booked`, text: `${stop.name} is booked! We're staying at ${stay.name}, ${dates}. The details are on the Stays tab.` }]
      : [{ label: `${stop.name} is picked`, text: `We've picked ${stay.name} for ${stop.name}, ${dates}. It isn't booked yet, so tell us soon if that doesn't work for you.` }];
  });
  return [...booked, ...(replyBy >= today ? [{ label: 'Reply deadline', text: `Please finish your part by ${longDay(replyBy)}, so we can book.` }] : []), { label: 'Add expenses', text: "Paid for something we share? Add it on the Money tab, so we can settle up." }];
}

export const adminMessage = (plan: TripPlan, link: string, name: string): string =>
  `${name}, here's your link to help run our ${plan.name} trip page. It's only for you and works once, for 48 hours. Open it on the phone or computer you'll use:\n${link}`;
