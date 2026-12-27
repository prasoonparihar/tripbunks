import { env } from 'cloudflare:workers';
import { beforeEach, describe, expect, it } from 'vitest';
import { DEMO } from '../../shared/demo';
import { EMPTY_PLAN, removePlace, toInput, type PlanInput } from '../../shared/plan';
import { Phone, admin, confirmAll, owner, reset, signedIn } from './helpers';

beforeEach(reset);

const save = (phone: Phone, change: Partial<PlanInput>, version = 1) => phone.call<{ again: string[] }>('PUT', '/api/organise/plan', { version, plan: { ...toInput(DEMO), ...change } });
const place = (name: string, nights = 2) => ({ city: null, name, nights, picture: 'phuket', airports: '' });

describe('changing the trip', () => {
  it('is only for admins', async () => {
    for (const phone of [new Phone(), await signedIn('asha'), await owner()]) expect((await save(phone, { name: 'Mine' })).status).toBe(403);
    expect((await new Phone().trip()).plan).toEqual(DEMO);
  });

  it('saves a new name, budget and list, and keeps ticks for what stays on it', async () => {
    const boss = await admin();
    const asha = await signedIn('asha');
    await asha.call('PUT', '/api/me/prefs', { sharing: 'double', note: '', done: ['passport', 'visa', 'made-up'] });
    const checklist = [toInput(DEMO).checklist[0]!, { id: null, label: 'Travel insurance', hint: '', link: '' }];
    expect((await save(boss, { name: 'Beach week', budget: '2,000', checklist })).body).toEqual({ again: [] });
    const trip = await asha.trip();
    expect(trip).toMatchObject({ version: 2, plan: { name: 'Beach week', budgetEachPerNight: 200_000 } });
    expect(trip.plan.checklist.map((c) => c.label)).toEqual(['Passport valid until mid-April 2028', 'Travel insurance']);
    expect(trip.people.find((p) => p.id === 'asha')!.private!.prefs!.done).toEqual(['passport']);
    expect((await boss.call<{ what: string }[]>('GET', '/api/organise/activity')).body).toMatchObject([{ what: 'changed the trip' }, {}]);
  });

  it('moves the dates, keeps every answer, and asks the right people to look again', async () => {
    const boss = await admin();
    const [asha, maya] = [await signedIn('asha'), await signedIn('maya')];
    await confirmAll(asha, ['2027-10-13', '09:00'], ['2027-10-19', null], { '2027-10-15': 'maybe' });
    await confirmAll(maya, ['2027-10-16', '09:00'], ['2027-10-18', null]);
    // A day less at the start: Maya's nights are the same, Asha's are not.
    expect((await save(boss, { ...removePlace(toInput(DEMO), 0), start: '2027-10-14' })).body).toEqual({ again: ['asha'] });
    const trip = await asha.trip();
    const steps = (id: string) => trip.people.find((p) => p.id === id)!.steps.nights;
    expect([steps('asha'), steps('maya')]).toEqual([false, true]);
    expect(trip.people.find((p) => p.id === 'asha')!.answers).toEqual([{ night: '2027-10-15', answer: 'maybe', by: 'self' }]);
    expect(trip.stops.map((s) => s.city)).toEqual(['pattaya', 'phuket']);
    expect(trip.stays.map((s) => s.id)).toEqual(['pat-1', 'pat-2', 'hkt-1']);
    expect((await env.DB.prepare("SELECT COUNT(*) AS n FROM stays WHERE city = 'bangkok'").first<{ n: number }>())!.n).toBe(0);
  });

  it('adds a place that can be planned and booked like the rest', async () => {
    const boss = await admin();
    await save(boss, { places: [...toInput(DEMO).places, place('Krabi')] });
    const { plan } = await boss.trip();
    const { city } = plan.stops[3]!;
    expect(plan.stops[3]).toMatchObject({ name: 'Krabi', checkIn: '2027-10-19', checkOut: '2027-10-21' });
    expect((await boss.call('PUT', `/api/organise/stops/${city}`, { startCount: 4 })).status).toBe(200);
    expect((await boss.trip()).stops[3]).toMatchObject({ city, startCount: 4 });
  });

  it('refuses to remove a booked place, or to change what typed amounts mean', async () => {
    const boss = await admin();
    await boss.call('PUT', '/api/organise/stops/bangkok', { bookedCount: 4 });
    expect((await save(boss, { ...removePlace(toInput(DEMO), 0), start: '2027-10-14' })).body.error).toContain('Bangkok is booked');
    expect((await save(boss, { priceCurrency: 'USD' })).body.fields).toEqual({ priceCurrency: 'Some stays already have prices in THB.' });
    await boss.call('PUT', '/api/organise/booking/bangkok', { paid: 5000 });
    expect((await save(boss, { payCurrency: 'USD' })).body.fields).toEqual({ payCurrency: 'Someone has already paid in INR.' });
    expect((await boss.trip()).version).toBe(1);
  });

  it('lets only the first of two admins who edit at once save', async () => {
    const boss = await admin();
    const replies = await Promise.all([save(boss, { name: 'One' }), save(boss, { name: 'Two', places: toInput(DEMO).places.slice(0, 2), together: null })]);
    expect(replies.map((r) => r.status).sort()).toEqual([200, 409]);
    const trip = await boss.trip();
    expect(trip.version).toBe(2);
    expect(trip.stops).toHaveLength(trip.plan.name === 'One' ? 3 : 2);
    expect((await save(boss, { name: 'Late' }, 1)).status).toBe(409);
  });

  it('says what is wrong with the form', async () => {
    const reply = await save(await admin(), { name: '', start: 'soon' });
    expect([reply.status, Object.keys(reply.body.fields!)]).toEqual([400, ['name', 'start']]);
    expect((await (await admin()).call('PUT', '/api/organise/plan', {})).status).toBe(409);
  });
});

