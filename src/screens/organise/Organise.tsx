/** Only for admins: who to chase, how many beds, what to book. */
import { Check, Minus, Plus, TriangleAlert } from 'lucide-react';
import { useState } from 'react';
import { isFinished, type Booking, type PersonView, type StopState, type TripState } from '../../../shared/api';
import { approvedOnly, bedsFor, currentFlight, headcounts, landsIn, planFor, type NightCount } from '../../../shared/beds';
import { firstDay, lastDay, nightsOf, stopFor, type Stop, type TripPlan } from '../../../shared/itinerary';
import { inviteMessage, reminderMessage } from '../../../shared/message';
import { formatMoney, parseAmount, plainAmount, splitStay } from '../../../shared/money';
import { countVotes, nightlyCosts, sharePaid, stayWarnings } from '../../../shared/trip';
import type { Leg, Sharing } from '../../../shared/types';
import { capital, travelWords } from '../../../shared/travelWords';
import { count, dateRange, listOf, longDay, overNights, shortDay } from '../../../shared/words';
import { api, groupCode } from '../../lib/api';
import { useSave } from '../../lib/hooks';
import { photo } from '../../lib/look';
import { Avatar, CityChip, Field, Money, Problem, Paid, Segments, Share, tone, usePlan } from '../../ui';
import { Admins, Changes } from './Admins';
import { FinishTrip, GroupLink } from './FinishTrip';
import type { Step } from '../joining/Flow';
import { startCounts } from '../stays/Stays';
import { GroupChat, PostUpdate } from '../trip/Updates';

type Refresh = () => Promise<void>;

const SHARING_TEXT: Record<Sharing, string> = { double: 'Happy to share', 'own-bed': 'Own bed', 'own-room': 'Own room' };
const missing = (plan: TripPlan, p: PersonView) => Object.entries({ flights: travelWords(plan).stepInText, nights: 'places', prefs: 'room' } as const).filter(([step]) => !p.steps[step as Step]).map(([, text]) => text);

export function Organise({ trip: everyone, refresh, onEdit, onDeleted }: { trip: TripState; refresh: Refresh; onEdit: () => void; onDeleted: () => void }) {
  const trip = { ...everyone, people: approvedOnly(everyone.people) };
  const { plan } = trip;
  const newcomers = everyone.people.filter((p) => !p.approved);
  const counts = headcounts(plan, trip.people, startCounts(trip.stops));
  const waiting = trip.people.filter((p) => !isFinished(p));
  return (
    <div className="page organise">
      <h1>Organise</h1>
      <p className="lead">Only admins see this. It updates as people reply.</p>
      <ul className="tiles">
        <li>
          <strong>
            {trip.people.length - waiting.length}
            <small>/{trip.people.length}</small>
          </strong>
          <span>ready</span>
        </li>
        {plan.stops.map((s) => (
          <li key={s.city} data-place={tone(plan, s.city)}>
            <strong>{overNights(bedsFor(plan, s.city, counts)).replace(', then ', '→')}</strong>
            <span>beds, {s.name}</span>
          </li>
        ))}
      </ul>
      <div className="columns">
        <div>
          {newcomers.length > 0 && <Newcomers people={newcomers} refresh={refresh} />}
          <Chase trip={trip} waiting={waiting} />
          {!trip.archived && <PostUpdate trip={trip} refresh={refresh} />}
          <People trip={trip} refresh={refresh} />
          <section className="card is-trip" aria-labelledby="edit-title">
            <h2 id="edit-title">The trip</h2>
            <p className="hint">
              {plan.name}, {dateRange(firstDay(plan), lastDay(plan))}. {listOf(plan.stops.map((s) => s.name))}.
            </p>
            <button type="button" className="button button-quiet" onClick={onEdit}>
              Edit the trip
            </button>
          </section>
          <Dates trip={trip} refresh={refresh} />
          {!trip.archived && <GroupChat chat={trip.chat} refresh={refresh} />}
          <Admins trip={trip} refresh={refresh} />
          {trip.link && !trip.archived && <GroupLink link={trip.link} refresh={refresh} />}
          <FinishTrip trip={trip} refresh={refresh} onDeleted={onDeleted} />
          <Changes />
        </div>
        <div>
          {plan.stops.map((stop) => (
            <CityPanel key={stop.city} stop={stop} state={trip.stops.find((s) => s.city === stop.city)!} counts={counts} trip={trip} refresh={refresh} />
          ))}
        </div>
      </div>
    </div>
  );
}

