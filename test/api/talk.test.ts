import { env } from 'cloudflare:workers';
import { beforeEach, describe, expect, it } from 'vitest';
import { KEEP_UPDATES, MAX_COMMENTS_EACH_STAY, MAX_TEXT, type Comment } from '../../shared/talk';
import { Phone, admin, reset, signedIn } from './helpers';

beforeEach(reset);

const stranger = async () => {
  const phone = new Phone();
  await phone.call('POST', '/api/claim', { name: 'Zoya', pin: '1234' });
  return phone;
};

describe('an update', () => {
  const post = (phone: Phone, text: unknown) => phone.call('POST', '/api/organise/updates', { text });

  it('reaches approved people, as new until they have seen it', async () => {
    const [boss, asha] = [await admin(), await signedIn('asha')];
    expect((await Promise.all([post(boss, 'Phuket is <b>booked</b>'), post(boss, 'Phuket is <b>booked</b>')])).map((r) => r.status)).toEqual([201, 201]);
    const trip = await asha.trip();
    expect(trip.updates).toMatchObject([{ who: 'Priya', text: 'Phuket is <b>booked</b>' }]);
    expect([trip.newUpdate, (await boss.trip()).newUpdate]).toEqual([true, false]);
    const { id } = trip.updates[0]!;
    await asha.call('PUT', '/api/me/seen', { what: 'updates', upto: id });
    await asha.call('PUT', '/api/me/seen', { what: 'updates', upto: 0 });
    expect((await asha.trip()).newUpdate).toBe(false);
    for (const phone of [new Phone(), await stranger()]) expect(await phone.trip()).toMatchObject({ updates: [], newUpdate: false, chat: null, talk: [] });
  });
  it('is written and deleted by admins only', async () => {
    const [boss, asha] = [await admin(), await signedIn('asha')];
    expect((await post(asha, 'Hi')).status).toBe(403);
    for (const bad of ['', '  ', null, 7, 'x'.repeat(MAX_TEXT + 1)]) expect((await post(boss, bad)).status).toBe(400);
    await post(boss, 'Hi');
    const { id } = (await asha.trip()).updates[0]!;
    expect((await asha.call('DELETE', `/api/organise/updates/${id}`)).status).toBe(403);
    expect((await boss.call('DELETE', `/api/organise/updates/${id}`)).status).toBe(200);
    expect((await boss.call('DELETE', `/api/organise/updates/${id}`)).status).toBe(404);
    expect(await asha.trip()).toMatchObject({ updates: [], newUpdate: false });
  });
  it('pushes out the oldest when there are many', async () => {
    const boss = await admin();
    for (let i = 0; i <= KEEP_UPDATES; i += 1) await post(boss, `Update ${i}`);
    const { updates } = await boss.trip();
    expect([updates.length, updates[0]!.text, updates.at(-1)!.text]).toEqual([KEEP_UPDATES, `Update ${KEEP_UPDATES}`, 'Update 1']);
  });
});

it('keeps only a real WhatsApp group link, for approved people', async () => {
  const [boss, asha] = [await admin(), await signedIn('asha')];
  const save = (phone: Phone, link: unknown) => phone.call('PUT', '/api/organise/chat', { link });
  expect((await save(asha, 'https://chat.whatsapp.com/AbCdEf123456')).status).toBe(403);
  for (const bad of ['https://evil.example/AbCdEf123456', 'javascript:alert(1)', 5]) expect((await save(boss, bad)).status).toBe(400);
  expect((await save(boss, 'https://chat.whatsapp.com/AbCdEf123456?x=1')).status).toBe(200);
  expect([(await asha.trip()).chat, (await (await stranger()).trip()).chat, (await new Phone().trip()).chat]).toEqual(['https://chat.whatsapp.com/AbCdEf123456', null, null]);
  await save(boss, ' ');
  expect((await asha.trip()).chat).toBeNull();
});

