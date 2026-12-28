import { BedDouble, CalendarDays, Palmtree, SlidersHorizontal, Wallet } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { flushSync } from 'react-dom';
import { isFinished, type TripCard } from '../shared/api';
import { firstDay, lastDay } from '../shared/itinerary';
import type { CityId } from '../shared/types';
import { unreadStays } from '../shared/talk';
import { dateRange } from '../shared/words';
import { api } from './lib/api';
import { useTrip } from './lib/hooks';
import { ANY_PICTURE } from './lib/look';
import { BecomeAdmin } from './screens/joining/BecomeAdmin';
import { Cover } from './screens/joining/Cover';
import { Done } from './screens/joining/Done';
import { EditStay } from './screens/stays/EditStay';
import { EditTrip, MakeTrip, NewTrip } from './screens/organise/EditTrip';
import { Flow, STEPS, type Step } from './screens/joining/Flow';
import { Site } from './screens/organise/Site';
import { Money } from './screens/money/Money';
import { Organise } from './screens/organise/Organise';
import { Stays } from './screens/stays/Stays';
import { Trip } from './screens/trip/Trip';
import { WhosWhere } from './screens/trip/WhosWhere';
import { YourTrips } from './screens/trip/YourTrips';
import { CityPhoto, FacesOf, NewDot } from './ui';

const TABS = [
  { id: 'trip', label: 'Trip', Icon: Palmtree },
  { id: 'whos-where', label: "Who's where", Icon: CalendarDays },
  { id: 'stays', label: 'Stays', Icon: BedDouble },
  { id: 'money', label: 'Money', Icon: Wallet },
  { id: 'organise', label: 'Organise', Icon: SlidersHorizontal },
] as const;
type TabId = (typeof TABS)[number]['id'];

/** "#stays/phuket" opens the Stays tab at Phuket. */
const tabInAddress = (): TabId => TABS.find((t) => `#${t.id}` === location.hash.split('/')[0])?.id ?? 'trip';

/** "#admin/CODE" is a one-time admin link. The part after # is never sent to the server or seen by link previews. */
const inviteInAddress = (): string | null => /^#admin\/([0-9a-f]+)$/.exec(location.hash)?.[1] ?? null;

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

type View = { kind: 'tabs' } | { kind: 'flow'; step: Step; single: boolean } | { kind: 'done' } | { kind: 'edit' } | { kind: 'trips' } | { kind: 'new-trip'; copy: boolean } | { kind: 'stay'; city: CityId; stayId: string | null };

/** For a phone that opened a wrong or old link, but is signed in to other trips. */
function OtherTrips() {
  const [trips, setTrips] = useState<TripCard[]>([]);
  useEffect(() => {
    // Only a shortcut. The message above already says what went wrong.
    api.trips().then(setTrips, (error: unknown) => console.warn('Could not list trips', error));
  }, []);
  return (
    <ul className="name-pills">
      {trips
        .filter((t) => t.erasedAt === null)
        .map((t) => (
          <li key={t.id}>
            <a className="button button-light" href={`/t/${t.code}`}>
              Open {t.name}
            </a>
          </li>
        ))}
    </ul>
  );
}

export function App() {
  const [onSite, setOnSite] = useState(location.hash === '#site');
  useEffect(() => {
    const changed = () => setOnSite(location.hash === '#site');
    window.addEventListener('hashchange', changed);
    return () => window.removeEventListener('hashchange', changed);
  }, []);
  return onSite ? <Site /> : <TripSite />;
}

