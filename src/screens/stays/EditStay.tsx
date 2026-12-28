/** Whole-screen form for adding a place to stay, or changing one. */
import { Trash2, X } from 'lucide-react';
import { useRef, useState, type FormEvent } from 'react';
import { flushSync } from 'react-dom';
import type { TripState } from '../../../shared/api';
import { stopFor } from '../../../shared/itinerary';
import { formatMoney } from '../../../shared/money';
import { EMPTY_STAY, buildStay, linkKey, nameInLink, nightsIn, pricedFor, sameLink, toStayInput, type StayInput } from '../../../shared/stay';
import type { CityId } from '../../../shared/types';
import { count, shortDay } from '../../../shared/words';
import { api } from '../../lib/api';
import { useSave } from '../../lib/hooks';
import { Field, Problem } from '../../ui';

export function EditStay({ trip, city: startCity, stayId, refresh, onClose }: {
  trip: TripState;
  city: CityId;
  /** Null for a new one. */
  stayId: string | null;
  refresh: () => Promise<void>;
  onClose: (city: CityId) => void;
}) {
  // As it was when the form opened, so someone else's change is noticed rather than overwritten.
  const [{ plan, stays, hiddenStays }] = useState(trip);
  const before = [...stays, ...hiddenStays].find((s) => s.id === stayId);
  const [city, setCity] = useState(startCity);
  const [input, setInput] = useState<StayInput>(() => (before ? toStayInput(before, plan.priceCurrency) : EMPTY_STAY));
  const [tried, setTried] = useState(false);
  const [removing, setRemoving] = useState(false);
  const { saving, problem, clear, save } = useSave(refresh);
  const form = useRef<HTMLFormElement>(null);

  const stop = stopFor(plan, city);
  const nights = nightsIn(plan, city).length;
  const built = buildStay(input, plan.priceCurrency);
  const newLink = !before || linkKey(input.url) !== linkKey(before.url);
  const twin = newLink ? sameLink(input.url, city, trip.stays, stayId) : undefined;
  const errors: Record<string, string> = { ...problem?.fields, ...(tried ? built.fields : {}), ...(twin ? { url: `${twin.name} is already on the list with this link.` } : {}) };
  const set = (change: Partial<StayInput>) => {
    clear();
    setInput({ ...input, ...change });
  };
  const setLink = (url: string) => {
    // Fills in the name while it is still empty, or still the one the last link gave.
    const isOurs = input.name === '' || input.name === nameInLink(input.url);
    set({ url, ...(isOurs ? { name: nameInLink(url) ?? '' } : {}) });
  };
  const box = (key: keyof StayInput) => ({ value: input[key], onChange: (e: { target: { value: string } }) => set({ [key]: e.target.value }) });

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    flushSync(() => setTried(true));
    if (built.fields || twin) {
      const wrong = form.current?.querySelector<HTMLElement>('.has-error :is(input, select, textarea)');
      wrong?.closest('details')?.setAttribute('open', '');
      wrong?.focus();
      return;
    }
    const price = pricedFor(plan, city);
    if (await save(() => (before ? api.changeStay(before.id, before.revision, price, input) : api.addStay(city, price, input)))) onClose(city);
  };
  const remove = async () => {
    if (before && (await save(() => api.removeStay(before.id)))) onClose(city);
  };
  const othersVoted = trip.votes.some((v) => v.stayId === stayId && v.personId !== trip.me);
  const isChosen = trip.stops.some((s) => s.chosenStayId === stayId && stayId !== null);
  const booked = new Set(trip.stops.filter((s) => s.bookedCount !== null).map((s) => s.city));

  return (
    <main className="page trip-form">
      <button type="button" className="round-button" aria-label="Close without saving" onClick={() => onClose(city)}>
        <X size={22} />
      </button>
      <h1>{before ? 'Edit this stay' : 'Add a place to stay'}</h1>
      <form ref={form} onSubmit={(e) => void onSubmit(e)} noValidate>
        <section className="card" aria-labelledby="where-title">
          <h2 id="where-title">The place</h2>
          {!before && plan.stops.length > 1 && (
            <Field label="For" error={errors.city}>
              <select value={city} onChange={(e) => { clear(); setCity(e.target.value); }}>
                {plan.stops.filter((s) => !booked.has(s.city)).map((s) => (
                  <option key={s.city} value={s.city}>
                    {s.name}
                  </option>
                ))}
              </select>
            </Field>
          )}
          <Field label="Link" hint="from Airbnb, Booking.com or anywhere" error={errors.url}>
            <input type="url" inputMode="url" placeholder="https://" autoComplete="off" maxLength={600} value={input.url} onChange={(e) => setLink(e.target.value)} />
          </Field>
          <p className="hint">We don't open the link, so copy the details across yourself.</p>
          <Field label="Name" error={errors.name}>
            <input maxLength={80} autoComplete="off" {...box('name')} />
          </Field>
          <Field label="Area" hint="optional" error={errors.area}>
            <input maxLength={60} autoComplete="off" {...box('area')} />
          </Field>
        </section>
        <section className="card" aria-labelledby="beds-title">
          <h2 id="beds-title">Beds and price</h2>
          <Field label="Sleeps" hint="people in total" error={errors.sleeps}>
            <input inputMode="numeric" maxLength={3} autoComplete="off" {...box('sleeps')} />
          </Field>
          <div className="two-fields">
            <Field label="Double beds" error={errors.doubleBeds}>
              <input inputMode="numeric" maxLength={3} autoComplete="off" {...box('doubleBeds')} />
            </Field>
            <Field label="Single beds" error={errors.singleBeds}>
              <input inputMode="numeric" maxLength={3} autoComplete="off" {...box('singleBeds')} />
            </Field>
          </div>
          <Field label={`Total price in ${plan.priceCurrency}`} hint="optional" error={errors.price}>
            <input inputMode="decimal" autoComplete="off" {...box('price')} />
          </Field>
          <p className="hint">
            The whole place for {count(nights, 'night')}, {shortDay(stop.checkIn)} to {shortDay(stop.checkOut)}, with taxes and fees.
            {before?.quote != null && ` An admin has typed in a real quote of ${formatMoney(before.quote, plan.priceCurrency)}, which is used instead.`}
          </p>
        </section>
        <section className="card" aria-label="More details">
          <details>
            <summary>More details, all optional</summary>
            <Field label="About the beds" error={errors.bedNote}>
              <input maxLength={160} autoComplete="off" placeholder="Two rooms, one with a bunk bed" {...box('bedNote')} />
            </Field>
            <Field label="Minimum nights" error={errors.minNights}>
              <input inputMode="numeric" maxLength={3} autoComplete="off" {...box('minNights')} />
            </Field>
            <Field label="Good to know" hint="one on each line" error={errors.goodToKnow}>
              <textarea rows={3} {...box('goodToKnow')} />
            </Field>
            <Field label="Watch out for" hint="one on each line" error={errors.watchOut}>
              <textarea rows={3} {...box('watchOut')} />
            </Field>
          </details>
        </section>
        {(tried && built.fields) || twin ? <p className="caution">Check the highlighted boxes above.</p> : null}
        <button className="button" disabled={saving}>
          {saving ? 'Saving…' : before ? 'Save' : 'Add to the list'}
        </button>
        <Problem problem={problem} />
      </form>
      {before && !othersVoted && !isChosen && (
        <div className="button-row">
          {removing ? (
            <>
              <span>Delete it for good?</span>
              <button type="button" className="text-button" disabled={saving} onClick={() => void remove()}>
                Yes, delete
              </button>
              <button type="button" className="text-button" onClick={() => setRemoving(false)}>
                Keep it
              </button>
            </>
          ) : (
            <button type="button" className="text-button" onClick={() => setRemoving(true)}>
              <Trash2 size={16} aria-hidden="true" /> Delete this stay
            </button>
          )}
        </div>
      )}
    </main>
  );
}
