/** Two trips in one database. Neither may see, change or even notice the other. */
import { env } from 'cloudflare:workers';
import { beforeEach, describe, expect, it } from 'vitest';
import { DEMO } from '../../shared/demo';
import { linkCode } from '../../worker/trips';
import { PDF, Phone, admin, confirmAll, flight, reset, signedIn } from './helpers';

/** A word in everything the second trip holds, so any leak shows. */
const MARK = 'Zebra';
let code: string;
let boss: Phone;
let meera: string;
let ticket: string;
let words: number;
let news: number;
const BILL = '11111111-1111-4111-8111-111111111111';
const PAID = '22222222-2222-4222-8222-222222222222';
const NONE = '33333333-3333-4333-8333-333333333333';

beforeEach(async () => {
  await reset();
  const plan = { ...DEMO, name: `${MARK} trip` };
  await env.DB.batch([
    env.DB.prepare("INSERT INTO trips (id, plan, reply_by, book_by, created_at) VALUES ('hills', ?, '2027-08-01', '2027-08-02', 1)").bind(JSON.stringify(plan)),
    env.DB.prepare("INSERT INTO stops (trip_id, city, start_count, house_note) VALUES ('hills', 'phuket', 3, ?), ('hills', 'pattaya', 3, NULL)").bind(MARK),
    env.DB.prepare("INSERT INTO stays (id, trip_id, city, position, name, area, url, sleeps, double_beds, single_beds, checked_on) VALUES ('hill-stay', 'hills', 'phuket', 1, ?, '', 'https://example.com/', 4, 2, 0, '2026-12-25')").bind(MARK),
    env.DB.prepare("INSERT INTO members (id, trip_id, name, position) VALUES ('hill-rohan', 'hills', 'Rohan', 1)"),
  ]);
  code = await linkCode(env, 'hills', 1);
  boss = new Phone(code);
  await (await boss.raw('GET', '/o/test-organiser-code')).body?.cancel();
  await boss.call('POST', '/api/claim', { name: `${MARK} Meera`, pin: '5555' });
  expect((await boss.call('POST', '/api/become-admin')).status).toBe(200);
  meera = (await boss.trip()).me!;
  await confirmAll(boss, ['2027-10-13', null], ['2027-10-19', null]);
  await boss.call('PUT', '/api/me/prefs', { sharing: 'double', note: MARK });
  await boss.call('PUT', '/api/me/vote', { stayId: 'hill-stay', value: 'love' });
  await boss.call('PUT', '/api/organise/chat', { link: `https://chat.whatsapp.com/${MARK}123456` });
  await boss.call('POST', '/api/organise/updates', { text: `${MARK} news` });
  await boss.call('POST', '/api/stays/hill-stay/comments', { text: `${MARK}?`, question: true });
  const bill = { id: BILL, what: MARK, currency: DEMO.payCurrency, amount: 100, settled: null, paidBy: meera, split: 'equal', shares: [{ personId: meera, weight: 1 }, { personId: 'hill-rohan', weight: 1 }] };
  expect((await boss.call('POST', '/api/expenses', bill)).status).toBe(201);
  expect((await boss.call('POST', '/api/payments', { id: PAID, from: meera, to: 'hill-rohan', amount: 5 })).status).toBe(201);
  words = (await env.DB.prepare('SELECT id FROM comments').first<number>('id'))!;
  news = (await env.DB.prepare('SELECT id FROM updates').first<number>('id'))!;
  ticket = ((await (await boss.raw('POST', '/api/tickets', PDF as BodyInit)).json()) as { id: string }).id;
});

const snapshot = async () => JSON.stringify([await boss.trip(), (await boss.call('GET', '/api/organise/activity')).body, (await boss.call('GET', '/api/money')).body, (await boss.call('GET', '/api/stays/hill-stay/comments')).body]);

