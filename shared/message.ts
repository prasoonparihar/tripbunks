/** Messages an admin can paste into a chat. */
import { listOf, longDay } from './words';

export const inviteMessage = (link: string, replyBy: string): string =>
  `Our Thailand trip page is ready. Pick your name, add your flights and vote on where we stay. It takes about 3 minutes, and we need everyone's by ${longDay(replyBy)}:\n${link}`;

export const reminderMessage = (link: string, replyBy: string, waiting: readonly string[]): string =>
  `Thailand: we're still waiting for ${listOf(waiting)}. Please finish your part by ${longDay(replyBy)} so we can book:\n${link}`;

export const adminMessage = (link: string, name: string): string =>
  `${name}, here's your link to help run our Thailand trip page. It's only for you and works once, for 48 hours. Open it on the phone or computer you'll use:\n${link}`;
