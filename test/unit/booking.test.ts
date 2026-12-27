import { describe, expect, it } from 'vitest';
import { DEMO } from '../../shared/demo';
import { isWebLink, type StopState } from '../../shared/api';
import { parseAmount, toPaise, toSatang } from '../../shared/money';
import { leaveBy, openVotes, sharePaid } from '../../shared/trip';
import type { Stay } from '../../shared/types';
import { day, group } from './people';

const PAID = 10_543_210; // ₹1,05,432.10

describe('sharing what was paid for Phuket', () => {
  it('splits each night between the people there, and adds up to the last paisa', () => {
    const share = sharePaid(DEMO, PAID, 'phuket', [8, 8, 5], group())!;
    const owed = share.owed!;
    // Three of the eight leave on the 18th, so they pay for two nights.
    expect([owed.get('aj'), owed.get('maya'), owed.get('rohan')].map((n) => Math.round(n! / 100))).toEqual([8786, 8786, 8786]);
    expect(Math.round(owed.get('priya')! / 100)).toBe(15_815);
    expect([...owed.values()].reduce((a, b) => a + b, 0)).toBe(PAID);
    expect(Math.abs(share.each - owed.get('priya')!)).toBeLessThanOrEqual(3);
  });

  it('charges nobody who is not coming, and the rest cover it', () => {
    const people = group({ Rohan: { nights: true, answers: [16, 17, 18].map((d) => ({ night: day(d), answer: 'out' as const, by: 'self' as const })) } });
    const { owed } = sharePaid(DEMO, PAID, 'phuket', [7, 7, 5], people)!;
    expect(owed!.has('rohan')).toBe(false);
    expect([...owed!.values()].reduce((a, b) => a + b, 0)).toBe(PAID);
  });

  it('has no answer when nobody is staying', () => {
    expect(sharePaid(DEMO, PAID, 'phuket', [0, 0, 0], group())).toBeNull();
    expect(sharePaid(DEMO, PAID, 'phuket', [8, 8, 5], [])!.owed).toBeNull();
  });
});

describe('money paid in rupees', () => {
  const rate = { inrPerThbE4: 27_394, date: '2026-12-24' };
  it('turns into baht and back to within a rupee', () => {
    expect(toSatang(PAID, rate)).toBe(3_848_730);
    expect(Math.abs(toPaise(toSatang(PAID, rate), rate) - PAID)).toBeLessThan(100);
  });
  it.each([['₹1,05,432.10', PAID], ['105432.1', PAID], ['1,05,432', 10_543_200], ['', null], ['lots', null], ['1.234', null]])('reads %j', (text, amount) => {
    expect(parseAmount(text)).toBe(amount);
  });
});

describe('when to leave for a flight', () => {
  it.each([['17:30', '13:15'], ['12:40', '08:15'], ['04:15', '00:00'], ['04:00', null], ['02:00', null]])('for a flight at %s is %s', (flight, leave) => {
    expect(leaveBy(flight, 255)).toBe(leave);
  });
});

describe('links people paste', () => {
  it('must be ordinary secure web addresses', () => {
    expect(isWebLink('https://www.airbnb.com/l/abc?s=67')).toBe(true);
    for (const bad of ['', 'airbnb.com/x', 'http://airbnb.com', 'javascript:alert(1)', 'data:text/html,hi', 'JAVASCRIPT:alert(1)', `https://x.test/${'a'.repeat(600)}`]) expect(isWebLink(bad)).toBe(false);
  });
});

describe('what is left to vote on', () => {
  const stay = (id: string, city: Stay['city']) => ({ id, city }) as Stay;
  const stop = (city: Stay['city'], bookedCount: number | null) => ({ city, bookedCount }) as StopState;
  const stays = [stay('b1', 'bangkok'), stay('p1', 'pattaya'), stay('p2', 'pattaya'), stay('h1', 'phuket')];
  it('leaves out booked cities, places already voted on, and cities they skip', () => {
    const trip = { stays, stops: [stop('bangkok', null), stop('pattaya', null), stop('phuket', 8)], votes: [{ personId: 'vikram', stayId: 'p1', value: 'love' as const }] };
    const [asha, vikram] = ['asha', 'vikram'].map((id) => group().find((p) => p.id === id)!);
    expect(openVotes(DEMO, asha!, trip).map((s) => s.id)).toEqual(['b1', 'p1', 'p2']);
    expect(openVotes(DEMO, vikram!, trip).map((s) => s.id)).toEqual(['p2']); // lands on the 14th, so not Bangkok
  });
});
