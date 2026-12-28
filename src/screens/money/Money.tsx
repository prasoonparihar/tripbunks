/** Shared expenses: where you stand, who should pay whom, and everything that was paid. */
import { ArrowRight, BedDouble, Check, Download, Plus, Receipt } from 'lucide-react';
import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { flushSync } from 'react-dom';
import type { PersonView, TripState } from '../../../shared/api';
import { approvedOnly } from '../../../shared/beds';
import { stopFor } from '../../../shared/itinerary';
import { MAX_WHAT, balances, bookingCosts, buildExpense, ledgerCsv, settleUp, type BookingCost, type Expense, type MoneyState, type Payment, type Split, type Transfer } from '../../../shared/ledger';
import { CURRENCIES, exactMoney, parseAmount, plainAmount } from '../../../shared/money';
import { longDay } from '../../../shared/words';
import { CallError, api } from '../../lib/api';
import { today, when } from '../../lib/clock';
import { cellsOf, emptyCells, splitAs, toInput, withCost, type ExpenseCells } from '../../lib/expenseForm';
import { useSave } from '../../lib/hooks';
import { Avatar, Field, Problem, Segments } from '../../ui';

type Refresh = () => Promise<void>;
type Save = (action: () => Promise<unknown>) => Promise<boolean>;

/** Loads when the tab opens, after each change, and when someone comes back to the page. */
function useMoney(): { money: MoneyState | null; problem: CallError | null; load: Refresh } {
  const [money, setMoney] = useState<MoneyState | null>(null);
  const [problem, setProblem] = useState<CallError | null>(null);
  const newest = useRef(0);
  const load = useCallback(async () => {
    const mine = ++newest.current;
    try {
      const next = await api.money.look();
      if (mine !== newest.current) return; // a later request has already answered
      setMoney(next);
      setProblem(null);
    } catch (error) {
      if (mine === newest.current) setProblem(error instanceof CallError ? error : new CallError(0, 'Something went wrong. Refresh the page.'));
    }
  }, []);
  useEffect(() => {
    void load();
    const whenVisible = () => {
      if (document.visibilityState === 'visible') void load();
    };
    document.addEventListener('visibilitychange', whenVisible);
    return () => document.removeEventListener('visibilitychange', whenVisible);
  }, [load]);
  return { money, problem, load };
}

