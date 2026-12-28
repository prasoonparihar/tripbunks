/** The last step of the owner's link and of a one-time admin link. Nothing happens until the button is pressed. */
import type { PersonView } from '../../../shared/api';
import { api } from '../../lib/api';
import { useSave } from '../../lib/hooks';
import { CityPhoto, Problem } from '../../ui';

export function BecomeAdmin({ picture, me, invite, refresh, onClose }: { picture: string; me: PersonView; invite: string | null; refresh: () => Promise<void>; onClose: (next: 'organise' | 'trip') => void }) {
  const { saving, problem, save } = useSave(refresh);
  const accept = async () => {
    if (await save(() => (invite ? api.acceptAdmin(invite) : api.becomeAdmin()))) onClose('organise');
  };
  return (
    <main className="cover">
      <CityPhoto picture={picture} className="cover-photo is-on" eager />
      <div className="cover-shade" />
      <div className="cover-body">
        <div className="glass">
          <h2>Be an admin, {me.name}?</h2>
          <p className="glass-text">Admins see everyone's flights, tickets and notes. They choose the stays, approve people and can add other admins.</p>
          {!invite && <p className="glass-text">Keep the link you opened to yourself. Anyone who has it can become an admin. The Organise tab has the link for your group.</p>}
          <Problem problem={problem} />
          <button type="button" className="button button-light" disabled={saving} onClick={() => void accept()}>
            {saving ? 'One moment…' : 'Become an admin'}
          </button>
          <p className="glass-text">
            <button type="button" className="text-button" disabled={saving} onClick={() => onClose('trip')}>
              Not now
            </button>{' '}
            <button type="button" className="text-button" disabled={saving} onClick={() => void save(() => api.leave())}>
              Not {me.name}?
            </button>
          </p>
        </div>
      </div>
    </main>
  );
}
