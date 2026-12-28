/** Two whole-screen forms: making the first trip on an empty site, and changing a trip. */
import { TriangleAlert, X } from 'lucide-react';
import { useRef, useState, type FormEvent } from 'react';
import { flushSync } from 'react-dom';
import type { TripState } from '../../../shared/api';
import { approvedOnly } from '../../../shared/beds';
import type { TripPlan } from '../../../shared/itinerary';
import { EMPTY_PLAN, buildPlan, mustCheckAgain, toInput, type Built, type PlanInput } from '../../../shared/plan';
import { tidyName } from '../../../shared/trip';
import { listOf, shortDay } from '../../../shared/words';
import { api } from '../../lib/api';
import { useSave } from '../../lib/hooks';
import { Field, Problem } from '../../ui';
import { TripForm } from './TripForm';

type Refresh = () => Promise<void>;

/** The server makes the real ids. These only have to differ from each other and from ids already in use. */
function check(input: PlanInput, before: TripPlan | null): Built {
  let made = 0;
  return buildPlan(input, before, () => `new place ${++made}`);
}

/** Holds a form, and shows what is wrong once someone has tried to save it. */
function useTripForm(first: PlanInput, before: TripPlan | null, refresh: Refresh) {
  const [input, setInput] = useState(first);
  const [tried, setTried] = useState(false);
  const saving = useSave(refresh);
  const form = useRef<HTMLFormElement>(null);
  const built = check(input, before);
  const errors: Record<string, string> = { ...saving.problem?.fields, ...(tried ? built.fields : {}) };
  const change = (next: PlanInput) => {
    saving.clear();
    setInput(next);
  };
  const goToFirstMistake = () => form.current?.querySelector<HTMLElement>('.has-error :is(input, select)')?.focus();
  const submit = async (alsoRight: boolean, send: () => Promise<unknown>): Promise<boolean> => {
    flushSync(() => setTried(true));
    if (built.fields || !alsoRight) {
      goToFirstMistake();
      return false;
    }
    return saving.save(send);
  };
  return { input, change, built, errors, tried, form, submit, saving: saving.saving, problem: saving.problem };
}

export function MakeTrip({ refresh }: { refresh: Refresh }) {
  const { input, change, built, errors, tried, form, submit, saving, problem } = useTripForm(EMPTY_PLAN, null, refresh);
  const [name, setName] = useState('');
  const [pin, setPin] = useState('');
  const wrongName = tried && !tidyName(name) ? 'Type your name, up to 24 letters.' : problem?.fields.name;
  const wrongPin = tried && !/^\d{4}$/.test(pin) ? 'Pick 4 digits.' : undefined;
  const send = async () => {
    await api.setUp(input, name, pin);
    // The next thing to do is invite people, and that is on the Organise tab.
    location.hash = 'organise';
  };
  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    void submit(tidyName(name) !== null && /^\d{4}$/.test(pin), send);
  };
  return (
    <main className="page trip-form">
      <h1>Make your trip</h1>
      <p className="lead">You can change all of this later. Friends see it when you send them the link.</p>
      <form ref={form} onSubmit={onSubmit} noValidate>
        <TripForm input={input} onChange={change} errors={errors} booked={new Set()} />
        <section className="card" aria-labelledby="you-title">
          <h2 id="you-title">You</h2>
          <p className="hint">You'll be this trip's admin. The PIN keeps others from changing your details.</p>
          <div className="two-fields">
            <Field label="Your name" error={wrongName}>
              <input value={name} maxLength={24} autoComplete="given-name" onChange={(e) => setName(e.target.value)} />
            </Field>
            <Field label="4-digit PIN" error={wrongPin}>
              <input value={pin} inputMode="numeric" maxLength={4} autoComplete="off" onChange={(e) => setPin(e.target.value.replace(/\D/g, ''))} />
            </Field>
          </div>
        </section>
        <Foot label="Make the trip" saving={saving} wrong={tried && (built.fields !== null || Boolean(wrongName ?? wrongPin))} />
        <Problem problem={problem} />
      </form>
    </main>
  );
}

