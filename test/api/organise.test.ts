import { env } from 'cloudflare:workers';
import { beforeEach, describe, expect, it } from 'vitest';
import type { TripState } from '../../shared/api';
import { PDF, Phone, admin, confirmAll, reset, signedIn } from './helpers';

beforeEach(reset);

const person = (trip: TripState, id: string) => trip.people.find((p) => p.id === id);
const needs = (trip: TripState, id: string) => person(trip, id)!.answers;

describe('organising', () => {
  it('is only for an admin', async () => {
    const calls = [
      ['PUT', '/api/organise/stops/pattaya', { startCount: 7 }],
      ['PUT', '/api/organise/going', { personId: 'asha', city: 'pattaya', going: false }],
      ['POST', '/api/organise/pin-reset', { personId: 'asha' }],
      ['POST', '/api/organise/approve', { personId: 'asha' }],
      ['DELETE', '/api/organise/people/asha'],
      ['PUT', '/api/organise/quote/pat-1', { quote: 100 }],
      ['PUT', '/api/organise/dates', { replyBy: '2027-08-20', bookBy: '2027-08-25' }],
      ['POST', '/api/organise/admins', { personId: 'rohan' }],
      ['DELETE', '/api/organise/admins/priya'],
      ['GET', '/api/organise/activity'],
    ] as const;
    for (const phone of [new Phone(), await signedIn('rohan')]) {
      for (const [method, path, body] of calls) expect([path, (await phone.call(method, path, body)).status]).toEqual([path, 403]);
    }
  });

  it('takes someone off a city and puts them back', async () => {
    const boss = await admin();
    await boss.call('PUT', '/api/organise/going', { personId: 'rohan', city: 'pattaya', going: false });
    expect(needs(await boss.trip(), 'rohan')).toEqual([
      { night: '2027-10-14', answer: 'out', by: 'organiser' },
      { night: '2027-10-15', answer: 'out', by: 'organiser' },
    ]);
    await boss.call('PUT', '/api/organise/going', { personId: 'rohan', city: 'pattaya', going: true });
    expect(needs(await boss.trip(), 'rohan')).toEqual([]);
  });

  it("lets a person's own answer replace an admin's", async () => {
    const boss = await admin();
    await boss.call('PUT', '/api/organise/going', { personId: 'rohan', city: 'pattaya', going: false });
    const rohan = await signedIn('rohan');
    await confirmAll(rohan, ['2027-10-13', '07:00'], ['2027-10-19', null], { '2027-10-14': 'in' });
    expect(needs(await boss.trip(), 'rohan')).toEqual([
      { night: '2027-10-14', answer: 'in', by: 'self' },
      { night: '2027-10-15', answer: 'out', by: 'organiser' },
    ]);
  });

  it('saves counts, who books and what was booked, and refuses nonsense', async () => {
    const boss = await admin();
    const save = (body: unknown, city = 'pattaya') => boss.call('PUT', `/api/organise/stops/${city}`, body);
    expect((await save({ startCount: 7, bookedBy: 'rohan', chosenStayId: 'pat-1', bookedCount: 8 })).status).toBe(200);
    const stop = async () => (await boss.trip()).stops.find((s) => s.city === 'pattaya');
    expect(await stop()).toMatchObject({ city: 'pattaya', startCount: 7, bookedBy: 'rohan', chosenStayId: 'pat-1', bookedCount: 8 });
    for (const bad of [{ startCount: -1 }, { startCount: 2.5 }, { startCount: '6' }, { startCount: null }, { bookedBy: 'nobody' }, { chosenStayId: 'hkt-1' }, { bookedCount: 99 }, {}]) {
      expect([bad, (await save(bad)).status]).toEqual([bad, 400]);
    }
    expect((await save({ startCount: 5 }, 'krabi')).status).toBe(400);
    expect((await stop())!.startCount).toBe(7);
    await save({ bookedBy: null, chosenStayId: null, bookedCount: null });
    expect(await stop()).toMatchObject({ bookedBy: null, chosenStayId: null, bookedCount: null });
  });

  it('resets a PIN, which signs the person out everywhere', async () => {
    const asha = await signedIn('asha', '4821');
    const { code } = (await (await admin()).call<{ code: string }>('POST', '/api/organise/pin-reset', { personId: 'asha' })).body;
    expect((await asha.trip()).me).toBeNull();
    expect((await new Phone().call('POST', '/api/claim', { personId: 'asha', pin: '9999', code })).status).toBe(200);
  });

  it('removes only people who were added later, with their tickets', async () => {
    const extra = new Phone();
    await extra.call('POST', '/api/claim', { name: 'Test Person', pin: '1234' });
    const id = (await extra.trip()).me!;
    await (await extra.raw('POST', '/api/tickets', PDF as BodyInit)).body?.cancel();
    const boss = await admin();
    expect((await boss.call('DELETE', `/api/organise/people/${id}`)).status).toBe(200);
    expect(person(await boss.trip(), id)).toBeUndefined();
    expect((await env.TICKETS.list()).keys.filter((k) => k.name.startsWith('ticket:'))).toEqual([]);
    expect((await env.DB.prepare('SELECT COUNT(*) AS n FROM tickets').first<{ n: number }>())!.n).toBe(0);
    expect((await boss.call('DELETE', '/api/organise/people/asha')).status).toBe(409);
    expect((await extra.trip()).me).toBeNull();
  });

  it('saves a real quote, whole satang only', async () => {
    const boss = await admin();
    await boss.call('PUT', '/api/organise/quote/pat-2', { quote: 1_560_000 });
    expect((await boss.trip()).stays.find((s) => s.id === 'pat-2')!.quote).toBe(1_560_000);
    for (const quote of [0, -5, 10.5, '1000', 1e12 + 1]) expect((await boss.call('PUT', '/api/organise/quote/pat-2', { quote })).status).toBe(400);
    await boss.call('PUT', '/api/organise/quote/pat-2', { quote: null });
    expect((await boss.trip()).stays.find((s) => s.id === 'pat-2')!.quote).toBeNull();
  });

  it('changes the two dates, in the right order', async () => {
    const boss = await admin();
    expect((await boss.call('PUT', '/api/organise/dates', { replyBy: '2027-08-25', bookBy: '2027-08-22' })).status).toBe(400);
    expect((await boss.call('PUT', '/api/organise/dates', { replyBy: '2027-08-22' })).status).toBe(400);
    await boss.call('PUT', '/api/organise/dates', { replyBy: '2027-08-22', bookBy: '2027-08-27' });
    expect(await boss.trip()).toMatchObject({ replyBy: '2027-08-22', bookBy: '2027-08-27' });
  });
});
