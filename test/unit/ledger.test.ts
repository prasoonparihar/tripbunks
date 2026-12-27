import { describe, expect, it } from 'vitest';
import type { StopState } from '../../shared/api';
import { DEMO } from '../../shared/demo';
import { balances, bookingCosts, buildExpense, ledgerCsv, settleUp, splitBetween, type Expense, type ExpenseInput, type MoneyState, type Payment, type Split } from '../../shared/ledger';
import type { Rate } from '../../shared/money';
import type { Stay } from '../../shared/types';
import { group, START } from './people';

/** The same numbers on every run. */
function dice(seed: number): (below: number) => number {
  let state = seed;
  return (below) => {
    state = (state * 48_271) % 2_147_483_647;
    return state % below;
  };
}
const sum = (values: Iterable<number>) => [...values].reduce((a, b) => a + b, 0);
const PEOPLE = ['asha', 'dev', 'maya'];
const RATE: Rate = { from: 'THB', to: 'INR', e9: 2_500_000_000, date: '2027-01-01' };
const input = (over: Partial<ExpenseInput> = {}): ExpenseInput => ({
  what: 'Taxi', currency: 'INR', amount: 10_000, settled: null, paidBy: 'asha', split: 'equal', shares: PEOPLE.map((personId) => ({ personId, weight: 1 })), ...over,
});
const build = (over: Partial<ExpenseInput> = {}, rate: Rate | null = RATE, pay = 'INR') => buildExpense(input(over), PEOPLE, pay, rate, 'seed');
const expense = (over: Partial<Expense> & Pick<Expense, 'paidBy' | 'settled' | 'shares'>): Expense => ({
  id: 'e', at: Date.UTC(2027, 0, 13), what: 'Dinner', currency: 'INR', amount: over.settled, addedBy: over.paidBy, split: 'equal', revision: '', edited: false, cancelledBy: null, ...over,
});
const payment = (from: string, to: string, amount: number, over: Partial<Payment> = {}): Payment => ({ id: 'p', at: Date.UTC(2027, 0, 14), from, to, amount, confirmed: true, cancelledBy: null, ...over });

describe('splitting', () => {
  it('adds up exactly, and the odd coin does not always go to the same person', () => {
    const shares = PEOPLE.map((personId) => ({ personId, weight: 1 }));
    const lucky = new Set<string>();
    for (let i = 0; i < 40; i += 1) {
      const owed = splitBetween(10_000, shares, `expense-${i}`);
      expect(sum(owed.values())).toBe(10_000);
      expect([...owed.values()].sort()).toEqual([3333, 3333, 3334]);
      lucky.add([...owed].find(([, n]) => n === 3334)![0]);
    }
    expect([...lucky].sort()).toEqual(PEOPLE);
  });
  it('gives the same answer whatever order the people are in', () => {
    const shares = PEOPLE.map((personId, i) => ({ personId, weight: i + 1 }));
    const [one, two] = [splitBetween(1001, shares, 'x'), splitBetween(1001, [...shares].reverse(), 'x')];
    for (const id of PEOPLE) expect(one.get(id)).toBe(two.get(id));
  });
  it('refuses to split between nobody', () => expect(() => splitBetween(1, [], 'x')).toThrow('Nobody'));
});

