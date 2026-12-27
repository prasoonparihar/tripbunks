/** The daily baht-to-rupee rate, from the European Central Bank via frankfurter.dev (free, no key). */
import { parseRate, type Rate } from '../shared/money';
import type { Env } from './env';

const SOURCE = 'https://api.frankfurter.dev/v1/latest?base=THB&symbols=INR';
const REFRESH_AFTER = 12 * 60 * 60 * 1000;

interface StoredRate extends Rate {
  fetchedAt: number;
}

async function refresh(env: Env, previous: StoredRate): Promise<void> {
  let next: StoredRate = { ...previous, fetchedAt: Date.now() }; // on failure, keep the old rate and try again later
  try {
    const reply = await fetch(SOURCE, { signal: AbortSignal.timeout(5000) });
    const rate = reply.ok ? parseRate(await reply.json()) : null;
    if (rate) next = { ...rate, fetchedAt: Date.now() };
    else console.warn('Exchange rate reply was not usable', reply.status);
  } catch (error) {
    console.warn('Exchange rate could not be fetched', error instanceof Error ? error.name : error);
  }
  await env.DB.prepare("INSERT OR REPLACE INTO settings (key, value) VALUES ('rate', ?)").bind(JSON.stringify(next)).run();
}

/** The last known rate, refreshed in the background when it is getting old. */
export async function currentRate(env: Env, ctx: ExecutionContext): Promise<Rate> {
  const row = await env.DB.prepare("SELECT value FROM settings WHERE key = 'rate'").first<{ value: string }>();
  const stored = JSON.parse(row!.value) as StoredRate;
  if (Date.now() - stored.fetchedAt > REFRESH_AFTER) ctx.waitUntil(refresh(env, stored));
  return { inrPerThbE4: stored.inrPerThbE4, date: stored.date };
}
