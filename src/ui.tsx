/** Building blocks shared by every screen. */
import { Check, Copy, MessageCircle } from 'lucide-react';
import { createContext, useContext, useMemo, useState, type ReactNode } from 'react';
import type { PersonView } from '../shared/api';
import { stopFor, type TripPlan } from '../shared/itinerary';
import { convert, convertBack, formatMoney, type Rate } from '../shared/money';
import type { CityId } from '../shared/types';
import { initialsFor } from '../shared/words';
import type { CallError } from './lib/api';
import { TINTS, photo } from './lib/look';

const PlanContext = createContext<TripPlan | null>(null);

/** The trip everyone is looking at. Only used inside FacesOf. */
export function usePlan(): TripPlan {
  const plan = useContext(PlanContext);
  if (!plan) throw new Error('usePlan needs FacesOf around it');
  return plan;
}

/** Each place has a colour of its own, by its position on the route. */
export const tone = (plan: TripPlan, city: CityId): number => (plan.stops.findIndex((s) => s.city === city) % 4) + 1;

// ---------- People ----------

interface Face {
  name: string;
  initials: string;
  tint: string;
}
const Faces = createContext<ReadonlyMap<string, Face>>(new Map());

/** Gives everything inside it the trip's plan, and a colour and initials for each person. */
export function FacesOf({ plan, people, children }: { plan: TripPlan; people: PersonView[]; children: ReactNode }) {
  const names = people.map((p) => `${p.id}|${p.name}`).join();
  const faces = useMemo(() => {
    const initials = initialsFor(people.map((p) => p.name));
    return new Map(people.map((p, i) => [p.id, { name: p.name, initials: initials[i]!, tint: TINTS[i % TINTS.length]! }]));
    // Only the names matter here, and the list is rebuilt on every refresh.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [names]);
  return (
    <PlanContext value={plan}>
      <Faces value={faces}>{children}</Faces>
    </PlanContext>
  );
}

export function Avatar({ id, size = 36, ready }: { id: string; size?: number; ready?: boolean }) {
  const face = useContext(Faces).get(id);
  if (!face) return null;
  return (
    <span
      className={`avatar${ready === undefined ? '' : ready ? ' is-ready' : ' is-waiting'}`}
      style={{ background: face.tint, width: size, height: size, fontSize: size * 0.38 }}
      aria-hidden="true"
    >
      {face.initials}
    </span>
  );
}

export function AvatarStack({ ids, size = 32, max = 8 }: { ids: string[]; size?: number; max?: number }) {
  const shown = ids.length > max ? ids.slice(0, max - 1) : ids;
  return (
    <span className="stack" aria-hidden="true">
      {shown.map((id) => (
        <Avatar key={id} id={id} size={size} />
      ))}
      {ids.length > shown.length && (
        <span className="avatar avatar-more" style={{ width: size, height: size, fontSize: size * 0.36 }}>
          +{ids.length - shown.length}
        </span>
      )}
    </span>
  );
}

// ---------- Text ----------

/** A price, with roughly what that is in the currency the group settles in. */
export function Money({ amount, rate }: { amount: number; rate: Rate | null }) {
  const { priceCurrency } = usePlan();
  return (
    <span className="money">
      {formatMoney(amount, priceCurrency)} {rate && <span className="other-money">{formatMoney(convert(amount, rate), rate.to)}</span>}
    </span>
  );
}

/** Money that was really paid, exact, with roughly what that is in the price currency. */
export function Paid({ amount, rate }: { amount: number; rate: Rate | null }) {
  const { payCurrency } = usePlan();
  return (
    <span className="money">
      {formatMoney(amount, payCurrency)} {rate && <span className="other-money">{formatMoney(convertBack(amount, rate), rate.from)}</span>}
    </span>
  );
}

/** A dot for something new, said aloud by screen readers. */
export function NewDot({ label }: { label: string }) {
  return (
    <>
      <span className="new-dot" aria-hidden="true" />
      <span className="sr-only"> ({label})</span>
    </>
  );
}

export function CityChip({ city }: { city: CityId }) {
  const plan = usePlan();
  return (
    <span className="city-chip" data-place={tone(plan, city)}>
      {stopFor(plan, city).name}
    </span>
  );
}

export function Problem({ problem }: { problem: CallError | null }) {
  return problem ? (
    <p className="problem" role="alert">
      {problem.message}
    </p>
  ) : null;
}

/** A photo that suits the screen: tall on phones, wide on desktops. Decorative, so hidden from screen readers. */
export function CityPhoto({ picture, className, eager = false }: { picture: string; className?: string; eager?: boolean }) {
  return (
    <picture className={className}>
      <source media="(min-width: 900px)" srcSet={photo(picture, 'wide')} />
      <img src={photo(picture, 'tall')} alt="" loading={eager ? 'eager' : 'lazy'} decoding="async" fetchPriority={eager ? 'high' : 'auto'} />
    </picture>
  );
}

// ---------- Controls ----------

/** A message ready to send: on WhatsApp, or copied. */
export function Share({ message }: { message: string }) {
  const [copied, setCopied] = useState<'no' | 'yes' | 'failed'>('no');
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(message);
      setCopied('yes');
    } catch {
      setCopied('failed'); // Some browsers refuse. The text is on screen to copy by hand.
    }
  };
  return (
    <>
      <blockquote>{message}</blockquote>
      <div className="button-row">
        <a className="button" href={`https://wa.me/?text=${encodeURIComponent(message)}`} target="_blank" rel="noreferrer">
          <MessageCircle size={18} /> WhatsApp
        </a>
        <button type="button" className="button button-quiet" onClick={() => void copy()}>
          {copied === 'yes' ? <Check size={18} /> : <Copy size={18} />} {copied === 'yes' ? 'Copied' : 'Copy'}
        </button>
      </div>
      {copied === 'failed' && <p className="hint">Your browser didn't allow that. Select the text above and copy it.</p>}
    </>
  );
}

export interface Option<T extends string> {
  value: T;
  label: string;
}

/** A row where one option is chosen. Real radio buttons underneath, so keyboards and screen readers just work. */
export function Segments<T extends string>({ label, name, value, options, onChange, disabled = false }: {
  label: string;
  name: string;
  value: T | null;
  options: readonly Option<T>[];
  onChange: (value: T) => void;
  disabled?: boolean;
}) {
  return (
    <fieldset className="segments" disabled={disabled}>
      <legend className="sr-only">{label}</legend>
      {options.map((o) => (
        <label key={o.value}>
          <input type="radio" name={name} checked={value === o.value} onChange={() => onChange(o.value)} />
          <span>{o.label}</span>
        </label>
      ))}
    </fieldset>
  );
}

export function Field({ label, hint, error, children }: { label: string; hint?: string; error?: string | undefined; children: ReactNode }) {
  return (
    <label className={error ? 'field has-error' : 'field'}>
      <span className="field-label">
        {label}
        {hint && <small> {hint}</small>}
      </span>
      {children}
      {error && (
        <span className="field-error" role="alert">
          {error}
        </span>
      )}
    </label>
  );
}

/** Four boxes that are really one input, so paste, delete and autofill behave. */
export function PinInput({ value, onChange, label, inputRef }: { value: string; onChange: (pin: string) => void; label: string; inputRef: React.RefObject<HTMLInputElement | null> }) {
  return (
    <span className="pin">
      <input
        ref={inputRef}
        aria-label={label}
        inputMode="numeric"
        pattern="[0-9]{4}"
        maxLength={4}
        autoComplete="off"
        autoFocus
        value={value}
        onChange={(e) => onChange(e.target.value.replace(/\D/g, '').slice(0, 4))}
      />
      {[0, 1, 2, 3].map((i) => (
        <span key={i} className={i === Math.min(value.length, 3) ? 'pin-box is-next' : 'pin-box'} aria-hidden="true">
          {value[i] ?? ''}
        </span>
      ))}
    </span>
  );
}