describe('an expense', () => {
  it('is split equally whatever weights were sent', () => {
    const { expense: e } = build({ shares: PEOPLE.map((personId, i) => ({ personId, weight: i * 7 })) });
    expect([...e!.owed.values()].sort()).toEqual([3333, 3333, 3334]);
  });
  it('is split by shares and by exact amounts', () => {
    const shares = [{ personId: 'asha', weight: 3 }, { personId: 'dev', weight: 1 }];
    expect(Object.fromEntries(build({ split: 'shares', shares }).expense!.owed)).toEqual({ asha: 7500, dev: 2500 });
    const exact = [{ personId: 'asha', weight: 9900 }, { personId: 'dev', weight: 100 }];
    expect(Object.fromEntries(build({ split: 'exact', shares: exact }).expense!.owed)).toEqual({ asha: 9900, dev: 100 });
    expect(build({ split: 'exact', shares: [exact[1]!] }).fields).toEqual({ shares: 'These add up to 1, not 100.' });
  });
  it('is converted at the rate, or at what the bank really took', () => {
    expect(build({ currency: 'THB' }).expense!.settled).toBe(25_000);
    expect(build({ currency: 'THB', settled: 25_731 }).expense!.settled).toBe(25_731);
    expect(sum(build({ currency: 'THB', settled: 25_731 }).expense!.owed.values())).toBe(25_731);
    expect(build({ currency: 'THB' }, null).fields).toEqual({ settled: 'Type what it came to in INR.' });
    expect(build({ currency: 'EUR' }).fields).toEqual({ settled: 'Type what it came to in INR.' });
    expect(build({ settled: 5 }).expense!.settled).toBe(10_000); // Already in the group's currency.
  });
  it('works in a currency without coins', () => {
    const { expense: e } = build({ currency: 'JPY', amount: 1000 }, null, 'JPY');
    expect([...e!.owed.values()].sort()).toEqual([333, 333, 334]);
  });
  it.each<[string, Partial<ExpenseInput>]>([
    ['what', { what: ' \u202e ' }],
    ['what', { what: 'x'.repeat(81) }],
    ['amount', { amount: 0 }],
    ['amount', { amount: 1.5 }],
    ['amount', { amount: -5 }],
    ['amount', { amount: NaN }],
    ['currency', { currency: 'toString' }],
    ['settled', { currency: 'THB', settled: NaN }],
    ['paidBy', { paidBy: 'stranger' }],
    ['split', { split: 'half' as Split }],
    ['shares', { shares: [] }],
    ['shares', { shares: [{ personId: 'stranger', weight: 1 }] }],
    ['shares', { shares: [{ personId: 'asha', weight: 1 }, { personId: 'asha', weight: 1 }] }],
    ['shares', { split: 'shares', shares: [{ personId: 'asha', weight: 101 }] }],
    ['shares', { split: 'shares', shares: [{ personId: 'asha', weight: 0.5 }] }],
  ])('needs a sensible %s', (field, over) => {
    const { expense: e, fields } = build(over);
    expect(e).toBeNull();
    expect(Object.keys(fields)).toContain(field);
  });
});

describe('who owes whom', () => {
  it('works through a small example', () => {
    const owed = { asha: 3000, dev: 3000, maya: 3000 };
    const money: MoneyState = { expenses: [expense({ paidBy: 'asha', settled: 9000, shares: Object.entries(owed).map(([personId, n]) => ({ personId, weight: 1, owed: n })) })], payments: [] };
    expect(Object.fromEntries(balances(PEOPLE, [], money))).toEqual({ asha: 6000, dev: -3000, maya: -3000 });
    const paid = { ...money, payments: [payment('dev', 'asha', 3000, { confirmed: false })] };
    expect(balances(PEOPLE, [], paid).get('dev')).toBe(-3000);
    expect(balances(PEOPLE, [], paid, true).get('dev')).toBe(0);
    expect(settleUp(balances(PEOPLE, [], paid, true))).toEqual([{ from: 'maya', to: 'asha', amount: 3000 }]);
    const cancelled = { expenses: money.expenses.map((e) => ({ ...e, cancelledBy: 'Asha' })), payments: [payment('dev', 'asha', 5, { cancelledBy: 'Dev' })] };
    expect([...balances(PEOPLE, [], cancelled, true).values()]).toEqual([0, 0, 0]);
  });

  it('always adds up to nothing and settles everyone, on 300 made-up trips', () => {
    const roll = dice(2027);
    for (let trip = 0; trip < 300; trip += 1) {
      const people = Array.from({ length: 2 + roll(9) }, (_, i) => `p${i}`);
      const money: MoneyState = { expenses: [], payments: [] };
      for (let i = roll(12); i >= 0; i -= 1) {
        const shares = people.filter(() => roll(3) > 0).map((personId) => ({ personId, weight: 1 + roll(5) }));
        if (shares.length === 0) continue;
        const settled = 1 + roll(5_000_000);
        const owed = splitBetween(settled, shares, `${trip}-${i}`);
        expect(sum(owed.values())).toBe(settled);
        money.expenses.push(expense({ paidBy: people[roll(people.length)]!, settled, shares: shares.map((s) => ({ ...s, owed: owed.get(s.personId)! })) }));
      }
      if (roll(2)) money.payments.push(payment(people[0]!, people[1]!, 1 + roll(100_000)));
      const net = balances(people, [], money);
      expect(sum(net.values())).toBe(0);
      const transfers = settleUp(net);
      expect(transfers.length).toBeLessThan(people.length);
      expect(transfers.every((t) => t.amount > 0 && t.from !== t.to)).toBe(true);
      const after = balances(people, [], { ...money, payments: [...money.payments, ...transfers.map((t) => payment(t.from, t.to, t.amount))] });
      expect([...after.values()].every((n) => n === 0)).toBe(true);
    }
  });
});

