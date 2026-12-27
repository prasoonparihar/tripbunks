/** Text people write for each other: updates and comments. */
import type { StopState } from './api';
import type { Stay } from './types';

export const MAX_TEXT = 500;
export const MAX_COMMENTS_EACH_STAY = 100;
export const KEEP_UPDATES = 30;

export interface Update {
  id: number;
  at: number;
  who: string;
  text: string;
}

/** What a stay's card needs to know. The comments themselves load when someone opens them. */
export interface Talk {
  stayId: string;
  count: number;
  open: number;
  unread: boolean;
}

export interface Comment {
  id: number;
  /** Null once they have left the trip. */
  personId: string | null;
  at: number;
  text: string;
  question: boolean;
  answered: boolean;
  removed: boolean;
}

/** The stays with comments someone hasn't read, among those they can see: once a place is booked, only the booked stay is shown. */
export function unreadStays(trip: { talk: readonly Talk[]; stays: readonly Stay[]; stops: readonly StopState[] }): Stay[] {
  return trip.stays.filter((stay) => {
    const stop = trip.stops.find((s) => s.city === stay.city);
    const isShown = !stop || stop.bookedCount === null || stop.chosenStayId === null || stop.chosenStayId === stay.id;
    return isShown && trip.talk.some((t) => t.stayId === stay.id && t.unread);
  });
}

/** Tidies what someone typed, keeping their line breaks. Null if there is nothing left, or too much. */
export function tidyText(given: unknown): string | null {
  if (typeof given !== 'string') return null;
  const text = given
    .replace(/\r\n?/g, '\n')
    // Invisible characters, and ones that turn the text around it back to front.
    .replace(/[\u0000-\u0009\u000b-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  return text !== '' && text.length <= MAX_TEXT ? text : null;
}

/** A WhatsApp group's invite link, without anything added to it. Null if it is something else. */
export function chatLink(text: string): string | null {
  const code = /^(?:https:\/\/)?chat\.whatsapp\.com\/(?:invite\/)?([A-Za-z0-9]{10,40})\/?(?:\?\S*)?$/.exec(text.trim())?.[1];
  return code ? `https://chat.whatsapp.com/${code}` : null;
}
