/** Talks to the Worker. */
import type { Activity, SiteState, TripCard, ApiProblem, Booking, FlightBody, NightsBody, Prefs, TripState } from '../../shared/api';
import type { ExpenseInput, MoneyState } from '../../shared/ledger';
import type { PlanInput } from '../../shared/plan';
import type { StayInput } from '../../shared/stay';
import type { Comment } from '../../shared/talk';
import type { CityId, VoteValue } from '../../shared/types';

const CODE_KEY = 'trip-code';

/** The group's code, from the link or remembered from last time. */
export function groupCode(): string {
  const inLink = /^\/t\/([^/]+)/.exec(location.pathname)?.[1];
  try {
    if (inLink) localStorage.setItem(CODE_KEY, inLink);
    return inLink ?? localStorage.getItem(CODE_KEY) ?? '';
  } catch {
    return inLink ?? ''; // Private browsing can refuse storage. The link still works.
  }
}

/** Keeps the address up to date after an admin changes the group link, so it still works when it is shared or saved. */
export function keepLink(link: string | null): void {
  if (link === null || link === groupCode()) return;
  history.replaceState(null, '', `/t/${link}${location.hash}`);
  groupCode();
}

export class CallError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly fields: Record<string, string> = {},
  ) {
    super(message);
  }
}

async function call<T>(method: string, path: string, body?: unknown): Promise<T> {
  const isFile = body instanceof Blob;
  let response: Response;
  try {
    response = await fetch(path, {
      method,
      headers: { 'X-Trip-Code': groupCode(), ...(body === undefined || isFile ? {} : { 'Content-Type': 'application/json' }) },
      ...(body === undefined ? {} : { body: isFile ? body : JSON.stringify(body) }),
    });
  } catch {
    throw new CallError(0, "You're offline, so that wasn't saved. Try again when you're connected.");
  }
  const reply: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    const problem = reply as ApiProblem | null;
    throw new CallError(response.status, problem?.error ?? 'Something went wrong. Try again in a moment.', problem?.fields);
  }
  return reply as T;
}

const ok = (method: string, path: string, body?: unknown): Promise<void> => call(method, path, body);

