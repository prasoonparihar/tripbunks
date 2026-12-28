import { ChevronDown } from 'lucide-react';
import { useState } from 'react';
import { currentFlight, landsBehind, planFor, type NightPlan } from '../../../shared/beds';
import { cityOn, nightsOf, stopFor } from '../../../shared/itinerary';
import { reasonFor } from '../../../shared/reasons';
import type { ArrivalChoice, Need, Traveller } from '../../../shared/types';
import { travelWords } from '../../../shared/travelWords';
import { count, shortDay } from '../../../shared/words';
import { api } from '../../lib/api';
import { useSave } from '../../lib/hooks';
import { photo } from '../../lib/look';
import { FlowFoot, type StepProps } from './Flow';
import { Problem, Segments, usePlan, type Option } from '../../ui';

const NEEDS: readonly Option<Need>[] = [
  { value: 'in', label: "I'm in" },
  { value: 'maybe', label: 'Not sure' },
  { value: 'out', label: 'Not me' },
];
const outside = (n: NightPlan) => n.why === 'before-landing' || n.why === 'after-leaving' || n.why === 'lands-elsewhere';

/** One answer for a whole city, or null when the nights differ. */
const summary = (nights: NightPlan[]): Need | null => {
  const possible = nights.filter((n) => !outside(n));
  if (possible.length === 0) return 'out';
  return possible.every((n) => n.need === possible[0]!.need) ? possible[0]!.need : null;
};