export function Money({ trip, me, refresh }: { trip: TripState; me: PersonView; refresh: Refresh }) {
  const { money, problem: loading, load } = useMoney();
  const both = useCallback(async () => void (await Promise.all([load(), refresh()])), [load, refresh]);
  const { saving, problem, clear, save } = useSave(both);
  const [form, setForm] = useState<'closed' | 'new' | Expense>('closed');
  const [paying, setPaying] = useState<string | null>(null);

  const pay = trip.plan.payCurrency;
  const people = approvedOnly(trip.people);
  const ids = people.map((p) => p.id);
  const nameOf = (id: string) => (id === me.id ? 'You' : (people.find((p) => p.id === id)?.name ?? 'Someone who left'));

  if (!money) {
    return (
      <div className="page">
        <h1>Money</h1>
        {loading ? <Problem problem={loading} /> : <p className="lead">Loading…</p>}
      </div>
    );
  }
  if (form !== 'closed') {
    return <ExpenseForm trip={trip} me={me} people={people} before={form === 'new' ? null : form} reload={both} onClose={() => setForm('closed')} />;
  }

  const bookings = bookingCosts({ ...trip, people });
  const net = balances(ids, bookings, money, true);
  const mine = net.get(me.id) ?? 0;
  const transfers = settleUp(net);
  const waiting = money.payments.filter((p) => !p.confirmed && p.cancelledBy === null);
  const isEmpty = bookings.length === 0 && money.expenses.length === 0 && money.payments.length === 0;
  const canChange = !trip.archived;
  const close = () => {
    clear();
    setPaying(null);
  };
  const open = (key: string) => {
    clear();
    setPaying(key);
  };

  return (
    <div className="page money-page">
      <h1>Money</h1>
      <p className="lead">Add what you pay for the group. The site works out who owes whom, in {pay}. It never moves any money.</p>
      {loading && <Problem problem={loading} />}
      <div className="columns">
        <div>
          <section className="card" aria-labelledby="balance-title">
            <h2 id="balance-title">{mine > 0 ? 'You get back' : mine < 0 ? 'You owe' : isEmpty ? 'Nothing to share yet' : "You're settled up"}</h2>
            {mine !== 0 && (
              <p className="big-money">
                <span className="money">{exactMoney(Math.abs(mine), pay)}</span>
              </p>
            )}
            {waiting.length > 0 && <p className="hint">Payments still waiting for a yes are already counted.</p>}
            {canChange && (
              <button type="button" className="button" onClick={() => setForm('new')}>
                <Plus size={18} aria-hidden="true" /> Add an expense
              </button>
            )}
          </section>

          {waiting.length > 0 && (
            <section className="card" aria-labelledby="waiting-title">
              <h2 id="waiting-title">Waiting for a yes</h2>
              <ul className="money-list">
                {waiting.map((p) => (
                  <Waiting key={p.id} payment={p} me={me.id} admin={trip.admin} text={`${nameOf(p.from)} paid ${p.to === me.id ? 'you' : nameOf(p.to)} ${exactMoney(p.amount, pay)}`} canChange={canChange} saving={saving} save={save} />
                ))}
              </ul>
            </section>
          )}

          {!isEmpty && (
            <section className="card" aria-labelledby="settle-title">
              <h2 id="settle-title">To settle up</h2>
              {transfers.length === 0 ? (
                <p className="hint">Nobody owes anything.</p>
              ) : (
                <>
                  <p className="hint">The fewest steps we can find, so you may pay someone you didn't owe directly. Pay however you like, then say so here.</p>
                  <ul className="money-list">
                    {transfers.map((t) => {
                      const key = `${t.from}-${t.to}`;
                      const isMine = t.from === me.id || t.to === me.id;
                      return (
                        <li key={key}>
                          <div className="transfer">
                            <span>
                              <Avatar id={t.from} size={30} /> <ArrowRight size={16} aria-hidden="true" /> <Avatar id={t.to} size={30} />
                            </span>
                            <span>
                              {nameOf(t.from)} {t.from === me.id ? 'pay' : 'pays'} {t.to === me.id ? 'you' : nameOf(t.to)}
                            </span>
                            <strong>{exactMoney(t.amount, pay)}</strong>
                          </div>
                          {canChange && isMine && paying !== key && (
                            <button type="button" className="chip-button" onClick={() => open(key)}>
                              <Check size={16} aria-hidden="true" /> {t.from === me.id ? "I've paid" : 'I got it'}
                              <span className="sr-only">, {nameOf(t.from === me.id ? t.to : t.from)}</span>
                            </button>
                          )}
                          {paying === key && <PayForm start={t} me={me.id} currency={pay} others={null} saving={saving} problem={problem} save={save} onClose={close} />}
                        </li>
                      );
                    })}
                  </ul>
                </>
              )}
              {canChange && people.length > 1 && paying !== 'other' && (
                <button type="button" className="text-button" onClick={() => open('other')}>
                  Record another payment
                </button>
              )}
              {paying === 'other' && (
                <PayForm start={{ from: me.id, to: people.find((p) => p.id !== me.id)!.id, amount: 0 }} me={me.id} currency={pay} others={people.filter((p) => p.id !== me.id)} saving={saving} problem={problem} save={save} onClose={close} />
              )}
            </section>
          )}
        </div>

        <div>
          <section className="card" aria-labelledby="paid-title">
            <h2 id="paid-title">What was paid</h2>
            {isEmpty && <p className="hint">Taxis, dinners, tickets: add anything one person paid for others. A stay appears here by itself once an admin has typed in what was paid for it.</p>}
            <ul className="money-list">
              {money.expenses.map((e) => (
                <ExpenseRow key={e.id} expense={e} pay={pay} me={me.id} admin={trip.admin} nameOf={nameOf} canChange={canChange} saving={saving} save={save} onEdit={() => setForm(e)} />
              ))}
              {bookings.map((b) => (
                <BookingRow key={b.city} booking={b} place={stopFor(trip.plan, b.city).name} pay={pay} me={me.id} nameOf={nameOf} />
              ))}
              {money.payments
                .filter((p) => p.confirmed || p.cancelledBy !== null)
                .map((p) => (
                  <PaymentRow key={p.id} payment={p} pay={pay} me={me.id} admin={trip.admin} nameOf={nameOf} canChange={canChange} saving={saving} save={save} />
                ))}
            </ul>
            {paying === null && <Problem problem={problem} />}
          </section>

          {!isEmpty && (
            <section className="card" aria-labelledby="everyone-title">
              <h2 id="everyone-title">Everyone</h2>
              <ul className="shares">
                {people.map((p) => {
                  const amount = net.get(p.id) ?? 0;
                  return (
                    <li key={p.id}>
                      <span>{nameOf(p.id)}</span>
                      <span>{amount === 0 ? 'Settled up' : `${amount > 0 ? (p.id === me.id ? 'get back' : 'gets back') : p.id === me.id ? 'owe' : 'owes'} ${exactMoney(Math.abs(amount), pay)}`}</span>
                    </li>
                  );
                })}
              </ul>
              <button type="button" className="text-button" onClick={() => download(ledgerCsv(people, bookings, money, pay))}>
                <Download size={16} aria-hidden="true" /> Download as a spreadsheet
              </button>
            </section>
          )}
        </div>
      </div>
    </div>
  );
}

