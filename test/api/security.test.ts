import { env } from 'cloudflare:workers';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PHONE_LASTS } from '../../worker/phones';
import { PDF, Phone, admin, reset, signedIn } from './helpers';

beforeEach(reset);
afterEach(() => void vi.useRealTimers());

const HOUR = 60 * 60 * 1000;
const person = async (phone: Phone, id: string) => (await phone.trip()).people.find((p) => p.id === id)!;
const resetPin = async (id: string) => (await (await admin()).call<{ code: string }>('POST', '/api/organise/pin-reset', { personId: id })).body.code;
const redeem = (phone: Phone, code: string | undefined, pin = '9999') => phone.call('POST', '/api/claim', { personId: 'asha', pin, code });
const wrongPins = async (phone: Phone, n: number) => {
  let last = await phone.claim('asha', '0000');
  for (let i = 1; i < n; i += 1) last = await phone.claim('asha', '0000');
  return last;
};

describe('a PIN reset', () => {
  it('leaves the name taken, and its tickets closed, to anyone without the code', async () => {
    const asha = await signedIn('asha', '4821');
    const { id } = (await (await asha.raw('POST', '/api/tickets', PDF as BodyInit)).json()) as { id: string };
    const code = await resetPin('asha');
    const thief = new Phone();
    expect(await person(thief, 'asha')).toMatchObject({ claimed: true, resetting: true });
    for (const guess of [undefined, '', 'AAAAA-AAAAA']) expect((await redeem(thief, guess)).status).toBe(403);
    expect((await thief.trip()).me).toBeNull();
    expect((await redeem(asha, code)).status).toBe(200);
    const reply = await asha.raw('GET', `/api/tickets/${id}`);
    await reply.body?.cancel();
    expect(reply.status).toBe(200);
  });

  it('gives a long code, kept only as a hash and never sent again', async () => {
    await signedIn('asha');
    const code = await resetPin('asha');
    expect(code).toMatch(/^[A-HJKMNP-Z2-9]{5}-[A-HJKMNP-Z2-9]{5}$/);
    const row = await env.DB.prepare("SELECT * FROM members WHERE id = 'asha'").first();
    const sent = JSON.stringify(await (await admin()).trip());
    for (const text of [JSON.stringify(row), sent]) expect(text).not.toContain(code.slice(0, 5));
    expect(sent).not.toContain(String(row!['reset_mac']));
  });

  it('accepts the code once, however it is typed', async () => {
    await signedIn('asha');
    const code = await resetPin('asha');
    const typed = ` ${code.toLowerCase().replace('-', ' ')} `;
    const replies = await Promise.all([redeem(new Phone(), typed, '1111'), redeem(new Phone(), typed, '2222')]);
    expect(replies.map((r) => r.status).sort()).toEqual([200, 403]);
    expect((await redeem(new Phone(), code, '3333')).status).toBe(403);
  });

  it('stops the code working after 48 hours, without opening the name', async () => {
    await signedIn('asha');
    const code = await resetPin('asha');
    vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + 48 * HOUR + 1000 });
    expect((await redeem(new Phone(), code)).body.error).toContain('no longer works');
    expect((await new Phone().claim('asha', '9999')).status).toBe(403);
  });

  it('gives up on a code after ten wrong guesses, until an admin makes another', async () => {
    await signedIn('asha');
    const code = await resetPin('asha');
    await Promise.all(Array.from({ length: 10 }, () => redeem(new Phone(), 'WRONG-WRONG')));
    expect((await redeem(new Phone(), code)).status).toBe(403);
    expect((await redeem(new Phone(), await resetPin('asha'))).status).toBe(200);
  });

  it('works even while wrong PINs have the name locked', async () => {
    await signedIn('asha', '4821');
    expect((await wrongPins(new Phone(), 5)).status).toBe(423);
    expect((await redeem(new Phone(), await resetPin('asha'))).status).toBe(200);
    expect((await new Phone().claim('asha', '9999')).status).toBe(200);
  });

  it('is only for names that have a PIN', async () => {
    expect((await (await admin()).call('POST', '/api/organise/pin-reset', { personId: 'asha' })).status).toBe(404);
    expect((await new Phone().claim('asha')).status).toBe(200);
  });
});

describe('lockouts', () => {
  it('grow with each round, then start again after the right PIN', async () => {
    await signedIn('asha', '4821');
    vi.useFakeTimers({ toFake: ['Date'], now: Date.now() });
    const phone = new Phone();
    for (const [i, hours] of [0.25, 1, 6, 24, 24].entries()) {
      const locked = await wrongPins(phone, 5);
      expect([i, locked.status, locked.body.error]).toEqual([i, 423, expect.stringContaining(hours < 1 ? '15 minutes' : hours === 1 ? '1 hour,' : `${hours} hours`)]);
      vi.setSystemTime(Date.now() + hours * HOUR - 1000);
      expect((await phone.claim('asha', '4821')).status).toBe(423);
      vi.setSystemTime(Date.now() + 2000);
    }
    expect((await phone.claim('asha', '4821')).status).toBe(200);
    expect((await wrongPins(new Phone(), 5)).body.error).toContain('15 minutes');
  });

  it('are shown to admins until the right PIN, and not to friends', async () => {
    await signedIn('asha', '4821');
    await wrongPins(new Phone(), 5);
    const boss = await admin();
    expect((await person(boss, 'asha')).private).toMatchObject({ locked: true, lockouts: 1 });
    expect((await person(await signedIn('rohan'), 'asha')).private).toBeNull();
    vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + HOUR });
    expect((await person(boss, 'asha')).private).toMatchObject({ locked: false, lockouts: 1 });
    await new Phone().claim('asha', '4821');
    expect((await person(boss, 'asha')).private).toMatchObject({ lockouts: 0 });
  });
});