describe('an admin of one trip', () => {
  it('sees nothing of the other', async () => {
    const first = await admin();
    for (const path of ['/api/trip', '/api/organise/activity', '/api/money']) {
      const text = JSON.stringify((await first.call('GET', path)).body);
      for (const secret of [MARK, 'hill', meera, ticket]) expect([path, secret, text.includes(secret)]).toEqual([path, secret, false]);
    }
    const reply = await first.raw('GET', `/api/tickets/${ticket}`);
    await reply.body?.cancel();
    expect(reply.status).toBe(404);
  });

  it('cannot change it, and gets the same answer as for something that does not exist', async () => {
    const first = await admin();
    const before = await snapshot();
    const tries = (person: string, stay: string, file: string, bill: string, paid: string, comment: number, update: number) =>
      [
        ['POST', '/api/organise/pin-reset', { personId: person }],
        ['POST', '/api/organise/approve', { personId: person }],
        ['POST', '/api/organise/admins', { personId: person }],
        ['DELETE', `/api/organise/admins/${person}`],
        ['DELETE', `/api/organise/people/${person}`],
        ['PUT', '/api/organise/going', { personId: person, city: 'phuket', going: false }],
        ['PUT', '/api/organise/stops/phuket', { bookedBy: person }],
        ['PUT', '/api/organise/stops/phuket', { chosenStayId: stay }],
        ['PUT', `/api/organise/quote/${stay}`, { quote: 100 }],
        ['PUT', '/api/me/vote', { stayId: stay, value: 'love' }],
        ['PUT', `/api/organise/stays/${stay}`, { hidden: true }],
        ['PUT', `/api/stays/${stay}`, { revision: '', stay: {} }],
        ['DELETE', `/api/stays/${stay}`],
        ['PUT', '/api/me/vote', { stayId: stay, value: null }],
        ['DELETE', `/api/tickets/${file}`],
        ['GET', `/api/stays/${stay}/comments`, undefined],
        ['POST', `/api/stays/${stay}/comments`, { text: 'Hi' }],
        ['DELETE', `/api/comments/${comment}`, undefined],
        ['PUT', `/api/comments/${comment}`, { answered: true }],
        ['DELETE', `/api/organise/updates/${update}`, undefined],
        ['PUT', `/api/expenses/${bill}`, { revision: '' }],
        ['DELETE', `/api/expenses/${bill}`, undefined],
        ['POST', '/api/expenses', { id: NONE, what: 'x', currency: 'INR', amount: 5, settled: null, paidBy: person, split: 'equal', shares: [{ personId: person, weight: 1 }] }],
        ['POST', '/api/payments', { id: NONE, from: 'priya', to: person, amount: 5 }],
        ['PUT', `/api/payments/${paid}`, undefined],
        ['DELETE', `/api/payments/${paid}`, undefined],
        ['POST', '/api/claim', { personId: person, pin: '5555' }],
        ['POST', '/api/claim', { personId: person, pin: '5555', code: 'AAAAA-AAAAA' }],
      ] as const;
    const [real, made] = [tries(meera, 'hill-stay', ticket, BILL, PAID, words, news), tries('nobody', 'nothing', 'none', NONE, NONE, 999_999, 999_999)];
    for (const [i, [method, path, body]] of real.entries()) {
      const reply = await first.call(method, path, body);
      const same = await first.call(made[i]![0], made[i]![1], made[i]![2]);
      expect([path, reply.status, reply.body.error]).toEqual([path, same.status, same.body.error]);
      expect([path, [400, 403, 404].includes(reply.status)]).toEqual([path, true]);
    }
    expect(await snapshot()).toBe(before);
  });

  it('changes only their own booking, deadlines and list, where both have the same places and names', async () => {
    const first = await admin();
    const before = await snapshot();
    await first.call('PUT', '/api/organise/stops/phuket', { startCount: 9 });
    await first.call('PUT', '/api/organise/booking/phuket', { address: '12 Made Up Road' });
    await first.call('PUT', '/api/organise/dates', { replyBy: '2027-08-20', bookBy: '2027-08-25' });
    await new Phone().call('POST', '/api/claim', { name: `${MARK} Meera`, pin: '1234' });
    expect(await snapshot()).toBe(before);
    expect((await first.trip()).stops.find((s) => s.city === 'phuket')).toMatchObject({ startCount: 9, booking: { address: '12 Made Up Road' } });
  });

  it('cannot use an admin link from the other trip, or remove its last admin', async () => {
    const { code: invite } = (await boss.call<{ code: string }>('POST', '/api/organise/admins', { personId: meera })).body;
    const first = await admin();
    expect((await first.call('POST', '/api/become-admin/accept', { code: invite })).body.error).toContain('no longer works');
    expect((await boss.call('DELETE', `/api/organise/admins/${meera}`)).status).toBe(409);
  });
});

