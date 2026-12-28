/** The first thing everyone sees: the places as a story, and names to tap. */
import { ArrowLeft, Plus } from 'lucide-react';
import { useRef, useState, type FormEvent } from 'react';
import { isReady, type JoinAs, type PersonView, type TripState } from '../../../shared/api';
import { approvedOnly, planFor } from '../../../shared/beds';
import { firstDay, nightsOf, type Stop } from '../../../shared/itinerary';
import { count, longDay, monthOf, shortDay } from '../../../shared/words';
import { api } from '../../lib/api';
import { useSave } from '../../lib/hooks';
import { Avatar, AvatarStack, CityPhoto, PinInput, Problem } from '../../ui';

type Picked = PersonView | 'new';

/** What signing in is for, when a special link brought them here. */
export type Purpose = 'set-up' | 'owner' | 'invite' | null;
const PURPOSE = {
  'set-up': "Set up your trip. Pick your name, or add yourself, and you'll be the first admin.",
  owner: "You opened the owner's link. Sign in as yourself to be an admin.",
  invite: 'Sign in as yourself to accept your admin link.',
} as const;

export function Cover({ trip, purpose, refresh }: { trip: TripState; purpose: Purpose; refresh: () => Promise<void> }) {
  const [slide, setSlide] = useState(0);
  const [picked, setPicked] = useState<Picked | null>(null);
  const [joining, setJoining] = useState<JoinAs | null>(null);
  const { saving, problem, save } = useSave(refresh);
  const pick = (next: Picked | null, as: JoinAs | null = null) => {
    setPicked(next);
    setJoining(as);
  };
  /** Straight in if a place is kept for them. Otherwise they say which name is theirs. */
  const joinAs = (who: JoinAs) => {
    if (who.here) void save(() => api.join(who.from, null));
    else pick(trip.people.find((p) => !p.claimed && p.name.toLowerCase() === who.name.toLowerCase()) ?? 'new', who);
  };
  const { stops } = trip.plan;
  const stop = stops[slide] ?? stops[0]!;
  const there = (city: Stop) => approvedOnly(trip.people).filter((p) => planFor(trip.plan, p).nights.some((n) => n.need !== 'out' && n.city === city.city)).map((p) => p.id);

  return (
    <main className={picked ? 'cover is-paused' : 'cover'}>
      {stops.map((s, i) => (
        <CityPhoto key={s.city} picture={s.picture} className={i === slide ? 'cover-photo is-on' : 'cover-photo'} eager={i === 0} />
      ))}
      <div className="cover-shade" />

      <div className="cover-top">
        <div className="story-bars" role="group" aria-label="Places">
          {stops.map((s, i) => (
            <button key={s.city} type="button" className={i < slide ? 'is-past' : i === slide ? 'is-now' : ''} aria-label={s.name} aria-pressed={i === slide} onClick={() => setSlide(i)}>
              <span key={`${s.city}-${slide}`} onAnimationEnd={() => setSlide((slide + 1) % stops.length)} />
            </button>
          ))}
        </div>
        <p className="cover-brand">{trip.plan.name}, {monthOf(firstDay(trip.plan))}</p>
      </div>

      <div className="cover-body">
        <header key={stop.city} className="cover-title">
          <h1>{stop.name}</h1>
          <p>
            {shortDay(stop.checkIn)} to {longDay(stop.checkOut)}, {count(nightsOf(stop).length, 'night')}
          </p>
          <p className="cover-people">
            <AvatarStack ids={there(stop)} size={34} />
            <span>{count(there(stop).length, 'person', 'people')} so far</span>
          </p>
        </header>

        <div className="glass">
          {!isReady(trip.people) && !trip.owner ? (
            <>
              <h2>This trip isn't ready yet</h2>
              <p className="glass-text">Whoever is setting it up has to finish first. Try this link again later.</p>
            </>
          ) : picked ? (
            <Enter key={picked === 'new' ? 'new' : picked.id} picked={picked === 'new' ? picked : (trip.people.find((p) => p.id === picked.id) ?? picked)} owner={trip.owner} joinAs={joining} back={() => pick(null)} refresh={refresh} />
          ) : (
            <>
              <h2>Who are you?</h2>
              {trip.joinAs.map((j) => (
                <button key={j.from} type="button" className="button button-light" disabled={saving} onClick={() => joinAs(j)}>
                  Join as {j.name}
                </button>
              ))}
              <Problem problem={problem} />
              {trip.joinAs.length > 0 && <p className="glass-text">You're signed in on this phone. Not you? Pick your name.</p>}
              {purpose && <p className="glass-text">{PURPOSE[purpose]}</p>}
              <ul className="name-pills">
                {trip.people.map((p) => (
                  <li key={p.id}>
                    <button type="button" onClick={() => pick(p)}>
                      <Avatar id={p.id} size={26} />
                      {p.name}
                    </button>
                  </li>
                ))}
                <li>
                  <button type="button" onClick={() => pick('new')}>
                    <span className="avatar avatar-more" style={{ width: 26, height: 26 }}>
                      <Plus size={16} />
                    </span>
                    Someone else
                  </button>
                </li>
              </ul>
            </>
          )}
        </div>
      </div>
    </main>
  );
}

function Enter({ picked, owner, joinAs, back, refresh }: { picked: Picked; owner: boolean; /** Who they already are on this phone, if that could be them. */ joinAs: JoinAs | null; back: () => void; refresh: () => Promise<void> }) {
  const [name, setName] = useState(joinAs?.name ?? '');
  const [pinInstead, setPinInstead] = useState(false);
  const joining = pinInstead ? null : joinAs;
  const [pin, setPin] = useState('');
  const [code, setCode] = useState('');
  const box = useRef<HTMLInputElement>(null);
  const { saving, problem, clear, save } = useSave(refresh);
  /** Whoever has the owner's link may choose a new PIN, so the only admin can't be locked out for good. */
  const [replacing, setReplacing] = useState(false);
  const resetting = picked !== 'new' && picked.resetting && !replacing;
  const returning = picked !== 'new' && picked.claimed && !resetting && !replacing;
  const ready = (joining !== null || pin.length === 4) && (picked !== 'new' || name.trim() !== '') && (!resetting || code.trim() !== '');

  const enter = async (withPin: string) => {
    if (joining) return void (await save(() => api.join(joining.from, picked === 'new' ? { name } : { personId: picked.id })));
    if (await save(() => api.claim(picked === 'new' ? { name } : { personId: picked.id, ...(resetting ? { code } : {}), ...(replacing ? { replacePin: true } : {}) }, withPin))) return;
    setPin('');
    box.current?.focus();
  };

  return (
    <form
      onSubmit={(e: FormEvent) => {
        e.preventDefault();
        if (ready) void enter(pin);
      }}
    >
      <div className="glass-head">
        <button type="button" className="round-button" onClick={back} aria-label="Back to names">
          <ArrowLeft size={20} />
        </button>
        <h2>{picked === 'new' ? 'Add yourself' : returning ? `Welcome back, ${picked.name}` : `Hi ${picked.name}`}</h2>
      </div>
      {picked === 'new' && (
        <label className="glass-field">
          <span>Your name</span>
          <input autoFocus required maxLength={24} autoComplete="given-name" value={name} onChange={(e) => setName(e.target.value)} />
        </label>
      )}
      {resetting && (
        <label className="glass-field">
          <span>Code from an admin</span>
          <input required maxLength={20} autoComplete="off" autoCapitalize="characters" spellCheck={false} value={code} onChange={(e) => setCode(e.target.value)} />
        </label>
      )}
      {joining && <p className="glass-text">You keep the PIN you already use as {joining.name}.</p>}
      {!joining && <p className="glass-text">{returning ? 'Enter your 4-digit PIN.' : resetting ? 'Your PIN was reset. Enter the code, then pick a new 4-digit PIN.' : 'Pick a 4-digit PIN, so only you can change your details.'}</p>}
      {!joining && <PinInput
        inputRef={box}
        label={returning ? 'Your 4-digit PIN' : 'Choose a 4-digit PIN'}
        value={pin}
        onChange={(next) => {
          clear();
          setPin(next);
          if (returning && next.length === 4 && !saving) void enter(next);
        }}
      />}
      <Problem problem={problem} />
      <button className="button button-light" disabled={!ready || saving}>
        {saving ? 'One moment…' : returning ? 'Open my trip' : joining ? 'Join' : "Let's go"}
      </button>
      {joining && (
        <p className="glass-text">
          <button type="button" className="text-button" onClick={() => { clear(); setPinInstead(true); if (picked === 'new') setName(''); }}>
            I'm not {joining.name}
          </button>
        </p>
      )}
      {(returning || resetting) && owner ? (
        <p className="glass-text">
          <button type="button" className="text-button" onClick={() => { clear(); setPin(''); setReplacing(true); }}>
            {resetting ? 'No code?' : 'Forgotten it?'} Choose a new PIN
          </button>
        </p>
      ) : (
        returning && <p className="glass-text">Forgotten it? An admin can reset it.</p>
      )}
    </form>
  );
}
