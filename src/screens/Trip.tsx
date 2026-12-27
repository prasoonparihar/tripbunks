/** Home: the countdown, what to do next, your own trip and the checklist. */
import { ArrowRight, Check, Heart, Pencil, Plane, PlaneLanding, PlaneTakeoff, SlidersHorizontal, Sparkles } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { isFinished, type PersonView, type Prefs, type TripState } from '../../shared/api';
import { approvedOnly, currentFlight, planFor } from '../../shared/beds';
import { addDays, firstDay, lastDay, stopFor, ticketsDeletedOn, type TripPlan } from '../../shared/itinerary';
import { openVotes } from '../../shared/trip';
import type { CityId, Flight } from '../../shared/types';
import { count, countdown, dateRange, listOf, longDay, shortDay } from '../../shared/words';
import { api } from '../lib/api';
import { useSave } from '../lib/hooks';
import { photo, stayPhoto } from '../lib/look';
import { Avatar, AvatarStack, CityPhoto, Problem, tone } from '../ui';
import { STEPS, STEP_NAMES, type Step } from './Flow';

const today = () => {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
};

export function Trip({ trip, me, refresh, onEdit }: { trip: TripState; me: PersonView; refresh: () => Promise<void>; onEdit: (step: Step) => void }) {
  const { plan } = trip;
  const group = approvedOnly(trip.people);
  const ready = group.filter(isFinished);
  const { save, problem } = useSave(refresh);
  return (
    <>
      <header className="hero">
        <CityPhoto picture={plan.stops[plan.stops.length - 1]!.picture} eager />
        <div className="hero-shade" />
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
        <Next trip={trip} me={me} onEdit={onEdit} />
        <div className="columns">
          <section aria-labelledby="mine-title">
            <h2 id="mine-title">Your trip</h2>
            <Itinerary trip={trip} me={me} />
            <ul className="edit-row" aria-label="Change your details">
              {STEPS.map((s) => (
                <li key={s}>
                  <button type="button" className="chip-button" onClick={() => onEdit(s)}>
                    <Pencil size={15} /> {STEP_NAMES[s]}
                  </button>
                </li>
              ))}
            </ul>
          </section>
          <div>
            {me.private?.prefs && <Checklist plan={plan} me={me} prefs={me.private.prefs} refresh={refresh} />}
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
          <p>Only people with the group's link can open this page. Tickets are deleted on {longDay(ticketsDeletedOn(plan))}.</p>
          <p>
            Photos: Bangkok and Phi Phi from <a href="https://www.pexels.com/license/">Pexels</a>. Pattaya by{' '}
            <a href="https://commons.wikimedia.org/wiki/File:DFC_5135_Golden-hour_silhouettes_palm_trees_framing_a_tranquil_Pattaya_sunset_over_the_Gulf_of_Thailand.jpg">PattayaPatrol</a>, cropped,{' '}
            <a href="https://creativecommons.org/licenses/by-sa/4.0/">CC BY-SA 4.0</a>.
          </p>
        </footer>
      </div>
    </>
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
      `${listOf(left.map((s) => STEP_NAMES[s]))}. About a minute each.`,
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
          <span className="hop-icon"><PlaneLanding size={18} /></span>
          <p><strong>Land {shortDay(landing.date)}</strong><span>{facts(landing)}</span></p>
        </li>
      )}
      {runs.map((r) => {
        const chosen = stayIn(r.city);
        return (
        <li key={r.city + r.from} className="stop-group">
          {withGroup && r.city === together.toCity && (
            <div className="hop">
              <span className="hop-icon"><Plane size={18} /></span>
              <p><strong>Fly to {stopFor(plan, together.toCity).name} {shortDay(together.date)}</strong><span>{together.leaves} · {plan.airports[together.from]?.name ?? together.from} · {together.flightNo}</span></p>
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
          <span className="hop-icon"><PlaneTakeoff size={18} /></span>
          <p><strong>Fly home {shortDay(leaving.date)}</strong><span>{facts(leaving)}</span></p>
        </li>
      )}
    </ol>
  );
}

type Tick = 'passport' | 'visa' | 'phuketFlight' | 'arrivalCard';

function Checklist({ plan, me, prefs, refresh }: { plan: TripPlan; me: PersonView; prefs: Prefs; refresh: () => Promise<void> }) {
  const { together } = plan;
  const { save, problem } = useSave(refresh);
  const [pending, setPending] = useState<Partial<Record<Tick, boolean>>>({});
  const landing = currentFlight(me, 'in');
  const items: { key: Tick; label: string; hint: ReactNode }[] = [
    { key: 'passport', label: 'Passport valid until mid-April 2028', hint: 'Thailand wants 6 months from the day you land' },
    { key: 'visa', label: 'Visa checked', hint: "Indian passports don't need one for up to 30 days" },
    ...(together ? [{ key: 'phuketFlight' as const, label: `Flight to ${stopFor(plan, together.toCity).name} booked`, hint: `${together.flightNo}, ${shortDay(together.date)} at ${together.leaves}` }] : []),
    {
      key: 'arrivalCard',
      label: 'Thai arrival card',
      hint: (
        <>
          Free at <a href="https://tdac.immigration.go.th" target="_blank" rel="noreferrer">tdac.immigration.go.th</a>
          {landing && ` from ${shortDay(addDays(landing.date, -3))}`}
        </>
      ),
    },
  ];
  const toggle = async (key: Tick, value: boolean) => {
    setPending((p) => ({ ...p, [key]: value }));
    await save(() => api.savePrefs({ ...prefs, ...pending, [key]: value }));
    setPending((p) => ({ ...p, [key]: undefined }));
  };
  const done = items.filter((i) => pending[i.key] ?? prefs[i.key]).length;
  return (
    <section aria-labelledby="check-title">
      <h2 id="check-title">
        Before you fly <small>{done} of {items.length}</small>
      </h2>
      <ul className="checks">
        {items.map(({ key, label, hint }) => (
          <li key={key}>
            <input id={`check-${key}`} type="checkbox" checked={pending[key] ?? prefs[key]} onChange={(e) => void toggle(key, e.target.checked)} />
            <div>
              <label htmlFor={`check-${key}`}>{label}</label>
              <p>{hint}</p>
            </div>
          </li>
        ))}
      </ul>
      <Problem problem={problem} />
    </section>
  );
}

