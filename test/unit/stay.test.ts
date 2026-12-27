import { describe, expect, it } from 'vitest';
import { DEMO } from '../../shared/demo';
import { EMPTY_STAY, buildStay, linkKey, listedPrice, mattersToVoters, mayEdit, nameInLink, pricedFor, sameLink, tidyLink, toStayInput, type StayInput } from '../../shared/stay';
import type { Stay } from '../../shared/types';

const FORM: StayInput = { ...EMPTY_STAY, url: 'https://www.example.com/villa', name: 'Palm Villa', sleeps: '6', doubleBeds: '3', price: '12,000' };
const build = (change: Partial<Record<keyof StayInput, unknown>> = {}, currency = 'THB') => buildStay({ ...FORM, ...change }, currency);
const saved = (change: Partial<Stay> = {}): Stay => ({
  id: 's', city: 'phuket', name: 'Palm Villa', area: '', url: 'https://www.example.com/villa', sleeps: 6, doubleBeds: 3, singleBeds: 0, bedNote: '', rates: [400_000, 300_000, 500_000],
  quote: null, minNights: 1, checkedOn: '2027-01-01', goodToKnow: ['Pool', 'Near the beach'], watchOut: [], addedBy: 'asha', checkedBy: 'asha', revision: 'r', ...change,
});

describe('tidyLink', () => {
  it.each([
    ['https://www.airbnb.co.in/rooms/123?check_in=2027-10-16&adults=8&unique_share_id=abc#photos', 'https://www.airbnb.co.in/rooms/123?check_in=2027-10-16&adults=8'],
    ['https://www.booking.com/hotel/th/palm.en-gb.html?aid=1&sid=2&checkin=2027-10-16', 'https://www.booking.com/hotel/th/palm.en-gb.html?checkin=2027-10-16'],
    ['  https://palm.example/rooms?id=4&utm_source=x&fbclid=y#deluxe ', 'https://palm.example/rooms?id=4#deluxe'],
  ])('%s', (link, tidy) => expect(tidyLink(link)).toBe(tidy));

  it.each(['javascript:alert(1)', 'data:text/html,x', 'http://palm.example/', 'https://airbnb.com@evil.example/', 'https://localhost/', 'palm.example', '', `https://palm.example/${'a'.repeat(600)}`])('refuses %s', (link) => expect(tidyLink(link)).toBeNull());

  it('does not take a lookalike for the real site', () => {
    expect(linkKey('https://airbnb.evil.example/rooms/1')).toBe('airbnb.evil.example/rooms/1');
    expect(linkKey('https://notbooking.com/hotel/th/a.html')).toBe('notbooking.com/hotel/th/a.html');
  });
});

describe('two links to one place', () => {
  it.each([
    ['https://www.airbnb.com/rooms/123?adults=2', 'https://airbnb.co.uk/rooms/123/'],
    ['https://www.booking.com/hotel/th/palm.html', 'https://m.booking.com/hotel/th/Palm.pt-br.html?checkin=2027-10-16'],
    ['https://www.agoda.com/palm-villa/hotel/phuket-th.html', 'https://www.agoda.com/en-gb/palm-villa/hotel/phuket-th.html?adults=2'],
    ['https://www.palm.example/?b=2&a=1', 'https://palm.example/?a=1&b=2&utm_source=x'],
  ])('%s', (a, b) => expect(linkKey(a)).toBe(linkKey(b)));

  it('are spotted in the same place only, and not against the stay itself', () => {
    const stays = [saved()];
    expect(sameLink('https://example.com/villa/', 'phuket', stays)?.id).toBe('s');
    expect(sameLink('https://example.com/villa/', 'bangkok', stays)).toBeUndefined();
    expect(sameLink('https://example.com/villa/', 'phuket', stays, 's')).toBeUndefined();
    expect(sameLink('', 'phuket', [saved({ url: '' })])).toBeUndefined();
    expect(sameLink('https://example.com/villa?room=2', 'phuket', stays)).toBeUndefined();
  });
});

