import { env } from 'cloudflare:workers';
import { beforeEach, describe, expect, it } from 'vitest';
import { DEMO } from '../../shared/demo';
import { toInput } from '../../shared/plan';
import { EMPTY_STAY, MAX_STAYS, MAX_STAYS_EACH, pricedFor, type StayInput } from '../../shared/stay';
import { Phone, admin, owner, reset, signedIn } from './helpers';

beforeEach(reset);

const FORM: StayInput = { ...EMPTY_STAY, url: 'https://www.airbnb.com/rooms/7?adults=8&share=me', name: 'Palm Villa', sleeps: '8', doubleBeds: '4', price: '10,000' };
const body = (change: Partial<StayInput> = {}, city = 'phuket') => ({ city, pricedFor: pricedFor(DEMO, city), stay: { ...FORM, ...change } });
const add = (phone: Phone, change: Partial<StayInput> = {}, city = 'phuket') => phone.call<{ id: string }>('POST', '/api/stays', body(change, city));
const find = async (phone: Phone, id: string) => (await phone.trip()).stays.find((s) => s.id === id)!;
const edit = async (phone: Phone, id: string, change: Partial<StayInput>, revision?: string) =>
  phone.call('PUT', `/api/stays/${id}`, { ...body(change), revision: revision ?? (await find(phone, id)).revision });
const vote = (phone: Phone, stayId: string, value: string | null = 'love') => phone.call('PUT', '/api/me/vote', { stayId, value });
const hide = (phone: Phone, id: string, hidden = true) => phone.call('PUT', `/api/organise/stays/${id}`, { hidden });
const fill = (n: number) =>
  env.DB.batch(Array.from({ length: n }, (_, i) => env.DB.prepare("INSERT INTO stays (id, trip_id, city, position, name, area, url, sleeps, double_beds, single_beds, checked_on) VALUES (?, 'first', 'phuket', 9, 'x', '', '', 2, 1, 0, '2027-01-01')").bind(`fill-${i}`)));

describe('adding a stay', () => {
  it('shows it to everyone, with who added it, a tidy link and a price that adds up exactly', async () => {
    const asha = await signedIn('asha');
    const { status, body: { id } } = await add(asha);
    expect(status).toBe(201);
    const stay = await find(await signedIn('maya'), id);
    expect(stay).toMatchObject({ name: 'Palm Villa', url: 'https://www.airbnb.com/rooms/7?adults=8', addedBy: 'asha', checkedBy: 'asha', quote: null });
    expect(stay.checkedOn).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(stay.rates.reduce((a, b) => a! + b!, 0)).toBe(1_000_000);
    expect((await vote(await signedIn('maya'), id)).status).toBe(200);
  });

  it('needs an approved person', async () => {
    const stranger = new Phone();
    expect((await add(stranger)).status).toBe(401);
    await stranger.call('POST', '/api/claim', { name: 'Zoya', pin: '5555' });
    expect((await add(stranger)).status).toBe(403);
    expect((await new Phone('wrong').call('POST', '/api/stays', body())).status).toBe(401);
    expect((await stranger.trip()).stays).toHaveLength(4);
  });

  it('refuses unsafe links, a made-up place and a mistyped form, and says where', async () => {
    const asha = await signedIn('asha');
    for (const url of ['javascript:alert(1)', 'http://palm.example/', 'https://airbnb.com@evil.example/']) expect((await add(asha, { url })).body.fields).toHaveProperty('url');
    expect((await add(asha, { sleeps: '', price: 'lots' })).body.fields).toEqual({ sleeps: expect.any(String) as string, price: expect.any(String) as string });
    expect((await asha.call('POST', '/api/stays', { ...body(), city: 'nowhere' })).body.fields).toHaveProperty('city');
    expect((await asha.call('POST', '/api/stays', {})).status).toBe(400);
  });

  it('keeps what people type as text', async () => {
    const asha = await signedIn('asha');
    const { body: { id } } = await add(asha, { name: '<b>Palm</b> "Villa\'; DROP TABLE stays', goodToKnow: '<img src=x>' });
    expect(await find(asha, id)).toMatchObject({ name: '<b>Palm</b> "Villa\'; DROP TABLE stays', goodToKnow: ['<img src=x>'] });
  });

  it('points to the first one when the same place comes twice', async () => {
    const [asha, maya] = [await signedIn('asha'), await signedIn('maya')];
    await add(asha);
    expect((await add(maya, { url: 'https://airbnb.co.uk/rooms/7/', name: 'Another name' })).body.fields!.url).toContain('Palm Villa is already on the list');
    expect((await add(maya, {}, 'pattaya')).status).toBe(201);
  });

  it('allows five each, more for admins, and a full list at most', async () => {
    const [asha, boss] = [await signedIn('asha'), await admin()];
    for (let i = 0; i < MAX_STAYS_EACH; i += 1) expect((await add(asha, { url: '' })).status).toBe(201);
    expect((await add(asha, { url: '' })).status).toBe(409);
    for (let i = 0; i <= MAX_STAYS_EACH; i += 1) expect((await add(boss, { url: '' })).status).toBe(201);
    await fill(MAX_STAYS - (await boss.trip()).stays.length);
    expect((await add(boss, { url: '' })).body.error).toContain('full');
  });

  it('holds the limit when many arrive at once', async () => {
    const asha = await signedIn('asha');
    const replies = await Promise.all(Array.from({ length: 9 }, () => add(asha, { url: '' })));
    expect(replies.filter((r) => r.status === 201)).toHaveLength(MAX_STAYS_EACH);
    expect((await asha.trip()).stays).toHaveLength(4 + MAX_STAYS_EACH);
  });

  it('stops once the place is booked', async () => {
    const boss = await admin();
    await boss.call('PUT', '/api/organise/stops/phuket', { chosenStayId: 'hkt-1', bookedCount: 8 });
    expect((await add(boss)).body.error).toContain('already booked');
  });

  it('refuses a price typed for other dates or another currency', async () => {
    const [asha, boss] = [await signedIn('asha'), await admin()];
    const plan = toInput(DEMO);
    await boss.call('PUT', '/api/organise/plan', { version: 1, plan: { ...plan, places: plan.places.map((p, i) => (i === 2 ? { ...p, nights: 4 } : p)) } });
    expect((await add(asha)).status).toBe(409);
    expect((await add(asha, { price: '' })).status).toBe(201);
  });
});

