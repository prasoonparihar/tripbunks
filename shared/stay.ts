/** Turns what someone types about a place to stay into a stay, or into plain-English problems. Used by the form and the Worker. */
import { isWebLink } from './api';
import { nightsOf, stopFor, type TripPlan } from './itinerary';
import { parseAmount, plainAmount } from './money';
import { line } from './plan';
import type { CityId, Stay } from './types';

export const MAX_STAYS = 30;
/** For each person who isn't an admin, so nobody can fill the list alone. */
export const MAX_STAYS_EACH = 5;
export const MAX_NOTES = 6;
const MOST_BEDS = 40;

/** The form. Numbers are kept as typed, so an empty box is not a zero. */
export interface StayInput {
  url: string;
  name: string;
  area: string;
  sleeps: string;
  doubleBeds: string;
  singleBeds: string;
  bedNote: string;
  minNights: string;
  /** The listed price of the whole place for all our nights. */
  price: string;
  /** One point on each line. */
  goodToKnow: string;
  watchOut: string;
}

export interface StayDetails extends Pick<Stay, 'url' | 'name' | 'area' | 'sleeps' | 'doubleBeds' | 'singleBeds' | 'bedNote' | 'minNights' | 'goodToKnow' | 'watchOut'> {
  /** The listed price for all our nights, in the smallest coin. Null while nobody has seen one. */
  price: number | null;
}

export type BuiltStay = { stay: StayDetails; fields: null } | { stay: null; fields: Record<string, string> };

export const EMPTY_STAY: StayInput = { url: '', name: '', area: '', sleeps: '', doubleBeds: '', singleBeds: '', bedNote: '', minNights: '', price: '', goodToKnow: '', watchOut: '' };

// ---------- Links ----------

type Site = 'airbnb' | 'booking' | 'agoda';
const SITES: readonly [Site, RegExp][] = [
  ['airbnb', /^(?:[a-z-]+\.)?airbnb\.(?:com?\.)?[a-z]{2,3}$/],
  ['booking', /^(?:[a-z-]+\.)?booking\.com$/],
  ['agoda', /^(?:[a-z-]+\.)?agoda\.com$/],
];
const siteOf = (url: URL): Site | null => SITES.find(([, host]) => host.test(url.hostname))?.[0] ?? null;

/** On the big sites only dates and guests matter. The rest can say who shared the link. */
const KEEP = /^(?:check_?in|check_?out|adults|children|group_adults|group_children|no_rooms|rooms|guests|los)$/i;
/** Elsewhere, only what is certainly there to follow people around. */
const TRACKING = /^(?:utm_.*|gclid|gbraid|wbraid|fbclid|msclkid|igshid|mc_cid|mc_eid|_ga|_gl)$/i;

/** A safe https link without tracking codes. Null if it isn't one. */
export function tidyLink(text: string): string | null {
  const typed = text.trim();
  if (!isWebLink(typed)) return null;
  const url = new URL(typed);
  // "https://airbnb.com@example.org" goes to example.org.
  if (url.username || url.password || !url.hostname.includes('.')) return null;
  const known = siteOf(url) !== null;
  for (const key of [...url.searchParams.keys()]) if (known ? !KEEP.test(key) : TRACKING.test(key)) url.searchParams.delete(key);
  if (known) url.hash = '';
  return url.href.length <= 600 ? url.href : null;
}

/** The same for two links to one place, whatever the language, dates or country of the site. */
export function linkKey(link: string): string | null {
  const tidy = tidyLink(link);
  if (!tidy) return null;
  const url = new URL(tidy);
  const site = siteOf(url);
  const path = url.pathname.replace(/\/+$/, '').toLowerCase();
  if (site === 'airbnb') return `airbnb${path}`;
  if (site === 'booking') return `booking${path.replace(/(?:\.[a-z]{2}(?:-[a-z]{2,4})?)?\.html$/, '')}`;
  if (site === 'agoda') return `agoda${path.replace(/^\/[a-z]{2}-[a-z]{2}(?=\/)/, '')}`;
  url.searchParams.sort();
  return `${url.hostname.replace(/^www\./, '')}${path}${url.search}${url.hash}`;
}

