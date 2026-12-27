import { BedDouble, BedSingle, KeyRound } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { MAX_NOTE } from '../../shared/api';
import type { Sharing } from '../../shared/types';
import { api } from '../lib/api';
import { useSave } from '../lib/hooks';
import { FlowFoot, type StepProps } from '../screens/Flow';
import { Problem } from '../ui';

const OPTIONS = [
  { value: 'double', label: 'Happy to share', hint: 'Two to a double bed', Icon: BedDouble },
  { value: 'own-bed', label: 'My own bed', hint: 'Sharing a room is fine', Icon: BedSingle },
  { value: 'own-room', label: 'My own room', hint: 'May cost more', Icon: KeyRound },
] as const satisfies readonly { value: Sharing; label: string; hint: string; Icon: unknown }[];

export function Room({ me, refresh, onSaved, phuketFlight }: StepProps & { phuketFlight: boolean }) {
  const saved = me.private?.prefs;
  const [sharing, setSharing] = useState<Sharing | null>(saved?.sharing ?? null);
  const [note, setNote] = useState(saved?.note ?? '');
  const { saving, problem, save } = useSave(refresh);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!sharing) return;
    const ticks = { passport: saved?.passport ?? false, visa: saved?.visa ?? false, arrivalCard: saved?.arrivalCard ?? false, phuketFlight: (saved?.phuketFlight ?? false) || phuketFlight };
    if (await save(() => api.savePrefs({ sharing, note, ...ticks }))) onSaved();
  };

  return (
    <form onSubmit={(e) => void submit(e)}>
      <h1>How do you like to sleep?</h1>
      <p className="lead">Most villas have double beds, so this helps us pick well.</p>
      <fieldset className="rooms">
        <legend className="sr-only">How do you like to sleep?</legend>
        {OPTIONS.map(({ value, label, hint, Icon }) => (
          <label key={value}>
            <input type="radio" name="sharing" checked={sharing === value} onChange={() => setSharing(value)} />
            <span className="room">
              <Icon size={30} strokeWidth={1.6} />
              <strong>{label}</strong>
              <span>{hint}</span>
            </span>
          </label>
        ))}
      </fieldset>
      <label className="field">
        <span className="field-label">
          Anything else? <small>Only the organiser sees this</small>
        </span>
        <textarea rows={3} maxLength={MAX_NOTE} value={note} placeholder="Sharing with Rohan, light sleeper…" onChange={(e) => setNote(e.target.value)} />
      </label>
      <Problem problem={problem} />
      <FlowFoot label={me.steps.prefs ? 'Save' : 'Finish'} saving={saving} disabled={sharing === null} note={sharing === null ? 'Pick one to finish.' : undefined} />
    </form>
  );
}