describe('changing a stay', () => {
  it('is for whoever added it and for admins', async () => {
    const [asha, maya, boss] = [await signedIn('asha'), await signedIn('maya'), await admin()];
    const { id } = (await add(asha)).body;
    expect((await edit(maya, id, { name: 'Mine' })).status).toBe(403);
    expect((await edit(asha, 'hkt-1', { name: 'Mine' })).status).toBe(403);
    expect((await maya.call('DELETE', `/api/stays/${id}`)).status).toBe(403);
    expect((await edit(asha, id, { name: 'Palm House' })).status).toBe(200);
    expect((await edit(boss, id, { name: 'Palm Home' })).status).toBe(200);
    expect(await find(maya, id)).toMatchObject({ name: 'Palm Home', addedBy: 'asha', checkedBy: 'asha' });
    // Once it is picked, only admins.
    await boss.call('PUT', '/api/organise/stops/phuket', { chosenStayId: id });
    expect((await edit(asha, id, { name: 'Swapped' })).body.error).toContain('picked');
  });

  it('never overwrites a change made at the same time', async () => {
    const [asha, boss] = [await signedIn('asha'), await admin()];
    const { id } = (await add(asha)).body;
    const other = (await add(asha, { url: 'https://palm.example/' })).body.id;
    expect((await edit(asha, other, {})).body.fields).toHaveProperty('url');
    const { revision } = await find(asha, id);
    expect((await edit(boss, id, { price: '20,000' }, revision)).status).toBe(200);
    expect((await edit(asha, id, { price: '30,000' }, revision)).status).toBe(409);
    const both = await find(asha, id);
    expect([both.rates.reduce((a, b) => a! + b!, 0), both.checkedBy]).toEqual([2_000_000, 'priya']);
    const replies = await Promise.all(['1', '2', '3'].map((price) => edit(asha, id, { price }, both.revision)));
    expect(replies.filter((r) => r.status === 200)).toHaveLength(1);
    expect((await find(asha, id)).rates).toHaveLength(3);
  });

  it('keeps prices that differ by night until the total changes', async () => {
    const boss = await admin();
    const pattaya = { name: 'Stay', url: 'https://example.com/', sleeps: '8', doubleBeds: '4' };
    // pat-2 has the same link in this test. That only matters to someone changing the link.
    const send = async (price: string) => {
      const reply = await boss.call('PUT', '/api/stays/pat-1', { ...body({ ...pattaya, price }, 'pattaya'), revision: (await find(boss, 'pat-1')).revision });
      expect(reply.status).toBe(200);
    };
    await send('15,600');
    expect((await find(boss, 'pat-1')).rates).toEqual([730_000, 830_000]);
    await send('16,000');
    expect((await find(boss, 'pat-1')).rates).toEqual([800_000, 800_000]);
    await send('');
    expect((await find(boss, 'pat-1')).rates).toEqual([null, null]);
  });

  it('tells people who voted, until they vote again', async () => {
    const [asha, maya, boss] = [await signedIn('asha'), await signedIn('maya'), await admin()];
    const { id } = (await add(asha)).body;
    await vote(maya, id);
    const mine = async () => (await maya.trip()).votes.find((v) => v.stayId === id);
    await edit(asha, id, { name: 'New spelling' });
    expect(await mine()).toEqual({ personId: 'maya', stayId: id, value: 'love' });
    await edit(asha, id, { price: '11,000' });
    expect(await mine()).toEqual({ personId: 'maya', stayId: id, value: 'love', outdated: true });
    await vote(maya, id);
    expect(await mine()).not.toHaveProperty('outdated');
    await boss.call('PUT', `/api/organise/quote/${id}`, { quote: 900_000 });
    expect(await mine()).toHaveProperty('outdated', true);
    await vote(maya, id);
    await boss.call('PUT', `/api/organise/quote/${id}`, { quote: 900_000 });
    expect(await mine()).not.toHaveProperty('outdated');
  });
});

