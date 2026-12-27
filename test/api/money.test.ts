import { env } from 'cloudflare:workers';
import { beforeEach, describe, expect, it } from 'vitest';
import { MAX_EXPENSES, type MoneyState } from '../../shared/ledger';
import { toInput } from '../../shared/plan';
import { Phone, admin, reset, signedIn } from './helpers';

beforeEach(reset);

const ID = '11111111-1111-4111-8111-111111111111';
const OTHER = '22222222-2222-4222-8222-222222222222';
const share = (...ids: string[]) => ids.map((personId) => ({ personId, weight: 1 }));
const taxi = { id: ID, what: 'Taxi', currency: 'INR', amount: 10_000, settled: null, paidBy: 'asha', split: 'equal', shares: share('asha', 'rohan', 'maya') };
const look = async (phone: Phone) => (await phone.call<MoneyState>('GET', '/api/money')).body;
const add = async (phone: Phone, over = {}) => (await phone.call('POST', '/api/expenses', { ...taxi, ...over })).status;

describe('an expense', () => {
  it('is saved once however often it is sent, and adds up', async () => {
    const asha = await signedIn('asha');
    expect(await Promise.all([add(asha), add(asha)])).toEqual([201, 201]);
    expect(await add(asha)).toBe(201);
    const { expenses } = await look(asha);
    expect(expenses).toHaveLength(1);
    expect(expenses[0]).toMatchObject({ what: 'Taxi', settled: 10_000, paidBy: 'asha', addedBy: 'asha', edited: false, cancelledBy: null });
    expect(expenses[0]!.shares.reduce((a, s) => a + s.owed, 0)).toBe(10_000);
  });

  it('is only for approved people, signed in', async () => {
    expect([await add(new Phone()), (await new Phone().call('GET', '/api/money')).status]).toEqual([401, 401]);
    const stranger = new Phone();
    await stranger.call('POST', '/api/claim', { name: 'Zoya', pin: '1234' });
    const { me } = await stranger.trip();
    expect([await add(stranger), (await stranger.call('GET', '/api/money')).status]).toEqual([403, 403]);
    const asha = await signedIn('asha');
    expect(await add(asha, { shares: share('asha', me!) })).toBe(400);
    expect(await add(asha, { paidBy: me })).toBe(400);
  });

  it('is changed only by whoever added or paid it, and never over a newer change', async () => {
    const [asha, rohan, maya, boss] = [await signedIn('asha'), await signedIn('rohan'), await signedIn('maya'), await admin()];
    await add(rohan);
    const [before] = (await look(asha)).expenses;
    const change = (phone: Phone, what: string) => phone.call('PUT', `/api/expenses/${ID}`, { ...taxi, what, amount: 9_000, shares: share('asha', 'maya'), revision: before!.revision });
    expect((await change(maya, 'x')).status).toBe(403);
    expect((await change(boss, 'x')).status).toBe(403);
    expect((await change(asha, 'Train')).status).toBe(200);
    expect((await change(rohan, 'Bus')).status).toBe(409);
    const [after] = (await look(maya)).expenses;
    expect(after).toMatchObject({ what: 'Train', edited: true, settled: 9_000, addedBy: 'rohan' });
    expect(after!.shares.map((s) => s.personId).sort()).toEqual(['asha', 'maya']);
  });

  it('stays in the list with a name when someone cancels it', async () => {
    const [asha, maya, boss] = [await signedIn('asha'), await signedIn('maya'), await admin()];
    await add(asha);
    expect((await maya.call('DELETE', `/api/expenses/${ID}`)).status).toBe(403);
    expect((await boss.call('DELETE', `/api/expenses/${ID}`)).status).toBe(200);
    expect((await look(asha)).expenses[0]!.cancelledBy).toBe('Priya');
    const { revision } = (await look(asha)).expenses[0]!;
    expect((await asha.call('PUT', `/api/expenses/${ID}`, { ...taxi, revision })).status).toBe(409);
    expect(JSON.stringify((await boss.call('GET', '/api/organise/activity')).body)).toContain('cancelled an expense');
  });

  it('uses the rate, unless someone types what the bank took', async () => {
    const asha = await signedIn('asha');
    const { plan, rate } = await asha.trip();
    expect(await add(asha, { currency: plan.priceCurrency })).toBe(201);
    expect(await add(asha, { id: OTHER, currency: plan.priceCurrency, settled: 12_345 })).toBe(201);
    const settled = new Map((await look(asha)).expenses.map((e) => [e.id, e.settled]));
    expect(rate).not.toBeNull();
    expect(settled.get(ID)).toBe(Number((BigInt(10_000) * BigInt(rate!.e9) + 500_000_000n) / 1_000_000_000n));
    expect(settled.get(OTHER)).toBe(12_345);
    expect((await asha.call('POST', '/api/expenses', { ...taxi, id: '33333333-3333-4333-8333-333333333333', currency: 'EUR' })).body.fields).toHaveProperty('settled');
  });

  it('refuses nonsense and more than the limit', async () => {
    const asha = await signedIn('asha');
    for (const over of [{ id: 'x' }, { id: null }, { amount: '5' }, { amount: 1e300 }, { shares: null }, { shares: [null] }, { what: {} }, { paidBy: ['asha'] }]) expect([JSON.stringify(over), await add(asha, over)]).toEqual([JSON.stringify(over), 400]);
    await env.DB.prepare(
      `WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < ?)
       INSERT INTO expenses (id, trip_id, at, what, currency, amount_minor, settled_minor, paid_by, added_by, split, revision) SELECT 'e' || i, 'first', i, 'x', 'INR', 1, 1, 'asha', 'asha', 'equal', '' FROM n`,
    ).bind(MAX_EXPENSES).run();
    expect(await add(asha)).toBe(409);
  });
});

