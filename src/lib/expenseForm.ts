/** The expense form: what is in each box, and how it turns into an expense. */
import type { Expense, ExpenseInput, Split } from '../../shared/ledger';
import { parseAmount, plainAmount } from '../../shared/money';

export interface ExpenseCells {
  what: string;
  currency: string;
  amount: string;
  /** What it came to in the group's currency. Empty to use today's rate. */
  settled: string;
  paidBy: string;
  split: Split;
  /** For each person: "1" when they are in an equal split, their shares, or their exact amount. Empty when they are not in it. */
  parts: Readonly<Record<string, string>>;
}

export const emptyCells = (me: string, people: readonly string[], payCurrency: string): ExpenseCells => ({
  what: '',
  currency: payCurrency,
  amount: '',
  settled: '',
  paidBy: me,
  split: 'equal',
  parts: Object.fromEntries(people.map((id) => [id, '1'])),
});

export const cellsOf = (e: Expense, payCurrency: string): ExpenseCells => ({
  what: e.what,
  currency: e.currency,
  amount: plainAmount(e.amount, e.currency),
  settled: e.currency === payCurrency ? '' : plainAmount(e.settled, payCurrency),
  paidBy: e.paidBy,
  split: e.split,
  parts: Object.fromEntries(e.shares.map((s) => [s.personId, e.split === 'exact' ? plainAmount(s.weight, e.currency) : String(s.weight)])),
});

const isIn = (part: string | undefined): boolean => part !== undefined && !/^\s*0*\s*$/.test(part);

/** Changes how it is split, keeping who is in it. Exact amounts start empty, as nobody can guess them. */
export const splitAs = (cells: ExpenseCells, split: Split): ExpenseCells =>
  split === cells.split ? cells : { ...cells, split, parts: Object.fromEntries(Object.entries(cells.parts).map(([id, part]) => [id, split === 'exact' ? '' : isIn(part) ? '1' : ''])) };

/** Changes the cost. What it came to in the group's currency belonged to the old one, so it goes. */
export const withCost = (cells: ExpenseCells, change: Partial<Pick<ExpenseCells, 'amount' | 'currency'>>): ExpenseCells => ({ ...cells, ...change, settled: '' });

/** Boxes that hold something else than a number become NaN, which `buildExpense` reports. */
export function toInput(cells: ExpenseCells, payCurrency: string): ExpenseInput {
  const { currency, split } = cells;
  const weigh = (part: string): number => (split === 'exact' ? (parseAmount(part, currency) ?? NaN) : /^\s*\d{1,4}\s*$/.test(part) ? Number(part) : NaN);
  return {
    what: cells.what,
    currency,
    amount: parseAmount(cells.amount, currency) ?? NaN,
    settled: currency === payCurrency || cells.settled.trim() === '' ? null : (parseAmount(cells.settled, payCurrency) ?? NaN),
    paidBy: cells.paidBy,
    split,
    shares: Object.entries(cells.parts).filter(([, part]) => isIn(part)).map(([personId, part]) => ({ personId, weight: weigh(part) })),
  };
}