it('reads a name only where the address holds one', () => {
  expect(nameInLink('https://www.booking.com/hotel/th/palm-beach-villa.en-gb.html?aid=3')).toBe('Palm Beach Villa');
  expect(nameInLink('https://www.agoda.com/palm-villa/hotel/phuket-th.html')).toBe('Palm Villa');
  for (const link of ['https://www.airbnb.com/rooms/1', 'https://www.booking.com/hotel/th/%3Cb%3E.html', 'https://palm.example/hotel/th/a.html', 'nonsense']) expect(nameInLink(link)).toBeNull();
});

describe('buildStay', () => {
  it('reads a full form', () => {
    expect(build({ singleBeds: '1', goodToKnow: ' Pool \n\nPool\nQuiet ', watchOut: 'Steps', minNights: '2', area: ' Kata  beach' })).toEqual({
      fields: null,
      stay: { url: 'https://www.example.com/villa', name: 'Palm Villa', area: 'Kata beach', sleeps: 6, doubleBeds: 3, singleBeds: 1, bedNote: '', minNights: 2, goodToKnow: ['Pool', 'Quiet'], watchOut: ['Steps'], price: 1_200_000 },
    });
  });
  it('needs only a name, how many it sleeps and one bed', () => {
    expect(Object.keys(buildStay(null, 'THB').fields!)).toEqual(['name', 'doubleBeds', 'sleeps']);
    expect(build({ url: '', price: '', singleBeds: '' }).stay).toMatchObject({ url: '', price: null, singleBeds: 0, minNights: 1 });
  });
  it.each<[keyof StayInput, unknown]>([
    ['name', 'x'.repeat(81)], ['name', { a: 1 }], ['url', 'javascript:alert(1)'], ['sleeps', '0'], ['sleeps', '41'], ['sleeps', '1.5'], ['doubleBeds', '-1'], ['singleBeds', 'two'],
    ['price', '0'], ['price', '-5'], ['price', '1.234'], ['minNights', '0'], ['area', 'x'.repeat(61)], ['bedNote', 'x'.repeat(161)], ['goodToKnow', '1\n2\n3\n4\n5\n6\n7'], ['watchOut', 'x'.repeat(161)],
  ])('refuses %s %j', (key, value) => expect(Object.keys(build({ [key]: value }).fields ?? {})).toEqual([key]));

  it('refuses half a yen, and comes back the same through the form', () => {
    expect(build({ price: '100.5' }, 'JPY').fields).toHaveProperty('price');
    const stay = saved();
    expect(toStayInput(stay, 'THB')).toMatchObject({ price: '12,000', goodToKnow: 'Pool\nNear the beach' });
    expect(mattersToVoters(stay, buildStay(toStayInput(stay, 'THB'), 'THB').stay!)).toBe(false);
  });
});

it('shows a listed price only when every night has one', () => {
  expect(listedPrice(saved())).toBe(1_200_000);
  expect(listedPrice(saved({ rates: [1, null, 1] }))).toBeNull();
  expect(listedPrice(saved({ rates: [] }))).toBeNull();
});

it.each<[Partial<StayInput>, boolean]>([
  [{ name: 'Palm Villas', area: 'Kata', goodToKnow: 'Quiet' }, false],
  [{ url: 'https://example.com/villa/' }, false],
  [{ price: '12,500' }, true],
  [{ price: '' }, true],
  [{ sleeps: '5' }, true],
  [{ singleBeds: '1' }, true],
  [{ minNights: '3' }, true],
  [{ url: 'https://example.com/other' }, true],
])('asks voters to look again after %j: %s', (change, again) => {
  expect(mattersToVoters(saved(), buildStay({ ...toStayInput(saved(), 'THB'), ...change }, 'THB').stay!)).toBe(again);
});

it('lets an admin or the person who added it change a stay, until it is picked', () => {
  const [asha, maya] = [{ id: 'asha', admin: false, approved: true }, { id: 'maya', admin: false, approved: true }];
  expect(mayEdit(saved(), asha, null)).toBe(true);
  expect(mayEdit(saved(), asha, 's')).toBe(false);
  expect(mayEdit(saved(), { ...asha, approved: false }, null)).toBe(false);
  expect(mayEdit(saved(), maya, null)).toBe(false);
  expect(mayEdit(saved(), { ...maya, admin: true }, 's')).toBe(true);
});

it('says what a price is for', () => expect(pricedFor(DEMO, 'phuket')).toBe('THB 2027-10-16 2027-10-19'));