function download(csv: string): void {
  // The mark at the start tells Excel that names and currency signs are UTF-8.
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob(['\ufeff', csv], { type: 'text/csv' }));
  link.download = `expenses-${today()}.csv`;
  link.click();
  // Safari starts the download a moment after the click.
  setTimeout(() => URL.revokeObjectURL(link.href), 60_000);
}

// ---------- Payments ----------

/** "I've paid" or "I got it", with the amount open to change. */
function PayForm({ start, me, currency, others, saving, problem, save, onClose }: {
  start: Transfer;
  me: string;
  currency: string;
  /** Who it can be with. Null when that is already settled. */
  others: readonly PersonView[] | null;
  saving: boolean;
  problem: CallError | null;
  save: Save;
  onClose: () => void;
}) {
  const [id] = useState(() => crypto.randomUUID());
  const [way, setWay] = useState<'paid' | 'got'>(start.from === me ? 'paid' : 'got');
  const [other, setOther] = useState(start.from === me ? start.to : start.from);
  const [text, setText] = useState(start.amount === 0 ? '' : plainAmount(start.amount, currency));
  const [wrong, setWrong] = useState(false);
  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const amount = parseAmount(text, currency);
    setWrong(!amount);
    if (!amount) return;
    if (await save(() => (way === 'paid' ? api.money.addPayment(id, me, other, amount) : api.money.addPayment(id, other, me, amount)))) onClose();
  };
  return (
    <form className="pay-form" onSubmit={(e) => void onSubmit(e)}>
      {others && (
        <>
          <Segments label="Which way" name="pay-way" value={way} onChange={setWay} options={[{ value: 'paid', label: 'I paid' }, { value: 'got', label: 'I got paid by' }]} />
          <Field label="Who">
            <select value={other} onChange={(e) => setOther(e.target.value)}>
              {others.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </Field>
        </>
      )}
      <Field label={`Amount in ${currency}`} error={wrong ? 'Type an amount.' : undefined}>
        <input inputMode="decimal" autoComplete="off" value={text} onChange={(e) => setText(e.target.value)} />
      </Field>
      <p className="hint">{way === 'paid' ? "They'll be asked here to say they got it." : 'This counts straight away.'}</p>
      <div className="button-row">
        <button className="button" disabled={saving}>
          {saving ? 'Saving…' : way === 'paid' ? "I've paid" : 'I got it'}
        </button>
        <button type="button" className="button button-quiet" onClick={onClose}>
          Cancel
        </button>
      </div>
      <Problem problem={problem} />
    </form>
  );
}

