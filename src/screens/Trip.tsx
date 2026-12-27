/** Home: the countdown, what to do next, your own trip and the checklist. */
import { ArrowRight, Check, Heart, Layers, Pencil, SlidersHorizontal, Sparkles } from 'lucide-react';
import { useState, type FormEvent, type ReactNode } from 'react';
import { isFinished, type PersonView, type Prefs, type TripState } from '../../shared/api';
import { approvedOnly, currentFlight, planFor } from '../../shared/beds';
import { addDays, firstDay, hasFlights, lastDay, stopFor, ticketsDeletedOn, type TripPlan } from '../../shared/itinerary';
import { openVotes } from '../../shared/trip';
import type { CityId, Flight } from '../../shared/types';
import { capital, travelWords } from '../../shared/travelWords';
import { count, countdown, dateRange, listOf, longDay, shortDay } from '../../shared/words';
import { api } from '../lib/api';
import { CREDITS } from '../lib/credits';
import { useSave } from '../lib/hooks';
import { photo, stayPhoto, travelIcons } from '../lib/look';
import { Avatar, AvatarStack, CityPhoto, Field, Problem, tone } from '../ui';
import { STEPS, stepNames, type Step } from './Flow';

const today = () => {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
};

export function Trip({ trip, me, refresh, onEdit, onTrips }: { trip: TripState; me: PersonView; refresh: () => Promise<void>; onEdit: (step: Step) => void; onTrips: () => void }) {
  const { plan } = trip;
  const group = approvedOnly(trip.people);
  const ready = group.filter(isFinished);
  const { save, problem } = useSave(refresh);
  return (
    <>
      <header className="hero">
        <CityPhoto picture={plan.stops[plan.stops.length - 1]!.picture} eager />
        <div className="hero-shade" />
        <button type="button" className="trips-button" onClick={onTrips}>
          <Layers size={17} aria-hidden="true" /> Your trips
        </button>
        <div className="hero-text">
          <p className="hero-count">{countdown(today(), firstDay(plan), lastDay(plan))}</p>
          <h1>{plan.name}</h1>
          <p>{dateRange(firstDay(plan), lastDay(plan))}</p>
          <p className="hero-people">
            <AvatarStack ids={group.map((p) => p.id)} size={30} max={6} />
            <span>
              {ready.length} of {group.length} ready
            </span>
          </p>
        </div>
      </header>

      <div className="sheet">
        {trip.archived && (
          <p className="note" role="status">
            This trip is archived. You can read everything, but nobody can change it until an admin opens it again.
          </p>
        )}
        {!me.approved && (
          <p className="note" role="status">
            An admin hasn't approved you yet. Fill in your details now. You'll see booking details and can vote once they have.
          </p>
        )}
        {me.admin && !trip.admin && (
          <p className="note" role="status">
            You're an admin, but not on this device. On the one you used before, open Organise and make a link for yourself under Admins. Another admin can also send you one.
          </p>
        )}
        {!trip.archived && <Next trip={trip} me={me} onEdit={onEdit} />}
        <div className="columns">
          <section aria-labelledby="mine-title">
            <h2 id="mine-title">Your trip</h2>
            <Itinerary trip={trip} me={me} />
            <ul className="edit-row" hidden={trip.archived} aria-label="Change your details">
              {STEPS.map((s) => (
                <li key={s}>
                  <button type="button" className="chip-button" onClick={() => onEdit(s)}>
                    <Pencil size={15} /> {stepNames(plan)[s]}
                  </button>
                </li>
              ))}
            </ul>
          </section>
          <div>
            {me.private?.prefs && plan.checklist.length > 0 && <Checklist plan={plan} prefs={me.private.prefs} refresh={refresh} />}
            <section aria-labelledby="group-title">
              <h2 id="group-title">Who's ready</h2>
              <ul className="group">
                {group.map((p) => (
                  <li key={p.id}>
                    <Avatar id={p.id} size={48} ready={isFinished(p)} />
                    <span>
                      {p.name}
                      {p.admin && <small>Admin</small>}
                    </span>
                    <span className="sr-only">{isFinished(p) ? 'is ready' : 'has not finished yet'}</span>
                  </li>
                ))}
              </ul>
              <p className="hint">
                {ready.length === group.length ? 'Everyone is in.' : `A ring means ready. Reply by ${longDay(trip.replyBy)}.`}
              </p>
            </section>
          </div>
        </div>
        <Problem problem={problem} />
        <footer className="foot">
          <p>
            You're signed in as {me.name}.{' '}
            <button type="button" className="text-button" onClick={() => void save(() => api.leave())}>
              Not {me.name}?
            </button>
          </p>
          <ChangePin />
          <p>Only people with the group's link can open this page.{hasFlights(plan) && ` Tickets are deleted on ${longDay(ticketsDeletedOn(plan))}.`}</p>
          <PhotoCredits plan={plan} />
        </footer>
      </div>
    </>
  );
}

