import { env, exports } from 'cloudflare:workers';
import type { TripState } from '../../shared/api';
import { seedStatements, type SeedData } from '../../seed/sql';
import trip from '../../seed/trip.json';

const stay = (id: string, city: string, prices: Record<string, number>) => ({
  id, city, prices, name: `Stay ${id}`, area: 'Somewhere', url: 'https://example.com/', sleeps: 8, doubleBeds: 4, singleBeds: 0,
  bedNote: '4 double beds', minNights: 1, checkedOn: '2026-12-25', goodToKnow: ['Near the beach'], watchOut: ["Can't be loud"],
});

/** The demo people, with simple stays, and nobody's flights confirmed. */
export const DATA: SeedData = {
  ...(trip as unknown as SeedData),
  people: (trip.people as SeedData['people']).map(({ ticket: _, ...person }) => person),
  stays: [
    stay('bkk-1', 'bangkok', { '2027-10-13': 7000 }),
    stay('pat-1', 'pattaya', { '2027-10-14': 7300, '2027-10-15': 8300 }),
    stay('pat-2', 'pattaya', {}),
    stay('hkt-1', 'phuket', { '2027-10-16': 10926, '2027-10-17': 10926, '2027-10-18': 10926 }),
  ],
};

export async function seed(data: SeedData = DATA): Promise<void> {
  await env.DB.batch(seedStatements(data).map((sql) => env.DB.prepare(sql)));
}

/** Starts a test from a clean database. */
export async function reset(): Promise<void> {
  // Everything else goes with its trip.
  const tables = ['trips', 'profiles', 'phones', 'settings'];
  // All in one go: a test that moves the clock can leave a new exchange rate still being saved in the background.
  await env.DB.batch([
    ...[...tables.map((t) => `DELETE FROM ${t}`), ...seedStatements(DATA)].map((sql) => env.DB.prepare(sql)),
    // A fresh rate, so tests never call the real exchange-rate service.
    env.DB.prepare("UPDATE settings SET value = json_set(value, '$.fetchedAt', ?) WHERE key LIKE 'rate:%'").bind(Date.now()),
  ]);
}

export interface Reply<T = Record<string, unknown>> {
  status: number;
  body: T & { error?: string; fields?: Record<string, string> };
  headers: Headers;
}

/** One phone: keeps its own cookies. */
export class Phone {
  private cookies = new Map<string, string>();
  constructor(private code: string | null = 'test-group-code') {}

  async raw(method: string, path: string, body?: BodyInit, headers: Record<string, string> = {}): Promise<Response> {
    const response = await exports.default.fetch(`https://trip.test${path}`, {
      method,
      redirect: 'manual',
      body: body ?? null,
      headers: {
        ...(this.code === null ? {} : { 'X-Trip-Code': this.code }),
        ...(this.cookies.size ? { Cookie: [...this.cookies].map(([k, v]) => `${k}=${v}`).join('; ') } : {}),
        ...headers,
      },
    });
    for (const line of response.headers.getSetCookie()) {
      const [name, value] = line.split(';')[0]!.split('=') as [string, string];
      if (value) this.cookies.set(name, value);
      else this.cookies.delete(name);
    }
    return response;
  }

  async call<T = Record<string, unknown>>(method: string, path: string, body?: unknown): Promise<Reply<T>> {
    const response = await this.raw(method, path, body === undefined ? undefined : JSON.stringify(body));
    return { status: response.status, body: (await response.json()) as Reply<T>['body'], headers: response.headers };
  }

  trip = async (): Promise<TripState> => (await this.call<TripState>('GET', '/api/trip')).body as TripState;
  claim = (personId: string, pin = '1234') => this.call('POST', '/api/claim', { personId, pin });
  copyCookiesTo(other: Phone): void {
    this.cookies.forEach((v, k) => other.cookies.set(k, v));
  }
}

export async function signedIn(personId: string, pin = '1234'): Promise<Phone> {
  const phone = new Phone();
  await phone.claim(personId, pin);
  return phone;
}

/** A phone that has just opened the owner's link. */
export async function owner(): Promise<Phone> {
  const phone = new Phone();
  await (await phone.raw('GET', '/o/test-organiser-code')).body?.cancel();
  return phone;
}

/** An admin who got there with the owner's link. Priya, unless a test says otherwise. */
export async function admin(personId = 'priya'): Promise<Phone> {
  const phone = await owner();
  const replies = [await phone.claim(personId), await phone.call('POST', '/api/become-admin')];
  if (replies.some((r) => r.status !== 200)) throw new Error(JSON.stringify(replies.map((r) => r.body)));
  return phone;
}

export const flight = (date: string, time: string | null = null, extra: Record<string, unknown> = {}) => ({
  date, time, flightNo: null, airport: null, source: 'typed', ...extra,
});

/** Saves flights, then confirms the nights that follow from them. */
export async function confirmAll(phone: Phone, land: [string, string | null], leave: [string, string | null], answers = {}, arrivalChoice: string | null = null): Promise<void> {
  const flights = await phone.call('PUT', '/api/me/flights', { in: flight(...land), out: flight(...leave) });
  const nights = await phone.call('PUT', '/api/me/nights', { answers, arrivalChoice });
  if (flights.status !== 200 || nights.status !== 200) throw new Error(JSON.stringify([flights.body, nights.body]));
}

export const PDF = new TextEncoder().encode('%PDF-1.4 made up');
export const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);