describe('booked stays', () => {
  const people = group();
  const stay = { id: 'villa', city: 'phuket', name: 'Villa' } as Stay;
  const stop = (over: Partial<StopState> = {}) => ({ city: 'phuket', startCount: START.phuket, bookedBy: 'asha', chosenStayId: 'villa', bookedCount: 8, booking: { paid: 3_000_001 }, ...over }) as StopState;
  const costs = (over: Partial<StopState> = {}) => bookingCosts({ plan: DEMO, people, stays: [stay], stops: [stop(over)] });

  it('count as paid by whoever booked them, to the last coin', () => {
    const [cost] = costs();
    expect(cost).toMatchObject({ name: 'Villa', total: 3_000_001, why: null, counted: { paidBy: 'asha' } });
    expect(sum(cost!.counted!.owed.values())).toBe(3_000_001);
    const net = balances(people.map((p) => p.id), [cost!], { expenses: [], payments: [] });
    expect(sum(net.values())).toBe(0);
    expect(net.get('asha')).toBe(3_000_001 - cost!.counted!.owed.get('asha')!);
  });
  it('say why they are not counted yet', () => {
    expect(costs({ bookedBy: null })[0]).toMatchObject({ counted: null, why: 'no-booker' });
    expect(costs({ bookedCount: null })).toEqual([]);
    expect(costs({ booking: { paid: null } as StopState['booking'] })).toEqual([]);
    expect(bookingCosts({ plan: DEMO, people: [], stays: [stay], stops: [stop()] })[0]!.counted).toBeNull();
  });
});

describe('the spreadsheet', () => {
  it('has a column for each person, and never runs what people typed', () => {
    const people = [{ id: 'asha', name: '=HYPERLINK("x")' }, { id: 'dev', name: 'Dev "D"' }];
    const money: MoneyState = {
      expenses: [
        expense({ what: '+1,234', paidBy: 'dev', settled: 123_456, shares: [{ personId: 'asha', weight: 1, owed: 123_456 }] }),
        expense({ what: 'gone', paidBy: 'dev', settled: 1, shares: [], cancelledBy: 'Dev' }),
      ],
      payments: [payment('asha', 'dev', 100), payment('asha', 'dev', 7, { confirmed: false })],
    };
    const lines = ledgerCsv(people, [], money, 'INR').split('\r\n');
    expect(lines).toHaveLength(3);
    expect(lines[0]).toContain(`"'=HYPERLINK(""x"")'s share"`);
    expect(lines[1]).toBe(`"2027-01-13","Expense","'+1,234","Dev ""D""","1234.56","1234.56","0"`);
    expect(lines[2]).toMatch(/^"2027-01-14","Payment",/);
  });
});