/** Another trip on the same site. Copying keeps the places and lists, never anyone's answers. */
export function NewTrip({ trip, copy, onClose }: { trip: TripState; copy: boolean; onClose: () => void }) {
  const [from] = useState(trip);
  const first: PlanInput = copy ? { ...toInput(from.plan), start: '', together: null } : { ...EMPTY_PLAN, priceCurrency: from.plan.priceCurrency, payCurrency: from.plan.payCurrency };
  const { input, change, built, errors, tried, form, submit, saving, problem } = useTripForm(first, null, async () => {});
  const others = approvedOnly(from.people).filter((p) => p.id !== from.me);
  const [bring, setBring] = useState<ReadonlySet<string>>(new Set(copy ? others.map((p) => p.id) : []));
  const [stays, setStays] = useState(copy && from.stays.length > 0);
  const send = async () => {
    const { code } = await api.newTrip(input, [...bring], stays);
    location.assign(`/t/${code}#organise`);
  };
  return (
    <main className="page trip-form">
      <button type="button" className="round-button" aria-label="Close without saving" onClick={onClose}>
        <X size={22} />
      </button>
      <h1>{copy ? `Copy ${from.plan.name}` : 'Start a new trip'}</h1>
      <p className="lead">You'll be its admin, and it has its own link.</p>
      <form
        ref={form}
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          void submit(true, send);
        }}
      >
        <TripForm input={input} onChange={change} errors={errors} booked={new Set()} />
        {others.length > 0 && (
          <section className="card" aria-labelledby="bring-title">
            <h2 id="bring-title">Who's coming?</h2>
            <p className="hint">They join from the new link without a new PIN or approval. They fill in their own details again.</p>
            {others.map((p) => (
              <label key={p.id} className="tick">
                <input
                  type="checkbox"
                  checked={bring.has(p.id)}
                  onChange={(e) => setBring(new Set(e.target.checked ? [...bring, p.id] : [...bring].filter((id) => id !== p.id)))}
                />
                <span>{p.name}</span>
              </label>
            ))}
          </section>
        )}
        {copy && from.stays.length > 0 && (
          <section className="card">
            <label className="tick">
              <input type="checkbox" checked={stays} onChange={(e) => setStays(e.target.checked)} />
              <span>Copy the places to stay, without their prices and votes</span>
            </label>
          </section>
        )}
        <Foot label="Make the trip" saving={saving} wrong={tried && built.fields !== null} />
        <Problem problem={problem} />
      </form>
    </main>
  );
}

export function EditTrip({ trip, refresh, onClose }: { trip: TripState; refresh: Refresh; onClose: () => void }) {
  // The trip as it was when the form opened, so another admin's change is noticed rather than overwritten.
  const [opened] = useState(trip);
  const { input, change, built, errors, tried, form, submit, saving, problem } = useTripForm(toInput(opened.plan), opened.plan, refresh);
  const booked = new Set(trip.stops.filter((s) => s.bookedCount !== null).map((s) => s.city));
  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (await submit(true, () => api.organise.plan(opened.version, input))) onClose();
  };
  return (
    <main className="page trip-form">
      <button type="button" className="round-button" aria-label="Close without saving" onClick={onClose}>
        <X size={22} />
      </button>
      <h1>Edit the trip</h1>
      <form ref={form} onSubmit={(e) => void onSubmit(e)} noValidate>
        <TripForm input={input} onChange={change} errors={errors} booked={booked} />
        <div aria-live="polite">
          {built.plan &&
            consequences(trip, opened.plan, built.plan, booked).map((text) => (
              <p key={text} className="caution">
                <TriangleAlert size={17} aria-hidden="true" /> {text}
              </p>
            ))}
        </div>
        <Foot label="Save the trip" saving={saving} wrong={tried && built.fields !== null} />
        <Problem problem={problem} />
      </form>
    </main>
  );
}

/** What saving will do to things other people have already done. */
function consequences(trip: TripState, before: TripPlan, after: TripPlan, booked: ReadonlySet<string>): string[] {
  const found: string[] = [];
  for (const stop of before.stops) {
    const now = after.stops.find((s) => s.city === stop.city);
    if (!now) found.push(`Saving deletes ${stop.name}, with its stays and votes.`);
    else if (booked.has(stop.city) && (now.checkIn !== stop.checkIn || now.checkOut !== stop.checkOut)) {
      found.push(`${stop.name} is booked for ${shortDay(stop.checkIn)} to ${shortDay(stop.checkOut)}. Change that with whoever you booked with too.`);
    }
  }
  if (before.together && !after.together) found.push('The journey you make together comes off the trip.');
  const again = mustCheckAgain(before, after, approvedOnly(trip.people));
  if (again.length > 0) found.push(`${listOf(again.map((p) => p.name))} will be asked to check their nights again.`);
  return found;
}

function Foot({ label, saving, wrong }: { label: string; saving: boolean; wrong: boolean }) {
  return (
    <>
      {wrong && <p className="caution">Check the highlighted boxes above.</p>}
      <button className="button" disabled={saving}>
        {saving ? 'Saving…' : label}
      </button>
    </>
  );
}
