/** Turns what an admin types about a trip into a plan, or into plain-English problems. Used by the form and the Worker. */
import { planFor } from './beds';
import { isWebLink } from './api';
import { addDays, type ChecklistItem, type Stop, type Together, type TripPlan } from './itinerary';
import { isCurrency, parseAmount, plainAmount } from './money';
import { isDate, isTime } from './trip';
import type { Traveller } from './types';

export const MAX_PLACES = 8;
export const MAX_NIGHTS = 30;
export const MAX_CHECKLIST = 12;

/** The photos that come with the site: public/photos/<id>-card.webp and so on. */
export const PICTURES = [
  { id: 'pattaya', label: 'Beach at sunset' },
  { id: 'phuket', label: 'Island bay' },
  { id: 'coast-road', label: 'Coast road' },
  { id: 'lake', label: 'Mountain lake' },
  { id: 'hills', label: 'Green hills' },
  { id: 'mountain-road', label: 'Mountain road' },
  { id: 'snow', label: 'Snow' },
  { id: 'cabin', label: 'Cabin in the woods' },
  { id: 'fields', label: 'Open fields' },
  { id: 'desert', label: 'Desert' },
  { id: 'old-town', label: 'Old town' },
  { id: 'bangkok', label: 'City at night' },
] as const;

export interface PlaceInput {
  /** Null for a place that has just been added. */
  city: string | null;
  name: string;
  nights: number;
  picture: string;
  /** Codes such as "BKK, DMK". Empty when nobody flies there. */
  airports: string;
}

export interface TogetherInput {
  /** Which place it goes to, counting from 0. It leaves from the one before, on the day everyone moves on. */
  to: number;
  name: string;
  from: string;
  leaves: string;
  lands: string;
  setOffBy: string;
  beThereBy: string;
}

export interface PlanInput {
  name: string;
  start: string;
  places: PlaceInput[];
  priceCurrency: string;
  payCurrency: string;
  budget: string;
  together: TogetherInput | null;
  checklist: { id: string | null; label: string; hint: string; link: string }[];
}

export type Built = { plan: TripPlan; fields: null } | { plan: null; fields: Record<string, string> };

export const EMPTY_PLACE: PlaceInput = { city: null, name: '', nights: 2, picture: 'pattaya', airports: '' };
export const EMPTY_PLAN: PlanInput = { name: '', start: '', places: [EMPTY_PLACE], priceCurrency: 'INR', payCurrency: 'INR', budget: '', together: null, checklist: [] };

/** One line of plain text, or null if it is empty or too long. */
export function line(value: unknown, longest: number): string | null {
  const text = typeof value === 'string' ? value.normalize('NFC').replace(/[\p{Cc}\p{Cf}\s]+/gu, ' ').trim() : '';
  return text !== '' && text.length <= longest ? text : null;
}

const codesIn = (text: unknown): string[] => (typeof text === 'string' ? [...new Set(text.toUpperCase().split(/[\s,;/]+/).filter(Boolean))] : []);

/**
 * Checks a form that may have come from anywhere. `newId` makes ids for new places and checklist items.
 * Ids already on the trip are kept, so answers, stays and votes stay with their place.
 */
