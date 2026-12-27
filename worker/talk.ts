/** Updates from admins, comments on stays, and what each person has seen of them. */
import { KEEP_UPDATES, MAX_COMMENTS_EACH_STAY, MAX_TEXT, chatLink, tidyText, type Comment, type Talk, type Update } from '../shared/talk';
import { log } from './admins';
import type { Env } from './env';
import { Problem, readJson } from './problem';
import type { Trip } from './trips';

/** So a stuck button or a script can't fill the list. */
const PAUSE = 2000;

const gone = (what: string) => new Problem(404, `That ${what} is not here any more. Refresh the page.`);
const readText = (given: unknown): string => {
  const text = tidyText(given);
  if (text === null) throw new Problem(400, `Write something, in up to ${MAX_TEXT} characters.`, { text: `Write up to ${MAX_TEXT} characters.` });
  return text;
};
const numberOf = (id: string): number => (/^\d{1,15}$/.test(id) ? Number(id) : -1);

export interface TalkState {
  updates: Update[];
  newUpdate: boolean;
  chat: string | null;
  talk: Talk[];
}
export const NO_TALK: TalkState = { updates: [], newUpdate: false, chat: null, talk: [] };

/** Everyone approved needs this on each refresh, so it holds counts, not comments. */
export async function loadTalk(env: Env, trip: Trip, me: string): Promise<TalkState> {
  const [updates, seen, chat, talk] = await env.DB.batch<never>([
    env.DB.prepare('SELECT id, at, who, text FROM updates WHERE trip_id = ? ORDER BY id DESC').bind(trip.id),
    env.DB.prepare("SELECT upto FROM seen WHERE member_id = ? AND what = 'updates'").bind(me),
    env.DB.prepare('SELECT chat_link FROM trips WHERE id = ?').bind(trip.id),
    env.DB.prepare(
      `SELECT stay_id AS stayId, SUM(removed = 0) AS count, SUM(question = 1 AND answered = 0 AND removed = 0) AS open,
         MAX(CASE WHEN member_id IS NOT ?2 AND removed = 0 THEN id ELSE 0 END) > COALESCE((SELECT upto FROM seen WHERE member_id = ?2 AND what = stay_id), 0) AS unread
       FROM comments WHERE trip_id = ?1 GROUP BY stay_id`,
    ).bind(trip.id, me),
  ]);
  const news = updates!.results as Update[];
  return {
    updates: news,
    newUpdate: (news[0]?.id ?? 0) > ((seen!.results as { upto: number }[])[0]?.upto ?? 0),
    chat: (chat!.results as { chat_link: string | null }[])[0]?.chat_link ?? null,
    talk: (talk!.results as (Omit<Talk, 'unread'> & { unread: number })[]).map((t) => ({ ...t, unread: t.unread === 1 })),
  };
}

export async function postUpdate(request: Request, env: Env, trip: Trip, me: string): Promise<{ ok: true }> {
  const text = readText((await readJson<{ text: string }>(request)).text);
  const now = Date.now();
  const [added] = await env.DB.batch([
    env.DB.prepare('INSERT INTO updates (trip_id, at, who, text) SELECT ?1, ?2, name, ?3 FROM members WHERE id = ?4 AND NOT EXISTS (SELECT 1 FROM updates WHERE trip_id = ?1 AND text = ?3 AND at > ?2 - 60000)').bind(trip.id, now, text, me),
    env.DB.prepare('DELETE FROM updates WHERE trip_id = ?1 AND id <= (SELECT id FROM updates WHERE trip_id = ?1 ORDER BY id DESC LIMIT 1 OFFSET ?2)').bind(trip.id, KEEP_UPDATES),
    // Whoever writes it has seen it.
    env.DB.prepare("INSERT OR REPLACE INTO seen (member_id, what, upto) SELECT ?1, 'updates', MAX(id) FROM updates WHERE trip_id = ?2 HAVING MAX(id) IS NOT NULL").bind(me, trip.id),
  ]);
  // Pressing twice posts it once.
  if (added!.meta.changes > 0) await log(env, trip, me, 'posted an update');
  return { ok: true };
}

export async function removeUpdate(env: Env, trip: Trip, me: string, id: string): Promise<{ ok: true }> {
  const done = await env.DB.prepare('DELETE FROM updates WHERE id = ? AND trip_id = ?').bind(numberOf(id), trip.id).run();
  if (done.meta.changes < 1) throw gone('update');
  await log(env, trip, me, 'deleted an update');
  return { ok: true };
}

/** Keeps the WhatsApp group's invite link, or clears it. */
export async function saveChat(request: Request, env: Env, trip: Trip, me: string): Promise<{ ok: true }> {
  const { link } = await readJson<{ link: string }>(request);
  if (typeof link !== 'string') throw new Problem(400, 'That request did not make sense. Refresh the page and try again.');
  const clean = link.trim() === '' ? null : chatLink(link);
  if (link.trim() !== '' && !clean) throw new Problem(400, 'Paste an invite link from WhatsApp.', { link: 'It starts with https://chat.whatsapp.com/' });
  await env.DB.prepare('UPDATE trips SET chat_link = ? WHERE id = ?').bind(clean, trip.id).run();
  await log(env, trip, me, clean ? 'saved the WhatsApp group link' : 'removed the WhatsApp group link');
  return { ok: true };
}

