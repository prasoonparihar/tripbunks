/** Who paid, who owes, and a short list of payments that settles it. Everything is whole coins of one currency. */
import type { StopState } from './api';
import { bedsFor, headcounts } from './beds';
import type { TripPlan } from './itinerary';
import { MOST_MONEY, convert, isCurrency, plainAmount, shareByWeight, type Rate } from './money';
import { sharePaid } from './trip';
import type { CityId, Stay, Traveller } from './types';

export type Split = 'equal' | 'shares' | 'exact';
export const SPLITS: readonly Split[] = ['equal', 'shares', 'exact'];
export const MAX_EXPENSES = 300;
export const MAX_WHAT = 80;
const MOST_SHARES = 100;

export interface Share {
  personId: string;
  /** 1 for an equal split, a number of shares, or an exact amount in the expense's currency. */
  weight: number;
}
export interface Expense {
  id: string;
  at: number;
  what: string;
  currency: string;
  amount: number;
  /** In the currency the group settles in. */
  settled: number;
  paidBy: string;
  addedBy: string;
  split: Split;
  shares: (Share & { owed: number })[];
  revision: string;
  edited: boolean;
  cancelledBy: string | null;
}
export interface Payment {
  id: string;
  at: number;
  from: string;
  to: string;
  amount: number;
  /** Whoever got the money has said so. */
  confirmed: boolean;
  cancelledBy: string | null;
}
export interface MoneyState {
  expenses: Expense[];
  payments: Payment[];
}

export interface ExpenseInput {
  what: string;
  currency: string;
  amount: number;
  /** What it came to in the group's currency. Null to work it out. */
  settled: number | null;
  paidBy: string;
  split: Split;
  shares: Share[];
}
export type ExpenseDetails = Omit<ExpenseInput, 'settled'> & { settled: number; owed: Map<string, number> };

/** Shares out a total, adding up exactly. The odd coins start with a different person each time, decided by `seed`. */
export function splitBetween(total: number, shares: readonly Share[], seed: string): Map<string, number> {
  const sorted = [...shares].sort((a, b) => (a.personId < b.personId ? -1 : 1));
  if (sorted.length === 0) throw new RangeError('Nobody to share the cost between');
  let start = 0;
  for (const letter of seed) start = (start * 31 + letter.charCodeAt(0)) % 1_000_003;
  const turn = start % sorted.length;
  const turned = [...sorted.slice(turn), ...sorted.slice(0, turn)];
  const parts = shareByWeight(total, turned.map((s) => s.weight));
  return new Map(turned.map((s, i) => [s.personId, parts[i]!]));
}

const isAmount = (n: unknown): n is number => Number.isSafeInteger(n) && (n as number) > 0 && (n as number) <= MOST_MONEY;

/** Checks an expense and works out what each person owes. `people` are those who can be part of it. */
export function buildExpense(input: Partial<ExpenseInput>, people: readonly string[], payCurrency: string, rate: Rate | null, seed: string): { expense: ExpenseDetails | null; fields: Record<string, string> } {
  const fields: Record<string, string> = {};
  const what = typeof input.what === 'string' ? input.what.replace(/[\s\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]+/g, ' ').trim() : '';
  if (what === '' || what.length > MAX_WHAT) fields.what = `Say what it was for, in up to ${MAX_WHAT} characters.`;
  const { currency, amount, split } = input;
  if (!isCurrency(currency)) fields.currency = 'Pick a currency.';
  if (!isAmount(amount)) fields.amount = 'Type an amount.';
  if (!SPLITS.includes(split as Split)) fields.split = 'Pick how to split it.';
  if (typeof input.paidBy !== 'string' || !people.includes(input.paidBy)) fields.paidBy = 'Pick who paid.';

  const shares = (Array.isArray(input.shares) ? input.shares : []).map((s) => ({ personId: s?.personId, weight: split === 'equal' ? 1 : s?.weight }));
  const most = split === 'exact' ? MOST_MONEY : MOST_SHARES;
  const allReal = shares.every((s) => people.includes(s.personId) && Number.isSafeInteger(s.weight) && s.weight > 0 && s.weight <= most);
  if (shares.length === 0) fields.shares = 'Pick at least one person.';
  else if (!allReal || new Set(shares.map((s) => s.personId)).size !== shares.length) fields.shares = split === 'shares' ? `Use whole shares, from 1 to ${MOST_SHARES}.` : 'Check who shares it.';
  else if (split === 'exact' && isAmount(amount) && isCurrency(currency)) {
    const sum = shares.reduce((a, s) => a + s.weight, 0);
    if (sum !== amount) fields.shares = `These add up to ${plainAmount(sum, currency)}, not ${plainAmount(amount, currency)}.`;
  }

  let settled: number | null = null;
  if (isAmount(amount) && isCurrency(currency)) {
    if (currency === payCurrency) settled = amount;
    else if (input.settled !== null && input.settled !== undefined) settled = isAmount(input.settled) ? input.settled : null;
    else if (rate && rate.from === currency && rate.to === payCurrency) settled = convert(amount, rate);
    if (!isAmount(settled)) fields.settled = `Type what it came to in ${payCurrency}.`;
  }
  if (Object.keys(fields).length > 0) return { expense: null, fields };
  return {
    expense: { what, currency: currency!, amount: amount!, settled: settled!, paidBy: input.paidBy!, split: split!, shares, owed: splitBetween(settled!, shares, seed) },
    fields,
  };
}