export function Cities({ me, refresh, onSaved }: StepProps) {
  const trip = usePlan();
  const [answers, setAnswers] = useState<Record<string, Need>>(() => Object.fromEntries(me.answers.filter((a) => a.by === 'self').map((a) => [a.night, a.answer])));
  const [choice, setChoice] = useState<ArrivalChoice | null>(me.arrivalChoice);
  const [byNight, setByNight] = useState<string | null>(null);
  const { saving, problem, save } = useSave(refresh);

  const setByOrganiser = me.answers.filter((a) => a.by === 'organiser');
  const draftWith = (own: Record<string, Need>, arrivalChoice: ArrivalChoice | null): Traveller => ({
    ...me,
    arrivalChoice,
    nightsConfirmed: true,
    answers: [...setByOrganiser.filter((a) => !(a.night in own)), ...Object.entries(own).map(([night, answer]) => ({ night, answer, by: 'self' as const }))],
  });
  const draft = draftWith(answers, choice);
  const plan = planFor(trip, draft);
  const [landing, leaving] = [currentFlight(me, 'in'), currentFlight(me, 'out')];

  const behind = landsBehind(trip, me);
  const landsAt = behind ? stopFor(trip, behind).name : '';

  // Which questions apply, whether or not they've been answered yet.
  const asked = planFor(trip, draftWith({}, null)).questions;
  const arrival = asked.find((q) => q.kind === 'arrival-choice' || q.kind === 'late-arrival');
  const lastBed = asked.find((q) => q.kind === 'last-bed');
  const open = plan.questions.filter((q) => q.kind === 'late-arrival' || q.kind === 'last-bed');

  /** Keeps an answer only when it differs from what the flights already say. */
  const answer = (nights: string[], need: Need) => {
    const others = Object.fromEntries(Object.entries(answers).filter(([night]) => !nights.includes(night)));
    const byDefault = planFor(trip, draftWith(others, choice)).nights;
    const said = nights.filter((night) => {
      const n = byDefault.find((x) => x.night === night)!;
      return n.need !== need || n.why === 'organiser' || night === lastBed?.night;
    });
    setAnswers({ ...others, ...Object.fromEntries(said.map((night) => [night, need])) });
  };

  const submit = async () => {
    const arrivalChoice = arrival ? (choice ?? (arrival.kind === 'arrival-choice' ? 'straight' : null)) : null;
    if (await save(() => api.saveNights({ answers, arrivalChoice }))) onSaved();
  };

  if (!landing || !leaving) return <p className="lead">First {travelWords(trip).add}, then we'll work out your nights.</p>;

  return (
    <>
      <h1>Where are you joining?</h1>
      <p className="lead">We've filled this in from {travelWords(trip).from}. Change anything that's wrong.</p>
      <ul className="cities">
        {trip.stops.map((stop) => {
          const nights = plan.nights.filter((n) => nightsOf(stop).includes(n.night));
          const possible = nights.filter((n) => !outside(n) || n.night in answers);
          const reason = nights.map((n) => reasonFor(trip, n, draft)).find(Boolean);
          const expanded = byNight === stop.city;
          const asksArrival = arrival && cityOn(trip, arrival.night) === stop.city;
          const asksLast = lastBed && cityOn(trip, lastBed.night) === stop.city;
          return (
            <li key={stop.city} className={summary(nights) === 'out' ? 'city-card is-out' : 'city-card'}>
              <div className="city-photo" style={{ backgroundImage: `url(${photo(stop.picture, 'card')})` }}>
                <h2>{stop.name}</h2>
                <p>
                  {shortDay(stop.checkIn)} to {shortDay(stop.checkOut)} · {count(nights.length, 'night')}
                </p>
              </div>
              <div className="city-body">
                {possible.length > 0 ? (
                  <Segments label={`Are you staying in ${stop.name}?`} name={`city-${stop.city}`} value={summary(nights)} options={NEEDS} onChange={(need) => answer(possible.map((n) => n.night), need)} />
                ) : null}
                {reason && <p className="city-reason">{reason}</p>}

                {asksArrival && (
                  <Ask<ArrivalChoice>
                    question={arrival.kind === 'late-arrival' ? `You land in ${landsAt} at ${landing.time}. What would you like?` : `You land in ${landsAt} that day. What suits you?`}
                    value={choice ?? (arrival.kind === 'arrival-choice' ? 'straight' : null)}
                    onChange={setChoice}
                    options={
                      arrival.kind === 'late-arrival'
                        ? [
                            { value: 'near', label: `A bed in ${landsAt}` },
                            { value: 'late-ride', label: 'A late ride to join you' },
                          ]
                        : [
                            { value: 'straight', label: `Straight to ${stop.name}` },
                            { value: 'rest', label: `Rest in ${landsAt} first` },
                            { value: 'near', label: `Sleep in ${landsAt}` },
                          ]
                    }
                  />
                )}
                {asksLast && (
                  <Ask<Need>
                    question={`You ${travelWords(trip).takeOff} at ${leaving.time} on ${shortDay(leaving.date)}. Keep a bed for ${shortDay(lastBed.night)} evening?`}
                    value={answers[lastBed.night] ?? null}
                    onChange={(need) => answer([lastBed.night], need)}
                    options={[
                      { value: 'in', label: 'Yes, keep it' },
                      { value: 'out', label: "No, I'll leave earlier" },
                    ]}
                  />
                )}

                {(nights.length > 1 || possible.length === 0) && (
                  <button type="button" className="text-button" aria-expanded={expanded} onClick={() => setByNight(expanded ? null : stop.city)}>
                    {possible.length === 0 ? 'I need a bed anyway' : 'Only some nights'} <ChevronDown size={16} className={expanded ? 'turned' : ''} />
                  </button>
                )}
                {expanded && (
                  <ul className="night-list">
                    {nights.map((n) => (
                      <li key={n.night}>
                        <span>{shortDay(n.night)}</span>
                        <Segments label={shortDay(n.night)} name={`night-${n.night}`} value={n.need} options={NEEDS} onChange={(need) => answer([n.night], need)} />
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </li>
          );
        })}
      </ul>
      <Problem problem={problem} />
      <FlowFoot
        label="Looks right"
        saving={saving}
        disabled={open.length > 0}
        note={open.length > 0 ? (open.some((q) => q.kind === 'late-arrival') ? 'First choose where you sleep when you land.' : `First choose about ${shortDay(open[0]!.night)}.`) : undefined}
        onClick={() => void submit()}
      />
    </>
  );
}

function Ask<T extends string>({ question, value, options, onChange }: { question: string; value: T | null; options: Option<T>[]; onChange: (value: T) => void }) {
  return (
    <div className="ask" role="group" aria-label={question}>
      <p>{question}</p>
      {options.map((o) => (
        <button key={o.value} type="button" className="chip-button" aria-pressed={value === o.value} onClick={() => onChange(o.value)}>
          {o.label}
        </button>
      ))}
    </div>
  );
}