describe('a payment', () => {
  const pay = (phone: Phone, from: string, to: string, over = {}) => phone.call('POST', '/api/payments', { id: ID, from, to, amount: 500, ...over });

  it('waits for whoever got the money, and only they can confirm it', async () => {
    const [asha, rohan, boss] = [await signedIn('asha'), await signedIn('rohan'), await admin()];
    expect((await pay(rohan, 'rohan', 'asha')).status).toBe(201);
    expect((await pay(rohan, 'rohan', 'asha')).status).toBe(201);
    expect((await look(asha)).payments).toMatchObject([{ from: 'rohan', to: 'asha', amount: 500, confirmed: false }]);
    for (const phone of [rohan, boss]) expect((await phone.call('PUT', `/api/payments/${ID}`)).status).toBe(403);
    expect((await asha.call('PUT', `/api/payments/${ID}`)).status).toBe(200);
    // Once it has arrived, whoever paid can't take it back.
    expect((await rohan.call('DELETE', `/api/payments/${ID}`)).status).toBe(403);
    expect((await asha.call('DELETE', `/api/payments/${ID}`)).status).toBe(200);
    expect((await look(asha)).payments[0]).toMatchObject({ cancelledBy: 'Asha' });
    expect((await asha.call('PUT', `/api/payments/${ID}`)).status).toBe(403);
  });
  it('counts at once when whoever got the money says so', async () => {
    const asha = await signedIn('asha');
    await pay(asha, 'rohan', 'asha');
    expect((await look(asha)).payments[0]!.confirmed).toBe(true);
  });
  it('can be taken back by whoever paid until then', async () => {
    const rohan = await signedIn('rohan');
    await pay(rohan, 'rohan', 'asha');
    expect((await rohan.call('DELETE', `/api/payments/${ID}`)).status).toBe(200);
  });
  it('is nobody else’s to record, not even an admin’s', async () => {
    const boss = await admin();
    expect((await pay(boss, 'rohan', 'asha')).status).toBe(403);
    for (const [from, to, over] of [['priya', 'priya', {}], ['priya', 'nobody', {}], ['priya', 'asha', { amount: 0 }], ['priya', 'asha', { amount: 1.5 }], ['priya', 'asha', { id: 'x' }]] as const) expect((await pay(boss, from, to, over)).status).toBe(400);
    expect((await look(boss)).payments).toEqual([]);
  });
});

describe('the rest of the trip', () => {
  it('cannot lose someone who still counts, but can once their entries are cancelled', async () => {
    const [asha, boss] = [await signedIn('asha'), await admin()];
    await add(asha);
    await env.DB.prepare("UPDATE members SET sheet_land_date = NULL WHERE id = 'maya'").run(); // People who were there from the start stay.
    const removal = () => boss.call('DELETE', '/api/organise/people/maya');
    expect(await removal()).toMatchObject({ status: 409, body: { error: expect.stringContaining('Money tab') } });
    await asha.call('DELETE', `/api/expenses/${ID}`);
    expect((await removal()).status).toBe(200);
    expect((await look(asha)).expenses).toEqual([]);
  });

  it('keeps its currency once something was paid', async () => {
    const [asha, boss] = [await signedIn('asha'), await admin()];
    const { plan } = await boss.trip();
    await add(asha);
    const reply = await boss.call('PUT', '/api/organise/plan', { version: (await boss.trip()).version, plan: { ...toInput(plan), payCurrency: 'EUR' } });
    expect(reply.status).toBeGreaterThanOrEqual(400);
    expect(JSON.stringify(reply.body)).toMatch(/expense/i);
    expect((await boss.trip()).plan.payCurrency).toBe('INR');
  });

  it('can still be read once it is archived, but not changed', async () => {
    const [asha, boss] = [await signedIn('asha'), await admin()];
    await add(asha);
    await boss.call('PUT', '/api/organise/archive', { archived: true });
    expect((await look(asha)).expenses).toHaveLength(1);
    expect(await add(asha, { id: OTHER })).toBeGreaterThanOrEqual(400);
    expect((await asha.call('DELETE', `/api/expenses/${ID}`)).status).toBeGreaterThanOrEqual(400);
    expect((await look(asha)).expenses).toMatchObject([{ cancelledBy: null }]);
  });
});