describe('a comment', () => {
  const PATH = '/api/stays/hkt-1/comments';
  const list = async (phone: Phone) => (await phone.call<Comment[]>('GET', PATH)).body as unknown as Comment[];
  const say = async (phone: Phone, text: string, question = false) => {
    await env.DB.prepare('UPDATE comments SET at = at - 5000').run(); // Skips the pause between two comments.
    return (await phone.call('POST', PATH, { text, question })).status;
  };

  it('is read by everyone approved, and unread until they open it', async () => {
    const [asha, rohan] = [await signedIn('asha'), await signedIn('rohan')];
    expect(await say(asha, 'Is there a pool?', true)).toBe(201);
    expect(await list(rohan)).toMatchObject([{ personId: 'asha', text: 'Is there a pool?', question: true, answered: false, removed: false }]);
    const talk = async (phone: Phone) => (await phone.trip()).talk;
    expect(await talk(rohan)).toEqual([{ stayId: 'hkt-1', count: 1, open: 1, unread: true }]);
    expect((await talk(asha))[0]!.unread).toBe(false);
    await rohan.call('PUT', '/api/me/seen', { what: 'hkt-1', upto: (await list(rohan))[0]!.id });
    expect((await talk(rohan))[0]!.unread).toBe(false);
    for (const [phone, status] of [[new Phone(), 401], [await stranger(), 403]] as const) {
      expect([(await phone.call('GET', PATH)).status, await say(phone, 'Hi')]).toEqual([status, status]);
      expect((await phone.trip()).talk).toEqual([]);
    }
  });

  it('is deleted by whoever wrote it, or emptied by an admin', async () => {
    const [asha, rohan, boss] = [await signedIn('asha'), await signedIn('rohan'), await admin()];
    await say(asha, 'Mine');
    await say(asha, 'Rude words');
    const [first, second] = await list(asha);
    expect((await rohan.call('DELETE', `/api/comments/${first!.id}`)).status).toBe(403);
    expect((await asha.call('DELETE', `/api/comments/${first!.id}`)).status).toBe(200);
    expect((await boss.call('DELETE', `/api/comments/${second!.id}`)).status).toBe(200);
    expect(await list(rohan)).toMatchObject([{ id: second!.id, removed: true, text: '' }]);
    expect(await env.DB.prepare("SELECT COUNT(*) AS n FROM comments WHERE text LIKE '%Rude%'").first('n')).toBe(0);
    // Whoever wrote it can't wipe the note that an admin removed it.
    expect((await asha.call('DELETE', `/api/comments/${second!.id}`)).status).toBe(403);
  });

  it('is marked answered by whoever asked, or an admin', async () => {
    const [asha, rohan, boss] = [await signedIn('asha'), await signedIn('rohan'), await admin()];
    await say(asha, 'Pool?', true);
    await say(asha, 'Nice', false);
    const [question, plain] = await list(asha);
    const mark = async (phone: Phone, id: number, answered = true) => (await phone.call('PUT', `/api/comments/${id}`, { answered })).status;
    expect([await mark(rohan, question!.id), await mark(asha, plain!.id), await mark(asha, question!.id)]).toEqual([403, 403, 200]);
    expect((await asha.trip()).talk[0]!.open).toBe(0);
    expect([await mark(boss, question!.id, false), (await asha.trip()).talk[0]!.open]).toEqual([200, 1]);
  });

  it('cannot flood a stay', async () => {
    const asha = await signedIn('asha');
    const together = await Promise.all([1, 2, 3].map((i) => asha.call('POST', PATH, { text: `Hi ${i}` })));
    expect(together.map((r) => r.status).sort()).toEqual([201, 429, 429]);
    await env.DB.prepare(
      `WITH RECURSIVE n(i) AS (SELECT 2 UNION ALL SELECT i + 1 FROM n WHERE i < ?) INSERT INTO comments (trip_id, stay_id, member_id, at, text) SELECT 'first', 'hkt-1', 'rohan', i, 'x' FROM n`,
    ).bind(MAX_COMMENTS_EACH_STAY).run();
    expect(await say(asha, 'One more')).toBe(409);
    expect(await say(asha, 'x'.repeat(MAX_TEXT + 1))).toBe(400);
  });

  it('goes out of sight with a stay taken off the list', async () => {
    const [asha, boss] = [await signedIn('asha'), await admin()];
    await say(asha, 'Hi');
    await boss.call('PUT', '/api/organise/stays/hkt-1', { hidden: true });
    expect([(await asha.call('GET', PATH)).status, await say(asha, 'Hi'), (await boss.call('GET', PATH)).status]).toEqual([404, 404, 200]);
  });

  it('stops whoever added the stay deleting it, and outlives whoever wrote it', async () => {
    const [asha, rohan, boss] = [await signedIn('asha'), await signedIn('rohan'), await admin()];
    await env.DB.prepare("UPDATE stays SET added_by = 'asha' WHERE id = 'hkt-1'").run();
    await env.DB.prepare("UPDATE members SET sheet_land_date = NULL WHERE id = 'rohan'").run(); // People who were there from the start stay.
    await say(rohan, 'Lovely');
    expect((await asha.call('DELETE', '/api/stays/hkt-1')).status).toBe(409);
    expect((await boss.call('DELETE', '/api/organise/people/rohan')).status).toBe(200);
    expect(await list(asha)).toMatchObject([{ personId: null, text: 'Lovely' }]);
  });

  it('can still be read on an archived trip', async () => {
    const [asha, boss] = [await signedIn('asha'), await admin()];
    await say(asha, 'Hi');
    await boss.call('PUT', '/api/organise/archive', { archived: true });
    expect(await list(asha)).toHaveLength(1);
    expect(await say(asha, 'More')).toBeGreaterThanOrEqual(400);
  });
});
