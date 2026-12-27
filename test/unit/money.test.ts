import { describe, expect, it } from 'vitest';
import { CURRENCIES, MOST_MONEY, convert, convertBack, divideRound, eachForAllNights, formatMoney, parseAmount, parseRate, plainAmount, shareByWeight, type Rate } from '../../shared/money';

const rate = (from: string, to: string, e9: number): Rate => ({ from, to, e9, date: '2026-12-24' });
const BAHT = rate('THB', 'INR', 2_739_400_000);

describe('exchange', () => {
  it('turns baht into rupees, as before', () => {
    expect(formatMoney(convert(136_575, BAHT), 'INR')).toBe('₹3,741');
    expect(convert(5_000_000, BAHT)).toBe(13_697_000);
  });
  it('allows for currencies without small coins', () => {
    // 12,000 yen at 0.6012 rupees is 7,214.40 rupees.
    expect(convert(12_000, rate('JPY', 'INR', 601_200_000))).toBe(721_440);
    // 100 dollars at 156.789 yen is 15,679 yen.
    expect(convert(10_000, rate('USD', 'JPY', 156_789_000_000))).toBe(15_679);
    expect(convertBack(15_679, rate('USD', 'JPY', 156_789_000_000))).toBe(10_000);
  });
  it('keeps the small digits of a weak currency', () => {
    // A million rupiah at 0.0050406 is 5,040.60 rupees. Four digits would have given 5,000 or 5,040.
    expect(convert(100_000_000, rate('IDR', 'INR', 5_040_600))).toBe(504_060);
  });
  it('comes back to within one coin of the stronger currency', () => {
    for (const amount of [1, 99, 10_543_210, 999_999_999]) expect(Math.abs(convert(convertBack(amount, BAHT), BAHT) - amount)).toBeLessThanOrEqual(2);
  });
  it('stays exact for the largest amounts', () => {
    expect(convert(MOST_MONEY, BAHT)).toBe(2_739_400_000_000);
    expect(eachForAllNights([MOST_MONEY, MOST_MONEY], [19, 17])).toBe(Math.round(MOST_MONEY / 19 + MOST_MONEY / 17));
    expect(shareByWeight(MOST_MONEY, [MOST_MONEY, MOST_MONEY]).reduce((a, b) => a + b, 0)).toBe(MOST_MONEY);
    expect(() => divideRound(1, 0)).toThrow('zero');
  });
  it('reads the service, and ignores a reply that looks wrong', () => {
    expect(parseRate({ base: 'THB', date: '2026-12-24', rates: { INR: 2.7394 } }, 'THB', 'INR')).toEqual(BAHT);
    const bad = [null, {}, { base: 'THB', date: '2026-12-24' }, { base: 'THB', date: '2026-12-24', rates: { INR: '2.7' } }, { base: 'THB', date: '2026-12-24', rates: { INR: 0 } }, { base: 'THB', date: '2026-12-24', rates: { INR: -1 } }, { base: 'USD', date: '2026-12-24', rates: { INR: 85 } }, { base: 'THB', date: 'today', rates: { INR: 2 } }];
    for (const reply of bad) expect(parseRate(reply, 'THB', 'INR')).toBeNull();
  });
});

describe('amounts as text', () => {
  it.each([
    [136_575, 'THB', '฿1,366'],
    [10_543_210, 'INR', '₹1,05,432'],
    [4_550, 'USD', '$45.50'],
    [4_500, 'EUR', '€45'],
    [12_000, 'JPY', '¥12,000'],
    [150_000_000, 'IDR', 'Rp 1,500,000'],
  ])('shows %i %s as %s', (amount, code, text) => expect(formatMoney(amount, code)).toBe(text));

  it.each([
    ['27,315', 'THB', 2_731_500], ['฿ 27315.5', 'THB', 2_731_550], ['₹1,05,432.10', 'INR', 10_543_210], ['CHF 45', 'CHF', 4_500], ['12000', 'JPY', 12_000], ['¥12,000', 'JPY', 12_000],
    ['12000.50', 'JPY', null], ['', 'INR', null], ['lots', 'INR', null], ['-5', 'INR', null], ['1.234', 'INR', null], ['12345678901', 'INR', null],
  ])('reads %j in %s', (text, code, amount) => expect(parseAmount(text, code)).toBe(amount));

  it('reads back exactly what it put in a box, in every currency', () => {
    for (const code of Object.keys(CURRENCIES)) for (const amount of [1, 10, 105, 123_456_789]) expect([code, parseAmount(plainAmount(amount, code), code)]).toEqual([code, amount]);
  });
});