/** Remembers what someone has seen. It never goes backwards. */
export async function markSeen(request: Request, env: Env, trip: Trip, me: string): Promise<{ ok: true }> {
  const { what, upto } = await readJson<{ what: string; upto: number }>(request);
  if (typeof what !== 'string' || !Number.isSafeInteger(upto) || upto! < 0) throw new Problem(400, 'That request did not make sense. Refresh the page and try again.');
  await env.DB.prepare(
    `INSERT INTO seen (member_id, what, upto) SELECT ?1, ?2, ?3 WHERE ?2 = 'updates' OR EXISTS (SELECT 1 FROM stays WHERE id = ?2 AND trip_id = ?4)
     ON CONFLICT (member_id, what) DO UPDATE SET upto = MAX(upto, excluded.upto)`,
  )
    .bind(me, what, upto!, trip.id)
    .run();
  return { ok: true };
}

const shownStay = async (env: Env, trip: Trip, id: string, admin: boolean): Promise<void> => {
  if (!(await env.DB.prepare('SELECT 1 FROM stays WHERE id = ? AND trip_id = ? AND (hidden = 0 OR ?)').bind(id, trip.id, admin ? 1 : 0).first())) throw gone('stay');
};

export async function loadComments(env: Env, trip: Trip, stayId: string, admin: boolean): Promise<Comment[]> {
  await shownStay(env, trip, stayId, admin);
  const { results } = await env.DB.prepare('SELECT id, member_id AS personId, at, text, question, answered, removed FROM comments WHERE trip_id = ? AND stay_id = ? ORDER BY id')
    .bind(trip.id, stayId)
    .all<Omit<Comment, 'question' | 'answered' | 'removed'> & Record<'question' | 'answered' | 'removed', number>>();
  return results.map((c) => ({ ...c, question: c.question === 1, answered: c.answered === 1, removed: c.removed === 1 }));
}

export async function addComment(request: Request, env: Env, trip: Trip, me: string, admin: boolean, stayId: string): Promise<{ ok: true }> {
  const body = await readJson<{ text: string; question: boolean }>(request);
  const text = readText(body.text);
  await shownStay(env, trip, stayId, admin);
  const now = Date.now();
  const done = await env.DB.prepare(
    `INSERT INTO comments (trip_id, stay_id, member_id, at, text, question) SELECT ?1, ?2, ?3, ?4, ?5, ?6
     WHERE (SELECT COUNT(*) FROM comments WHERE trip_id = ?1 AND stay_id = ?2) < ?7 AND NOT EXISTS (SELECT 1 FROM comments WHERE member_id = ?3 AND at > ?4 - ?8)`,
  )
    .bind(trip.id, stayId, me, now, text, body.question === true ? 1 : 0, MAX_COMMENTS_EACH_STAY, PAUSE)
    .run();
  if (done.meta.changes === 1) return { ok: true };
  const full = await env.DB.prepare('SELECT COUNT(*) AS n FROM comments WHERE trip_id = ? AND stay_id = ?').bind(trip.id, stayId).first<number>('n');
  if ((full ?? 0) >= MAX_COMMENTS_EACH_STAY) throw new Problem(409, `This stay already has ${MAX_COMMENTS_EACH_STAY} comments. Carry on in your group chat.`);
  throw new Problem(429, 'That was quick. Wait a moment, then send it again.');
}

/** People delete their own. When an admin takes one away, the others see that they did. */
export async function removeComment(env: Env, trip: Trip, me: string, admin: boolean, id: string): Promise<{ ok: true }> {
  const own = await env.DB.prepare('DELETE FROM comments WHERE id = ? AND trip_id = ? AND member_id = ? AND removed = 0').bind(numberOf(id), trip.id, me).run();
  if (own.meta.changes === 1) return { ok: true };
  if (!admin) throw new Problem(403, 'Only the person who wrote it, or an admin, can delete a comment.');
  const done = await env.DB.prepare("UPDATE comments SET removed = 1, text = '' WHERE id = ? AND trip_id = ? AND removed = 0").bind(numberOf(id), trip.id).run();
  if (done.meta.changes < 1) throw gone('comment');
  await log(env, trip, me, 'removed a comment');
  return { ok: true };
}

export async function markAnswered(request: Request, env: Env, trip: Trip, me: string, admin: boolean, id: string): Promise<{ ok: true }> {
  const { answered } = await readJson<{ answered: boolean }>(request);
  const done = await env.DB.prepare('UPDATE comments SET answered = ? WHERE id = ? AND trip_id = ? AND question = 1 AND removed = 0 AND (member_id = ? OR ?)')
    .bind(answered === true ? 1 : 0, numberOf(id), trip.id, me, admin ? 1 : 0)
    .run();
  if (done.meta.changes < 1) throw new Problem(403, 'Only the person who asked, or an admin, can do that.');
  return { ok: true };
}
