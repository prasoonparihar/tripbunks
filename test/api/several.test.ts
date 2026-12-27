/** Several trips on one site: starting, copying, joining, sharing and finishing with them. */
import { env } from 'cloudflare:workers';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MAX_OPEN_TRIPS, type TripCard } from '../../shared/api';
import { DEMO } from '../../shared/demo';
import { EMPTY_PLAN, toInput, type PlanInput } from '../../shared/plan';
import { eraseOldTrips } from '../../worker/several';
import { PDF, Phone, admin, confirmAll, owner, reset, signedIn } from './helpers';

beforeEach(reset);
afterEach(() => vi.useRealTimers());

const PLAN: PlanInput = { ...EMPTY_PLAN, name: 'Goa', start: '2028-02-11', places: [{ city: null, name: 'Palolem', nights: 2, picture: 'lake', airports: '' }] };
const start = (phone: Phone, extra: Record<string, unknown> = {}) => phone.call<{ code: string }>('POST', '/api/new-trip', { plan: PLAN, bring: [], stays: false, ...extra });
const list = async (phone: Phone) => (await phone.call<TripCard[]>('GET', '/api/trips')).body as unknown as TripCard[];
/** The same phone, looking at another trip. */
const at = (phone: Phone, code: string): Phone => {
  const other = new Phone(code);
  phone.copyCookiesTo(other);
  return other;
};
const DAY = 86_400_000;
const later = (ms: number) => vi.useFakeTimers({ now: Date.now() + ms, toFake: ['Date'] });

describe('starting a trip', () => {
  it('is open to anyone approved, who becomes its admin', async () => {
    const asha = await signedIn('asha');
    const { status, body: { code } } = await start(asha);
    expect(status).toBe(201);
    const trip = await at(asha, code).trip();
    expect(trip).toMatchObject({ admin: true, archived: false, link: code, plan: { name: 'Goa' } });
    expect(trip.people.map((p) => [p.name, p.admin, p.approved])).toEqual([['Asha', true, true]]);
    expect(trip.stops).toHaveLength(1);
    // Still no more than she was on the first.
    expect((await asha.trip()).admin).toBe(false);
    expect((await list(asha)).map((t) => [t.name, t.admin])).toEqual([['Demo', false], ['Goa', true]].map(([n, a]) => [n === 'Demo' ? DEMO.name : n, a]));
  });

  it('is refused to strangers, to people waiting for approval, and when the form is wrong', async () => {
    const stranger = new Phone();
    expect((await start(stranger)).status).toBe(401);
    await stranger.call('POST', '/api/claim', { name: 'Zoya', pin: '5555' });
    expect((await start(stranger)).status).toBe(403);
    expect((await start(await signedIn('asha'), { plan: { ...PLAN, name: '' } })).body.fields).toHaveProperty('name');
    expect((await env.DB.prepare('SELECT COUNT(*) AS n FROM trips').first<{ n: number }>())!.n).toBe(1);
  });

  it('stops at the limit, even when many arrive at once', async () => {
    const asha = await signedIn('asha');
    const replies = await Promise.all(Array.from({ length: MAX_OPEN_TRIPS + 2 }, () => start(asha)));
    expect(replies.filter((r) => r.status === 201)).toHaveLength(MAX_OPEN_TRIPS - 1);
    // A refused one leaves nothing behind.
    expect((await env.DB.prepare('SELECT COUNT(*) AS n FROM members WHERE trip_id NOT IN (SELECT id FROM trips)').first<{ n: number }>())!.n).toBe(0);
    expect(await list(asha)).toHaveLength(MAX_OPEN_TRIPS);
  });
});

