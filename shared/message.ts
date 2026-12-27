/** Messages an admin can paste into a chat. */
import type { TripPlan } from './itinerary';
import { travelWords } from './travelWords';
import { listOf, longDay } from './words';

export const inviteMessage = (plan: TripPlan, link: string, replyBy: string): string =>
  `Our ${plan.name} trip page is ready. Pick or add your name, ${travelWords(plan).add} and vote on where we stay. It takes about 3 minutes, and we need everyone's by ${longDay(replyBy)}:\n${link}`;

export const reminderMessage = (plan: TripPlan, link: string, replyBy: string, waiting: readonly string[]): string =>
  `${plan.name}: we're still waiting for ${listOf(waiting)}. Please finish your part by ${longDay(replyBy)} so we can book:\n${link}`;

export const adminMessage = (plan: TripPlan, link: string, name: string): string =>
  `${name}, here's your link to help run our ${plan.name} trip page. It's only for you and works once, for 48 hours. Open it on the phone or computer you'll use:\n${link}`;
