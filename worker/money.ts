/** Shared expenses, and payments between people. What it all adds up to is worked out in shared/ledger.ts. */
import { MAX_EXPENSES, buildExpense, type Expense, type ExpenseInput, type MoneyState, type Payment, type Split } from '../shared/ledger';
import { MOST_MONEY, type Rate } from '../shared/money';
import { log } from './admins';
import type { Env } from './env';
import { Problem, readJson } from './problem';
import { badForm, type Trip } from './trips';

interface ExpenseRow {
  id: string; at: number; what: string; currency: string; amount_minor: number; settled_minor: number; paid_by: string; added_by: string;
  split: Split; revision: string; edited: number; cancelled_by: string | null;
}

const nonsense = () => new Problem(400, 'That request did not make sense. Refresh the page and try again.');
const moved = () => new Problem(409, 'Something changed while you were typing. Close this and open it again to see the latest.');
const isId = (id: unknown): id is string => typeof id === 'string' && /^[0-9a-f-]{36}$/.test(id);
const FULL = `This trip already has ${MAX_EXPENSES} of these. Use another app for the rest.`;

export async function loadMoney(env: Env, trip: Trip): Promise<MoneyState> {
  const [expenses, shares, payments] = await env.DB.batch<never>([
    env.DB.prepare('SELECT * FROM expenses WHERE trip_id = ? ORDER BY at DESC, id').bind(trip.id),
    env.DB.prepare('SELECT expense_id, member_id, weight, owed_minor FROM expense_shares WHERE expense_id IN (SELECT id FROM expenses WHERE trip_id = ?)').bind(trip.id),
    env.DB.prepare('SELECT id, at, from_member, to_member, amount_minor, confirmed, cancelled_by FROM payments WHERE trip_id = ? ORDER BY at DESC, id').bind(trip.id),
  ]);
  const parts = shares!.results as { expense_id: string; member_id: string; weight: number; owed_minor: number }[];
  return {
    expenses: (expenses!.results as ExpenseRow[]).map(
      (e): Expense => ({
        id: e.id, at: e.at, what: e.what, currency: e.currency, amount: e.amount_minor, settled: e.settled_minor, paidBy: e.paid_by, addedBy: e.added_by,
        split: e.split, revision: e.revision, edited: e.edited === 1, cancelledBy: e.cancelled_by,
        shares: parts.filter((s) => s.expense_id === e.id).map((s) => ({ personId: s.member_id, weight: s.weight, owed: s.owed_minor })),
      }),
    ),
    payments: (payments!.results as { id: string; at: number; from_member: string; to_member: string; amount_minor: number; confirmed: number; cancelled_by: string | null }[]).map(
      (p): Payment => ({ id: p.id, at: p.at, from: p.from_member, to: p.to_member, amount: p.amount_minor, confirmed: p.confirmed === 1, cancelledBy: p.cancelled_by }),
    ),
  };
}

async function approved(env: Env, trip: Trip): Promise<string[]> {
  return (await env.DB.prepare('SELECT id FROM members WHERE trip_id = ? AND approved = 1').bind(trip.id).all<{ id: string }>()).results.map((r) => r.id);
}

/** The people in an expense, saved only with the expense they belong to. One statement, whoever is in it. */
const saveShares = (env: Env, id: string, revision: string, shares: { personId: string; weight: number }[], owed: Map<string, number>): D1PreparedStatement[] => [
  env.DB.prepare('DELETE FROM expense_shares WHERE expense_id = ?1 AND EXISTS (SELECT 1 FROM expenses WHERE id = ?1 AND revision = ?2)').bind(id, revision),
  env.DB.prepare(
    `INSERT INTO expense_shares (expense_id, member_id, weight, owed_minor)
     SELECT ?1, json_extract(value, '$.id'), json_extract(value, '$.weight'), json_extract(value, '$.owed') FROM json_each(?3)
     WHERE EXISTS (SELECT 1 FROM expenses WHERE id = ?1 AND revision = ?2)`,
  ).bind(id, revision, JSON.stringify(shares.map((s) => ({ id: s.personId, weight: s.weight, owed: owed.get(s.personId) })))),
];