export function buildPlan(input: Partial<PlanInput> | null, before: TripPlan | null, newId: () => string): Built {
  const fields: Record<string, string> = {};
  const form = input ?? {};

  const name = line(form.name, 40);
  if (!name) fields.name = 'Give the trip a name, up to 40 characters.';
  const start = typeof form.start === 'string' && isDate(form.start) ? form.start : null;
  if (!start) fields.start = 'Pick the first night.';

  const places = Array.isArray(form.places) ? form.places : [];
  if (places.length < 1 || places.length > MAX_PLACES) fields.places = `Add between 1 and ${MAX_PLACES} places.`;
  const known = new Set(before?.stops.map((s) => s.city));
  const airports: Record<string, { name: string; city: string | null }> = {};
  // Airports that serve no place on the route are kept, unless a place now claims them.
  for (const [code, a] of Object.entries(before?.airports ?? {})) if (a.city === null) airports[code] = a;

  const stops: Stop[] = [];
  let day = start ?? '2000-01-01';
  let total = 0;
  for (const [i, place] of places.slice(0, MAX_PLACES).entries()) {
    const placeName = line(place?.name, 40);
    if (!placeName) fields[`places.${i}.name`] = 'Name this place, up to 40 characters.';
    else if (stops.some((s) => s.name.toLowerCase() === placeName.toLowerCase())) fields[`places.${i}.name`] = 'Two places have this name. Change one.';
    const nights = Number.isInteger(place?.nights) && place.nights >= 1 && place.nights <= MAX_NIGHTS ? place.nights : null;
    if (nights === null) fields[`places.${i}.nights`] = 'At least 1 night.';
    if (!PICTURES.some((p) => p.id === place?.picture)) fields[`places.${i}.picture`] = 'Pick a photo.';
    // Each id is used once, and only if it was already here.
    const city = typeof place?.city === 'string' && known.delete(place.city) ? place.city : newId();
    const checkOut = addDays(day, nights ?? 1);
    stops.push({ city, name: placeName ?? '', checkIn: day, checkOut, picture: String(place?.picture) });
    for (const code of codesIn(place?.airports)) {
      if (!/^[A-Z]{3}$/.test(code)) fields[`places.${i}.airports`] = 'Use three-letter airport codes, such as BKK, DMK.';
      else if (airports[code]?.city) fields[`places.${i}.airports`] = `${code} is already with another place.`;
      else airports[code] = { name: before?.airports[code]?.name ?? `${placeName ?? 'Airport'} (${code})`, city };
    }
    day = checkOut;
    total += nights ?? 1;
  }
  if (total > MAX_NIGHTS) fields.places = `A trip can have up to ${MAX_NIGHTS} nights. This one has ${total}.`;

  const priceCurrency = isCurrency(form.priceCurrency) ? form.priceCurrency : null;
  const payCurrency = isCurrency(form.payCurrency) ? form.payCurrency : null;
  if (!priceCurrency) fields.priceCurrency = 'Pick a currency.';
  if (!payCurrency) fields.payCurrency = 'Pick a currency.';
  const budgetText = typeof form.budget === 'string' ? form.budget.trim() : '';
  const budgetEachPerNight = budgetText === '' || !priceCurrency ? null : parseAmount(budgetText, priceCurrency);
  if (budgetText !== '' && priceCurrency && !budgetEachPerNight) fields.budget = 'Type an amount, or leave it empty.';

  const together = form.together ? buildTogether(form.together, stops, airports, before, fields) : null;

  const items = Array.isArray(form.checklist) ? form.checklist : [];
  if (items.length > MAX_CHECKLIST) fields.checklist = `Up to ${MAX_CHECKLIST} things.`;
  const oldItems = new Set(before?.checklist.map((c) => c.id));
  const checklist = items.slice(0, MAX_CHECKLIST).map((item, i): ChecklistItem => {
    const label = line(item?.label, 80);
    if (!label) fields[`checklist.${i}.label`] = 'Say what to do, up to 80 characters.';
    const hint = line(item?.hint, 160);
    if (!hint && line(item?.hint, 100_000)) fields[`checklist.${i}.hint`] = 'Up to 160 characters.';
    const link = typeof item?.link === 'string' && item.link.trim() !== '' ? item.link.trim() : null;
    if (link && !isWebLink(link)) fields[`checklist.${i}.link`] = 'Paste a link that starts with https://';
    return { id: typeof item?.id === 'string' && oldItems.delete(item.id) ? item.id : newId(), label: label ?? '', hint: hint ?? '', link };
  });

  if (Object.keys(fields).length > 0) return { plan: null, fields };
  // People most likely land where the trip starts, if it has an airport.
  const arrivesIn = Object.values(airports).some((a) => a.city === stops[0]!.city) ? stops[0]!.city : null;
  return { plan: { name: name!, stops, airports, arrivesIn, together, priceCurrency: priceCurrency!, payCurrency: payCurrency!, budgetEachPerNight, checklist }, fields: null };
}