// ---------- People who added themselves ----------

function Newcomers({ people, refresh }: { people: PersonView[]; refresh: Refresh }) {
  return (
    <section className="card" aria-labelledby="newcomers-title">
      <h2 id="newcomers-title">Waiting for approval</h2>
      <p className="hint">They added themselves. Until you approve them, they can't see booking details or vote, and they don't count towards beds or costs.</p>
      {people.map((p) => (
        <Newcomer key={p.id} person={p} refresh={refresh} />
      ))}
    </section>
  );
}

function Newcomer({ person, refresh }: { person: PersonView; refresh: Refresh }) {
  const { saving, problem, save } = useSave(refresh);
  const [removing, setRemoving] = useState(false);
  return (
    <div className="note" role="group" aria-label={person.name}>
      <p>{removing ? `This deletes ${person.name}'s answers and tickets.` : <strong>{person.name}</strong>}</p>
      <div className="button-row">
        <button type="button" className="button" disabled={saving} onClick={() => void save(() => (removing ? api.organise.remove(person.id) : api.organise.approve(person.id)))}>
          {removing ? `Remove ${person.name}` : 'Approve'}
        </button>
        <button type="button" className="button button-quiet" disabled={saving} onClick={() => setRemoving(!removing)}>
          {removing ? 'Cancel' : 'Remove'}
        </button>
      </div>
      <Problem problem={problem} />
    </div>
  );
}

// ---------- Chasing replies ----------

function Chase({ trip, waiting }: { trip: TripState; waiting: PersonView[] }) {
  const nobodyYet = trip.people.filter((p) => p.claimed && p.id !== trip.me).length === 0;
  const link = `${location.origin}/t/${trip.link ?? groupCode()}`;
  const others = waiting.filter((p) => p.id !== trip.me);
  const message = nobodyYet ? inviteMessage(trip.plan, link, trip.replyBy) : reminderMessage(trip.plan, link, trip.replyBy, others.map((p) => p.name));
  if (others.length === 0 && !nobodyYet) return null;
  return (
    <section className="card" aria-labelledby="chase-title">
      <h2 id="chase-title">{nobodyYet ? 'Invite everyone' : `Chase ${count(others.length, 'person', 'people')}`}</h2>
      <Share message={message} />
    </section>
  );
}

// ---------- One city ----------

function warningsFor(state: StopState, trip: TripState, nights: NightCount[]): string[] {
  const warnings: string[] = [];
  const beds = nights.map((n) => n.beds);
  const most = Math.max(...beds);
  const busiest = nights.find((n) => n.beds === most)!;
  if (state.bookedCount !== null && most > state.bookedCount) warnings.push(`You booked for ${state.bookedCount}, but ${most} need a bed on ${shortDay(busiest.night)}.`);
  if (state.bookedCount !== null && most < state.bookedCount) warnings.push(`You booked for ${state.bookedCount}, but at most ${most} need a bed now.`);
  const stay = trip.stays.find((s) => s.id === state.chosenStayId);
  const found = stay ? stayWarnings(trip.plan, stay, beds) : [];
  if (stay && found.includes('too-small')) warnings.push(`${stay.name} sleeps ${stay.sleeps}, and you need ${most}.`);
  if (stay && found.includes('minimum-stay')) warnings.push(`${stay.name} wants at least ${stay.minNights} nights.`);
  return warnings;
}