export const api = {
  trip: () => call<TripState>('GET', '/api/trip'),
  /** Makes the first trip on an empty site, with whoever makes it as its admin. */
  setUp: (plan: PlanInput, name: string, pin: string) => ok('POST', '/api/set-up', { plan, name, pin }),
  claim: (who: { personId: string; code?: string; replacePin?: boolean } | { name: string }, pin: string) => ok('POST', '/api/claim', { ...who, pin }),
  /** For whoever opened the owner's link. */
  becomeAdmin: () => ok('POST', '/api/become-admin'),
  acceptAdmin: (code: string) => ok('POST', '/api/become-admin/accept', { code }),
  trips: () => call<TripCard[]>('GET', '/api/trips'),
  undoDelete: (id: string) => ok('POST', `/api/trips/${id}/undo-delete`),
  /** Starts a trip, with friends and stays from the open one. */
  newTrip: (plan: PlanInput, bring: string[], stays: boolean) => call<{ code: string }>('POST', '/api/new-trip', { plan, bring, stays }),
  /** Joins as someone already signed in on this phone. */
  join: (from: string, as: { personId: string } | { name: string } | null) => ok('POST', '/api/join', { from, ...as }),
  changePin: (pin: string) => ok('PUT', '/api/me/pin', { pin }),
  /** For the site's owner. */
  site: {
    look: () => call<SiteState>('GET', '/api/site'),
    enter: (password: string) => call<SiteState>('POST', '/api/site/enter', { password }),
    backup: () => call<unknown>('GET', '/api/site/backup'),
    restore: (file: Blob) => call<{ trips: number }>('POST', '/api/site/restore', file),
  },
  leave: () => ok('POST', '/api/leave'),
  saveFlights: (flights: { in: FlightBody; out: FlightBody }) => ok('PUT', '/api/me/flights', flights),
  saveNights: (nights: NightsBody) => ok('PUT', '/api/me/nights', nights),
  savePrefs: (prefs: Prefs) => ok('PUT', '/api/me/prefs', prefs),
  vote: (stayId: string, value: VoteValue | null) => ok('PUT', '/api/me/vote', { stayId, value }),
  addStay: (city: CityId, pricedFor: string, stay: StayInput) => call<{ id: string }>('POST', '/api/stays', { city, pricedFor, stay }),
  changeStay: (id: string, revision: string, pricedFor: string, stay: StayInput) => ok('PUT', `/api/stays/${id}`, { revision, pricedFor, stay }),
  removeStay: (id: string) => ok('DELETE', `/api/stays/${id}`),
  addTicket: (file: Blob) => call<{ id: string }>('POST', '/api/tickets', file),
  removeTicket: (id: string) => ok('DELETE', `/api/tickets/${id}`),
  /** Remembers that someone has seen the updates, or a stay's comments, up to this one. */
  seen: (what: string, upto: number) => ok('PUT', '/api/me/seen', { what, upto }),
  comments: {
    list: (stayId: string) => call<Comment[]>('GET', `/api/stays/${stayId}/comments`),
    add: (stayId: string, text: string, question: boolean) => ok('POST', `/api/stays/${stayId}/comments`, { text, question }),
    remove: (id: number) => ok('DELETE', `/api/comments/${id}`),
    answered: (id: number, answered: boolean) => ok('PUT', `/api/comments/${id}`, { answered }),
  },
  money: {
    look: () => call<MoneyState>('GET', '/api/money'),
    /** The id is made here, so sending it again after a lost connection adds it once. */
    addExpense: (id: string, expense: ExpenseInput) => ok('POST', '/api/expenses', { id, ...expense }),
    changeExpense: (id: string, revision: string, expense: ExpenseInput) => ok('PUT', `/api/expenses/${id}`, { revision, ...expense }),
    cancelExpense: (id: string) => ok('DELETE', `/api/expenses/${id}`),
    addPayment: (id: string, from: string, to: string, amount: number) => ok('POST', '/api/payments', { id, from, to, amount }),
    confirmPayment: (id: string) => ok('PUT', `/api/payments/${id}`),
    cancelPayment: (id: string) => ok('DELETE', `/api/payments/${id}`),
  },
  organise: {
    postUpdate: (text: string) => ok('POST', '/api/organise/updates', { text }),
    removeUpdate: (id: number) => ok('DELETE', `/api/organise/updates/${id}`),
    chat: (link: string) => ok('PUT', '/api/organise/chat', { link }),
    stop: (city: CityId, change: Partial<{ startCount: number; bookedBy: string | null; chosenStayId: string | null; bookedCount: number | null }>) =>
      ok('PUT', `/api/organise/stops/${city}`, change),
    booking: (city: CityId, booking: Booking) => ok('PUT', `/api/organise/booking/${city}`, booking),
    going: (personId: string, city: CityId, going: boolean) => ok('PUT', '/api/organise/going', { personId, city, going }),
    plan: (version: number, plan: PlanInput) => call<{ again: string[] }>('PUT', '/api/organise/plan', { version, plan }),
    addName: (name: string) => ok('POST', '/api/organise/people', { name }),
    approve: (personId: string) => ok('POST', '/api/organise/approve', { personId }),
    resetPin: (personId: string) => call<{ code: string }>('POST', '/api/organise/pin-reset', { personId }),
    remove: (personId: string) => ok('DELETE', `/api/organise/people/${personId}`),
    quote: (stayId: string, quote: number | null) => ok('PUT', `/api/organise/quote/${stayId}`, { quote }),
    changeLink: () => ok('POST', '/api/organise/link', {}),
    archive: (archived: boolean) => ok('PUT', '/api/organise/archive', { archived }),
    deleteTrip: (name: string) => ok('POST', '/api/organise/delete', { name }),
    hideStay: (stayId: string, hidden: boolean) => ok('PUT', `/api/organise/stays/${stayId}`, { hidden }),
    admins: {
      invite: (personId: string) => call<{ code: string }>('POST', '/api/organise/admins', { personId }),
      remove: (personId: string) => ok('DELETE', `/api/organise/admins/${personId}`),
    },
    activity: () => call<Activity[]>('GET', '/api/organise/activity'),
    dates: (replyBy: string, bookBy: string) => ok('PUT', '/api/organise/dates', { replyBy, bookBy }),
  },
};