describe("adding a friend's name", () => {
  it('puts it on the list, approved and free to pick', async () => {
    const boss = await admin();
    expect((await boss.call('POST', '/api/organise/people', { name: ' Meera ' })).status).toBe(200);
    const meera = (await boss.trip()).people.find((p) => p.name === 'Meera')!;
    expect(meera).toMatchObject({ approved: true, claimed: false });
    expect((await new Phone().claim(meera.id, '4444')).status).toBe(200);
    expect((await boss.call('POST', '/api/organise/people', { name: 'MEERA' })).status).toBe(409);
    expect((await boss.call('POST', '/api/organise/people', { name: '<b>' })).status).toBe(400);
    expect((await (await signedIn('asha')).call('POST', '/api/organise/people', { name: 'Zoya' })).status).toBe(403);
  });
  it('stops at 20 people, and is not held up by people waiting', async () => {
    for (const letter of 'ABCDE') await new Phone().call('POST', '/api/claim', { name: `Extra ${letter}`, pin: '1234' });
    const boss = await admin();
    const statuses = [];
    for (const letter of 'ABCDEFGH') statuses.push((await boss.call('POST', '/api/organise/people', { name: `Friend ${letter}` })).status);
    expect(statuses).toEqual([200, 200, 200, 200, 200, 200, 200, 409]);
  });
});

describe('an empty site', () => {
  beforeEach(async () => void (await env.DB.batch(['trips', 'profiles', 'phones', 'settings'].map((t) => env.DB.prepare(`DELETE FROM ${t}`)))));
  const plan: PlanInput = { ...EMPTY_PLAN, name: 'Coorg weekend', start: '2028-02-12', places: [place('Coorg')] };
  const setUp = (phone: Phone, body: unknown = { plan, name: 'Meera', pin: '4444' }) => phone.call('POST', '/api/set-up', body);

  it('offers to make the trip only to the owner', async () => {
    const stranger = await new Phone().call('GET', '/api/trip');
    expect([stranger.status, stranger.body.fields]).toEqual([503, undefined]);
    expect((await setUp(new Phone())).status).toBe(503);
    const boss = await (await owner()).call('GET', '/api/trip');
    expect([boss.status, boss.body.fields]).toEqual([503, { setUp: 'You can make it.' }]);
    expect((await new Phone('wrong').call('GET', '/api/trip')).status).toBe(401);
  });

  it('becomes a trip with its maker as the admin, ready for friends', async () => {
    const boss = await owner();
    expect((await setUp(boss)).status).toBe(200);
    const trip = await boss.trip();
    expect(trip).toMatchObject({ admin: true, owner: false, rate: null, version: 1, plan: { name: 'Coorg weekend', priceCurrency: 'INR' }, stays: [] });
    expect(trip.people).toMatchObject([{ id: trip.me, name: 'Meera', approved: true, admin: true, sheet: null }]);
    expect(trip.stops).toMatchObject([{ startCount: 0, bookedCount: null }]);
    expect(trip.replyBy <= trip.bookBy && trip.bookBy <= '2028-02-12').toBe(true);
    const friend = new Phone();
    expect((await friend.call('POST', '/api/claim', { name: 'Zoya', pin: '5555' })).status).toBe(200);
    await confirmAll(friend, ['2028-02-12', null], ['2028-02-14', null]);
    expect((await friend.trip()).people.find((p) => p.name === 'Zoya')!.steps.nights).toBe(true);
  });

  it('is made once, even when two people press at the same moment', async () => {
    const phones = [await owner(), await owner()];
    const replies = await Promise.all(phones.map((p, i) => setUp(p, { plan: { ...plan, name: `Trip ${i}` }, name: 'Meera', pin: '4444' })));
    expect(replies.map((r) => r.status).filter((s) => s === 200)).toHaveLength(1);
    expect((await env.DB.prepare('SELECT COUNT(*) AS n FROM trips').first<{ n: number }>())!.n).toBe(1);
    expect((await env.DB.prepare('SELECT COUNT(*) AS n FROM members').first<{ n: number }>())!.n).toBe(1);
  });

  it('makes nothing from a form with mistakes', async () => {
    const boss = await owner();
    for (const bad of [{ plan: { ...plan, name: '' }, name: 'Meera', pin: '4444' }, { plan, name: '', pin: '4444' }, { plan, name: 'Meera', pin: '44' }, {}]) expect((await setUp(boss, bad)).status).toBe(400);
    expect((await env.DB.prepare('SELECT COUNT(*) AS n FROM trips').first<{ n: number }>())!.n).toBe(0);
  });
});