describe('taking a stay off', () => {
  it('deletes it only while nobody else has voted', async () => {
    const [asha, maya] = [await signedIn('asha'), await signedIn('maya')];
    const first = (await add(asha)).body.id;
    await vote(asha, first);
    expect((await asha.call('DELETE', `/api/stays/${first}`)).status).toBe(200);
    expect(await find(asha, first)).toBeUndefined();
    const second = (await add(asha)).body.id;
    await vote(maya, second);
    expect((await asha.call('DELETE', `/api/stays/${second}`)).status).toBe(409);
    expect(await find(asha, second)).toBeDefined();
  });

  it('lets an admin hide it and put it back with its votes', async () => {
    const [asha, maya, boss] = [await signedIn('asha'), await signedIn('maya'), await admin()];
    const { id } = (await add(asha)).body;
    await vote(maya, id);
    expect((await hide(asha, id)).status).toBe(403);
    expect((await hide(await owner(), id)).status).toBe(403);
    expect((await hide(boss, id)).status).toBe(200);
    for (const phone of [asha, maya]) expect(JSON.stringify(await phone.trip())).not.toContain(id);
    expect((await boss.trip()).hiddenStays.map((s) => s.id)).toEqual([id]);
    expect((await vote(maya, id)).status).toBe(404);
    expect((await boss.call('PUT', '/api/organise/stops/phuket', { chosenStayId: id })).status).toBe(400);
    expect((await asha.call('PUT', `/api/stays/${id}`, { ...body(), revision: '' })).status).toBe(404);
    expect((await add(maya)).body.fields!.url).toBe('An admin has taken this one off the list.');
    expect((await hide(boss, id, false)).status).toBe(200);
    expect((await maya.trip()).votes).toContainEqual({ personId: 'maya', stayId: id, value: 'love' });
  });

  it('never hides or deletes the one that is picked', async () => {
    const boss = await admin();
    await boss.call('PUT', '/api/organise/stops/phuket', { chosenStayId: 'hkt-1' });
    expect((await hide(boss, 'hkt-1')).status).toBe(409);
    expect((await boss.call('DELETE', '/api/stays/hkt-1')).status).toBe(409);
  });

  it('still stops a change of currency while a hidden stay has a price', async () => {
    const boss = await admin();
    await env.DB.prepare('DELETE FROM stay_rates').run();
    await hide(boss, (await add(boss)).body.id);
    expect((await boss.call('PUT', '/api/organise/plan', { version: 1, plan: { ...toInput(DEMO), priceCurrency: 'EUR' } })).body.fields).toHaveProperty('priceCurrency');
  });
});

it('keeps a stay when the person who added it leaves the trip', async () => {
  const boss = await admin();
  const zoya = new Phone();
  await zoya.call('POST', '/api/claim', { name: 'Zoya', pin: '5555' });
  const { me } = await zoya.trip();
  await boss.call('POST', '/api/organise/approve', { personId: me });
  const { id } = (await add(zoya)).body;
  expect((await boss.call('DELETE', `/api/organise/people/${me}`)).status).toBe(200);
  expect(await find(boss, id)).toMatchObject({ addedBy: null, checkedBy: null });
});