function buildTogether(input: TogetherInput, stops: Stop[], airports: TripPlan['airports'], before: TripPlan | null, fields: Record<string, string>): Together | null {
  const [to, from] = [stops[input.to], stops[input.to - 1]];
  if (!Number.isInteger(input.to) || !to || !from) {
    fields['together.to'] = 'Pick the place you travel to.';
    return null;
  }
  const text = (key: 'name' | 'from', problem: string) => {
    const value = line(input[key], 40);
    if (!value) fields[`together.${key}`] = problem;
    return value ?? '';
  };
  const time = (key: 'leaves' | 'lands' | 'setOffBy' | 'beThereBy', needed: boolean) => {
    const value = typeof input[key] === 'string' ? input[key].trim() : '';
    if (value === '' && !needed) return null;
    if (!isTime(value)) fields[`together.${key}`] = 'Add a time.';
    return value;
  };
  const start = text('from', 'Say where it leaves from.');
  const theirs = Object.keys(airports).filter((code) => airports[code]!.city === to.city);
  const old = before?.together;
  return {
    date: to.checkIn,
    flightNo: text('name', 'Say which flight, train or bus.'),
    from: Object.hasOwn(airports, start.toUpperCase()) ? start.toUpperCase() : start,
    // Lets the ticket reader spot someone's own ticket for it.
    to: old && old.toCity === to.city && theirs.includes(old.to) ? old.to : (theirs[0] ?? to.name),
    fromCity: from.city,
    toCity: to.city,
    leaves: time('leaves', true) ?? '',
    lands: time('lands', true) ?? '',
    beThereBy: time('beThereBy', false),
    setOffBy: time('setOffBy', false),
  };
}

/** The form after its places change. The group journey stays with the place it goes to, and is dropped if nothing comes before that place now. */
function withPlaces(input: PlanInput, order: readonly number[]): PlanInput {
  const to = input.together ? order.indexOf(input.together.to) : -1;
  return { ...input, places: order.map((i) => input.places[i]!), together: input.together && to > 0 ? { ...input.together, to } : null };
}

/** The first photo no place uses yet, so new places look different. */
export const nextPicture = (places: readonly PlaceInput[]): string => (PICTURES.find((p) => !places.some((x) => x.picture === p.id)) ?? PICTURES[0]).id;

export const removePlace = (input: PlanInput, index: number): PlanInput => withPlaces(input, input.places.map((_, i) => i).filter((i) => i !== index));

/** Swaps a place with the one before it. */
export function movePlaceUp(input: PlanInput, index: number): PlanInput {
  if (index < 1 || index >= input.places.length) return input;
  return withPlaces(input, input.places.map((_, i) => (i === index ? i - 1 : i === index - 1 ? i + 1 : i)));
}

/** A plan as the form shows it. */
export function toInput(plan: TripPlan): PlanInput {
  const { together } = plan;
  return {
    name: plan.name,
    start: plan.stops[0]!.checkIn,
    places: plan.stops.map((s) => ({
      city: s.city,
      name: s.name,
      nights: Math.round((Date.parse(`${s.checkOut}T00:00:00Z`) - Date.parse(`${s.checkIn}T00:00:00Z`)) / 86_400_000),
      picture: s.picture,
      airports: Object.keys(plan.airports).filter((code) => plan.airports[code]!.city === s.city).join(', '),
    })),
    priceCurrency: plan.priceCurrency,
    payCurrency: plan.payCurrency,
    budget: plan.budgetEachPerNight === null ? '' : plainAmount(plan.budgetEachPerNight, plan.priceCurrency),
    together: together && {
      to: plan.stops.findIndex((s) => s.city === together.toCity),
      name: together.flightNo,
      from: together.from,
      leaves: together.leaves,
      lands: together.lands,
      setOffBy: together.setOffBy ?? '',
      beThereBy: together.beThereBy ?? '',
    },
    checklist: plan.checklist.map((c) => ({ ...c, link: c.link ?? '' })),
  };
}

/** People who had confirmed their nights, and whose nights would be different on the new plan. */
export function mustCheckAgain<T extends Traveller>(before: TripPlan, after: TripPlan, people: readonly T[]): T[] {
  const nights = (plan: TripPlan, person: T) => {
    const mine = planFor(plan, { ...person, answers: person.answers.filter((a) => a.night >= plan.stops[0]!.checkIn && a.night < plan.stops[plan.stops.length - 1]!.checkOut) });
    return JSON.stringify([mine.nights.filter((n) => n.need !== 'out').map((n) => [n.night, n.city, n.need]), mine.questions]);
  };
  return people.filter((p) => p.nightsConfirmed && nights(before, p) !== nights(after, p));
}
