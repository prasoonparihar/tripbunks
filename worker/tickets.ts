/** Ticket files: kept in KV, opened only by their owner and admins, deleted a week after the trip. */
import { MAX_TICKETS_EACH, MAX_TICKET_BYTES } from '../shared/api';
import { ticketsDeletedOn, type TripPlan } from '../shared/itinerary';
import type { Env } from './env';
import { Problem } from './problem';

/** Noon UTC, which is the same date almost everywhere. KV deletes the files itself. */
const deletedAt = (plan: TripPlan): number => Date.parse(`${ticketsDeletedOn(plan)}T12:00:00Z`) / 1000;

const key = (id: string) => `ticket:${id}`;

/** Trusts the file's own first bytes, not its name or what the browser claims. */
export function fileType(bytes: Uint8Array): string | null {
  const starts = (...sig: number[]) => sig.every((b, i) => bytes[i] === b);
  const ascii = (at: number, word: string) => [...word].every((c, i) => bytes[at + i] === c.charCodeAt(0));
  if (ascii(0, '%PDF-')) return 'application/pdf';
  if (starts(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)) return 'image/png';
  if (starts(0xff, 0xd8, 0xff)) return 'image/jpeg';
  if (ascii(0, 'RIFF') && ascii(8, 'WEBP')) return 'image/webp';
  return null;
}

export async function addTicket(request: Request, env: Env, plan: TripPlan, me: string): Promise<{ id: string }> {
  const tooBig = new Problem(413, 'That file is over 10 MB. Try a screenshot of it instead.');
  if (Number(request.headers.get('Content-Length') ?? 0) > MAX_TICKET_BYTES) throw tooBig;
  const bytes = new Uint8Array(await request.arrayBuffer());
  if (bytes.length > MAX_TICKET_BYTES) throw tooBig;
  const mime = fileType(bytes);
  if (!mime) throw new Problem(415, 'Add a PDF, or a PNG, JPG or WebP picture.');

  const id = crypto.randomUUID();
  // Insert only while there is room, so two uploads at once cannot go over the limit.
  const saved = await env.DB.prepare(
    `INSERT INTO tickets (id, member_id, mime, bytes, added_at)
     SELECT ?1, ?2, ?3, ?4, ?5 WHERE (SELECT COUNT(*) FROM tickets WHERE member_id = ?2) < ?6`,
  )
    .bind(id, me, mime, bytes.length, Date.now(), MAX_TICKETS_EACH)
    .run();
  if (saved.meta.changes !== 1) throw new Problem(409, `You already have ${MAX_TICKETS_EACH} tickets here. Remove one first.`);
  try {
    await env.TICKETS.put(key(id), bytes, { expiration: Math.max(deletedAt(plan), Math.floor(Date.now() / 1000) + 3600) });
  } catch (error) {
    await env.DB.prepare('DELETE FROM tickets WHERE id = ?').bind(id).run();
    throw error;
  }
  return { id };
}

/** Which trip a ticket belongs to. Its link opens in a new tab, which can't say. */
export const tripOfTicket = async (env: Env, id: string): Promise<string | null> =>
  (await env.DB.prepare('SELECT m.trip_id FROM tickets t JOIN members m ON m.id = t.member_id JOIN trips ON trips.id = m.trip_id WHERE t.id = ? AND trips.deleted_at IS NULL').bind(id).first<{ trip_id: string }>())?.trip_id ?? null;

export async function openTicket(env: Env, id: string, tripId: string | null, me: string | null, admin: boolean): Promise<Response> {
  const row = await env.DB.prepare('SELECT t.member_id, t.mime FROM tickets t JOIN members m ON m.id = t.member_id WHERE t.id = ? AND m.trip_id = ?').bind(id, tripId).first<{ member_id: string; mime: string }>();
  // The same answer whether it is missing or someone else's.
  const missing = new Problem(404, 'That ticket is not here any more.');
  if (!row || !(admin || row.member_id === me)) throw missing;
  const file = await env.TICKETS.get(key(id), 'stream');
  if (!file) throw missing;
  return new Response(file, {
    headers: {
      'Content-Type': row.mime,
      'Content-Disposition': 'inline; filename="ticket"',
      'Cache-Control': 'private, no-store',
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': row.mime === 'application/pdf' ? "default-src 'none'" : "default-src 'none'; sandbox",
      'X-Robots-Tag': 'noindex',
    },
  });
}

export async function removeTicket(env: Env, id: string, me: string): Promise<void> {
  const gone = await env.DB.prepare('DELETE FROM tickets WHERE id = ? AND member_id = ?').bind(id, me).run();
  if (gone.meta.changes !== 1) throw new Problem(404, 'That ticket is not here any more.');
  await env.TICKETS.delete(key(id));
}

/** Removes every ticket file on a trip that is about to be erased. */
export async function removeTripTickets(env: Env, tripId: string): Promise<void> {
  const { results } = await env.DB.prepare('SELECT t.id FROM tickets t JOIN members m ON m.id = t.member_id WHERE m.trip_id = ?').bind(tripId).all<{ id: string }>();
  await Promise.all(results.map((r) => env.TICKETS.delete(key(r.id))));
}

/** Removes every ticket file belonging to someone who is being taken off the list. */
export async function removeAllTickets(env: Env, personId: string): Promise<void> {
  const { results } = await env.DB.prepare('SELECT id FROM tickets WHERE member_id = ?').bind(personId).all<{ id: string }>();
  await Promise.all(results.map((r) => env.TICKETS.delete(key(r.id))));
}
