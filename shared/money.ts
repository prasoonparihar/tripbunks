/** Money is always whole satang (100 satang = 1 baht) or whole paise. Never floats. */

function assertWhole(value: number, what: string): void {
  if (!Number.isSafeInteger(value) || value < 0) throw new RangeError(`${what} must be a whole, positive amount`);
}

/** Rounds a / b to the nearest whole number, halves up. Both must be whole. */
export function divideRound(a: number, b: number): number {
  assertWhole(a, 'Amount');
  if (!Number.isSafeInteger(b) || b <= 0) throw new RangeError('Cannot divide by zero');
  return Math.floor((2 * a + b) / (2 * b));
}

function gcd(a: number, b: number): number {
  return b === 0 ? a : gcd(b, a % b);
}

/** Shares a total between n people so the shares differ by at most 1 satang and add up exactly. */
export function shareOut(total: number, n: number, startAt = 0): number[] {
  assertWhole(total, 'Total');
  if (!Number.isSafeInteger(n) || n <= 0) throw new RangeError('Nobody to share the cost between');
  const base = Math.floor(total / n);
  const extra = total % n;
  return Array.from({ length: n }, (_, i) => base + ((i - (startAt % n) + n) % n < extra ? 1 : 0));
}

/** Shares a total in proportion to weights, adding up exactly. */
export function shareByWeight(total: number, weights: number[]): number[] {
  assertWhole(total, 'Total');
  const sum = weights.reduce((a, b) => a + b, 0);
  if (sum <= 0) return shareOut(total, weights.length);
  const parts = weights.map((w) => Math.floor((total * w) / sum));
  let left = total - parts.reduce((a, b) => a + b, 0);
  for (let i = 0; left > 0; i = (i + 1) % parts.length, left -= 1) parts[i]! += 1;
  return parts;
}

/**
 * What one person pays if they stay every night, when each night's cost is
 * split between the people there that night. Rounded once, at the end.
 */
export function eachForAllNights(nightly: number[], people: number[]): number {
  if (nightly.length !== people.length || nightly.length === 0) throw new RangeError('Need one headcount per night');
  const common = people.reduce((acc, n) => {
    if (!Number.isSafeInteger(n) || n <= 0) throw new RangeError('Nobody to share the cost between');
    return (acc * n) / gcd(acc, n);
  }, 1);
  const total = nightly.reduce((acc, cost, i) => {
    assertWhole(cost, 'Nightly cost');
    return acc + cost * (common / people[i]!);
  }, 0);
  return divideRound(total, common);
}

/** Exact share per person for a stay. `sleepers[i]` lists who is there on night i. */
export function splitStay(nightly: number[], sleepers: string[][]): Map<string, number> {
  const owed = new Map<string, number>();
  nightly.forEach((cost, i) => {
    const ids = [...sleepers[i]!].sort();
    shareOut(cost, ids.length, i).forEach((share, k) => owed.set(ids[k]!, (owed.get(ids[k]!) ?? 0) + share));
  });
  return owed;
}

/** Rupees per baht, held as ten-thousandths: 2.7394 is 27394. */
export interface Rate {
  inrPerThbE4: number;
  date: string;
}

/** Reads the exchange-rate service's reply. Null if it looks wrong. */
export function parseRate(reply: unknown): Rate | null {
  const { date, rates } = (reply ?? {}) as { date?: unknown; rates?: { INR?: unknown } };
  const inr = rates?.INR;
  if (typeof date !== 'string' || typeof inr !== 'number' || !(inr > 1 && inr < 10)) return null;
  return { date, inrPerThbE4: Math.round(inr * 10_000) };
}

export function toPaise(satang: number, rate: Rate): number {
  return divideRound(satang * rate.inrPerThbE4, 10_000);
}

/** Rupees back into baht, for amounts that were paid in rupees. */
export function toSatang(paise: number, rate: Rate): number {
  return divideRound(paise * 10_000, rate.inrPerThbE4);
}

const bahtFormat = new Intl.NumberFormat('en-GB', { maximumFractionDigits: 0 });
const rupeeFormat = new Intl.NumberFormat('en-IN', { maximumFractionDigits: 0 });

export function formatBaht(satang: number): string {
  return `฿${bahtFormat.format(divideRound(satang, 100))}`;
}

export function formatRupees(paise: number): string {
  return `₹${rupeeFormat.format(divideRound(paise, 100))}`;
}

/** Reads an amount someone typed, in baht or rupees, such as "27,315" or "27315.50". Null if it isn't one. */
export function parseAmount(text: string): number | null {
  const clean = text.replace(/[฿₹,\s]/g, '');
  const match = /^(\d{1,7})(?:\.(\d{1,2}))?$/.exec(clean);
  if (!match) return null;
  return Number(match[1]) * 100 + Number((match[2] ?? '').padEnd(2, '0') || 0);
}