function CityPanel({ stop, state, counts, trip, refresh }: { stop: Stop; state: StopState; counts: NightCount[]; trip: TripState; refresh: Refresh }) {
  const { saving, problem, save } = useSave(refresh);
  const inStop = counts.filter((c) => nightsOf(stop).includes(c.night));
  const nights = inStop.filter((c) => c.city === stop.city);
  const away = inStop.filter((c) => c.city !== stop.city);
  const stays = trip.stays.filter((s) => s.city === stop.city);
  const chosen = stays.find((s) => s.id === state.chosenStayId);
  const votes = countVotes(trip.plan, stop.city, trip.stays, trip.votes, trip.people);
  const leader = stays.find((s) => s.id === votes.leader);
  const set = (change: Parameters<typeof api.organise.stop>[1]) => void save(() => api.organise.stop(stop.city, change));
  const most = Math.max(...nights.map((n) => n.beds));

  const plans = trip.people.map((person) => ({ person, plan: planFor(trip.plan, person) }));
  const sleepers = plans.filter(({ plan }) => plan.nights.some((n) => n.need !== 'out' && n.city === stop.city));
  const early = sleepers.filter(({ person, plan }) => plan.flags.includes('early-check-in') && landsIn(trip.plan, currentFlight(person, 'in')) === stop.city);
  const wishes = (Object.keys(SHARING_TEXT) as Sharing[]).map((s) => ({ s, names: sleepers.filter(({ person }) => person.private?.prefs?.sharing === s).map(({ person }) => person.name) })).filter((w) => w.names.length > 0);

  return (
    <section className="card city-panel" aria-labelledby={`organise-${stop.city}`}>
      <header style={{ backgroundImage: `url(${photo(stop.picture, 'card')})` }}>
        <h2 id={`organise-${stop.city}`}>{stop.name}</h2>
        <p>{shortDay(stop.checkIn)} to {shortDay(stop.checkOut)}</p>
      </header>

      {warningsFor(state, trip, nights).map((w) => (
        <p key={w} className="caution" role="status"><TriangleAlert size={17} aria-hidden="true" /> {w}</p>
      ))}

      <table>
        <thead>
          <tr>
            <th scope="col">Night</th>
            <th scope="col">Beds</th>
            <th scope="col">Confirmed</th>
            <th scope="col">Not sure</th>
            <th scope="col">No reply</th>
          </tr>
        </thead>
        <tbody>
          {nights.map((n) => (
            <tr key={n.night}>
              <th scope="row">{shortDay(n.night)}</th>
              <td><strong>{n.beds}</strong></td>
              <td>{n.confirmed}</td>
              <td>{n.unsure}</td>
              <td>{n.waiting}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {away.map((a) => (
        <p key={a.night} className="note">
          {count(a.beds, 'person', 'people')} also {a.beds === 1 ? 'needs' : 'need'} a bed in {stopFor(trip.plan, a.city).name} on {shortDay(a.night)}.
        </p>
      ))}

      <div className="stepper">
        <span id={`start-${stop.city}`}>
          Plan for <small>until everyone replies</small>
        </span>
        <span role="group" aria-labelledby={`start-${stop.city}`}>
          <button type="button" className="round-button" disabled={saving || state.startCount === 0} aria-label="One fewer" onClick={() => set({ startCount: state.startCount - 1 })}>
            <Minus size={18} />
          </button>
          <output>{state.startCount}</output>
          <button type="button" className="round-button" disabled={saving || state.startCount >= 20} aria-label="One more" onClick={() => set({ startCount: state.startCount + 1 })}>
            <Plus size={18} />
          </button>
        </span>
      </div>

      {(early.length > 0 || wishes.length > 0) && (
        <dl className="facts">
          {early.length > 0 && (
            <div>
              <dt>Early check-in</dt>
              <dd>{listOf(early.map(({ person }) => `${person.name} (${currentFlight(person, 'in')!.time})`))}</dd>
            </div>
          )}
          {wishes.map(({ s, names }) => (
            <div key={s}>
              <dt>{SHARING_TEXT[s]}</dt>
              <dd>{listOf(names)}</dd>
            </div>
          ))}
        </dl>
      )}

      <div className="two-fields">
        <Field label="Staying at">
          <select value={state.chosenStayId ?? ''} disabled={saving} onChange={(e) => set({ chosenStayId: e.target.value || null, bookedCount: null })}>
            <option value="">Choose</option>
            {stays.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Who books it">
          <select value={state.bookedBy ?? ''} disabled={saving} onChange={(e) => set({ bookedBy: e.target.value || null })}>
            <option value="">Choose</option>
            {trip.people.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </Field>
      </div>
      {!chosen && leader && <p className="hint">{leader.name} is leading the vote.</p>}
      {chosen && (
        <>
          {state.bookedCount === null ? (
            <button type="button" className="button" disabled={saving} onClick={() => set({ bookedCount: most })}>
              Mark as booked for {most}
            </button>
          ) : (
            <p className="booked">
              <Check size={18} aria-hidden="true" /> Booked for {state.bookedCount}
              <button type="button" className="text-button" disabled={saving} onClick={() => set({ bookedCount: null })}>
                Undo
              </button>
            </p>
          )}
          {state.booking && <BookingForm key={JSON.stringify(state.booking)} stop={stop} booking={state.booking} refresh={refresh} />}
          <Shares stop={stop} stay={chosen} state={state} beds={nights.map((n) => n.beds)} trip={trip} />
        </>
      )}

      <details>
        <summary>Type in real quotes</summary>
        {stays.length === 0 && <p className="hint">There are no stays here yet. Add one on the Stays tab.</p>}
        <p className="hint" hidden={stays.length === 0}>The total for {count(nightsOf(stop).length, 'night')}, in {trip.plan.priceCurrency}. Everyone's cost updates.</p>
        {stays.map((s) => (
          <Quote key={`${s.id}-${s.quote}`} stayId={s.id} name={s.name} quote={s.quote} refresh={refresh} />
        ))}
      </details>
      <Problem problem={problem} />
    </section>
  );
}

/** What everyone sees on the stay's page once it is booked. */
function BookingForm({ stop, booking, refresh }: { stop: Stop; booking: Booking; refresh: Refresh }) {
  const { payCurrency } = usePlan();
  const [paid, setPaid] = useState(booking.paid === null ? '' : plainAmount(booking.paid, payCurrency));
  const [form, setForm] = useState({ joinUrl: booking.joinUrl ?? '', address: booking.address ?? '', checkIn: booking.checkIn ?? '', checkOut: booking.checkOut ?? '', note: booking.note ?? '' });
  const [wrong, setWrong] = useState(false);
  const { saving, problem, save } = useSave(refresh);
  const field = (name: keyof typeof form) => ({
    value: form[name],
    onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setForm({ ...form, [name]: e.target.value }),
  });
  return (
    <details open={booking.address === null}>
      <summary>Details for everyone</summary>
      <form
        className="booking-form"
        onSubmit={(e) => {
          e.preventDefault();
          const amount = paid.trim() === '' ? null : parseAmount(paid, payCurrency);
          const isWrong = paid.trim() !== '' && !amount;
          setWrong(isWrong);
          if (!isWrong) void save(() => api.organise.booking(stop.city, { paid: amount, ...form }));
        }}
      >
        <Field label="Exact address, or a map link" hint="gives everyone directions to the door" error={problem?.fields['address']}>
          <input {...field('address')} placeholder="Paste it from your booking" />
        </Field>
        <div className="two-fields">
          <Field label="Check-in from" error={problem?.fields['checkIn']}>
            <input type="time" {...field('checkIn')} />
          </Field>
          <Field label="Check-out by" error={problem?.fields['checkOut']}>
            <input type="time" {...field('checkOut')} />
          </Field>
        </div>
        <Field label="Total paid" hint={payCurrency} error={wrong ? `Type an amount such as ${formatMoney(1_250_000, payCurrency)}.` : problem?.fields['paid']}>
          <input inputMode="decimal" value={paid} onChange={(e) => setPaid(e.target.value)} />
        </Field>
        <Field label="Invitation link" hint="lets them join the booking" error={problem?.fields['joinUrl']}>
          <input type="url" {...field('joinUrl')} />
        </Field>
        <Field label="Note" hint="house rules, how to get in">
          <textarea rows={2} maxLength={600} {...field('note')} />
        </Field>
        <Problem problem={problem} />
        <button className="button" disabled={saving}>
          {saving ? 'Saving…' : 'Save details'}
        </button>
      </form>
    </details>
  );
}

function Shares({ stop, stay, state, beds, trip }: { stop: Stop; stay: TripState['stays'][number]; state: StopState; beds: number[]; trip: TripState }) {
  const paid = state.booking?.paid ? sharePaid(trip.plan, state.booking.paid, stop.city, beds, trip.people)?.owed : null;
  if (paid) {
    return (
      <details>
        <summary>What each person owes</summary>
        <ul className="shares">
          {trip.people
            .filter((p) => paid.has(p.id))
            .map((p) => (
              <li key={p.id}>
                <span>{p.name}</span>
                <Paid amount={paid.get(p.id)!} rate={trip.rate} />
              </li>
            ))}
        </ul>
        <p className="hint">The total you paid, with each night split between the people there that night.</p>
      </details>
    );
  }
  const nightly = nightlyCosts(stay);
  const sleepers = nightsOf(stop).map((night) => trip.people.filter((p) => planFor(trip.plan, p).nights.some((n) => n.night === night && n.city === stop.city && n.need !== 'out')).map((p) => p.id));
  if (!nightly || sleepers.some((s) => s.length === 0)) return null;
  const owed = splitStay(nightly, sleepers);
  return (
    <details>
      <summary>What each person owes</summary>
      <ul className="shares">
        {trip.people
          .filter((p) => owed.has(p.id))
          .map((p) => (
            <li key={p.id}>
              <span>{p.name}</span>
              <Money amount={owed.get(p.id)!} rate={trip.rate} />
            </li>
          ))}
      </ul>
      <p className="hint">Each night is split between the people there that night{stay.quote === null ? ', using the listed price' : ''}.</p>
    </details>
  );
}

function Quote({ stayId, name, quote, refresh }: { stayId: string; name: string; quote: number | null; refresh: Refresh }) {
  const { priceCurrency } = usePlan();
  const [text, setText] = useState(quote === null ? '' : plainAmount(quote, priceCurrency));
  const [wrong, setWrong] = useState(false);
  const { saving, problem, save } = useSave(refresh);
  return (
    <form
      className="quote"
      onSubmit={(e) => {
        e.preventDefault();
        const amount = text.trim() === '' ? null : parseAmount(text, priceCurrency);
        const isWrong = text.trim() !== '' && (amount === null || amount === 0);
        setWrong(isWrong);
        if (!isWrong) void save(() => api.organise.quote(stayId, amount));
      }}
    >
      <Field label={name} error={wrong ? `Type an amount such as ${formatMoney(1_250_000, priceCurrency)}.` : problem?.message}>
        <input inputMode="decimal" placeholder={`${priceCurrency} total`} value={text} onChange={(e) => setText(e.target.value)} />
      </Field>
      <button className="button button-quiet" disabled={saving}>
        {saving ? 'Saving…' : 'Save'}
      </button>
    </form>
  );
}

// ---------- People ----------

function People({ trip, refresh }: { trip: TripState; refresh: Refresh }) {
  return (
    <section className="card is-people" aria-labelledby="people-title">
      <h2 id="people-title">People</h2>
      <ul className="people">
        {trip.people.map((p) => (
          <li key={p.id}>
            <Person person={p} refresh={refresh} />
          </li>
        ))}
      </ul>
      <AddName refresh={refresh} />
    </section>
  );
}

function AddName({ refresh }: { refresh: Refresh }) {
  const [name, setName] = useState('');
  const { saving, problem, save } = useSave(refresh);
  return (
    <form
      className="quote"
      onSubmit={(e) => {
        e.preventDefault();
        if (name.trim() !== '') void save(() => api.organise.addName(name)).then((saved) => saved && setName(''));
      }}
    >
      <Field label="Add a name" hint="for them to pick" error={problem?.message}>
        <input maxLength={24} autoComplete="off" value={name} onChange={(e) => setName(e.target.value)} />
      </Field>
      <button className="button button-quiet" disabled={saving}>
        {saving ? 'Adding…' : 'Add'}
      </button>
    </form>
  );
}

function flightLine(plan: TripPlan, person: PersonView, leg: Leg): string {
  const f = currentFlight(person, leg);
  if (!f) return 'Not added';
  const source = { sheet: 'from the sheet', typed: 'typed in', ticket: 'from a ticket' }[f.source];
  return [longDay(f.date), f.time ?? 'time missing', f.flightNo, f.airport && plan.airports[f.airport]?.name].filter(Boolean).join(', ') + ` (${source})`;
}

function Person({ person, refresh }: { person: PersonView; refresh: Refresh }) {
  const { saving, problem, save } = useSave(refresh);
  const [confirming, setConfirming] = useState<'pin' | 'remove' | null>(null);
  /** The code for choosing a new PIN. The server never shows it again, so it stays here until the page is closed. */
  const [code, setCode] = useState<string | null>(null);
  /** Shows a switch where it was just put, until the save has gone through. */
  const [moved, setMoved] = useState<{ city: string; going: boolean } | null>(null);
  const trip = usePlan();
  const plan = planFor(trip, person);

  const setGoing = async (city: Stop['city'], going: boolean) => {
    setMoved({ city, going });
    await save(() => api.organise.going(person.id, city, going));
    setMoved(null);
  };
  const resetPin = async () => {
    await save(async () => setCode((await api.organise.resetPin(person.id)).code));
    setConfirming(null);
  };
  const { prefs = null, tickets = [], locked = false, lockouts = 0 } = person.private ?? {};
  const todo = prefs ? trip.checklist.filter((item) => !prefs.done.includes(item.id)).map((item) => item.label) : [];
  const facts: [string, React.ReactNode][] = [
    [capital(travelWords(trip).lands), flightLine(trip, person, 'in')],
    [travelWords(trip).goesHome, flightLine(trip, person, 'out')],
  ];
  if (lockouts > 0) facts.push(['Sign-in', `${locked ? 'Locked now. ' : ''}Wrong PINs have locked this name ${count(lockouts, 'time')} since they last signed in`]);
  if (person.resetting) facts.push(['PIN', 'Reset. Waiting for them to use their code']);
  if (plan.flags.length > 0) facts.push(['Check', plan.flags.map((f) => travelWords(trip).flags[f]).join('. ')]);
  if (prefs) facts.push(['Sleeping', SHARING_TEXT[prefs.sharing] + (prefs.note ? `. "${prefs.note}"` : '')]);
  if (todo.length > 0) facts.push(['Still to do', todo.join('. ')]);
  if (tickets.length > 0) {
    facts.push([
      'Tickets',
      tickets.map((t, i) => (
        <a key={t.id} href={`/api/tickets/${t.id}`} target="_blank" rel="noreferrer">
          Ticket {i + 1}{' '}
        </a>
      )),
    ]);
  }

  return (
    <details className="person">
      <summary>
        <Avatar id={person.id} size={36} ready={isFinished(person)} />
        <strong>{person.name}</strong>
        <span>{isFinished(person) ? 'Ready' : person.claimed ? `Needs ${listOf(missing(trip, person))}` : 'Not started'}{locked ? ' · Locked' : ''}</span>
      </summary>
      <dl className="facts">
        {facts.map(([term, detail]) => (
          <div key={term}>
            <dt>{term}</dt>
            <dd>{detail}</dd>
          </div>
        ))}
      </dl>
      <div className="going">
        {trip.stops.map((stop) => {
          const there = plan.nights.filter((n) => nightsOf(stop).includes(n.night));
          const going = moved?.city === stop.city ? moved.going : there.some((n) => n.need !== 'out');
          const couldGo = there.some((n) => n.why !== 'before-landing' && n.why !== 'after-leaving' && n.why !== 'no-flights');
          return (
            <div key={stop.city}>
              <CityChip city={stop.city} />
              {couldGo ? (
                <Segments
                  label={`${person.name} in ${stop.name}`}
                  name={`going-${person.id}-${stop.city}`}
                  value={going ? 'yes' : 'no'}
                  options={[
                    { value: 'yes', label: 'Coming' },
                    { value: 'no', label: 'Not coming' },
                  ]}
                  onChange={(v) => void setGoing(stop.city, v === 'yes')}
                />
              ) : (
                <span className="hint">Not there then</span>
              )}
            </div>
          );
        })}
      </div>
      <Problem problem={problem} />
      {code && person.resetting && (
        <p className="note" role="status">
          Send {person.name} this code: <strong>{code}</strong>. It works once, for 48 hours, and you won't see it again.
        </p>
      )}
      {confirming === null ? (
        <div className="button-row">
          {person.claimed && (
            <button type="button" className="text-button" onClick={() => setConfirming('pin')}>
              {locked ? 'Locked out: reset PIN' : 'Reset PIN'}
            </button>
          )}
          {person.sheet === null && !person.admin && (
            <button type="button" className="text-button" onClick={() => setConfirming('remove')}>
              Remove {person.name}
            </button>
          )}
        </div>
      ) : (
        <div className="note">
          <p>{confirming === 'pin' ? `This signs ${person.name} out and gives you a code to send them, for choosing a new PIN. Their answers stay.` : `This deletes ${person.name}'s answers and tickets.`}</p>
          <div className="button-row">
            <button
              type="button"
              className="button"
              disabled={saving}
              onClick={() => void (confirming === 'pin' ? resetPin() : save(() => api.organise.remove(person.id)).then(() => setConfirming(null)))}
            >
              {confirming === 'pin' ? 'Reset PIN' : `Remove ${person.name}`}
            </button>
            <button type="button" className="button button-quiet" onClick={() => setConfirming(null)}>
              Cancel
            </button>
          </div>
        </div>
      )}
    </details>
  );
}

// ---------- Dates ----------

function Dates({ trip, refresh }: { trip: TripState; refresh: Refresh }) {
  const [replyBy, setReplyBy] = useState(trip.replyBy);
  const [bookBy, setBookBy] = useState(trip.bookBy);
  const { saving, problem, save } = useSave(refresh);
  const changed = replyBy !== trip.replyBy || bookBy !== trip.bookBy;
  return (
    <section className="card is-dates" aria-labelledby="dates-title">
      <h2 id="dates-title">Deadlines</h2>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void save(() => api.organise.dates(replyBy, bookBy));
        }}
      >
        <div className="two-fields">
          <Field label="Reply by">
            <input type="date" required value={replyBy} max={firstDay(trip.plan)} onChange={(e) => setReplyBy(e.target.value)} />
          </Field>
          <Field label="Book by" error={problem?.fields['bookBy']}>
            <input type="date" required value={bookBy} max={firstDay(trip.plan)} onChange={(e) => setBookBy(e.target.value)} />
          </Field>
        </div>
        <Problem problem={problem} />
        {changed && (
          <button className="button" disabled={saving}>
            {saving ? 'Saving…' : 'Save dates'}
          </button>
        )}
      </form>
    </section>
  );
}