/** A booked stay, as an expense paid by whoever booked it. It follows the nights, so it is worked out each time and never stored. */
export interface BookingCost {
  city: CityId;
  name: string;
  total: number;
  /** Null when it can't be counted yet. */
  counted: { paidBy: string; owed: Map<string, number> } | null;
  why: 'no-booker' | 'empty-night' | null;
}

export function bookingCosts(trip: { plan: TripPlan; people: Traveller[]; stays: Stay[]; stops: StopState[] }): BookingCost[] {
  const starts = Object.fromEntries(trip.stops.map((s) => [s.city, s.startCount])) as Record<CityId, number>;
  const counts = headcounts(trip.plan, trip.people, starts);
  return trip.stops.flatMap((s): BookingCost[] => {
    const total = s.booking?.paid;
    if (s.bookedCount === null || !total) return [];
    const owed = sharePaid(trip.plan, total, s.city, bedsFor(trip.plan, s.city, counts), trip.people)?.owed ?? null;
    const name = trip.stays.find((x) => x.id === s.chosenStayId)?.name ?? 'Stay';
    const known = s.bookedBy !== null && trip.people.some((p) => p.id === s.bookedBy);
    const counted = known && owed ? { paidBy: s.bookedBy!, owed } : null;
    return [{ city: s.city, name, total, counted, why: counted ? null : known ? 'empty-night' : 'no-booker' }];
  });
}

/** What each person is owed (more than 0) or owes (less than 0). Always adds up to 0. */
export function balances(people: readonly string[], bookings: readonly BookingCost[], money: MoneyState, withWaiting = false): Map<string, number> {
  const net = new Map(people.map((id) => [id, 0]));
  const add = (id: string, amount: number) => net.set(id, (net.get(id) ?? 0) + amount);
  for (const { counted } of bookings) {
    if (!counted) continue;
    for (const [id, owed] of counted.owed) {
      add(counted.paidBy, owed);
      add(id, -owed);
    }
  }
  for (const e of money.expenses) {
    if (e.cancelledBy !== null) continue;
    add(e.paidBy, e.settled);
    for (const s of e.shares) add(s.personId, -s.owed);
  }
  for (const p of money.payments) {
    if (p.cancelledBy !== null || !(p.confirmed || withWaiting)) continue;
    add(p.from, p.amount);
    add(p.to, -p.amount);
  }
  return net;
}

export interface Transfer {
  from: string;
  to: string;
  amount: number;
}

/** Pairs whoever owes most with whoever is owed most, until nobody owes. Never more payments than people less one. */
export function settleUp(net: ReadonlyMap<string, number>): Transfer[] {
  const left = [...net].map(([id, amount]) => ({ id, amount }));
  const transfers: Transfer[] = [];
  const byAmount = (a: { id: string; amount: number }, b: { id: string; amount: number }) => a.amount - b.amount || (a.id < b.id ? -1 : 1);
  for (;;) {
    left.sort(byAmount);
    const [from, to] = [left[0], left[left.length - 1]];
    if (!from || !to || from.amount >= 0 || to.amount <= 0) return transfers;
    const amount = Math.min(-from.amount, to.amount);
    transfers.push({ from: from.id, to: to.id, amount });
    from.amount += amount;
    to.amount -= amount;
  }
}

/** One cell of a CSV file. A spreadsheet would run text that starts with these characters as a formula. */
const cell = (value: string): string => `"${(/^[\s]*[=+\-@\t\r]/.test(value) ? `'${value}` : value).replaceAll('"', '""')}"`;

/** Everything that counts, for a spreadsheet or another app. One column for each person's share. */
export function ledgerCsv(people: readonly { id: string; name: string }[], bookings: readonly BookingCost[], money: MoneyState, payCurrency: string): string {
  const nameOf = (id: string) => people.find((p) => p.id === id)?.name ?? 'Someone who left';
  const number = (n: number) => `"${plainAmount(n, payCurrency).replaceAll(',', '')}"`;
  const dayOf = (at: number) => new Date(at).toISOString().slice(0, 10);
  const line = (date: string, kind: string, what: string, paidBy: string, amount: number, owed: ReadonlyMap<string, number>) =>
    [cell(date), cell(kind), cell(what), cell(nameOf(paidBy)), number(amount), ...people.map((p) => number(owed.get(p.id) ?? 0))].join(',');
  return [
    [...['Date', 'Kind', 'What', 'Paid by', `Amount (${payCurrency})`], ...people.map((p) => `${p.name}'s share`)].map(cell).join(','),
    ...bookings.flatMap((b) => (b.counted ? [line('', 'Stay', b.name, b.counted.paidBy, b.total, b.counted.owed)] : [])),
    ...money.expenses.filter((e) => e.cancelledBy === null).map((e) => line(dayOf(e.at), 'Expense', e.what, e.paidBy, e.settled, new Map(e.shares.map((s) => [s.personId, s.owed])))),
    ...money.payments.filter((p) => p.cancelledBy === null && p.confirmed).map((p) => line(dayOf(p.at), 'Payment', `To ${nameOf(p.to)}`, p.from, p.amount, new Map([[p.to, p.amount]]))),
  ].join('\r\n');
}
