/** Every trip this phone can open, and starting another one. */
import { ArrowRight, Copy, Plus, X } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import type { TripCard } from '../../../shared/api';
import { dateRange, longDay } from '../../../shared/words';
import { api } from '../../lib/api';
import { useSave } from '../../lib/hooks';
import { photo } from '../../lib/look';
import { Problem } from '../../ui';

const dayOf = (at: number): string => new Date(at).toISOString().slice(0, 10);

export function YourTrips({ openId, onClose, onNew }: {
  /** The trip that is open now. Null when none is. */
  openId: string | null;
  onClose: (() => void) | null;
  /** Starts a new trip, blank or from the open one. Null for people who can't. */
  onNew: ((copy: boolean) => void) | null;
}) {
  const [trips, setTrips] = useState<TripCard[] | null>(null);
  const load = useCallback(async () => setTrips(await api.trips()), []);
  const { problem, save } = useSave(load);
  useEffect(() => {
    void save(async () => {});
  }, [save]);
  const here = trips?.filter((t) => t.erasedAt === null && !t.archived) ?? [];
  const archived = trips?.filter((t) => t.erasedAt === null && t.archived) ?? [];
  const deleted = trips?.filter((t) => t.erasedAt !== null) ?? [];
  return (
    <main className="page trip-form">
      {onClose && (
        <button type="button" className="round-button" aria-label="Close" onClick={onClose}>
          <X size={22} />
        </button>
      )}
      <h1>Your trips</h1>
      <Problem problem={problem} />
      {trips && (
        <>
          <TripList trips={here} openId={openId} />
          <p className="hint">Missing a trip? Open its link once on this phone.</p>
          {onNew ? (
            <section className="card" aria-labelledby="new-title">
              <h2 id="new-title">Start another trip</h2>
              <p className="hint">You'll be its admin. Friends you bring keep their PIN, and nobody else on this trip is told.</p>
              <div className="button-row">
                <button type="button" className="button" onClick={() => onNew(false)}>
                  <Plus size={18} aria-hidden="true" /> New trip
                </button>
                <button type="button" className="button button-quiet" onClick={() => onNew(true)}>
                  <Copy size={18} aria-hidden="true" /> Copy this trip
                </button>
              </div>
            </section>
          ) : (
            here.length > 0 && <p className="hint">To start another trip, open one you are approved on.</p>
          )}
          {archived.length > 0 && (
            <>
              <h2>Archived</h2>
              <TripList trips={archived} openId={openId} />
            </>
          )}
          {deleted.length > 0 && (
            <section className="card hidden-stays" aria-labelledby="deleted-title">
              <h2 id="deleted-title">Deleted</h2>
              <ul>
                {deleted.map((t) => (
                  <li key={t.id}>
                    <span>
                      {t.name}
                      <br />
                      <small className="hint">Erased for good after {longDay(dayOf(t.erasedAt!))}</small>
                    </span>
                    <button type="button" className="text-button" aria-label={`Undo deleting ${t.name}`} onClick={() => void save(() => api.undoDelete(t.id))}>
                      Undo
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </>
      )}
    </main>
  );
}

function TripList({ trips, openId }: { trips: TripCard[]; openId: string | null }) {
  return (
    <ul className="trip-list">
      {trips.map((t) => (
        <li key={t.id}>
          <a href={`/t/${t.code}`} aria-current={t.id === openId ? 'true' : undefined}>
            <img src={photo(t.picture, 'card')} alt="" />
            <span>
              <strong>{t.name}</strong>
              <small>
                {dateRange(t.first, t.last)} · {t.me}
                {t.admin && ', admin'}
              </small>
            </span>
            {t.id === openId ? <small>Open now</small> : <ArrowRight size={18} aria-hidden="true" />}
          </a>
        </li>
      ))}
    </ul>
  );
}