function TripSite() {
  const { trip, problem, refresh } = useTrip();
  const title = trip && `${trip.plan.name}, ${dateRange(firstDay(trip.plan), lastDay(trip.plan))}`;
  useEffect(() => {
    if (title) document.title = title;
  }, [title]);
  const [tab, setTab] = useState(tabInAddress);
  const [invite, setInvite] = useState(inviteInAddress);
  const [notNow, setNotNow] = useState(false);
  const [view, setViewNow] = useState<View | null>(null);
  const setView = useCallback((next: View) => blend(() => setViewNow(next)), []);

  useEffect(() => {
    const changed = () =>
      blend(() => {
        setTab(tabInAddress());
        setInvite(inviteInAddress());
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
    const undone = me && !trip?.archived && !isFinished(me) ? STEPS.find((s) => !me.steps[s]) : undefined;
    setViewNow(undone && location.hash === '' ? { kind: 'flow', step: undone, single: false } : { kind: 'tabs' });
  }

  // Once the form is open it stays open, even if the connection drops for a moment.
  const [making, setMaking] = useState(false);
  const [deleted, setDeleted] = useState(false);
  if (!making && !trip && problem?.fields.setUp) setMaking(true);

  if (!trip && making) return <MakeTrip refresh={refresh} />;
  if (deleted) return <YourTrips openId={null} onClose={null} onNew={null} />;
  if (!trip) {
    const needsLink = problem?.status === 401;
    return (
      <main className="cover">
        <CityPhoto picture={ANY_PICTURE} className="cover-photo is-on" eager />
        <div className="cover-shade" />
        {problem && (
          <div className="cover-body">
            <div className="glass">
              <h2>{needsLink ? 'You need the group link' : "This didn't load"}</h2>
              <p className="glass-text">{problem.message}</p>
              {needsLink && <OtherTrips />}
              {needsLink && (
                <p className="glass-text">
                  <a className="text-button" href="#site">
                    I run this site
                  </a>
                </p>
              )}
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

  const tabs = TABS.filter((t) => (t.id !== 'organise' || trip.admin) && (t.id !== 'money' || me?.approved));
  const open = tabs.some((t) => t.id === tab) ? tab : 'trip';
  if (!me) {
    const purpose = invite ? 'invite' : !trip.owner ? null : trip.people.some((p) => p.admin) ? 'owner' : 'set-up';
    return (
      <FacesOf plan={trip.plan} people={trip.people}>
        <Cover trip={trip} purpose={purpose} refresh={refresh} />
      </FacesOf>
    );
  }

  if (!trip.admin && (invite || (trip.owner && !notNow))) {
    return (
      <BecomeAdmin
        picture={trip.plan.stops[0]!.picture}
        me={me}
        invite={invite}
        refresh={refresh}
        onClose={(next) => {
          setNotNow(true);
          location.hash = next;
        }}
      />
    );
  }

  if (view?.kind === 'flow') {
    return (
      <FacesOf plan={trip.plan} people={trip.people}>
        <Flow key={view.step} me={me} start={view.step} single={view.single} refresh={refresh} onClose={() => setView({ kind: 'tabs' })} onFinish={() => setView({ kind: 'done' })} />
      </FacesOf>
    );
  }
  if (view?.kind === 'edit' && trip.admin) return <EditTrip trip={trip} refresh={refresh} onClose={() => setView({ kind: 'tabs' })} />;
  if (view?.kind === 'trips') return <YourTrips openId={trip.id} onClose={() => setView({ kind: 'tabs' })} onNew={me.approved ? (copy) => setView({ kind: 'new-trip', copy }) : null} />;
  if (view?.kind === 'new-trip') return <NewTrip trip={trip} copy={view.copy} onClose={() => setView({ kind: 'trips' })} />;
  if (view?.kind === 'stay') {
    return (
      <EditStay
        trip={trip}
        city={view.city}
        stayId={view.stayId}
        refresh={refresh}
        onClose={(city) => {
          location.hash = `stays/${city}`;
          setView({ kind: 'tabs' });
        }}
      />
    );
  }
  if (view?.kind === 'done') {
    return (
      <FacesOf plan={trip.plan} people={trip.people}>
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

  const hasUnread = !trip.archived && unreadStays(trip).length > 0;
  return (
    <FacesOf plan={trip.plan} people={trip.people}>
      <nav className="dock" aria-label="Main">
        {tabs.map(({ id, label, Icon }) => (
          <a key={id} href={`#${id}`} aria-current={open === id ? 'page' : undefined}>
            <Icon size={22} aria-hidden="true" />
            <span>{label}</span>
            {id === 'trip' && open !== 'trip' && trip.newUpdate && <NewDot label="new update" />}
            {id === 'stays' && hasUnread && <NewDot label="new comments" />}
          </a>
        ))}
      </nav>
      {problem && (
        <p className="banner" role="status">
          {problem.status === 0 ? "You're offline. This is the plan from when you were last connected." : problem.message}
        </p>
      )}
      <main>
        {open === 'trip' && <Trip trip={trip} me={me} refresh={refresh} onEdit={(step) => setView({ kind: 'flow', step, single: isFinished(me) })} onTrips={() => setView({ kind: 'trips' })} />}
        {open === 'whos-where' && <WhosWhere trip={trip} />}
        {open === 'stays' && <Stays key={location.hash} trip={trip} me={me} refresh={refresh} onEdit={(city, stayId) => setView({ kind: 'stay', city, stayId })} />}
        {open === 'money' && <Money trip={trip} me={me} refresh={refresh} />}
        {open === 'organise' && <Organise trip={trip} refresh={refresh} onEdit={() => setView({ kind: 'edit' })} onDeleted={() => setDeleted(true)} />}
      </main>
    </FacesOf>
  );
}