/** The hotel's name, where the address holds one. */
export function nameInLink(link: string): string | null {
  const key = linkKey(link);
  const slug = key && (/^booking\/hotel\/[a-z]{2}\/([^/]+)$/.exec(key) ?? /^agoda\/([^/]+)\/hotel\//.exec(key))?.[1];
  // Anything encoded is left for the person to type.
  if (!slug || !/^[a-z0-9-]+$/.test(slug)) return null;
  return line(slug.split('-').filter(Boolean).map((w) => w[0]!.toUpperCase() + w.slice(1)).join(' '), 80);
}

/** The stay in this place that this link already belongs to. */
export function sameLink<T extends Pick<Stay, 'id' | 'city' | 'url'>>(url: string, city: CityId, stays: readonly T[], except: string | null = null): T | undefined {
  const key = linkKey(url);
  return key === null ? undefined : stays.find((s) => s.city === city && s.id !== except && linkKey(s.url) === key);
}

// ---------- The form ----------

/** What a typed price is for. If it changes while someone is typing, their amount would mean something else. */
export function pricedFor(plan: TripPlan, city: CityId): string {
  const { checkIn, checkOut } = stopFor(plan, city);
  return `${plan.priceCurrency} ${checkIn} ${checkOut}`;
}

/** Checks a form that may have come from anywhere. */
export function buildStay(input: Partial<Record<keyof StayInput, unknown>> | null, currency: string): BuiltStay {
  const fields: Record<string, string> = {};
  const typed = (key: keyof StayInput): string => {
    const value = input?.[key];
    return typeof value === 'string' ? value.trim() : '';
  };
  const text = (key: 'area' | 'bedNote', longest: number): string => {
    if (typed(key).length > longest) fields[key] = `Up to ${longest} characters.`;
    return line(typed(key), longest) ?? '';
  };
  const whole = (key: 'sleeps' | 'doubleBeds' | 'singleBeds' | 'minNights', empty: number | null, least: number, problem: string): number => {
    const value = typed(key) === '' ? empty : /^\d{1,3}$/.test(typed(key)) ? Number(typed(key)) : null;
    if (value === null || value < least || value > MOST_BEDS) fields[key] = problem;
    return value ?? 0;
  };
  const points = (key: 'goodToKnow' | 'watchOut'): string[] => {
    const all = typed(key).split('\n').map((l) => l.trim()).filter(Boolean);
    if (all.length > MAX_NOTES) fields[key] = `Up to ${MAX_NOTES} lines.`;
    else if (all.some((l) => l.length > 160)) fields[key] = 'Up to 160 characters on each line.';
    // The same point twice says nothing new.
    return [...new Set(all.map((l) => line(l, 160)).filter((l) => l !== null))];
  };

  const name = line(typed('name'), 80);
  if (!name) fields.name = 'Name the place, up to 80 characters.';
  const url = typed('url') === '' ? '' : tidyLink(typed('url'));
  if (url === null) fields.url = 'Paste a link that starts with https://';
  const [doubleBeds, singleBeds] = [whole('doubleBeds', 0, 0, 'Type a number.'), whole('singleBeds', 0, 0, 'Type a number.')];
  if (!fields.doubleBeds && !fields.singleBeds && doubleBeds + singleBeds === 0) fields.doubleBeds = 'Add at least one bed.';
  const price = typed('price') === '' ? null : parseAmount(typed('price'), currency);
  if (typed('price') !== '' && !price) fields.price = 'Type an amount, or leave it empty.';

  const stay: StayDetails = {
    url: url ?? '',
    name: name ?? '',
    area: text('area', 60),
    sleeps: whole('sleeps', null, 1, 'How many people can sleep there?'),
    doubleBeds,
    singleBeds,
    bedNote: text('bedNote', 160),
    minNights: whole('minNights', 1, 1, 'At least 1 night.'),
    goodToKnow: points('goodToKnow'),
    watchOut: points('watchOut'),
    price,
  };
  return Object.keys(fields).length > 0 ? { stay: null, fields } : { stay, fields: null };
}

/** The listed price for all our nights. Null if any night has none. */
export const listedPrice = (stay: Pick<Stay, 'rates'>): number | null =>
  stay.rates.length > 0 && stay.rates.every((r) => r !== null) ? (stay.rates as number[]).reduce((a, b) => a + b, 0) : null;

/** A stay as the form shows it. */
export function toStayInput(stay: Stay, currency: string): StayInput {
  const price = listedPrice(stay);
  return {
    url: stay.url,
    name: stay.name,
    area: stay.area,
    sleeps: String(stay.sleeps),
    doubleBeds: String(stay.doubleBeds),
    singleBeds: String(stay.singleBeds),
    bedNote: stay.bedNote,
    minNights: String(stay.minNights),
    price: price === null ? '' : plainAmount(price, currency),
    goodToKnow: stay.goodToKnow.join('\n'),
    watchOut: stay.watchOut.join('\n'),
  };
}

/** Whether people who have voted should look again. A new spelling of the name doesn't count. */
export function mattersToVoters(before: Stay, after: StayDetails): boolean {
  const same = (['sleeps', 'doubleBeds', 'singleBeds', 'minNights'] as const).every((key) => before[key] === after[key]);
  return !same || listedPrice(before) !== after.price || linkKey(before.url) !== linkKey(after.url);
}

/** What someone may do with a stay. The chosen one is what the group is booking, so only admins change that. */
export function mayEdit(stay: Pick<Stay, 'id' | 'addedBy'>, who: { id: string; admin: boolean; approved: boolean }, chosenStayId: string | null): boolean {
  return who.admin || (who.approved && stay.addedBy === who.id && chosenStayId !== stay.id);
}

export const nightsIn = (plan: TripPlan, city: CityId): string[] => nightsOf(stopFor(plan, city));
