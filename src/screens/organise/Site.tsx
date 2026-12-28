/** The site owner's page, at /#site: every trip's link, the version, backups and restoring one. */
import { ArrowRight } from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import { MAX_BACKUP_BYTES } from '../../../shared/backup';
import type { SiteState } from '../../../shared/api';
import { version } from '../../../package.json';
import { api } from '../../lib/api';
import { useSave } from '../../lib/hooks';
import { Field, Problem } from '../../ui';

const RELEASES = 'https://github.com/prasoonparihar/tripbunks/releases';
const nothingToRefresh = async () => {};

export function Site() {
  const [site, setSite] = useState<SiteState | null>(null);
  const [looked, setLooked] = useState(false);
  useEffect(() => {
    // Someone who typed the password in the last hour goes straight in. Anyone else gets the form, which says what is wrong if they try.
    api.site.look().then(setSite, (error: unknown) => console.info('Not signed in as the owner', error)).finally(() => setLooked(true));
  }, []);
  if (!looked) return <main className="page trip-form" aria-busy="true" />;
  return (
    <main className="page trip-form">
      <h1>Your site</h1>
      {site ? <Inside site={site} onChange={setSite} /> : <Password onEnter={setSite} />}
      <p className="hint site-version">
        TripBunks {version}.{' '}
        <a href={RELEASES} target="_blank" rel="noreferrer">
          See what's new
        </a>
      </p>
    </main>
  );
}

function Password({ onEnter }: { onEnter: (site: SiteState) => void }) {
  const [password, setPassword] = useState('');
  const { saving, problem, clear, save } = useSave(nothingToRefresh);
  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    void save(async () => onEnter(await api.site.enter(password)));
  };
  return (
    <form className="card" onSubmit={onSubmit}>
      <Field label="Setup password" hint="Chosen when this site was put online." error={problem?.fields.password}>
        <input type="password" required autoComplete="current-password" value={password} onChange={(e) => { clear(); setPassword(e.target.value); }} />
      </Field>
      {!problem?.fields.password && <Problem problem={problem} />}
      <button className="button" disabled={saving || password === ''}>
        {saving ? 'One moment…' : 'Continue'}
      </button>
      <p className="hint">Only here for a trip? Ask whoever invited you for the group link.</p>
    </form>
  );
}

function Inside({ site, onChange }: { site: SiteState; onChange: (site: SiteState) => void }) {
  if (site.trips.length === 0) {
    return (
      <>
        <section className="card" aria-labelledby="start-title">
          <h2 id="start-title">Make your first trip</h2>
          <p className="hint">You choose the places and dates, and get a link to send to your friends.</p>
          <a className="button" href={`/t/${site.code}`}>
            Make a trip
          </a>
        </section>
        <Restore onDone={async () => onChange(await api.site.look())} />
      </>
    );
  }
  return (
    <>
      <section aria-labelledby="all-title">
        <h2 id="all-title">Every trip on this site</h2>
        <p className="hint">Open one within the hour to become its admin, or to choose a new PIN if you forgot yours.</p>
        <ul className="trip-list">
          {site.trips.map((t) => (
            <li key={t.id}>
              <a href={`/t/${t.code}`}>
                <span>
                  <strong>{t.name}</strong>
                  {t.archived && <small>Archived</small>}
                </span>
                <ArrowRight size={18} aria-hidden="true" />
              </a>
            </li>
          ))}
        </ul>
      </section>
      <Download />
    </>
  );
}

function Download() {
  const { saving, problem, save } = useSave(nothingToRefresh);
  const download = async () => {
    const file = new Blob([JSON.stringify(await api.site.backup())], { type: 'application/json' });
    const link = document.createElement('a');
    link.href = URL.createObjectURL(file);
    link.download = `tripbunks-backup-${new Date().toISOString().slice(0, 10)}.json`;
    link.click();
    // Safari starts the download a moment after the click.
    setTimeout(() => URL.revokeObjectURL(link.href), 60_000);
  };
  return (
    <section className="card" aria-labelledby="backup-title">
      <h2 id="backup-title">Backup</h2>
      <p className="hint">One file with every trip. It holds everyone's names, flights, notes and booking details, so keep it private. PINs and ticket files are not in it.</p>
      <Problem problem={problem} />
      <button type="button" className="button" disabled={saving} onClick={() => void save(download)}>
        {saving ? 'One moment…' : 'Download a backup'}
      </button>
    </section>
  );
}

function Restore({ onDone }: { onDone: () => Promise<void> }) {
  const { saving, problem, clear, save } = useSave(onDone);
  const [file, setFile] = useState<File | null>(null);
  const tooBig = file !== null && file.size > MAX_BACKUP_BYTES;
  return (
    <section className="card" aria-labelledby="restore-title">
      <h2 id="restore-title">Or restore a backup</h2>
      <p className="hint">Trips get new links. Everyone who had a PIN needs a code from their trip's admin to choose a new one. Ticket files have to be added again.</p>
      <Field label="Backup file" error={tooBig ? 'That file is too big to be a TripBunks backup.' : undefined}>
        <input type="file" accept=".json,application/json" onChange={(e) => { clear(); setFile(e.target.files?.[0] ?? null); }} />
      </Field>
      <Problem problem={problem} />
      <button type="button" className="button button-quiet" disabled={saving || !file || tooBig} onClick={() => void save(() => api.site.restore(file!))}>
        {saving ? 'Restoring…' : 'Restore'}
      </button>
    </section>
  );
}