function ChangePin() {
  const { saving, problem, save } = useSave(async () => {});
  const [stage, setStage] = useState<'closed' | 'open' | 'done'>('closed');
  const [pin, setPin] = useState('');
  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (pin.length === 4 && (await save(() => api.changePin(pin)))) setStage('done');
  };
  if (stage === 'done') return <p role="status">Your PIN is changed on all your trips. Your other phones are signed out.</p>;
  if (stage === 'closed') {
    return (
      <p>
        <button type="button" className="text-button" onClick={() => setStage('open')}>
          Change my PIN
        </button>
      </p>
    );
  }
  return (
    <form className="quote" onSubmit={(e) => void onSubmit(e)}>
      <Field label="New 4-digit PIN" hint="for all your trips. It signs out your other phones">
        <input value={pin} inputMode="numeric" maxLength={4} autoComplete="off" onChange={(e) => setPin(e.target.value.replace(/\D/g, ''))} />
      </Field>
      <button className="button" disabled={saving || pin.length !== 4}>
        Save
      </button>
      <Problem problem={problem} />
    </form>
  );
}

/** Credits for the photos this trip uses. */
function PhotoCredits({ plan }: { plan: TripPlan }) {
  const used = [...new Set(plan.stops.map((s) => s.picture))].flatMap((id) => CREDITS[id] ?? []);
  return (
    <p>
      Photos:{' '}
      {used.map(({ what, by, source, licence }, i) => (
        <span key={what}>
          {i > 0 && ', '}
          {what} by <a href={source}>{by}</a>
          {licence && (
            <>
              {' '}
              (<a href={licence.url}>{licence.name}</a>)
            </>
          )}
        </span>
      ))}
      .
    </p>
  );
}

/** The one thing worth doing now. */
function Next({ trip, me, onEdit }: { trip: TripState; me: PersonView; onEdit: (step: Step) => void }) {
  const left = STEPS.filter((s) => !me.steps[s]);
  const unvoted = openVotes(trip.plan, me, trip);
  const waiting = approvedOnly(trip.people).filter((p) => !isFinished(p));

  const card = (icon: ReactNode, title: string, text: string, action: ReactNode) => (
    <div className="next">
      <span className="next-icon">{icon}</span>
      <div>
        <h2>{title}</h2>
        <p>{text}</p>
      </div>
      {action}
    </div>
  );

  if (left.length > 0) {
    return card(
      <Sparkles size={22} />,
      `${count(left.length, 'quick step')} left`,
      `${listOf(left.map((s) => stepNames(trip.plan)[s]))}. About a minute each.`,
      <button type="button" className="button" onClick={() => onEdit(left[0]!)}>
        Continue <ArrowRight size={18} />
      </button>,
    );
  }
  if (unvoted.length > 0) {
    return card(
      <Heart size={22} />,
      'Vote on where we stay',
      `${count(unvoted.length, 'place')} to look at in ${listOf(trip.plan.stops.filter((s) => unvoted.some((v) => v.city === s.city)).map((s) => s.name))}.`,
      <a className="button" href="#stays">
        See stays <ArrowRight size={18} />
      </a>,
    );
  }
  if (trip.admin && waiting.length > 0) {
    return card(
      <SlidersHorizontal size={22} />,
      `Waiting for ${count(waiting.length, 'person', 'people')}`,
      `${listOf(waiting.map((p) => p.name))}. There's a reminder ready to paste.`,
      <a className="button" href="#organise">
        Organise <ArrowRight size={18} />
      </a>,
    );
  }
  return card(<Check size={22} />, "You're all set", waiting.length > 0 ? `Waiting for ${listOf(waiting.map((p) => p.name))}.` : 'Everyone is in.', null);
}