/** Saves a new expense. The phone chooses its id, so sending it twice adds it once. */
export async function addExpense(request: Request, env: Env, trip: Trip, rate: Rate | null, me: string): Promise<{ ok: true }> {
  const body = await readJson<ExpenseInput & { id: string }>(request);
  if (!isId(body.id)) throw nonsense();
  const { expense, fields } = buildExpense(body, await approved(env, trip), trip.plan.payCurrency, rate, body.id);
  if (!expense) throw badForm(fields);
  const revision = crypto.randomUUID();
  const [added] = await env.DB.batch([
    // Tied to the trip's version, so nobody can change its currency at the same moment.
    env.DB.prepare(
      `INSERT OR IGNORE INTO expenses (id, trip_id, at, what, currency, amount_minor, settled_minor, paid_by, added_by, split, revision)
       SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11
       WHERE EXISTS (SELECT 1 FROM trips WHERE id = ?2 AND version = ?12) AND (SELECT COUNT(*) FROM expenses WHERE trip_id = ?2) < ?13`,
    ).bind(body.id, trip.id, Date.now(), expense.what, expense.currency, expense.amount, expense.settled, expense.paidBy, me, expense.split, revision, trip.version, MAX_EXPENSES),
    ...saveShares(env, body.id, revision, expense.shares, expense.owed),
  ]);
  if (added!.meta.changes === 1) return { ok: true };
  if (await env.DB.prepare('SELECT 1 FROM expenses WHERE id = ? AND trip_id = ? AND added_by = ?').bind(body.id, trip.id, me).first()) return { ok: true };
  if (((await env.DB.prepare('SELECT COUNT(*) AS n FROM expenses WHERE trip_id = ?').bind(trip.id).first<number>('n')) ?? 0) >= MAX_EXPENSES) throw new Problem(409, FULL);
  throw moved();
}

const findExpense = async (env: Env, trip: Trip, id: string): Promise<ExpenseRow> => {
  const row = await env.DB.prepare('SELECT * FROM expenses WHERE id = ? AND trip_id = ?').bind(id, trip.id).first<ExpenseRow>();
  if (!row) throw new Problem(404, 'That expense is not here any more. Refresh the page.');
  if (row.cancelled_by !== null) throw new Problem(409, `${row.cancelled_by} has cancelled this expense.`);
  return row;
};

/** Only whoever added it or paid it may change it. */
export async function changeExpense(request: Request, env: Env, trip: Trip, rate: Rate | null, me: string, id: string): Promise<{ ok: true }> {
  const body = await readJson<ExpenseInput & { revision: string }>(request);
  const before = await findExpense(env, trip, id);
  if (before.added_by !== me && before.paid_by !== me) throw new Problem(403, 'Only the person who added it, or who paid, can change it.');
  if (body.revision !== before.revision) throw moved();
  const { expense, fields } = buildExpense(body, await approved(env, trip), trip.plan.payCurrency, rate, id);
  if (!expense) throw badForm(fields);
  const revision = crypto.randomUUID();
  const [changed] = await env.DB.batch([
    env.DB.prepare(
      `UPDATE expenses SET what = ?, currency = ?, amount_minor = ?, settled_minor = ?, paid_by = ?, split = ?, revision = ?, edited = 1
       WHERE id = ? AND trip_id = ? AND revision = ? AND cancelled_by IS NULL AND EXISTS (SELECT 1 FROM trips WHERE id = ? AND version = ?)`,
    ).bind(expense.what, expense.currency, expense.amount, expense.settled, expense.paidBy, expense.split, revision, id, trip.id, before.revision, trip.id, trip.version),
    ...saveShares(env, id, revision, expense.shares, expense.owed),
  ]);
  if (changed!.meta.changes !== 1) throw moved();
  return { ok: true };
}

const NAME = '(SELECT name FROM members WHERE id = ?)';

/** Stops an expense counting. It stays in the list with the name of whoever cancelled it. */
export async function cancelExpense(env: Env, trip: Trip, me: string, admin: boolean, id: string): Promise<{ ok: true }> {
  const row = await findExpense(env, trip, id);
  const own = row.added_by === me || row.paid_by === me;
  if (!own && !admin) throw new Problem(403, 'Only the person who added it, who paid, or an admin can cancel it.');
  await env.DB.prepare(`UPDATE expenses SET cancelled_by = ${NAME} WHERE id = ? AND trip_id = ? AND cancelled_by IS NULL`).bind(me, id, trip.id).run();
  if (!own) await log(env, trip, me, 'cancelled an expense');
  return { ok: true };
}