describe('copying a trip', () => {
  it('brings places, lists, friends and stays, and nothing private', async () => {
    const boss = await admin();
    const maya = await signedIn('maya');
    const SECRET = 'Zebra';
    await confirmAll(maya, ['2027-10-13', '09:00'], ['2027-10-18', null]);
    await maya.call('PUT', '/api/me/prefs', { sharing: 'double', note: SECRET, done: ['passport'] });
    await maya.call('PUT', '/api/me/vote', { stayId: 'hkt-1', value: 'love' });
    await (await maya.raw('POST', '/api/tickets', PDF as BodyInit)).body?.cancel();
    await boss.call('PUT', '/api/organise/quote/hkt-1', { quote: 4_321_000 });
    await boss.call('PUT', '/api/organise/stays/pat-2', { hidden: true });
    await boss.call('PUT', '/api/organise/stops/phuket', { chosenStayId: 'hkt-1', bookedCount: 8 });
    await boss.call('PUT', '/api/organise/booking/phuket', { paid: 9_876_000, joinUrl: `https://example.com/${SECRET}`, address: SECRET, checkIn: '15:00', checkOut: null, note: SECRET });

    const plan = { ...toInput(DEMO), name: 'Again', start: '2028-10-13', together: null };
    const { code } = (await start(boss, { plan, bring: ['maya', 'rohan', 'nobody', 'maya'], stays: true })).body;
    const copy = await at(boss, code).trip();
    expect(copy.plan.stops.map((s) => s.name)).toEqual(DEMO.stops.map((s) => s.name));
    expect(copy.people.map((p) => [p.name, p.admin, p.claimed])).toEqual([['Priya', true, true], ['Maya', false, true], ['Rohan', false, false]]);
    expect(copy.stays.map((s) => s.name)).toEqual(['Stay bkk-1', 'Stay pat-1', 'Stay hkt-1']);
    expect(copy.stays.every((s) => s.quote === null && s.rates.every((r) => r === null) && s.addedBy === null)).toBe(true);
    expect(copy.votes).toEqual([]);
    expect(copy.people.every((p) => p.confirmed.in === null && p.sheet === null && !p.private!.prefs && p.private!.tickets.length === 0)).toBe(true);
    expect(copy.stops.every((s) => s.bookedCount === null && s.booking!.paid === null)).toBe(true);
    const text = JSON.stringify(copy);
    for (const secret of [SECRET, '4321000', '9876000', '"maya"', '"hkt-1"']) expect([secret, text.includes(secret)]).toEqual([secret, false]);
  });

  it('cannot bring people or stays from a trip that is not open', async () => {
    const asha = await signedIn('asha');
    const goa = at(asha, (await start(asha)).body.code);
    const { code } = (await start(goa, { bring: ['maya'], stays: true, plan: { ...PLAN, places: [{ ...PLAN.places[0], city: 'phuket' }] } })).body;
    const trip = await at(asha, code).trip();
    expect([trip.people.length, trip.stays.length]).toEqual([1, 0]);
  });
});

describe('joining another trip', () => {
  it('takes one tap for someone who was brought along, with no new PIN', async () => {
    const [asha, maya] = [await signedIn('asha'), await signedIn('maya', '2468')];
    const { code } = (await start(asha, { bring: ['maya'] })).body;
    const there = at(maya, code);
    const [offer] = (await there.trip()).joinAs;
    expect(offer).toEqual({ from: 'maya', name: 'Maya', here: expect.any(String) as string });
    expect((await there.call('POST', '/api/join', { from: 'maya' })).body).toEqual({ me: offer!.here });
    expect(await there.trip()).toMatchObject({ me: offer!.here, admin: false, joinAs: [] });
    expect((await maya.trip()).me).toBe('maya');
    // On a new phone, the usual PIN works here too.
    const phone = new Phone(code);
    expect((await phone.claim(offer!.here!, '1111')).status).toBe(403);
    expect((await phone.claim(offer!.here!, '2468')).status).toBe(200);
    expect(await list(phone)).toHaveLength(1);
  });

  it('waits for approval otherwise, and asks for another name when it is taken', async () => {
    const [asha, maya] = [await signedIn('asha'), await signedIn('maya')];
    const { code } = (await start(asha)).body;
    const there = at(maya, code);
    expect((await there.trip()).joinAs).toEqual([{ from: 'maya', name: 'Maya', here: null }]);
    expect((await there.call('POST', '/api/join', { from: 'maya', name: 'asha' })).body.fields).toHaveProperty('name');
    expect((await there.call('POST', '/api/join', { from: 'maya', name: 'Maya' })).status).toBe(200);
    const trip = await there.trip();
    expect(trip.people.find((p) => p.id === trip.me)).toMatchObject({ name: 'Maya', approved: false });
    expect(trip.link).toBeNull();
    // The list still opens it for her, with nothing she could pass on.
    const card = (await list(maya)).find((t) => t.name === 'Goa')!;
    expect(card.code).toBe(card.id);
    expect((await at(maya, card.code).trip()).me).toBe(trip.me);
  });

  it('can take a name an admin added, but never one that is taken', async () => {
    const [asha, maya, rohan] = [await signedIn('asha'), await signedIn('maya'), await signedIn('rohan')];
    const { code } = (await start(asha)).body;
    const goa = at(asha, code);
    await goa.call('POST', '/api/organise/people', { name: 'Maya' });
    const place = (await goa.trip()).people.find((p) => p.name === 'Maya')!.id;
    expect((await at(maya, code).call('POST', '/api/join', { from: 'maya', personId: place })).status).toBe(200);
    expect((await at(rohan, code).call('POST', '/api/join', { from: 'rohan', personId: place })).status).toBe(409);
    expect((await goa.trip()).people.find((p) => p.id === place)).toMatchObject({ claimed: true, approved: true });
  });

  it('needs a phone that is really signed in as that person', async () => {
    const [asha, maya] = [await signedIn('asha'), await signedIn('maya')];
    const { code } = (await start(asha, { bring: ['maya', 'rohan'] })).body;
    for (const phone of [new Phone(code), at(asha, code)]) expect((await phone.call('POST', '/api/join', { from: 'maya' })).status).toBe(401);
    await maya.call('POST', '/api/leave');
    expect((await at(maya, code).trip()).joinAs).toEqual([]);
    expect((await at(maya, code).call('POST', '/api/join', { from: 'maya' })).status).toBe(401);
  });
});

