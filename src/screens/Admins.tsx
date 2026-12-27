/** Who runs the trip, and what they changed. */
import { useState } from 'react';
import type { Activity, PersonView, TripState } from '../../shared/api';
import { adminMessage } from '../../shared/message';
import { api, groupCode } from '../lib/api';
import { useSave } from '../lib/hooks';
import { Avatar, Field, Problem, Share } from '../ui';

type Refresh = () => Promise<void>;

export function Admins({ trip, refresh }: { trip: TripState; refresh: Refresh }) {
  const { saving, problem, save } = useSave(refresh);
  const [picked, setPicked] = useState('');
  /** The server never shows a link again, so it stays here until the page is closed. */
  const [made, setMade] = useState<{ person: PersonView; code: string } | null>(null);
  const admins = trip.people.filter((p) => p.admin);
  const could = trip.people.filter((p) => !p.admin && p.approved && p.claimed && !p.resetting);
  const makeLink = async (person: PersonView) => {
    await save(async () => setMade({ person, code: (await api.organise.admins.invite(person.id)).code }));
    setPicked('');
  };
  return (
    <section className="card" aria-labelledby="admins-title">
      <h2 id="admins-title">Admins</h2>
      <ul className="admins">
        {admins.map((p) => (
          <li key={p.id}>
            <Admin person={p} isMe={p.id === trip.me} isLast={admins.length === 1} refresh={refresh} />
          </li>
        ))}
      </ul>
      {could.length > 0 ? (
        <>
          <Field label="Add an admin" hint="they can see and change everything you can">
            <select value={picked} disabled={saving} onChange={(e) => setPicked(e.target.value)}>
              <option value="">Choose</option>
              {could.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </Field>
          {picked && (
            <button type="button" className="button" disabled={saving} onClick={() => void makeLink(could.find((p) => p.id === picked)!)}>
              Make a link for {could.find((p) => p.id === picked)?.name}
            </button>
          )}
        </>
      ) : (
        <p className="hint">You can add someone once they have picked their name and set a PIN.</p>
      )}
      <Problem problem={problem} />
      {made && (
        <div className="note" role="group" aria-label="Admin link">
          <p>{made.person.id === trip.me ? 'Open this on your other device.' : `Send this to ${made.person.name}, not to the group.`} You won't see it again.</p>
          <Share message={adminMessage(trip.plan, `${location.origin}/t/${trip.link ?? groupCode()}#admin/${made.code}`, made.person.name)} />
        </div>
      )}
      <button type="button" className="text-button" disabled={saving} onClick={() => void makeLink(trip.people.find((p) => p.id === trip.me)!)}>
        Use another device
      </button>
    </section>
  );
}

function Admin({ person, isMe, isLast, refresh }: { person: PersonView; isMe: boolean; isLast: boolean; refresh: Refresh }) {
  const { saving, problem, save } = useSave(refresh);
  const [confirming, setConfirming] = useState(false);
  return (
    <>
      <div className="admin-row">
        <Avatar id={person.id} size={30} />
        <strong>
          {person.name}
          {isMe && ' (you)'}
        </strong>
        {!isLast && !confirming && (
          <button type="button" className="text-button" aria-label={isMe ? 'Stop being an admin' : `Remove ${person.name} as an admin`} onClick={() => setConfirming(true)}>
            {isMe ? 'Stop' : 'Remove'}
          </button>
        )}
      </div>
      {confirming && (
        <div className="note">
          <p>{isMe ? 'You will lose the Organise tab on all your devices.' : `${person.name} loses the Organise tab at once, on all their devices.`} Trip answers stay.</p>
          <div className="button-row">
            <button type="button" className="button" disabled={saving} onClick={() => void save(() => api.organise.admins.remove(person.id))}>
              {isMe ? 'Stop being an admin' : `Remove ${person.name} as an admin`}
            </button>
            <button type="button" className="button button-quiet" disabled={saving} onClick={() => setConfirming(false)}>
              Cancel
            </button>
          </div>
        </div>
      )}
      <Problem problem={problem} />
    </>
  );
}

const when = (at: number) => new Date(at).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

/** Fetched each time it is opened, so it doesn't slow down everything else. */
export function Changes() {
  const [lines, setLines] = useState<Activity[] | null>(null);
  const { problem, save } = useSave(async () => {});
  return (
    <section className="card">
      <details onToggle={(e) => void (e.currentTarget.open && save(async () => setLines(await api.organise.activity())))}>
        <summary>What admins changed</summary>
        {lines?.length === 0 && <p className="hint">Nothing yet.</p>}
        <ul className="changes">
          {lines?.map((l) => (
            <li key={l.id}>
              <strong>{l.who}</strong> {l.what}
              <small>{when(l.at)}</small>
            </li>
          ))}
        </ul>
        <Problem problem={problem} />
      </details>
    </section>
  );
}
