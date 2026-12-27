import { describe, expect, it } from 'vitest';
import type { Expense } from '../../shared/ledger';
import { cellsOf, emptyCells, splitAs, toInput, withCost } from '../../src/lib/expenseForm';

const PEOPLE = ['asha', 'dev'];
const start = { ...emptyCells('asha', PEOPLE, 'INR'), what: 'Taxi', amount: '1,200.50' };

describe('the expense form', () => {
  it('starts with everyone in, paid by you', () => {
    expect(toInput(start, 'INR')).toEqual({ what: 'Taxi', currency: 'INR', amount: 120_050, settled: null, paidBy: 'asha', split: 'equal', shares: [{ personId: 'asha', weight: 1 }, { personId: 'dev', weight: 1 }] });
  });
  it('keeps who is in it when the way of splitting changes', () => {
    const one = { ...start, parts: { asha: '1', dev: '' } };
    expect(splitAs(one, 'shares').parts).toEqual({ asha: '1', dev: '' });
    expect(splitAs(one, 'exact').parts).toEqual({ asha: '', dev: '' });
    expect(splitAs({ ...start, split: 'shares', parts: { asha: '3', dev: '0' } }, 'equal').parts).toEqual({ asha: '1', dev: '' });
    expect(splitAs(one, 'equal')).toBe(one);
  });
  it('leaves out empty boxes and reports ones that are not numbers', () => {
    const shares = (split: 'shares' | 'exact', dev: string) => toInput({ ...start, split, parts: { asha: '2', dev } }, 'INR').shares.map((s) => s.weight);
    expect([shares('shares', ' '), shares('shares', '0'), shares('shares', '1.5'), shares('exact', '1.5')]).toEqual([[2], [2], [2, NaN], [200, 150]]);
    expect(toInput({ ...start, amount: 'lots' }, 'INR').amount).toBeNaN();
  });
  it('forgets what the bank took when the cost changes', () => {
    const foreign = { ...start, currency: 'THB', settled: '3,000' };
    expect(toInput(foreign, 'INR').settled).toBe(300_000);
    expect(toInput({ ...foreign, settled: 'x' }, 'INR').settled).toBeNaN();
    expect(toInput(withCost(foreign, { amount: '5' }), 'INR').settled).toBeNull();
    expect(toInput({ ...foreign, currency: 'INR' }, 'INR').settled).toBeNull();
  });
  it('opens a saved expense and gives the same one back', () => {
    const saved: Expense = {
      id: 'e', at: 1, what: 'Boat', currency: 'THB', amount: 123_450, settled: 300_001, paidBy: 'dev', addedBy: 'asha', split: 'exact', revision: 'r', edited: false, cancelledBy: null,
      shares: [{ personId: 'asha', weight: 100_000, owed: 243_014 }, { personId: 'dev', weight: 23_450, owed: 56_987 }],
    };
    expect(toInput(cellsOf(saved, 'INR'), 'INR')).toEqual({ what: 'Boat', currency: 'THB', amount: 123_450, settled: 300_001, paidBy: 'dev', split: 'exact', shares: saved.shares.map(({ owed: _, ...s }) => s) });
  });
});
