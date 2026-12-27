/** One question per screen: journeys, places, room. Used the first time, and again for changes. */
import { ArrowLeft, ArrowRight, X } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { isFinished, type PersonView } from '../../shared/api';
import { TOGETHER_ITEM, type TripPlan } from '../../shared/itinerary';
import { travelWords } from '../../shared/travelWords';
import { api } from '../lib/api';
import { useSave } from '../lib/hooks';
import { CityPhoto, usePlan } from '../ui';
import { Cities } from '../steps/Cities';
import { Flights } from '../steps/Flights';
import { Room } from '../steps/Room';

export const STEPS = ['flights', 'nights', 'prefs'] as const;
export type Step = (typeof STEPS)[number];
export const stepNames = (plan: TripPlan): Record<Step, string> => ({ flights: travelWords(plan).step, nights: 'Places', prefs: 'Room' });

/** What each step hands to the bar at the bottom of the screen. */
export interface StepProps {
  me: PersonView;
  refresh: () => Promise<void>;
  onSaved: () => void;
}

export function Flow({ me, start, single, refresh, onClose, onFinish }: {
  me: PersonView;
  start: Step;
  /** Only changing one thing, so go back afterwards. */
  single: boolean;
  refresh: () => Promise<void>;
  onClose: () => void;
  onFinish: () => void;
}) {
  const plan = usePlan();
  const { stops } = plan;
  const [step, setStep] = useState<Step>(start);
  const [groupFlight, setGroupFlight] = useState(false);
  const { save } = useSave(refresh);
  const index = STEPS.indexOf(step);

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'instant' });
  }, [step]);

  const saved = () => {
    // New flights can change someone's nights, so those are always checked again afterwards.
    if (single && !(step === 'flights')) return onClose();
    const next = STEPS[index + 1];
    if (single && step === 'flights') return me.steps.nights ? onClose() : setStep('nights');
    if (next) setStep(next);
    else onFinish();
  };

  const onGroupFlight = useCallback(() => {
    setGroupFlight(true);
    const prefs = me.private?.prefs;
    if (prefs && !prefs.done.includes(TOGETHER_ITEM)) void save(() => api.savePrefs({ ...prefs, done: [...prefs.done, TOGETHER_ITEM] }));
  }, [me.private?.prefs, save]);

  const props: StepProps = { me, refresh, onSaved: saved };
  return (
    <div className="flow">
      <aside className="flow-photo" aria-hidden="true">
        <CityPhoto key={step} picture={stops[index % stops.length]!.picture} />
      </aside>
      <main className="flow-main">
        <header className="flow-head">
          <button type="button" className="round-button" onClick={() => (index > 0 && !single ? setStep(STEPS[index - 1]!) : onClose())} aria-label={index > 0 && !single ? 'Back' : 'Close'}>
            {index > 0 && !single ? <ArrowLeft size={22} /> : <X size={22} />}
          </button>
          {!single && (
            <ol className="flow-steps" aria-label={`Step ${index + 1} of ${STEPS.length}`}>
              {STEPS.map((s, i) => (
                <li key={s} className={i < index ? 'is-past' : i === index ? 'is-now' : ''}>
                  <span>{stepNames(plan)[s]}</span>
                </li>
              ))}
            </ol>
          )}
          {!single && isFinished(me) === false && (
            <button type="button" className="text-button" onClick={onClose}>
              Later
            </button>
          )}
        </header>
        <div className="flow-step" key={step}>
          {step === 'flights' && <Flights {...props} onGroupFlight={onGroupFlight} />}
          {step === 'nights' && <Cities {...props} />}
          {step === 'prefs' && <Room {...props} onGroupJourney={groupFlight} />}
        </div>
      </main>
    </div>
  );
}

export function FlowFoot({ label, saving, disabled = false, note, onClick }: { label: string; saving: boolean; disabled?: boolean; note?: string | undefined; onClick?: () => void }) {
  return (
    <footer className="flow-foot">
      {note && <p>{note}</p>}
      <button className="button" type={onClick ? 'button' : 'submit'} disabled={saving || disabled} onClick={onClick}>
        {saving ? 'Saving…' : label}
        {!saving && <ArrowRight size={20} />}
      </button>
    </footer>
  );
}
