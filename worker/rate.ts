/** Daily exchange rates, from the European Central Bank via frankfurter.dev (free, no key). */
import type { TripPlan } from '../shared/itinerary';
import { parseRate, type Rate } from '../shared/money';
import type { Env } from './env';

const source = (from: string, to: string) => `https://api.frankfurter.dev/v1/latest?base=${from}&symbols=${to}`;
const REFRESH_AFTER = 12 * 60 * 60 * 1000;

interface Stored {
  /** Null while no rate is known, which is always so for a few currencies. */
  rate: Rate | null;
  fetchedAt: number;
}

async function refresh(env: Env, from: string, to: string, previous: Rate | null): Promise<void> {
  let rate = previous; // on failure, keep the old rate and try again later
  try {
    const reply = await fetch(source(from, to), { signal: AbortSignal.timeout(5000) });
    const next = reply.ok ? parseRate(await reply.json(), from, to) : null;
    if (next) rate = next;
    else console.warn('Exchange rate reply was not usable', reply.status);
  } catch (error) {
    console.warn('Exchange rate could not be fetched', error instanceof Error ? error.name : error);
  }
  await env.DB.prepare('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)').bind(`rate:${from}:${to}`, JSON.stringify({ ...rate, fetchedAt: Date.now() })).run();
}

function read(text: string | undefined): Stored {
  if (!text) return { rate: null, fetchedAt: 0 };
  const { from, to, e9, date, fetchedAt } = JSON.parse(text) as Partial<Rate> & { fetchedAt: number };
  return { rate: from && to && e9 && date ? { from, to, e9, date } : null, fetchedAt };
}

/** The last known rate, refreshed in the background when it is getting old. Null if there is none, or no need for one. */
export async function currentRate(env: Env, ctx: ExecutionContext, { priceCurrency: from, payCurrency: to }: TripPlan): Promise<Rate | null> {
  if (from === to) return null;
  const row = await env.DB.prepare('SELECT value FROM settings WHERE key = ?').bind(`rate:${from}:${to}`).first<{ value: string }>();
  const { rate, fetchedAt } = read(row?.value);
  if (Date.now() - fetchedAt > REFRESH_AFTER) ctx.waitUntil(refresh(env, from, to, rate));
  return rate;
}