describe('PINs across trips', () => {
  it("lets a trip's admin reset only their own trip", async () => {
    const [asha, maya] = [await signedIn('asha'), await signedIn('maya', '2468')];
    const { code } = (await start(asha, { bring: ['maya'] })).body;
    const goa = at(asha, code);
    const place = (await goa.trip()).people.find((p) => p.name === 'Maya')!.id;
    await at(maya, code).call('POST', '/api/join', { from: 'maya' });
    const reset = (await goa.call<{ code: string }>('POST', '/api/organise/pin-reset', { personId: place })).body.code;
    // Asha uses the code herself. It opens Goa as Maya, and nothing else.
    const thief = new Phone(code);
    expect((await thief.call('POST', '/api/claim', { personId: place, pin: '9999', code: reset })).status).toBe(200);
    expect((await list(thief)).map((t) => t.name)).toEqual(['Goa']);
    expect((await at(thief, 'test-group-code').trip()).joinAs).toMatchObject([{ here: null }]);
    expect((await new Phone().claim('maya', '9999')).status).toBe(403);
    expect((await new Phone().claim('maya', '2468')).status).toBe(200);
    expect((await maya.trip()).me).toBe('maya');
    expect((await at(maya, code).trip()).me).toBeNull();
  });

  it('counts wrong PINs over all of them, and closes a name after six locks in a row', async () => {
    const maya = await signedIn('maya', '2468');
    await env.DB.prepare('UPDATE profiles SET pin_fails = 39').run();
    expect((await new Phone().claim('maya', '0000')).status).toBe(403);
    const { code } = (await start(await signedIn('asha'), { bring: ['maya'] })).body;
    const place = (await at(maya, code).trip()).joinAs[0]!.here!;
    expect((await new Phone(code).claim(place, '2468')).status).toBe(423);
    expect((await maya.trip()).me).toBe('maya');
    // Maya can sort it out herself on the phone she uses.
    expect((await maya.call('PUT', '/api/me/pin', { pin: '1357' })).status).toBe(200);
    expect((await new Phone(code).claim(place, '1357')).status).toBe(200);
    await env.DB.prepare("UPDATE members SET lock_level = 6 WHERE id = 'maya'").run();
    expect((await new Phone().claim('maya', '1357')).body.error).toContain('Ask an admin');
  });

  it('signs out only other phones when someone changes their own', async () => {
    const [here, there] = [await signedIn('maya'), await signedIn('maya')];
    expect((await here.call('PUT', '/api/me/pin', { pin: '12' })).status).toBe(400);
    await here.call('PUT', '/api/me/pin', { pin: '1357' });
    expect([(await here.trip()).me, (await there.trip()).me]).toEqual(['maya', null]);
    expect((await there.claim('maya', '1234')).status).toBe(403);
  });
});

describe('the group link', () => {
  it('stops newcomers when it changes, and nobody who is already in', async () => {
    const [boss, asha] = [await admin(), await signedIn('asha')];
    expect((await asha.call('POST', '/api/organise/link', {})).status).toBe(403);
    const { code } = (await boss.call<{ code: string }>('POST', '/api/organise/link', {})).body;
    expect((await new Phone().call('GET', '/api/trip')).status).toBe(401);
    expect(await asha.trip()).toMatchObject({ me: 'asha', link: code });
    expect((await new Phone(code).call('GET', '/api/trip')).status).toBe(200);
    const second = (await at(boss, code).call<{ code: string }>('POST', '/api/organise/link', {})).body.code;
    expect(second).not.toBe(code);
    expect((await new Phone(code).call('GET', '/api/trip')).status).toBe(401);
    // The owner's link always opens the first trip.
    expect((await (await owner()).call('GET', '/api/trip')).status).toBe(200);
    // Signing out closes the old link too.
    await asha.call('POST', '/api/leave');
    expect((await asha.call('GET', '/api/trip')).status).toBe(401);
  });

  it('never opens a trip from its id alone', async () => {
    const id = (await list(await signedIn('asha')))[0]!.id;
    for (const code of [id, `${id}-${'0'.repeat(32)}`, '', 'x']) expect((await new Phone(code).call('GET', '/api/trip')).status).toBe(401);
    expect((await new Phone(null).call('GET', '/api/trips')).status).toBe(401);
    expect(await list(new Phone('anything'))).toEqual([]);
  });
});

