import { DEMO } from '../../shared/demo';
import { beforeEach, describe, expect, it } from 'vitest';
import { bedsFor, headcounts } from '../../shared/beds';
import { stayCost, whosWhere } from '../../shared/trip';
import type { TripState } from '../../shared/api';
import { DATA, Phone, confirmAll, flight, admin, reset, seed, signedIn } from './helpers';

beforeEach(reset);

const start = (trip: TripState) => Object.fromEntries(trip.stops.map((s) => [s.city, s.startCount])) as Record<'bangkok' | 'pattaya' | 'phuket', number>;
const beds = (trip: TripState) => headcounts(DEMO, trip.people, start(trip)).map((c) => c.beds);
const person = (trip: TripState, id: string) => trip.people.find((p) => p.id === id)!;

describe('flights', () => {
  it('starts from the starting counts, and drops Phuket\'s last night to 5 once AJ, Maya and Rohan confirm', async () => {
    expect(beds(await new Phone().trip())).toEqual([4, 5, 5, 8, 8, 8]);
    await confirmAll(await signedIn('aj'), ['2027-10-14', '16:40'], ['2027-10-18', '12:00']);
    expect(beds(await new Phone().trip())).toEqual([4, 5, 5, 8, 8, 7]);
    await confirmAll(await signedIn('maya'), ['2027-10-13', '10:00'], ['2027-10-18', '12:00']);
    expect(beds(await new Phone().trip())).toEqual([4, 5, 5, 8, 8, 6]);
    await confirmAll(await signedIn('rohan'), ['2027-10-13', '09:20'], ['2027-10-18', '12:00']);
    expect(beds(await new Phone().trip())).toEqual([4, 5, 5, 8, 8, 5]);
  });

  it("changes the headcount, the cost and who's where together when a ticket has a new landing date", async () => {
    const before = await new Phone().trip();
    const villa = before.stays.find((s) => s.id === 'hkt-1')!;
    const costBefore = stayCost(villa, bedsFor(DEMO, 'phuket', headcounts(DEMO, before.people, start(before))))!;

    // Noor's ticket says the 17th, not the 13th.
    const phone = await signedIn('noor');
    await confirmAll(phone, ['2027-10-17', '09:00'], ['2027-10-19', '17:00']);

    const after = await new Phone().trip();
    const phuket = bedsFor(DEMO, 'phuket', headcounts(DEMO, after.people, start(after)));
    expect(beds(after)).toEqual([3, 5, 5, 7, 8, 8]);
    expect(stayCost(villa, phuket)!.each).toBeGreaterThan(costBefore.each);
    const names = whosWhere(DEMO, after.people).map((d) => d.sleeping.flatMap((s) => s.people.map((p) => p.name)).includes('Noor'));
    expect(names).toEqual([false, false, false, false, true, true, false]);
  });

  it('explains what is wrong, field by field, and saves nothing', async () => {
    const phone = await signedIn('asha');
    const cases: [unknown, unknown, string][] = [
      [flight('2027-10-25'), flight('2027-10-19'), 'in.date'],
      [flight('2027-02-30'), flight('2027-10-19'), 'in.date'],
      [flight(''), flight('2027-10-19'), 'in.date'],
      [flight('2027-10-13', '7am'), flight('2027-10-19'), 'in.time'],
      [flight('2027-10-13', '25:00'), flight('2027-10-19'), 'in.time'],
      [flight('2027-10-13', null, { flightNo: 'HELLO' }), flight('2027-10-19'), 'in.flightNo'],
      [flight('2027-10-13', null, { airport: 'DEL' }), flight('2027-10-19'), 'in.airport'],
      [flight('2027-10-18'), flight('2027-10-15'), 'out.date'],
      [flight('2027-10-15', '12:00'), flight('2027-10-15', '09:00'), 'out.time'],
    ];
    for (const [into, out, field] of cases) {
      const reply = await phone.call('PUT', '/api/me/flights', { in: into, out });
      expect([field, reply.status, Object.keys(reply.body.fields ?? {})]).toEqual([field, 400, [field]]);
    }
    expect(person(await phone.trip(), 'asha').confirmed).toEqual({ in: null, out: null });
  });

  it.each([{}, [], 'text', { in: null }, { in: { date: '2027-10-13' } }, { in: flight('2027-10-13', null, { source: 'sheet' }) }])('refuses a malformed request: %j', async (body) => {
    expect((await (await signedIn('asha')).call('PUT', '/api/me/flights', body)).status).toBe(400);
  });

  it('tidies the flight number, and shows it only to its owner and an admin', async () => {
    const phone = await signedIn('asha');
    await phone.call('PUT', '/api/me/flights', { in: flight('2027-10-13', '07:00', { flightNo: 'ai-332', airport: 'BKK' }) });
    const seen = async (p: Phone) => person(await p.trip(), 'asha').confirmed.in!.flightNo;
    expect(await seen(phone)).toBe('AI332');
    expect(await seen(await admin())).toBe('AI332');
    expect(await seen(await signedIn('rohan'))).toBeNull();
    expect(person(await new Phone().trip(), 'asha').confirmed.in).toMatchObject({ date: '2027-10-13', time: '07:00' });
  });

  it('asks someone to look at their nights again only when new flights change them', async () => {
    const phone = await signedIn('asha');
    await confirmAll(phone, ['2027-10-13', '07:00'], ['2027-10-19', null]);
    await phone.call('PUT', '/api/me/flights', { in: flight('2027-10-13', '08:15') });
    expect(person(await phone.trip(), 'asha').steps.nights).toBe(true);
    await phone.call('PUT', '/api/me/flights', { in: flight('2027-10-14', '08:15') });
    expect(person(await phone.trip(), 'asha').steps.nights).toBe(false);
  });
});