function Waiting({ payment: p, me, admin, text, canChange, saving, save }: { payment: Payment; me: string; admin: boolean; text: string; canChange: boolean; saving: boolean; save: Save }) {
  return (
    <li>
      <p>{text}</p>
      <small>{when(p.at)}</small>
      {canChange && (
        <div className="entry-actions">
          {p.to === me && (
            <button type="button" className="chip-button" disabled={saving} onClick={() => void save(() => api.money.confirmPayment(p.id))}>
              <Check size={16} aria-hidden="true" /> Yes, I got it
            </button>
          )}
          {(p.to === me || p.from === me || admin) && (
            <button type="button" className="text-button" disabled={saving} onClick={() => void save(() => api.money.cancelPayment(p.id))}>
              {p.to === me ? "I didn't get it" : p.from === me ? "I haven't paid" : 'Cancel it'}
            </button>
          )}
        </div>
      )}
    </li>
  );
}

// ---------- Entries ----------

/** One thing that was paid. Opens to show who owes what. */
function Entry({ icon, title, line, amount, cancelledBy = null, children }: { icon: ReactNode; title: string; line: string; amount: string; cancelledBy?: string | null; children: ReactNode }) {
  return (
    <li>
      <details className={cancelledBy === null ? 'entry' : 'entry is-cancelled'}>
        <summary>
          {icon}
          <span>
            <span className="entry-title">{title}</span>
            <small>{cancelledBy === null ? line : `Cancelled by ${cancelledBy}`}</small>
          </span>
          <strong>{amount}</strong>
        </summary>
        {children}
      </details>
    </li>
  );
}

const Owed = ({ owed, pay, nameOf }: { owed: readonly (readonly [string, number])[]; pay: string; nameOf: (id: string) => string }) => (
  <ul className="shares">
    {owed.map(([id, amount]) => (
      <li key={id}>
        <span>{nameOf(id)}</span>
        <span>{exactMoney(amount, pay)}</span>
      </li>
    ))}
  </ul>
);

function CancelButton({ what, saving, onCancel }: { what: string; saving: boolean; onCancel: () => void }) {
  const [asked, setAsked] = useState(false);
  if (!asked) {
    return (
      <button type="button" className="text-button" onClick={() => setAsked(true)}>
        Cancel this {what}
      </button>
    );
  }
  return (
    <>
      <button type="button" className="text-button" disabled={saving} onClick={onCancel}>
        Yes, cancel it
      </button>
      <button type="button" className="text-button" onClick={() => setAsked(false)}>
        Keep it
      </button>
    </>
  );
}

interface RowProps {
  pay: string;
  me: string;
  admin: boolean;
  nameOf: (id: string) => string;
  canChange: boolean;
  saving: boolean;
  save: Save;
}

function ExpenseRow({ expense: e, pay, me, admin, nameOf, canChange, saving, save, onEdit }: RowProps & { expense: Expense; onEdit: () => void }) {
  const isOwn = e.addedBy === me || e.paidBy === me;
  const mine = e.shares.find((s) => s.personId === me)?.owed;
  return (
    <Entry
      icon={<Receipt size={19} aria-hidden="true" />}
      title={e.what}
      line={`${nameOf(e.paidBy)} paid, ${mine === undefined ? 'not split with you' : `your share is ${exactMoney(mine, pay)}`}`}
      amount={exactMoney(e.settled, pay)}
      cancelledBy={e.cancelledBy}
    >
      <Owed owed={e.shares.map((s) => [s.personId, s.owed] as const)} pay={pay} nameOf={nameOf} />
      <p className="hint">
        {e.currency !== pay && `${exactMoney(e.amount, e.currency)} at the time. `}Added by {e.addedBy === me ? 'you' : nameOf(e.addedBy)}, {when(e.at)}
        {e.edited && ', changed since'}.
      </p>
      {canChange && e.cancelledBy === null && (isOwn || admin) && (
        <div className="entry-actions">
          {isOwn && (
            <button type="button" className="text-button" onClick={onEdit}>
              Change
            </button>
          )}
          <CancelButton what="expense" saving={saving} onCancel={() => void save(() => api.money.cancelExpense(e.id))} />
        </div>
      )}
    </Entry>
  );
}

