/** Link codes, PINs and sign-in cookies. */
import type { Env } from './env';

const text = new TextEncoder();

/** After the trip there is nothing left to sign in to. */
export const SESSION_ENDS = Date.UTC(2027, 10, 1);
/** Shorter codes could be guessed, and placeholders are public. */
const MIN_LENGTH = { GROUP_CODE: 12, ORGANISER_CODE: 12, SESSION_SECRET: 24 } as const;
const ME = 'trip_me';
const ORGANISER = 'trip_organiser';

async function sign(secret: string, message: string): Promise<string> {
  const key = await crypto.subtle.importKey('raw', text.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const mac = new Uint8Array(await crypto.subtle.sign('HMAC', key, text.encode(message)));
  return Array.from(mac, (b) => b.toString(16).padStart(2, '0')).join('');
}

/** Compares two secrets without revealing, through timing, how much of them matched. */
export async function sameSecret(a: string, b: string): Promise<boolean> {
  const [x, y] = await Promise.all([a, b].map((s) => crypto.subtle.digest('SHA-256', text.encode(s))));
  return crypto.subtle.timingSafeEqual(x!, y!);
}

/** Whether every secret has been set to something that is long enough and not a placeholder. */
export const isSetUp = (env: Env): boolean =>
  (Object.keys(MIN_LENGTH) as (keyof typeof MIN_LENGTH)[]).every((key) => (env[key] ?? '').length >= MIN_LENGTH[key] && !/^change-?me/i.test(env[key]));

/** PINs are stored only as a keyed hash that is useless without the server's secret. */
export const pinMac = (env: Env, personId: string, pin: string): Promise<string> => sign(env.SESSION_SECRET, `pin:${personId}:${pin}`);

// No I, L, O, 0 or 1, which are easy to mix up.
const CODE_LETTERS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const CODE_LENGTH = 10;

/** A one-time code for choosing a new PIN, such as "K7MPQ-3XWRT". */
export function newResetCode(): string {
  let code = '';
  while (code.length < CODE_LENGTH) {
    const [byte] = crypto.getRandomValues(new Uint8Array(1));
    // Skip the last few values, so every letter is equally likely.
    if (byte! < 256 - (256 % CODE_LETTERS.length)) code += CODE_LETTERS[byte! % CODE_LETTERS.length];
  }
  return `${code.slice(0, 5)}-${code.slice(5)}`;
}

/** Reset codes are stored like PINs. Capitals, spaces and dashes don't matter when typing one. */
export const resetMac = (env: Env, personId: string, code: string): Promise<string> =>
  sign(env.SESSION_SECRET, `reset:${personId}:${code.toUpperCase().replace(/[^A-Z0-9]/g, '')}`);

function cookie(request: Request, name: string, value: string, maxAge: number): string {
  // Safari refuses Secure cookies on http://localhost, so only ask for them on https.
  const secure = new URL(request.url).protocol === 'https:' ? '; Secure' : '';
  return `${name}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${secure}`;
}

const lifetime = () => Math.max(0, Math.floor((SESSION_ENDS - Date.now()) / 1000));

/** When a cookie made now stops working, in seconds. It is signed, because Max-Age is only a request to the browser. */
const expiry = () => Math.floor(Date.now() / 1000) + lifetime();
const isCurrent = (expires: string) => /^\d+$/.test(expires) && Number(expires) * 1000 > Date.now();

function readCookie(request: Request, name: string): string | null {
  const header = request.headers.get('Cookie') ?? '';
  const found = header.split(/;\s*/).find((part) => part.startsWith(`${name}=`));
  return found ? found.slice(name.length + 1) : null;
}

export async function personCookie(request: Request, env: Env, personId: string, version: number): Promise<string> {
  const payload = `${personId}.${version}.${expiry()}`;
  return cookie(request, ME, `${payload}.${await sign(env.SESSION_SECRET, `me:${payload}`)}`, lifetime());
}

export const clearPersonCookie = (request: Request): string => cookie(request, ME, '', 0);

/** The signed-in person's id, if their cookie is genuine and their PIN has not been reset since. */
export async function readPerson(request: Request, env: Env): Promise<string | null> {
  const [id, version, expires, mac] = (readCookie(request, ME) ?? '').split('.');
  if (!id || !version || !expires || !mac || !isCurrent(expires)) return null;
  if (!(await sameSecret(mac, await sign(env.SESSION_SECRET, `me:${id}.${version}.${expires}`)))) return null;
  const row = await env.DB.prepare('SELECT session_version FROM people WHERE id = ?').bind(id).first<{ session_version: number }>();
  return row && String(row.session_version) === version ? id : null;
}

// The organiser's cookie is tied to their code, so changing the code signs them out everywhere.
const organiserMac = (env: Env, expires: string) => sign(env.SESSION_SECRET, `organiser:${env.ORGANISER_CODE}:${expires}`);

export async function organiserCookie(request: Request, env: Env): Promise<string> {
  const expires = String(expiry());
  return cookie(request, ORGANISER, `${expires}.${await organiserMac(env, expires)}`, lifetime());
}

export async function isOrganiser(request: Request, env: Env): Promise<boolean> {
  const [expires, mac] = (readCookie(request, ORGANISER) ?? '').split('.');
  return Boolean(expires && mac) && isCurrent(expires!) && sameSecret(mac!, await organiserMac(env, expires!));
}
