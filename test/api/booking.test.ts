import { beforeEach, describe, expect, it } from 'vitest';
import { Phone, organiser, reset, signedIn } from './helpers';

beforeEach(reset);

const LINK = 'https://www.airbnb.com/l/made-up?s=67';
const DETAILS = { paidPaise: 10_543_210, joinUrl: LINK, address: '12 Made Up Road, Patong', checkIn: '15:00', checkOut: '11:00', note: 'Shoes off inside' };
const save = (phone: Phone, body: unknown, city = 'phuket') => phone.call('PUT', `/api/organise/booking/${city}`, body);
const phuket = async (phone: Phone) => (await phone.trip()).stops.find((s) => s.city === 'phuket')!;

describe('booking details', () => {
  it('reach people who have signed in, and nobody who only has the group link', async () => {
    const boss = await organiser();
    expect((await save(boss, DETAILS)).status).toBe(200);
    for (const allowed of [boss, await signedIn('rohan')]) expect((await phuket(allowed)).booking).toEqual(DETAILS);
    const text = JSON.stringify(await new Phone().trip());
    expect((await phuket(new Phone())).booking).toBeNull();
    for (const secret of [LINK, 'Made Up Road', '10543210', 'Shoes off']) expect(text).not.toContain(secret);
  });

  it('can only be changed by the organiser', async () => {
    for (const phone of [new Phone(), await signedIn('rohan')]) expect((await save(phone, DETAILS)).status).toBe(403);
  });

  it.each([
    ['joinUrl', 'javascript:alert(1)'],
    ['joinUrl', 'http://airbnb.com/x'],
    ['address', 'javascript:alert(1)'],
    ['address', 'data:text/html,<script>'],
    ['paidPaise', -5],
    ['paidPaise', 10.5],
    ['checkIn', '3pm'],
    ['checkOut', '25:00'],
  ])('refuses %s set to %j', async (field, value) => {
    const boss = await organiser();
    const reply = await save(boss, { ...DETAILS, [field]: value });
    expect([reply.status, Object.keys(reply.body.fields ?? {})]).toEqual([400, [field]]);
    expect((await phuket(boss)).booking!.joinUrl).toBeNull();
  });

  it('accepts a map link as the address, and clears what is left empty', async () => {
    const boss = await organiser();
    await save(boss, { ...DETAILS, address: 'https://maps.app.goo.gl/abc' });
    expect((await phuket(boss)).booking!.address).toBe('https://maps.app.goo.gl/abc');
    await save(boss, { address: '  ' });
    expect((await phuket(boss)).booking).toEqual({ paidPaise: null, joinUrl: null, address: null, checkIn: null, checkOut: null, note: null });
  });
});

describe('voting once a city is booked', () => {
  it('closes, and opens again if the booking is undone', async () => {
    const boss = await organiser();
    const rohan = await signedIn('rohan');
    const vote = () => rohan.call('PUT', '/api/me/vote', { stayId: 'hkt-1', value: 'love' });
    await boss.call('PUT', '/api/organise/stops/phuket', { chosenStayId: 'hkt-1', bookedCount: 8 });
    const reply = await vote();
    expect([reply.status, reply.body.error]).toEqual([409, 'Phuket is booked, so voting has closed.']);
    await boss.call('PUT', '/api/organise/stops/phuket', { bookedCount: null });
    expect((await vote()).status).toBe(200);
  });
});