function BookingRow({ booking: b, place, pay, me, nameOf }: { booking: BookingCost; place: string; pay: string; me: string; nameOf: (id: string) => string }) {
  const mine = b.counted?.owed.get(me);
  const line = b.counted ? `${nameOf(b.counted.paidBy)} paid, ${mine === undefined ? 'not split with you' : `your share is ${exactMoney(mine, pay)}`}` : 'Not counted yet';
  return (
    <Entry icon={<BedDouble size={19} aria-hidden="true" />} title={`${b.name}, ${place}`} line={line} amount={exactMoney(b.total, pay)}>
      {b.counted ? (
        <>
          <Owed owed={[...b.counted.owed]} pay={pay} nameOf={nameOf} />
          <p className="hint">From the booking. Each night is split between the people there that night, so this changes when the nights do.</p>
        </>
      ) : (
        <p className="hint">{b.why === 'no-booker' ? 'An admin still has to say on the Organise tab who booked it.' : 'Nobody is staying on one of its nights, so it can’t be split yet.'}</p>
      )}
    </Entry>
  );
}

function PaymentRow({ payment: p, pay, me, admin, nameOf, canChange, saving, save }: RowProps & { payment: Payment }) {
  return (
    <Entry icon={<Check size={19} aria-hidden="true" />} title={`${nameOf(p.from)} paid ${p.to === me ? 'you' : nameOf(p.to)}`} line={`Payment, ${when(p.at)}`} amount={exactMoney(p.amount, pay)} cancelledBy={p.cancelledBy}>
      <p className="hint">{p.confirmed ? `${nameOf(p.to)} said it arrived.` : 'It was cancelled before anyone said it arrived.'}</p>
      {canChange && p.cancelledBy === null && (p.to === me || admin) && (
        <div className="entry-actions">
          <CancelButton what="payment" saving={saving} onCancel={() => void save(() => api.money.cancelPayment(p.id))} />
        </div>
      )}
    </Entry>
  );
}

// ---------- The form ----------

const SPLIT_OPTIONS: readonly { value: Split; label: string }[] = [
  { value: 'equal', label: 'Equally' },
  { value: 'shares', label: 'By shares' },
  { value: 'exact', label: 'Exact' },
];

