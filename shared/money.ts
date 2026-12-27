/** Money is always a whole number of a currency's smallest coin: satang, paise, cents, or yen. Never floats. */

function assertWhole(value: number, what: string): void {
  if (!Number.isSafeInteger(value) || value < 0) throw new RangeError(`${what} must be a whole, positive amount`);
}

/** Rounds a / b to the nearest whole number, halves up. BigInt inside, so large amounts stay exact. */
function roundRatio(a: bigint, b: bigint): number {
  if (b <= 0n) throw new RangeError('Cannot divide by zero');
  const result = Number((2n * a + b) / (2n * b));
  assertWhole(result, 'Result');
  return result;
}

/** Rounds a / b to the nearest whole number, halves up. Both must be whole. */
export function divideRound(a: number, b: number): number {
  assertWhole(a, 'Amount');
  assertWhole(b, 'Divisor');
  return roundRatio(BigInt(a), BigInt(b));
}

function gcd(a: number, b: number): number {
  return b === 0 ? a : gcd(b, a % b);
}

/** Shares a total between n people so the shares differ by at most one coin and add up exactly. */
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
  const parts = weights.map((w) => Number((BigInt(total) * BigInt(w)) / BigInt(sum)));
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
    return acc + BigInt(cost) * BigInt(common / people[i]!);
  }, 0n);
  return roundRatio(total, BigInt(common));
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

// ---------- Currencies ----------

export interface Currency {
  name: string;
  symbol: string;
  /** Digits after the point: 2 for rupees, 0 for yen. */
  digits: 0 | 2;
  /** Whether small change matters when showing an amount. A cent does, a paisa doesn't. */
  showCoins: boolean;
}

const big = (name: string, symbol: string): Currency => ({ name, symbol, digits: 2, showCoins: true });
const small = (name: string, symbol: string, digits: 0 | 2 = 2): Currency => ({ name, symbol, digits, showCoins: false });

/** The currencies a trip can use. */
export const CURRENCIES: Readonly<Record<string, Currency>> = {
  INR: small('Indian rupee', '₹'),
  AED: big('UAE dirham', 'AED '),
  AUD: big('Australian dollar', 'A$'),
  BRL: big('Brazilian real', 'R$'),
  CAD: big('Canadian dollar', 'C$'),
  CHF: big('Swiss franc', 'CHF '),
  CNY: big('Chinese yuan', 'CN¥'),
  CZK: small('Czech koruna', 'CZK '),
  DKK: big('Danish krone', 'DKK '),
  EUR: big('Euro', '€'),
  GBP: big('British pound', '£'),
  HKD: big('Hong Kong dollar', 'HK$'),
  HUF: small('Hungarian forint', 'HUF '),
  IDR: small('Indonesian rupiah', 'Rp '),
  ILS: big('Israeli shekel', '₪'),
  ISK: small('Icelandic króna', 'ISK ', 0),
  JPY: small('Japanese yen', '¥', 0),
  KRW: small('South Korean won', '₩', 0),
  LKR: small('Sri Lankan rupee', 'LKR '),
  MXN: big('Mexican peso', 'MX$'),
  MYR: big('Malaysian ringgit', 'RM '),
  NOK: big('Norwegian krone', 'NOK '),
  NPR: small('Nepalese rupee', 'NPR '),
  NZD: big('New Zealand dollar', 'NZ$'),
  PHP: small('Philippine peso', '₱'),
  PLN: big('Polish złoty', 'PLN '),
  RON: big('Romanian leu', 'RON '),
  SEK: big('Swedish krona', 'SEK '),
  SGD: big('Singapore dollar', 'S$'),
  THB: small('Thai baht', '฿'),
  TRY: small('Turkish lira', '₺'),
  USD: big('US dollar', '$'),
  VND: small('Vietnamese dong', '₫', 0),
  ZAR: small('South African rand', 'R '),
};
export const isCurrency = (code: unknown): code is string => typeof code === 'string' && Object.hasOwn(CURRENCIES, code);

function currency(code: string): Currency {
  const found = CURRENCIES[code];
  if (!found) throw new RangeError(`Unknown currency ${code}`);
  return found;
}
const coins = (code: string): number => 10 ** currency(code).digits;

/** The most that can be typed as one amount, in the smallest coin. */
export const MOST_MONEY = 1_000_000_000_000;

/** How much of one currency another is worth, in billionths: 2.7394 rupees to the baht is 2739400000. */
export interface Rate {
  from: string;
  to: string;
  e9: number;
  date: string;
}

/** Reads the exchange-rate service's reply. Null if it looks wrong. */
export function parseRate(reply: unknown, from: string, to: string): Rate | null {
  const { base, date, rates } = (reply ?? {}) as { base?: unknown; date?: unknown; rates?: Record<string, unknown> };
  const value = rates?.[to];
  if (base !== from || typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date) || typeof value !== 'number') return null;
  const e9 = Math.round(value * 1e9);
  return Number.isSafeInteger(e9) && e9 > 0 ? { from, to, e9, date } : null;
}

const E9 = 1_000_000_000n;

/** From the price currency to the one the group settles in. */
export const convert = (amount: number, { from, to, e9 }: Rate): number => {
  assertWhole(amount, 'Amount');
  return roundRatio(BigInt(amount) * BigInt(e9) * BigInt(coins(to)), E9 * BigInt(coins(from)));
};

/** And back, for amounts that were paid. */
export const convertBack = (amount: number, { from, to, e9 }: Rate): number => {
  assertWhole(amount, 'Amount');
  return roundRatio(BigInt(amount) * E9 * BigInt(coins(from)), BigInt(e9) * BigInt(coins(to)));
};

/** Lakhs and crores for rupees, thousands and millions for the rest. */
const grouped = (whole: number, code: string): string => new Intl.NumberFormat(code === 'INR' ? 'en-IN' : 'en-GB').format(whole);

/** "₹1,05,432", "$45.50" or "¥12,000" */
export function formatMoney(amount: number, code: string): string {
  const { symbol, showCoins } = currency(code);
  return `${symbol}${showCoins && amount % coins(code) !== 0 ? plainAmount(amount, code) : grouped(divideRound(amount, coins(code)), code)}`;
}

/** "₹33.33": to the last coin, for sums people check against each other. */
export const exactMoney = (amount: number, code: string): string => `${currency(code).symbol}${plainAmount(amount, code)}`;

/** The exact amount without a symbol, for a box someone can edit. */
export function plainAmount(amount: number, code: string): string {
  assertWhole(amount, 'Amount');
  const { digits } = currency(code);
  const rest = amount % coins(code);
  return grouped((amount - rest) / coins(code), code) + (rest === 0 ? '' : `.${String(rest).padStart(digits, '0')}`);
}

/** Reads an amount someone typed, such as "27,315", "₹27315.50" or "45". Null if it isn't one. */
export function parseAmount(text: string, code: string): number | null {
  const { symbol, digits } = currency(code);
  const clean = text.replace(symbol.trim(), '').replace(/[,\s]/g, '');
  const match = /^(\d{1,10})(?:\.(\d{1,2}))?$/.exec(clean);
  if (!match || (match[2] && match[2].length > digits)) return null;
  const amount = Number(match[1]) * coins(code) + Number((match[2] ?? '').padEnd(digits, '0') || 0);
  return amount <= MOST_MONEY ? amount : null;
}