describe('finishing with a trip', () => {
  it('archives it: everyone can read, nobody can change, until it is opened again', async () => {
    const [boss, asha] = [await admin(), await signedIn('asha')];
    expect((await asha.call('PUT', '/api/organise/archive', { archived: true })).status).toBe(403);
    expect((await boss.call('PUT', '/api/organise/archive', { archived: true })).status).toBe(200);
    expect(await asha.trip()).toMatchObject({ archived: true, me: 'asha' });
    const writes = [
      ['PUT', '/api/me/vote', { stayId: 'hkt-1', value: 'love' }], ['PUT', '/api/me/prefs', { sharing: 'double', note: '', done: [] }], ['POST', '/api/stays', {}],
      ['PUT', '/api/organise/dates', { replyBy: '2027-08-01', bookBy: '2027-08-02' }], ['PUT', '/api/organise/plan', {}], ['POST', '/api/organise/people', { name: 'New' }], ['POST', '/api/organise/link', {}],
    ] as const;
    for (const [method, path, body] of writes) expect([path, (await boss.call(method, path, body)).status]).toEqual([path, 409]);
    const newcomer = new Phone();
    expect((await newcomer.call('POST', '/api/claim', { name: 'Zoya', pin: '5555' })).status).toBe(409);
    expect((await newcomer.claim('rohan')).status).toBe(409);
    expect((await newcomer.claim('asha')).status).toBe(200);
    // It can still be copied.
    expect((await start(asha)).status).toBe(201);
    await boss.call('PUT', '/api/organise/archive', { archived: false });
    expect((await asha.call('PUT', '/api/me/vote', { stayId: 'hkt-1', value: 'love' })).status).toBe(200);
  });

  it('deletes it for everyone at once, with a week for an admin to undo it', async () => {
    const [boss, asha] = [await admin(), await signedIn('asha')];
    const ticket = ((await (await asha.raw('POST', '/api/tickets', PDF as BodyInit)).json()) as { id: string }).id;
    expect((await boss.call('POST', '/api/organise/delete', { name: 'wrong' })).body.fields).toHaveProperty('name');
    expect((await boss.call('POST', '/api/organise/delete', { name: ` ${DEMO.name.toUpperCase()} ` })).status).toBe(200);
    expect((await asha.call('GET', '/api/trip')).status).toBe(503);
    expect((await asha.call('GET', `/api/tickets/${ticket}`)).status).toBe(404);
    expect(await list(asha)).toEqual([]);
    const [card] = await list(boss);
    expect(card!.erasedAt).toBeGreaterThan(Date.now() + 6 * DAY);
    expect((await asha.call('POST', `/api/trips/${card!.id}/undo-delete`)).status).toBe(404);
    expect((await boss.call('POST', `/api/trips/${card!.id}/undo-delete`)).status).toBe(200);
    // The old link and everyone's answers are back.
    expect((await asha.trip()).me).toBe('asha');
  });

  it('erases everything after the week, files included, and leaves other trips alone', async () => {
    // Files from other tests.
    await Promise.all((await env.TICKETS.list()).keys.map((k) => env.TICKETS.delete(k.name)));
    const boss = await admin();
    const { code } = (await start(boss, { bring: ['asha'] })).body;
    await (await boss.raw('POST', '/api/tickets', PDF as BodyInit)).body?.cancel();
    await (await at(boss, code).raw('POST', '/api/tickets', PDF as BodyInit)).body?.cancel();
    await boss.call('POST', '/api/organise/delete', { name: DEMO.name });
    later(6.9 * DAY);
    await eraseOldTrips(env);
    expect((await env.TICKETS.list({ prefix: 'ticket:' })).keys).toHaveLength(2);
    later(0.2 * DAY);
    const first = (await list(boss)).find((t) => t.erasedAt)!;
    expect((await boss.call('POST', `/api/trips/${first.id}/undo-delete`)).status).toBe(404);
    await eraseOldTrips(env);
    expect((await env.TICKETS.list({ prefix: 'ticket:' })).keys).toHaveLength(1);
    for (const table of ['members', 'stops', 'stays', 'votes', 'activity']) {
      expect([table, (await env.DB.prepare(`SELECT COUNT(*) AS n FROM ${table} WHERE trip_id = ?`).bind(first.id).first<{ n: number }>())!.n]).toEqual([table, 0]);
    }
    expect((await at(boss, code).trip()).people.map((p) => p.name)).toEqual(['Priya', 'Asha']);
    // The owner can start over with the site's own link.
    expect((await (await owner()).call('GET', '/api/trip')).body.fields).toHaveProperty('setUp');
  });
});
