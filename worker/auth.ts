/** Link codes, PINs, and the owner's cookie. Who is signed in on a phone is in phones.ts. */
import type { Env } from './env';

const text = new TextEncoder();

/** Shorter codes could be guessed, and placeholders are public. */
const MIN_LENGTH = { SETUP_PASSWORD: 12, GROUP_CODE: 12, ORGANISER_CODE: 12, SESSION_SECRET: 24 } as const;
type Code = keyof typeof MIN_LENGTH;
const OWNER = 'trip_owner';
/** The owner's link only has to last long enough to pick a name and press a button. */
const OWNER_SECONDS = 60 * 60;

export async function sign(secret: string, message: string): Promise<string> {
  const key = await crypto.subtle.importKey('raw', text.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const mac = new Uint8Array(await crypto.subtle.sign('HMAC', key, text.encode(message)));
  return Array.from(mac, (b) => b.toString(16).padStart(2, '0')).join('');
}

/** Compares two secrets without revealing, through timing, how much of them matched. */
export async function sameSecret(a: string, b: string): Promise<boolean> {
  const [x, y] = await Promise.all([a, b].map((s) => crypto.subtle.digest('SHA-256', text.encode(s))));
  return crypto.subtle.timingSafeEqual(x!, y!);
}

const isGood = (env: Env, key: Code): boolean => (env[key] ?? '').length >= MIN_LENGTH[key] && !/^change-?me/i.test(env[key]!);

/** The secrets that are missing, too short or still a placeholder. A site needs a setup password, or the two codes older copies have. */
export function missingCodes(env: Env): Code[] {
  const older = Boolean(env.GROUP_CODE || env.ORGANISER_CODE) && !env.SETUP_PASSWORD;
  const needed: Code[] = older ? ['GROUP_CODE', 'ORGANISER_CODE', 'SESSION_SECRET'] : ['SETUP_PASSWORD', 'SESSION_SECRET'];
  // A code that is set has to be a good one, even next to a setup password.
  const set = (['GROUP_CODE', 'ORGANISER_CODE'] as const).filter((key) => env[key]);
  return [...new Set([...needed, ...set])].filter((key) => !isGood(env, key));
}

/** Works out the two link codes for a copy that only has a setup password. They can't be worked back to it. */
export const withCodes = async (env: Env): Promise<Env> => ({
  ...env,
  GROUP_CODE: env.GROUP_CODE || (await sign(env.SESSION_SECRET, 'first-trip')).slice(0, 32),
  // Changing the password ends the owner's old cookies.
  ORGANISER_CODE: env.ORGANISER_CODE || (await sign(env.SESSION_SECRET, `owner-link:${env.SETUP_PASSWORD}`)),
});

/** PINs are stored only as a keyed hash that is useless without the server's secret. */
export const pinMac = (env: Env, profileId: string, pin: string): Promise<string> => sign(env.SESSION_SECRET, `pin:${profileId}:${pin}`);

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
export const resetMac = (env: Env, memberId: string, code: string): Promise<string> =>
  sign(env.SESSION_SECRET, `reset:${memberId}:${code.toUpperCase().replace(/[^A-Z0-9]/g, '')}`);

export function cookie(request: Request, name: string, value: string, maxAge: number): string {
  // Safari refuses Secure cookies on http://localhost, so only ask for them on https.
  const secure = new URL(request.url).protocol === 'https:' ? '; Secure' : '';
  return `${name}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${secure}`;
}

export const isCurrent = (expires: string) => /^\d+$/.test(expires) && Number(expires) * 1000 > Date.now();

export function readCookie(request: Request, name: string): string | null {
  const header = request.headers.get('Cookie') ?? '';
  const found = header.split(/;\s*/).find((part) => part.startsWith(`${name}=`));
  return found ? found.slice(name.length + 1) : null;
}

/** The secret part of a one-time admin link. Too long to guess. */
export const newInviteCode = (): string => Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('');
export const inviteMac = (env: Env, code: string): Promise<string> => sign(env.SESSION_SECRET, `invite:${code}`);

// Tied to the owner's code, so changing the code ends it.
const ownerMac = (env: Env, expires: string) => sign(env.SESSION_SECRET, `owner:${env.ORGANISER_CODE}:${expires}`);

/** Shows that someone opened the owner's link in the last hour. It lets them become an admin, and nothing else until they do. */
export async function ownerCookie(request: Request, env: Env): Promise<string> {
  const expires = String(Math.floor(Date.now() / 1000) + OWNER_SECONDS);
  return cookie(request, OWNER, `${expires}.${await ownerMac(env, expires)}`, OWNER_SECONDS);
}

export const clearOwnerCookie = (request: Request): string => cookie(request, OWNER, '', 0);

export async function isOwner(request: Request, env: Env): Promise<boolean> {
  const [expires, mac] = (readCookie(request, OWNER) ?? '').split('.');
  return Boolean(expires && mac) && isCurrent(expires!) && sameSecret(mac!, await ownerMac(env, expires!));
}