function ExpenseForm({ trip, me, people, before, reload, onClose }: { trip: TripState; me: PersonView; people: readonly PersonView[]; before: Expense | null; reload: Refresh; onClose: () => void }) {
  const { payCurrency: pay, priceCurrency } = trip.plan;
  const [id] = useState(() => before?.id ?? crypto.randomUUID());
  const [cells, setCells] = useState<ExpenseCells>(() => (before ? cellsOf(before, pay) : emptyCells(me.id, people.map((p) => p.id), pay)));
  const [tried, setTried] = useState(false);
  const { saving, problem, clear, save } = useSave(reload);
  const form = useRef<HTMLFormElement>(null);
  const change = (next: ExpenseCells) => {
    clear();
    setCells(next);
  };
  const input = toInput(cells, pay);
  const built = buildExpense(input, people.map((p) => p.id), pay, trip.rate, id);
  const errors = tried ? { ...problem?.fields, ...built.fields } : {};
  const isForeign = cells.currency !== pay;
  const hasRate = trip.rate !== null && trip.rate.from === cells.currency && trip.rate.to === pay;
  const usual = [...new Set([pay, priceCurrency])];
  const currencies = [...usual, ...Object.keys(CURRENCIES).filter((c) => !usual.includes(c))];

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    flushSync(() => setTried(true));
    if (!built.expense) {
      form.current?.querySelector<HTMLElement>('.has-error :is(input, select)')?.focus();
      return;
    }
    if (await save(() => (before ? api.money.changeExpense(id, before.revision, input) : api.money.addExpense(id, input)))) onClose();
  };
  const setPart = (personId: string, part: string) => change({ ...cells, parts: { ...cells.parts, [personId]: part } });

  return (
    <div className="page trip-form">
      <h1>{before ? 'Change this expense' : 'Add an expense'}</h1>
      <form ref={form} onSubmit={(e) => void onSubmit(e)} noValidate>
        <section className="card" aria-labelledby="cost-title">
          <h2 id="cost-title">What was it?</h2>
          <Field label="What for" error={errors.what}>
            <input maxLength={MAX_WHAT} autoComplete="off" placeholder="Taxi from the airport" value={cells.what} onChange={(e) => change({ ...cells, what: e.target.value })} />
          </Field>
          <div className="two-fields">
            <Field label="Amount" error={errors.amount}>
              <input inputMode="decimal" autoComplete="off" value={cells.amount} onChange={(e) => change(withCost(cells, { amount: e.target.value }))} />
            </Field>
            <Field label="Currency" error={errors.currency}>
              <select value={cells.currency} onChange={(e) => change(withCost(cells, { currency: e.target.value }))}>
                {currencies.map((code) => (
                  <option key={code} value={code}>
                    {code} · {CURRENCIES[code]!.name}
                  </option>
                ))}
              </select>
            </Field>
          </div>
          {isForeign && (
            <>
              <Field label={`What it came to in ${pay}`} hint={hasRate ? 'optional' : ''} error={errors.settled}>
                <input inputMode="decimal" autoComplete="off" value={cells.settled} onChange={(e) => change({ ...cells, settled: e.target.value })} />
              </Field>
              <p className="hint">{hasRate ? `From your bank or card. Leave it empty to use the rate from ${longDay(trip.rate!.date)}${built.expense ? `: ${exactMoney(built.expense.settled, pay)}` : ''}.` : 'From your bank or card. There is no rate for this currency here.'}</p>
            </>
          )}
          <Field label="Who paid" error={errors.paidBy}>
            <select value={cells.paidBy} onChange={(e) => change({ ...cells, paidBy: e.target.value })}>
              {people.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.id === me.id ? `${p.name} (you)` : p.name}
                </option>
              ))}
            </select>
          </Field>
        </section>
        <section className="card" aria-labelledby="split-title">
          <h2 id="split-title">Who shares it?</h2>
          <Segments label="How to split it" name="split" value={cells.split} options={SPLIT_OPTIONS} onChange={(split) => change(splitAs(cells, split))} />
          <p className="hint">
            {cells.split === 'equal' ? 'Tick everyone it was for.' : cells.split === 'shares' ? 'Someone with 2 shares pays twice as much as someone with 1. Leave it empty for people who are not part of it.' : `What each person owes in ${cells.currency}. Leave it empty for people who are not part of it.`}
          </p>
          <ul className="split-list">
            {people.map((p) => (
              <li key={p.id} className={errors.shares ? 'has-error' : undefined}>
                <label>
                  <Avatar id={p.id} size={32} />
                  <span>{p.id === me.id ? `${p.name} (you)` : p.name}</span>
                  {cells.split === 'equal' ? (
                    <input type="checkbox" checked={cells.parts[p.id] === '1'} onChange={(e) => setPart(p.id, e.target.checked ? '1' : '')} />
                  ) : (
                    <input inputMode={cells.split === 'shares' ? 'numeric' : 'decimal'} autoComplete="off" maxLength={16} value={cells.parts[p.id] ?? ''} onChange={(e) => setPart(p.id, e.target.value)} />
                  )}
                </label>
                {built.expense?.owed.has(p.id) && <small>{exactMoney(built.expense.owed.get(p.id)!, pay)}</small>}
              </li>
            ))}
          </ul>
          {errors.shares && (
            <p className="field-error" role="alert">
              {errors.shares}
            </p>
          )}
        </section>
        <Problem problem={problem} />
        <button className="button" disabled={saving}>
          {saving ? 'Saving…' : before ? 'Save' : 'Add it'}
        </button>
      </form>
      <button type="button" className="text-button" onClick={onClose}>
        Cancel
      </button>
    </div>
  );
}