describe('one phone on two trips', () => {
  const both = async () => {
    const phone = await signedIn('rohan', '1111');
    const other = new Phone(code);
    phone.copyCookiesTo(other); // the same browser, on the other trip's link
    expect((await other.trip()).me).toBeNull();
    expect((await other.claim('hill-rohan', '2222')).status).toBe(200);
    return [phone, other] as const;
  };

  it('is signed in to each on its own', async () => {
    const [phone, other] = await both();
    expect([(await phone.trip()).me, (await other.trip()).me]).toEqual(['rohan', 'hill-rohan']);
    await phone.call('POST', '/api/leave');
    expect([(await phone.trip()).me, (await other.trip()).me]).toEqual([null, 'hill-rohan']);
  });

  it('is an admin only where it was made one', async () => {
    const first = await admin();
    const other = new Phone(code);
    first.copyCookiesTo(other);
    await other.claim('hill-rohan', '2222');
    expect([(await first.trip()).admin, (await other.trip()).admin]).toEqual([true, false]);
    expect((await other.call('PUT', '/api/organise/dates', { replyBy: '2027-08-20', bookBy: '2027-08-25' })).status).toBe(403);
  });

  it('loses only the trip whose admin resets the PIN', async () => {
    const [phone, other] = await both();
    await env.DB.prepare("UPDATE members SET profile_id = (SELECT profile_id FROM members WHERE id = 'rohan') WHERE id = 'hill-rohan'").run(); // one person, one PIN
    expect((await new Phone(code).claim('hill-rohan', '1111')).status).toBe(200);
    const { code: reset } = (await boss.call<{ code: string }>('POST', '/api/organise/pin-reset', { personId: 'hill-rohan' })).body;
    expect([(await phone.trip()).me, (await other.trip()).me]).toEqual(['rohan', null]);
    // Whoever has the code gets that trip and nothing else.
    const holder = new Phone(code);
    expect((await holder.call('POST', '/api/claim', { personId: 'hill-rohan', pin: '9999', code: reset })).status).toBe(200);
    expect((await new Phone().claim('rohan', '9999')).status).toBe(403);
    expect((await new Phone().claim('rohan', '1111')).status).toBe(200);
    expect((await phone.call('PUT', '/api/me/flights', { in: flight('2027-10-13'), out: flight('2027-10-19') })).status).toBe(200);
  });

  it('is not locked out of one by wrong PINs on the other', async () => {
    await both();
    for (let i = 0; i < 5; i += 1) await new Phone(code).claim('hill-rohan', '0000');
    expect((await new Phone(code).claim('hill-rohan', '2222')).status).toBe(423);
    expect((await new Phone().claim('rohan', '1111')).status).toBe(200);
  });
});

describe('a group link', () => {
  it('opens its own trip only, and nothing once it is changed', async () => {
    expect((await new Phone(code).trip()).plan.name).toBe(`${MARK} trip`);
    const wrong = [`hills-${'0'.repeat(32)}`, `first-${code.slice(6)}`, 'hills', 'hills-', `nothing-${'0'.repeat(32)}`, code.toUpperCase(), `${code}0`];
    for (const bad of wrong) expect([bad, (await new Phone(bad).call('GET', '/api/trip')).status]).toEqual([bad, 401]);
    await env.DB.prepare("UPDATE trips SET link_version = 2 WHERE id = 'hills'").run();
    expect((await new Phone(code).call('GET', '/api/trip')).status).toBe(401);
    expect((await new Phone(await linkCode(env, 'hills', 2)).call('GET', '/api/trip')).status).toBe(200);
  });
});

it('gives nothing away when an id from the other trip is used again', async () => {
  const first = await admin();
  const before = await snapshot();
  const bill = { id: BILL, what: 'Mine', currency: DEMO.payCurrency, amount: 5, settled: null, paidBy: 'priya', split: 'equal', shares: [{ personId: 'priya', weight: 1 }] };
  expect((await first.call('POST', '/api/expenses', bill)).status).toBe(409);
  expect((await first.call('POST', '/api/payments', { id: PAID, from: 'priya', to: 'asha', amount: 5 })).status).toBe(409);
  await first.call('PUT', '/api/me/seen', { what: 'hill-stay', upto: 999_999 });
  expect(await env.DB.prepare("SELECT COUNT(*) AS n FROM seen WHERE member_id = 'priya' AND what = 'hill-stay'").first('n')).toBe(0);
  expect(await snapshot()).toBe(before);
});

it('refuses a vote across two trips in the database itself', async () => {
  await expect(env.DB.prepare("INSERT INTO votes (trip_id, member_id, stay_id, value) VALUES ('first', 'asha', 'hill-stay', 'love')").run()).rejects.toThrow(/FOREIGN KEY/);
});
