import { BedDouble, CalendarDays, Palmtree, SlidersHorizontal } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { flushSync } from 'react-dom';
import { isFinished } from '../shared/api';
import { useTrip } from './lib/hooks';
import { Cover } from './screens/Cover';
import { Done } from './screens/Done';
import { Flow, STEPS, type Step } from './screens/Flow';
import { Organise } from './screens/Organise';
import { Stays } from './screens/Stays';
import { Trip } from './screens/Trip';
import { WhosWhere } from './screens/WhosWhere';
import { CityPhoto, FacesOf } from './ui';

const TABS = [
  { id: 'trip', label: 'Trip', Icon: Palmtree },
  { id: 'whos-where', label: "Who's where", Icon: CalendarDays },
  { id: 'stays', label: 'Stays', Icon: BedDouble },
  { id: 'organise', label: 'Organise', Icon: SlidersHorizontal },
] as const;
type TabId = (typeof TABS)[number]['id'];

/** "#stays/phuket" opens the Stays tab at Phuket. */
const tabInAddress = (): TabId => TABS.find((t) => `#${t.id}` === location.hash.split('/')[0])?.id ?? 'trip';

/** Lets the browser blend from one screen to the next, where it can. */
function blend(change: () => void): void {
  if (!document.startViewTransition || matchMedia('(prefers-reduced-motion: reduce)').matches) return change();
  const blending = document.startViewTransition(() => flushSync(change));
  // A quick second tap cuts the first blend short. The screen has still changed, so there is nothing to report.
  const cutShort = (reason: unknown) => {
    if (!(reason instanceof DOMException)) throw reason;
  };
  blending.ready.catch(cutShort);
  blending.finished.catch(cutShort);
}

type View = { kind: 'tabs' } | { kind: 'flow'; step: Step; single: boolean } | { kind: 'done' };

export function App() {
  const { trip, problem, refresh } = useTrip();
  const [tab, setTab] = useState(tabInAddress);
  const [view, setViewNow] = useState<View | null>(null);
  const setView = useCallback((next: View) => blend(() => setViewNow(next)), []);

  useEffect(() => {
    const changed = () =>
      blend(() => {
        setTab(tabInAddress());
        window.scrollTo({ top: 0, behavior: 'instant' });
      });
    window.addEventListener('hashchange', changed);
    return () => window.removeEventListener('hashchange', changed);
  }, []);

  const me = trip?.people.find((p) => p.id === trip.me);
  const myId = me?.id;
  const [seen, setSeen] = useState<string | undefined>(undefined);
  if (myId !== seen) {
    // Someone has just signed in or out: start them in the right place.
    setSeen(myId);
    const undone = me && !isFinished(me) ? STEPS.find((s) => !me.steps[s]) : undefined;
    setViewNow(undone && location.hash === '' ? { kind: 'flow', step: undone, single: false } : { kind: 'tabs' });
  }

  if (!trip) {
    const needsLink = problem?.status === 401;
    return (
      <main className="cover">
        <CityPhoto city="bangkok" className="cover-photo is-on" eager />
        <div className="cover-shade" />
        {problem && (
          <div className="cover-body">
            <div className="glass">
              <h2>{needsLink ? 'You need the group link' : "This didn't load"}</h2>
              <p className="glass-text">{problem.message}</p>
              {!needsLink && (
                <button type="button" className="button button-light" onClick={() => void refresh()}>
                  Try again
                </button>
              )}
            </div>
          </div>
        )}
      </main>
    );
  }

  const tabs = TABS.filter((t) => t.id !== 'organise' || trip.organiser);
  const open = tabs.some((t) => t.id === tab) ? tab : 'trip';
  // The organiser can use their tab without picking a name.
  if (!me && !(trip.organiser && open === 'organise')) {
    return (
      <FacesOf people={trip.people}>
        <Cover trip={trip} refresh={refresh} />
        {trip.organiser && (
          <a className="organiser-link" href="#organise">
            <SlidersHorizontal size={16} /> Organise
          </a>
        )}
      </FacesOf>
    );
  }

  if (me && view?.kind === 'flow') {
    return (
      <FacesOf people={trip.people}>
        <Flow key={view.step} me={me} start={view.step} single={view.single} refresh={refresh} onClose={() => setView({ kind: 'tabs' })} onFinish={() => setView({ kind: 'done' })} />
      </FacesOf>
    );
  }
  if (me && view?.kind === 'done') {
    return (
      <FacesOf people={trip.people}>
        <Done
          me={me}
          trip={trip}
          onClose={(next) => {
            location.hash = next;
            setView({ kind: 'tabs' });
          }}
        />
      </FacesOf>
    );
  }

  return (
    <FacesOf people={trip.people}>
      <nav className="dock" aria-label="Main">
        {tabs.map(({ id, label, Icon }) => (
          <a key={id} href={`#${id}`} aria-current={open === id ? 'page' : undefined}>
            <Icon size={22} aria-hidden="true" />
            <span>{label}</span>
          </a>
        ))}
      </nav>
      {problem && (
        <p className="banner" role="status">
          {problem.status === 0 ? "You're offline. This is the plan from when you were last connected." : problem.message}
        </p>
      )}
      <main>
        {open === 'trip' && me && <Trip trip={trip} me={me} refresh={refresh} onEdit={(step) => setView({ kind: 'flow', step, single: isFinished(me) })} />}
        {open === 'whos-where' && <WhosWhere trip={trip} />}
        {open === 'stays' && me && <Stays key={location.hash} trip={trip} me={me} refresh={refresh} />}
        {open === 'organise' && <Organise trip={trip} refresh={refresh} />}
      </main>
    </FacesOf>
  );
}