describe('nights', () => {
  it('needs flights first', async () => {
    const phone = new Phone();
    await phone.call('POST', '/api/claim', { name: 'Meera', pin: '1234' });
    expect((await phone.call('PUT', '/api/me/nights', { answers: {}, arrivalChoice: null })).body.error).toBe('Add your flights first.');
  });

  it('does not accept nights while a late landing is unanswered', async () => {
    const phone = await signedIn('vikram');
    await phone.call('PUT', '/api/me/flights', { in: flight('2027-10-14', '22:00'), out: flight('2027-10-19') });
    expect((await phone.call('PUT', '/api/me/nights', { answers: {}, arrivalChoice: null })).status).toBe(400);
    expect((await phone.call('PUT', '/api/me/nights', { answers: {}, arrivalChoice: 'near' })).status).toBe(200);
    const thursday = whosWhere(DEMO, (await phone.trip()).people)[1]!.sleeping;
    expect(thursday.find((s) => s.city === 'bangkok')!.people.map((p) => p.name)).toEqual(['Vikram']);
  });

  it('forgets the arrival choice when the landing changes', async () => {
    const phone = await signedIn('vikram');
    await confirmAll(phone, ['2027-10-14', '22:00'], ['2027-10-19', null], {}, 'near');
    await phone.call('PUT', '/api/me/flights', { in: flight('2027-10-14', '09:00') });
    expect(person(await phone.trip(), 'vikram')).toMatchObject({ arrivalChoice: null, nightsConfirmed: false });
  });

  it('asks about the last bed before a flight in the small hours', async () => {
    const phone = await signedIn('asha');
    await phone.call('PUT', '/api/me/flights', { in: flight('2027-10-13', '07:00'), out: flight('2027-10-19', '02:00') });
    expect((await phone.call('PUT', '/api/me/nights', { answers: {}, arrivalChoice: null })).status).toBe(400);
    expect((await phone.call('PUT', '/api/me/nights', { answers: { '2027-10-18': 'out' }, arrivalChoice: null })).status).toBe(200);
    expect(beds(await phone.trip())[5]).toBe(7); // one fewer than the 8 we started from
  });

  it('counts a "maybe" as a bed until they decide', async () => {
    await confirmAll(await signedIn('maya'), ['2027-10-13', '10:00'], ['2027-10-18', null], { '2027-10-14': 'maybe' });
    const trip = await new Phone().trip();
    expect(headcounts(DEMO, trip.people, start(trip))[1]).toMatchObject({ unsure: 1 });
  });

  it.each([{ '2027-10-19': 'in' }, { '2027-10-13': 'yes' }, { __proto__x: 'in' }])('refuses %j', async (answers) => {
    const phone = await signedIn('asha');
    expect((await phone.call('PUT', '/api/me/nights', { answers, arrivalChoice: null })).status).toBe(400);
  });
});