/** "I've paid" waits for the other person. "I got it" from whoever received the money counts at once. */
export async function addPayment(request: Request, env: Env, trip: Trip, me: string): Promise<{ ok: true }> {
  const { id, from, to, amount } = await readJson<{ id: string; from: string; to: string; amount: number }>(request);
  if (!isId(id) || typeof from !== 'string' || typeof to !== 'string' || from === to) throw nonsense();
  if (!Number.isSafeInteger(amount) || amount! <= 0 || amount! > MOST_MONEY) throw new Problem(400, 'Type an amount.', { amount: 'Type an amount.' });
  if (from !== me && to !== me) throw new Problem(403, 'Only the two people involved can record a payment.');
  const people = await approved(env, trip);
  if (!people.includes(from) || !people.includes(to)) throw nonsense();
  const done = await env.DB.prepare(
    `INSERT OR IGNORE INTO payments (id, trip_id, at, from_member, to_member, amount_minor, confirmed) SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?7
     WHERE EXISTS (SELECT 1 FROM trips WHERE id = ?2 AND version = ?8) AND (SELECT COUNT(*) FROM payments WHERE trip_id = ?2) < ?9`,
  )
    .bind(id, trip.id, Date.now(), from, to, amount!, to === me ? 1 : 0, trip.version, MAX_EXPENSES)
    .run();
  if (done.meta.changes === 1) return { ok: true };
  if (await env.DB.prepare('SELECT 1 FROM payments WHERE id = ? AND trip_id = ? AND ? IN (from_member, to_member)').bind(id, trip.id, me).first()) return { ok: true };
  if (((await env.DB.prepare('SELECT COUNT(*) AS n FROM payments WHERE trip_id = ?').bind(trip.id).first<number>('n')) ?? 0) >= MAX_EXPENSES) throw new Problem(409, FULL);
  throw moved();
}

export async function confirmPayment(env: Env, trip: Trip, me: string, id: string): Promise<{ ok: true }> {
  const done = await env.DB.prepare('UPDATE payments SET confirmed = 1 WHERE id = ? AND trip_id = ? AND to_member = ? AND cancelled_by IS NULL').bind(id, trip.id, me).run();
  if (done.meta.changes < 1) throw new Problem(403, 'Only the person who got the money can confirm it.');
  return { ok: true };
}

/** Whoever paid can take it back until it is confirmed. After that, only whoever got the money or an admin can. */
export async function cancelPayment(env: Env, trip: Trip, me: string, admin: boolean, id: string): Promise<{ ok: true }> {
  const row = await env.DB.prepare('SELECT from_member, to_member FROM payments WHERE id = ? AND trip_id = ?').bind(id, trip.id).first<{ from_member: string; to_member: string }>();
  const done = await env.DB.prepare(
    `UPDATE payments SET cancelled_by = ${NAME} WHERE id = ? AND trip_id = ? AND cancelled_by IS NULL AND (to_member = ? OR ? OR (from_member = ? AND confirmed = 0))`,
  )
    .bind(me, id, trip.id, me, admin ? 1 : 0, me)
    .run();
  if (done.meta.changes < 1) throw new Problem(403, 'Only the person who got the money, or an admin, can cancel this now.');
  if (row!.from_member !== me && row!.to_member !== me) await log(env, trip, me, 'cancelled a payment between two people');
  return { ok: true };
}

/** Whether someone still counts in an expense or a payment, so removing them would change what others owe. */
export const COUNTS_IN_MONEY = `(EXISTS (SELECT 1 FROM expenses e WHERE e.cancelled_by IS NULL AND (e.paid_by = ?1 OR e.added_by = ?1 OR EXISTS (SELECT 1 FROM expense_shares s WHERE s.expense_id = e.id AND s.member_id = ?1)))
  OR EXISTS (SELECT 1 FROM payments WHERE cancelled_by IS NULL AND ?1 IN (from_member, to_member)))`;

/** Cancelled entries that name someone go with them. Only for someone who doesn't count in anything else. */
export const forgetCancelled = (env: Env, tripId: string, id: string): D1PreparedStatement[] => [
  env.DB.prepare(`DELETE FROM expenses WHERE trip_id = ?2 AND cancelled_by IS NOT NULL AND (paid_by = ?1 OR added_by = ?1 OR id IN (SELECT expense_id FROM expense_shares WHERE member_id = ?1)) AND NOT ${COUNTS_IN_MONEY}`).bind(id, tripId),
  env.DB.prepare(`DELETE FROM payments WHERE trip_id = ?2 AND cancelled_by IS NOT NULL AND ?1 IN (from_member, to_member) AND NOT ${COUNTS_IN_MONEY}`).bind(id, tripId),
];