function Itinerary({ trip, me }: { trip: TripState; me: PersonView }) {
  const [landing, leaving] = [currentFlight(me, 'in'), currentFlight(me, 'out')];
  const { plan } = trip;
  const { together } = plan;
  const say = travelWords(plan);
  const icons = travelIcons(plan);
  const nights = planFor(plan, me).nights;
  const facts = (f: Flight) => [f.time ?? 'Time to add', f.airport && plan.airports[f.airport]?.name, f.flightNo].filter(Boolean).join(' · ');

  const stayIn = (city: CityId) => {
    const stop = trip.stops.find((s) => s.city === city);
    const stay = trip.stays.find((s) => s.id === stop?.chosenStayId);
    return stay && { stay, booked: stop!.bookedCount !== null };
  };

  // Runs of nights in one city, in order.
  const runs: { city: CityId; from: string; nights: number; unsure: boolean }[] = [];
  for (const n of nights) {
    if (n.need === 'out') continue;
    const last = runs[runs.length - 1];
    if (last?.city === n.city && addDays(last.from, last.nights) === n.night) Object.assign(last, { nights: last.nights + 1, unsure: last.unsure || n.need === 'maybe' });
    else runs.push({ city: n.city, from: n.night, nights: 1, unsure: n.need === 'maybe' });
  }
  const withGroup = together !== null && landing !== null && landing.date < together.date && runs.some((r) => r.city === together.toCity && r.from === together.date);

  return (
    <ol className="itinerary">
      {landing && (
        <li className="hop">
          <span className="hop-icon"><icons.Arrive size={18} /></span>
          <p><strong>{capital(say.land)} {shortDay(landing.date)}</strong><span>{facts(landing)}</span></p>
        </li>
      )}
      {runs.map((r) => {
        const chosen = stayIn(r.city);
        return (
        <li key={r.city + r.from} className="stop-group">
          {withGroup && r.city === together.toCity && (
            <div className="hop">
              <span className="hop-icon"><icons.Between size={18} /></span>
              <p><strong>{say.goTo} {stopFor(plan, together.toCity).name} {shortDay(together.date)}</strong><span>{together.leaves} · {plan.airports[together.from]?.name ?? together.from} · {together.flightNo}</span></p>
            </div>
          )}
          <a href={`#stays/${r.city}`} className="stop-card" data-place={tone(plan, r.city)}>
            <img src={chosen?.booked ? stayPhoto(plan, chosen.stay).src : photo(stopFor(plan, r.city).picture, 'card')} alt="" loading="lazy" />
            <span>
              <strong>{stopFor(plan, r.city).name}</strong>
              <span>{shortDay(r.from)} · {count(r.nights, 'night')}{r.unsure ? ' · not sure yet' : ''}</span>
              {chosen?.booked ? (
                <span className="stop-booked">
                  <Check size={15} strokeWidth={3} aria-hidden="true" /> {chosen.stay.name}
                </span>
              ) : (
                <span className="stop-stay">{chosen?.stay.name ?? 'Stay not chosen yet'}</span>
              )}
            </span>
          </a>
        </li>
        );
      })}
      {leaving && (
        <li className="hop">
          <span className="hop-icon"><icons.Leave size={18} /></span>
          <p><strong>{capital(say.goHome)} {shortDay(leaving.date)}</strong><span>{facts(leaving)}</span></p>
        </li>
      )}
    </ol>
  );
}

function Checklist({ plan, prefs, refresh }: { plan: TripPlan; prefs: Prefs; refresh: () => Promise<void> }) {
  const { save, problem } = useSave(refresh);
  const [pending, setPending] = useState<Record<string, boolean>>({});
  const items = plan.checklist;
  const ticked = (id: string) => pending[id] ?? prefs.done.includes(id);
  const toggle = async (id: string, value: boolean) => {
    const next = { ...pending, [id]: value };
    setPending(next);
    await save(() => api.savePrefs({ ...prefs, done: items.map((item) => item.id).filter((x) => next[x] ?? prefs.done.includes(x)) }));
    setPending(({ [id]: _, ...rest }) => rest);
  };
  const done = items.filter((item) => ticked(item.id)).length;
  return (
    <section aria-labelledby="check-title">
      <h2 id="check-title">
        Before you go <small>{done} of {items.length}</small>
      </h2>
      <ul className="checks">
        {items.map(({ id, label, hint, link }) => (
          <li key={id}>
            <input id={`check-${id}`} type="checkbox" checked={ticked(id)} onChange={(e) => void toggle(id, e.target.checked)} />
            <div>
              <label htmlFor={`check-${id}`}>{label}</label>
              {(hint || link) && (
                <p>
                  {hint} {link && <a href={link} target="_blank" rel="noreferrer">{new URL(link).hostname}</a>}
                </p>
              )}
            </div>
          </li>
        ))}
      </ul>
      <Problem problem={problem} />
    </section>
  );
}

