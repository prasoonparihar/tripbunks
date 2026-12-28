/** The boxes that describe a trip. Used to make one and to change one, so it must not need a trip to exist yet. */
import { ArrowUp, Minus, Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { addDays } from '../../../shared/itinerary';
import { CURRENCIES } from '../../../shared/money';
import { EMPTY_PLACE, MAX_CHECKLIST, MAX_NIGHTS, MAX_PLACES, PICTURES, movePlaceUp, nextPicture, removePlace, type PlaceInput, type PlanInput, type TogetherInput } from '../../../shared/plan';
import { isDate } from '../../../shared/trip';
import { count, longDay } from '../../../shared/words';
import { photo } from '../../lib/look';
import { Field } from '../../ui';

interface Props {
  input: PlanInput;
  onChange: (next: PlanInput) => void;
  /** What is wrong, by box, such as "places.0.name". */
  errors: Readonly<Record<string, string>>;
  /** Ids of booked places, which can't be removed. */
  booked: ReadonlySet<string>;
}

export function TripForm(props: Props) {
  const { input, onChange, errors } = props;
  const set = (change: Partial<PlanInput>) => onChange({ ...input, ...change });
  const nights = input.places.reduce((n, p) => n + p.nights, 0);
  return (
    <>
      <section className="card" aria-labelledby="about-title">
        <h2 id="about-title">The trip</h2>
        <Field label="Name" error={errors.name}>
          <input value={input.name} maxLength={40} placeholder="Goa with the college group" autoComplete="off" onChange={(e) => set({ name: e.target.value })} />
        </Field>
        <Field label="First night" error={errors.start}>
          <input type="date" value={input.start} onChange={(e) => set({ start: e.target.value })} />
        </Field>
        {isDate(input.start) && <p className="hint">{count(nights, 'night')}, home on {longDay(addDays(input.start, nights))}.</p>}
      </section>
      <Places {...props} />
      {input.places.length > 1 && <Journey input={input} errors={errors} onChange={(together) => set({ together })} />}
      <section className="card" aria-labelledby="money-title">
        <h2 id="money-title">Money</h2>
        <div className="two-fields">
          <CurrencyField label="Stays are priced in" value={input.priceCurrency} error={errors.priceCurrency} onChange={(priceCurrency) => set({ priceCurrency })} />
          <CurrencyField label="You settle up in" value={input.payCurrency} error={errors.payCurrency} onChange={(payCurrency) => set({ payCurrency })} />
        </div>
        <Field label="Budget each, a night" hint={`in ${input.priceCurrency}, optional`} error={errors.budget}>
          <input inputMode="decimal" value={input.budget} onChange={(e) => set({ budget: e.target.value })} />
        </Field>
      </section>
      <Checklist input={input} errors={errors} onChange={(checklist) => set({ checklist })} />
    </>
  );
}

function CurrencyField({ label, value, error, onChange }: { label: string; value: string; error: string | undefined; onChange: (code: string) => void }) {
  return (
    <Field label={label} error={error}>
      <select value={value} onChange={(e) => onChange(e.target.value)}>
        {Object.entries(CURRENCIES).map(([code, { name }]) => (
          <option key={code} value={code}>
            {code} · {name}
          </option>
        ))}
      </select>
    </Field>
  );
}

// ---------- Places ----------

function Places({ input, onChange, errors, booked }: Props) {
  const nights = input.places.reduce((n, p) => n + p.nights, 0);
  return (
    <section className="card" aria-labelledby="places-title">
      <h2 id="places-title">Where you're going</h2>
      <p className="hint">In the order you'll visit them.</p>
      <ol className="form-list">
        {input.places.map((place, i) => (
          <li key={i}>
            <Place
              place={place}
              index={i}
              errors={errors}
              canAddNight={nights < MAX_NIGHTS}
              isBooked={place.city !== null && booked.has(place.city)}
              onChange={(change) => onChange({ ...input, places: input.places.map((p, n) => (n === i ? { ...p, ...change } : p)) })}
              onMoveUp={i > 0 ? () => onChange(movePlaceUp(input, i)) : null}
              onRemove={input.places.length > 1 ? () => onChange(removePlace(input, i)) : null}
            />
          </li>
        ))}
      </ol>
      {errors.places && <Wrong text={errors.places} />}
      {input.places.length < MAX_PLACES && (
        <button type="button" className="button button-quiet" onClick={() => onChange({ ...input, places: [...input.places, { ...EMPTY_PLACE, picture: nextPicture(input.places) }] })}>
          <Plus size={18} aria-hidden="true" /> Add a place
        </button>
      )}
    </section>
  );
}

function Place({ place, index, errors, canAddNight, isBooked, onChange, onMoveUp, onRemove }: {
  place: PlaceInput;
  index: number;
  errors: Props['errors'];
  canAddNight: boolean;
  isBooked: boolean;
  onChange: (change: Partial<PlaceInput>) => void;
  onMoveUp: (() => void) | null;
  onRemove: (() => void) | null;
}) {
  const called = place.name.trim() || `Place ${index + 1}`;
  const error = (name: keyof PlaceInput) => errors[`places.${index}.${name}`];
  return (
    <fieldset>
      <legend className="sr-only">{called}</legend>
      <Field label={`Place ${index + 1}`} error={error('name')}>
        <input value={place.name} maxLength={40} autoComplete="off" onChange={(e) => onChange({ name: e.target.value })} />
      </Field>
      <div className="stepper">
        <span id={`nights-${index}`}>Nights</span>
        <span role="group" aria-labelledby={`nights-${index}`}>
          <button type="button" className="round-button" aria-label={`One night fewer in ${called}`} disabled={place.nights <= 1} onClick={() => onChange({ nights: place.nights - 1 })}>
            <Minus size={18} />
          </button>
          <output>{place.nights}</output>
          <button type="button" className="round-button" aria-label={`One night more in ${called}`} disabled={!canAddNight} onClick={() => onChange({ nights: place.nights + 1 })}>
            <Plus size={18} />
          </button>
        </span>
      </div>
      <details className="picture-choice">
        <summary>
          <img src={photo(place.picture, 'card')} alt="" />
          <span>
            Photo <small>{PICTURES.find((p) => p.id === place.picture)?.label ?? 'Pick one'}</small>
          </span>
        </summary>
        <div className="pictures" role="radiogroup" aria-label={`Photo for ${called}`}>
          {PICTURES.map((p) => (
            <label key={p.id}>
              <input type="radio" name={`picture-${index}`} checked={place.picture === p.id} onChange={() => onChange({ picture: p.id })} />
              <img src={photo(p.id, 'card')} alt="" loading="lazy" />
              <span>{p.label}</span>
            </label>
          ))}
        </div>
      </details>
      <Field label="Airports" hint="codes like BKK, if anyone flies there" error={error('airports')}>
        <input value={place.airports} maxLength={60} autoCapitalize="characters" autoComplete="off" spellCheck={false} onChange={(e) => onChange({ airports: e.target.value.toUpperCase() })} />
      </Field>
      <div className="button-row">
        {onMoveUp && (
          <button type="button" className="text-button" aria-label={`Move earlier: ${called}`} onClick={onMoveUp}>
            <ArrowUp size={16} aria-hidden="true" /> Move earlier
          </button>
        )}
        {isBooked ? (
          <span className="hint">Booked, so it can't be removed.</span>
        ) : (
          onRemove && (
            <button type="button" className="text-button" aria-label={`Remove ${called}`} onClick={onRemove}>
              <Trash2 size={16} aria-hidden="true" /> Remove
            </button>
          )
        )}
      </div>
    </fieldset>
  );
}

// ---------- One journey everyone makes together ----------

const NO_JOURNEY: TogetherInput = { to: 1, name: '', from: '', leaves: '', lands: '', setOffBy: '', beThereBy: '' };

function Journey({ input, errors, onChange }: { input: PlanInput; errors: Props['errors']; onChange: (next: TogetherInput | null) => void }) {
  const { together, places } = input;
  const text = (key: Exclude<keyof TogetherInput, 'to'>) => ({
    value: together?.[key] ?? '',
    onChange: (e: React.ChangeEvent<HTMLInputElement>) => together && onChange({ ...together, [key]: e.target.value }),
  });
  const called = (i: number) => places[i]?.name.trim() || `Place ${i + 1}`;
  return (
    <section className="card" aria-labelledby="journey-title">
      <h2 id="journey-title">Travelling together</h2>
      <label className="tick">
        <input type="checkbox" checked={together !== null} onChange={(e) => onChange(e.target.checked ? NO_JOURNEY : null)} />
        <span>We take the same flight, train or bus between two places</span>
      </label>
      {together && (
        <>
          <Field label="Which journey" error={errors['together.to']}>
            <select value={together.to} onChange={(e) => onChange({ ...together, to: Number(e.target.value) })}>
              {places.slice(1).map((_, i) => (
                <option key={i} value={i + 1}>
                  {called(i)} to {called(i + 1)}
                </option>
              ))}
            </select>
          </Field>
          <div className="two-fields">
            <Field label="Number or name" error={errors['together.name']}>
              <input maxLength={40} autoComplete="off" placeholder="FD3001" {...text('name')} />
            </Field>
            <Field label="Leaves from" error={errors['together.from']}>
              <input maxLength={40} autoComplete="off" placeholder="Airport or station" {...text('from')} />
            </Field>
            <Field label="Leaves at" error={errors['together.leaves']}>
              <input type="time" {...text('leaves')} />
            </Field>
            <Field label="Arrives at" error={errors['together.lands']}>
              <input type="time" {...text('lands')} />
            </Field>
            <Field label="Set off by" hint="optional" error={errors['together.setOffBy']}>
              <input type="time" {...text('setOffBy')} />
            </Field>
            <Field label="Be there by" hint="optional" error={errors['together.beThereBy']}>
              <input type="time" {...text('beThereBy')} />
            </Field>
          </div>
        </>
      )}
    </section>
  );
}

// ---------- Things to do before leaving ----------

type Item = PlanInput['checklist'][number];

function Checklist({ input, errors, onChange }: { input: PlanInput; errors: Props['errors']; onChange: (next: Item[]) => void }) {
  const items = input.checklist;
  return (
    <section className="card" aria-labelledby="todo-title">
      <h2 id="todo-title">Before you go</h2>
      <p className="hint">Everyone gets this list to tick off, such as visas, insurance or vaccinations.</p>
      <ul className="form-list">
        {items.map((item, i) => (
          <li key={item.id ?? `new-${i}`}>
            <ChecklistItem
              item={item}
              index={i}
              errors={errors}
              onChange={(change) => onChange(items.map((x, n) => (n === i ? { ...x, ...change } : x)))}
              onRemove={() => onChange(items.filter((_, n) => n !== i))}
            />
          </li>
        ))}
      </ul>
      {errors.checklist && <Wrong text={errors.checklist} />}
      {items.length < MAX_CHECKLIST && (
        <button type="button" className="button button-quiet" onClick={() => onChange([...items, { id: null, label: '', hint: '', link: '' }])}>
          <Plus size={18} aria-hidden="true" /> Add something to do
        </button>
      )}
    </section>
  );
}

function ChecklistItem({ item, index, errors, onChange, onRemove }: { item: Item; index: number; errors: Props['errors']; onChange: (change: Partial<Item>) => void; onRemove: () => void }) {
  const [open, setOpen] = useState(false);
  const error = (name: 'label' | 'hint' | 'link') => errors[`checklist.${index}.${name}`];
  return (
    <>
      <div className="quote">
        <Field label={`Thing ${index + 1}`} error={error('label')}>
          <input maxLength={80} autoComplete="off" value={item.label} onChange={(e) => onChange({ label: e.target.value })} />
        </Field>
        <button type="button" className="round-button" aria-label={`Remove ${item.label.trim() || `thing ${index + 1}`}`} onClick={onRemove}>
          <Trash2 size={18} />
        </button>
      </div>
      <details open={open || Boolean(error('hint') ?? error('link'))} onToggle={(e) => setOpen(e.currentTarget.open)}>
        <summary>Note and link{item.hint || item.link ? ' (added)' : ''}</summary>
        <Field label="Note" error={error('hint')}>
          <input maxLength={160} value={item.hint} onChange={(e) => onChange({ hint: e.target.value })} />
        </Field>
        <Field label="Link" error={error('link')}>
          <input type="url" value={item.link} placeholder="https://" onChange={(e) => onChange({ link: e.target.value })} />
        </Field>
      </details>
    </>
  );
}

const Wrong = ({ text }: { text: string }) => (
  <p className="field-error" role="alert">
    {text}
  </p>
);
