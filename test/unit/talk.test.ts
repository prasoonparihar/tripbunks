import { describe, expect, it } from 'vitest';
import type { StopState } from '../../shared/api';
import { DEMO } from '../../shared/demo';
import { drafts, questionMessage, updateMessage } from '../../shared/message';
import { MAX_TEXT, chatLink, tidyText, unreadStays } from '../../shared/talk';
import type { Stay } from '../../shared/types';

describe('what people type', () => {
  it('keeps line breaks and drops what nobody can see', () => {
    expect(tidyText('  One\r\ntwo\n\n\n\nthree\u0007 \u202eabc  ')).toBe('One\ntwo\n\nthree   abc');
    expect(tidyText('<b>hi</b> 👋')).toBe('<b>hi</b> 👋');
  });
  it('needs something, and not too much of it', () => {
    expect([tidyText(' \n '), tidyText(null), tidyText(5), tidyText('x'.repeat(MAX_TEXT + 1))]).toEqual([null, null, null, null]);
    expect(tidyText('x'.repeat(MAX_TEXT))).toHaveLength(MAX_TEXT);
  });
});

it.each([
  ['https://chat.whatsapp.com/AbCdEf123456', 'https://chat.whatsapp.com/AbCdEf123456'],
  [' chat.whatsapp.com/invite/AbCdEf123456?mode=x ', 'https://chat.whatsapp.com/AbCdEf123456'],
  ['http://chat.whatsapp.com/AbCdEf123456', null],
  ['https://chat.whatsapp.com.evil.example/AbCdEf123456', null],
  ['https://evil.example/?https://chat.whatsapp.com/AbCdEf123456', null],
  ['javascript:alert(1)', null],
  ['', null],
])('reads a WhatsApp group link from %j', (text, link) => expect(chatLink(text)).toBe(link));

const stay = (id: string, city: string) => ({ id, city, name: `Stay ${id}` }) as Stay;
const stop = (city: string, over: Partial<StopState> = {}) => ({ city, startCount: 1, bookedBy: null, chosenStayId: null, bookedCount: null, booking: null, ...over }) as StopState;
const unread = (stayId: string) => ({ stayId, count: 1, open: 0, unread: true });

it('points only at unread comments someone can get to', () => {
  const trip = { stays: [stay('a', 'phuket'), stay('b', 'phuket'), stay('c', 'bangkok')], stops: [stop('phuket', { chosenStayId: 'a', bookedCount: 4 }), stop('bangkok', { chosenStayId: 'c' })] };
  const ids = (talk: Parameters<typeof unreadStays>[0]['talk']) => unreadStays({ ...trip, talk }).map((s) => s.id);
  expect(ids([unread('a'), unread('b'), unread('c'), unread('hidden')])).toEqual(['a', 'c']);
  expect(ids([{ ...unread('a'), unread: false }])).toEqual([]);
});

describe('messages', () => {
  it('put the link on a line of its own', () => {
    expect(updateMessage(DEMO, 'Booked!', 'https://trip.test/t/x')).toBe(`${DEMO.name}: Booked!\nhttps://trip.test/t/x`);
    expect(questionMessage(DEMO, 'Villa', 'Is there a pool?', 'https://trip.test/t/x').split('\n')).toEqual([`${DEMO.name}, about Villa: Is there a pool?`, 'https://trip.test/t/x']);
  });
  it('start from what has happened, and never hold the private parts of a booking', () => {
    const booking = { address: '12 SECRET Road', note: 'Door SECRET', joinUrl: 'https://example.com/SECRET', paid: 987_654, checkIn: null, checkOut: null };
    const stops = [stop('phuket', { chosenStayId: 'a', bookedCount: 8, booking }), stop('bangkok', { chosenStayId: 'c' }), stop('pattaya')];
    const made = drafts(DEMO, stops, [stay('a', 'phuket'), stay('c', 'bangkok')], '2027-08-20', '2027-08-20');
    expect(made.map((d) => d.label).sort()).toEqual(['Add expenses', 'Bangkok is picked', 'Phuket is booked', 'Reply deadline']);
    expect(JSON.stringify(made)).not.toMatch(/SECRET|987|9,876/);
    expect(made.every((d) => tidyText(d.text) === d.text)).toBe(true);
    expect(drafts(DEMO, [], [], '2027-08-20', '2027-08-21').map((d) => d.label)).toEqual(['Add expenses']);
  });
});