describe('sign-in cookies', () => {
  it('stop working on the server when unused for long enough, even if a browser keeps them', async () => {
    const [asha, boss] = [await signedIn('asha'), await admin()];
    expect([(await asha.trip()).me, (await boss.trip()).admin]).toEqual(['asha', true]);
    vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + PHONE_LASTS + 1000 });
    expect([(await asha.trip()).me, (await boss.trip()).admin]).toEqual([null, false]);
  });

  it('last longer on a phone that is still used', async () => {
    const asha = await signedIn('asha');
    vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + PHONE_LASTS * 0.75 });
    const reply = await asha.call('GET', '/api/trip');
    expect(reply.headers.getSetCookie().join()).toMatch(/^trip_phone=.*HttpOnly; SameSite=Lax; .*Secure$/);
    vi.setSystemTime(Date.now() + PHONE_LASTS * 0.75);
    expect((await asha.trip()).me).toBe('asha');
  });

  it("cannot have the owner's expiry changed", async () => {
    const reply = await new Phone().raw('GET', '/o/test-organiser-code');
    const [name, value] = reply.headers.getSetCookie()[0]!.split(';')[0]!.split('=') as [string, string];
    await reply.body?.cancel();
    const [expires, mac] = value.split('.');
    const trip = (await (await new Phone().raw('GET', '/api/trip', undefined, { Cookie: `${name}=${Number(expires) + 1}.${mac}` })).json()) as { owner: boolean };
    expect(trip.owner).toBe(false);
  });
});

describe('someone who adds themselves', () => {
  const DETAILS = { paidPaise: 100_000, joinUrl: 'https://example.com/join', address: '12 Made Up Road', checkIn: '15:00', checkOut: '11:00', note: 'Key under the mat' };
  const newcomer = async (name = 'Meera') => {
    const phone = new Phone();
    const { status } = await phone.call('POST', '/api/claim', { name, pin: '1234' });
    return { phone, status, id: (await phone.trip()).me! };
  };

  it('gets no booking details until an admin approves them', async () => {
    const boss = await admin();
    for (const city of ['bangkok', 'pattaya', 'phuket']) await boss.call('PUT', `/api/organise/booking/${city}`, DETAILS);
    const { phone, id } = await newcomer();
    const before = await phone.trip();
    expect(before.people.find((p) => p.id === id)!.approved).toBe(false);
    expect(before.stops.map((s) => s.booking)).toEqual([null, null, null]);
    expect(JSON.stringify(before)).not.toMatch(/Made Up Road|example\.com\/join|under the mat/);
    expect((await boss.call('POST', '/api/organise/approve', { personId: id })).status).toBe(200);
    expect((await phone.trip()).stops.map((s) => s.booking)).toEqual([DETAILS, DETAILS, DETAILS]);
  });

  it('can only be approved by an admin', async () => {
    const { phone, id } = await newcomer();
    for (const other of [phone, new Phone(), await signedIn('rohan')]) expect((await other.call('POST', '/api/organise/approve', { personId: id })).status).toBe(403);
    expect((await person(phone, id)).approved).toBe(false);
    expect((await (await admin()).call('POST', '/api/organise/approve', { personId: 'nobody' })).status).toBe(404);
  });

  it('can save their own details meanwhile, but not vote or be the one who books', async () => {
    const { phone, id } = await newcomer();
    const f = (date: string) => ({ date, time: null, flightNo: null, airport: null, source: 'typed' });
    expect((await phone.call('PUT', '/api/me/flights', { in: f('2027-10-13'), out: f('2027-10-19') })).status).toBe(200);
    expect((await phone.call('PUT', '/api/me/nights', { answers: {}, arrivalChoice: null })).status).toBe(200);
    expect((await phone.call('PUT', '/api/me/prefs', { sharing: 'double' })).status).toBe(200);
    const ticket = await phone.raw('POST', '/api/tickets', PDF as BodyInit);
    await ticket.body?.cancel();
    expect(ticket.status).toBe(201);
    const vote = () => phone.call('PUT', '/api/me/vote', { stayId: 'hkt-1', value: 'love' });
    const boss = await admin();
    const book = () => boss.call('PUT', '/api/organise/stops/phuket', { bookedBy: id });
    expect([(await vote()).status, (await book()).status]).toEqual([403, 400]);
    await boss.call('POST', '/api/organise/approve', { personId: id });
    expect([(await vote()).status, (await book()).status]).toEqual([200, 200]);
  });

  it('waits with at most four others, even when many arrive at once', async () => {
    const all = await Promise.all(Array.from({ length: 8 }, (_, i) => newcomer(`Extra ${'ABCDEFGH'[i]}`)));
    expect(all.map((n) => n.status).sort()).toEqual([200, 200, 200, 200, 200, 409, 409, 409]);
    await (await admin()).call('POST', '/api/organise/approve', { personId: all.find((n) => n.status === 200)!.id });
    expect((await newcomer('Zoya')).status).toBe(200);
  });
});