describe('preferences', () => {
  const prefs = { sharing: 'own-bed', note: "Light sleeper <script>alert('hi')</script>", passport: true, visa: true, phuketFlight: true, arrivalCard: false };

  it('keeps them between the person and an admin', async () => {
    const phone = await signedIn('rohan');
    expect((await phone.call('PUT', '/api/me/prefs', prefs)).status).toBe(200);
    expect(person(await phone.trip(), 'rohan').private!.prefs).toEqual(prefs);
    expect(person(await (await admin()).trip(), 'rohan').private!.prefs).toEqual(prefs);
    for (const other of [new Phone(), await signedIn('asha')]) {
      const text = JSON.stringify(await other.trip());
      expect(text).not.toContain('Light sleeper');
      expect(person(JSON.parse(text) as TripState, 'rohan')).toMatchObject({ private: null, steps: { prefs: true } });
    }
  });

  it('refuses a long note or an unknown way of sharing', async () => {
    const phone = await signedIn('rohan');
    expect((await phone.call('PUT', '/api/me/prefs', { ...prefs, note: 'x'.repeat(301) })).status).toBe(400);
    expect((await phone.call('PUT', '/api/me/prefs', { ...prefs, sharing: 'sofa' })).status).toBe(400);
  });
});

describe('votes', () => {
  it('saves, changes and clears a vote', async () => {
    const phone = await signedIn('rohan');
    const mine = async () => (await phone.trip()).votes.filter((v) => v.personId === 'rohan');
    await phone.call('PUT', '/api/me/vote', { stayId: 'pat-1', value: 'love' });
    await phone.call('PUT', '/api/me/vote', { stayId: 'pat-1', value: 'no' });
    expect(await mine()).toEqual([{ personId: 'rohan', stayId: 'pat-1', value: 'no' }]);
    await phone.call('PUT', '/api/me/vote', { stayId: 'pat-1', value: null });
    expect(await mine()).toEqual([]);
  });

  it('only lets people vote where they sleep', async () => {
    const vikram = await signedIn('vikram'); // lands on the 14th, so no night in Bangkok
    expect((await vikram.call('PUT', '/api/me/vote', { stayId: 'bkk-1', value: 'love' })).status).toBe(403);
    expect((await vikram.call('PUT', '/api/me/vote', { stayId: 'hkt-1', value: 'love' })).status).toBe(200);
    expect((await vikram.call('PUT', '/api/me/vote', { stayId: 'gone', value: 'love' })).status).toBe(404);
    expect((await vikram.call('PUT', '/api/me/vote', { stayId: 'hkt-1', value: 'meh' })).status).toBe(400);
  });
});

describe('without signing in', () => {
  it.each(['flights', 'nights', 'prefs', 'vote'])('cannot save %s', async (route) => {
    expect((await new Phone().call('PUT', `/api/me/${route}`, {})).status).toBe(401);
  });
});

describe('loading the plan again', () => {
  it("fails without touching anyone's answers, votes or an admin's settings", async () => {
    const phone = await signedIn('asha');
    await confirmAll(phone, ['2027-10-14', '09:30'], ['2027-10-18', '11:00']);
    await phone.call('PUT', '/api/me/vote', { stayId: 'pat-1', value: 'love' });
    const boss = await admin();
    await boss.call('PUT', '/api/organise/stops/pattaya', { startCount: 7, bookedBy: 'rohan', chosenStayId: 'pat-1', bookedCount: 7 });
    await boss.call('PUT', '/api/organise/quote/pat-1', { quote: 1_600_000 });
    await boss.call('PUT', '/api/organise/dates', { replyBy: '2027-08-22', bookBy: '2027-08-27' });
    const before = await boss.trip();
    await expect(seed({ ...DATA, stays: [] })).rejects.toThrow('UNIQUE');
    expect(await boss.trip()).toEqual({ ...before, rate: expect.anything() });
  });
});
