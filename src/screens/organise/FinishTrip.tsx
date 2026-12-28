/** For admins: the group link, and what to do with a trip once it is over. */
import { useState, type FormEvent } from 'react';
import type { TripState } from '../../../shared/api';
import { api } from '../../lib/api';
import { useSave } from '../../lib/hooks';
import { Field, Problem, Share } from '../../ui';

type Refresh = () => Promise<void>;

export function GroupLink({ link, refresh }: { link: string; refresh: Refresh }) {
  const { saving, problem, save } = useSave(refresh);
  const [asking, setAsking] = useState(false);
  const change = async () => {
    if (await save(() => api.organise.changeLink())) setAsking(false);
  };
  return (
    <section className="card" aria-labelledby="link-title">
      <h2 id="link-title">Group link</h2>
      <Share message={`${location.origin}/t/${link}`} />
      {asking ? (
        <div className="note" role="group" aria-label="Change the group link">
          <p>The old link stops working for anyone new. Phones that are already signed in carry on. You'll have to send the new link to anyone who hasn't joined yet.</p>
          <div className="button-row">
            <button type="button" className="button" disabled={saving} onClick={() => void change()}>
              Change the link
            </button>
            <button type="button" className="button button-quiet" disabled={saving} onClick={() => setAsking(false)}>
              Cancel
            </button>
          </div>
        </div>
      ) : (
        <button type="button" className="text-button" onClick={() => setAsking(true)}>
          Has it reached the wrong person?
        </button>
      )}
      <Problem problem={problem} />
    </section>
  );
}

export function FinishTrip({ trip, refresh, onDeleted }: { trip: TripState; refresh: Refresh; onDeleted: () => void }) {
  const { saving, problem, clear, save } = useSave(refresh);
  const [deleting, setDeleting] = useState(false);
  const [name, setName] = useState('');
  // The trip is gone once this works, so there is nothing to refresh.
  const erase = useSave(async () => {});
  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (await erase.save(() => api.organise.deleteTrip(name))) onDeleted();
  };
  return (
    <section className="card" aria-labelledby="finish-title">
      <h2 id="finish-title">{trip.archived ? 'This trip is archived' : 'When the trip is over'}</h2>
      <p className="hint">{trip.archived ? 'Everyone can read it, and nobody can change it.' : 'Archive it to keep it as it is. Everyone can still read it, and nobody can change it.'}</p>
      <button type="button" className="button button-quiet" disabled={saving} onClick={() => void save(() => api.organise.archive(!trip.archived))}>
        {trip.archived ? 'Open it again' : 'Archive the trip'}
      </button>
      <Problem problem={problem} />
      {deleting ? (
        <form className="note" aria-label="Delete the trip" onSubmit={(e) => void onSubmit(e)}>
          <p>This closes the trip for everyone at once. You can undo it for 7 days from "Your trips" on this phone. After that, every answer, note, vote and ticket on it is erased.</p>
          <Field label={`Type "${trip.plan.name}" to delete it`} error={erase.problem?.fields.name}>
            <input value={name} autoComplete="off" onChange={(e) => { erase.clear(); setName(e.target.value); }} />
          </Field>
          <div className="button-row">
            <button className="button" disabled={erase.saving || name.trim() === ''}>
              Delete the trip
            </button>
            <button type="button" className="button button-quiet" disabled={erase.saving} onClick={() => setDeleting(false)}>
              Cancel
            </button>
          </div>
          {!erase.problem?.fields.name && <Problem problem={erase.problem} />}
        </form>
      ) : (
        <button type="button" className="text-button" onClick={() => { clear(); setDeleting(true); }}>
          Delete the trip
        </button>
      )}
      <p className="hint">
        Do you run this site? <a href="#site">Backups and version</a>
      </p>
    </section>
  );
}
