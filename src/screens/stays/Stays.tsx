/** One city at a time: photos, the price each, and a one-tap vote. */
import { BedDouble, BedSingle, Check, ExternalLink, EyeOff, Heart, Pencil, Plus, ThumbsDown, ThumbsUp, TriangleAlert, Users } from 'lucide-react';
import { useState } from 'react';
import type { PersonView, StopState, TripState } from '../../../shared/api';
import { bedsFor, headcounts, planFor } from '../../../shared/beds';
import { MAX_STAYS, mayEdit } from '../../../shared/stay';
import { nightsOf, stopFor, type TripPlan } from '../../../shared/itinerary';
import type { CityId, Stay, VoteValue } from '../../../shared/types';
import { unreadStays } from '../../../shared/talk';
import { bedPlan, countVotes, openVotes, stayCost, stayWarnings, type Tally } from '../../../shared/trip';
import { formatMoney } from '../../../shared/money';
import { count, longDay, overNights, shortDay } from '../../../shared/words';
import { api } from '../../lib/api';
import { useSave } from '../../lib/hooks';
import { stayPhoto } from '../../lib/look';
import { AvatarStack, Money, NewDot, Problem, tone } from '../../ui';
import { Booked } from './Booked';
import { Comments } from './Comments';

export const startCounts = (stops: StopState[]) => Object.fromEntries(stops.map((s) => [s.city, s.startCount])) as Record<CityId, number>;

const cityInAddress = (plan: TripPlan): CityId | undefined => plan.stops.find((s) => s.city === location.hash.split('/')[1])?.city;

export function Stays({ trip, me, refresh, onEdit }: {
  trip: TripState;
  me: PersonView;
  refresh: () => Promise<void>;
  /** Opens the form, with no stay to add a new one. */
  onEdit: (city: CityId, stayId: string | null) => void;
}) {
  const { plan } = trip;
  const mine = new Set(planFor(plan, me).nights.filter((n) => n.need !== 'out').map((n) => n.city));
  const isBooked = (city: CityId) => trip.stops.some((s) => s.city === city && s.bookedCount !== null && s.chosenStayId !== null);
  // Start where there is still something to decide.
  const [city, setCity] = useState<CityId>(() => cityInAddress(plan) ?? openVotes(plan, me, trip)[0]?.city ?? plan.stops.find((s) => mine.has(s.city))?.city ?? plan.stops[0]!.city);

  const stop = stopFor(plan, city);
  const state = trip.stops.find((s) => s.city === city)!;
  const beds = bedsFor(plan, city, headcounts(plan, trip.people, startCounts(trip.stops)));
  const votes = countVotes(plan, city, trip.stays, trip.votes, trip.people);
  const stays = trip.stays.filter((s) => s.city === city);
  const unread = new Set(unreadStays(trip).map((s) => s.city));
  const booked = isBooked(city) ? trip.stays.find((s) => s.id === state.chosenStayId) : undefined;

  return (
    <div className="page">
      <h1>Where we stay</h1>
      <div className="switch" role="group" aria-label="Choose a place">
        {plan.stops.map((s) => (
          <button key={s.city} type="button" data-place={tone(plan, s.city)} aria-pressed={s.city === city} onClick={() => setCity(s.city)}>
            {s.name}
            {isBooked(s.city) && (
              <>
                <Check size={16} strokeWidth={3} aria-hidden="true" />
                <span className="sr-only"> (booked)</span>
              </>
            )}
            {unread.has(s.city) && <NewDot label="new comments" />}
          </button>
        ))}
      </div>
      {booked ? (
        <Booked stay={booked} stop={stop} state={state} beds={beds} me={me} trip={trip} refresh={refresh} />
      ) : (
        <>
      <p className="lead">
        {shortDay(stop.checkIn)} to {shortDay(stop.checkOut)} · {count(nightsOf(stop).length, 'night')} · beds for {overNights(beds)}
        {state.chosenStayId === null && votes.votersLeft > 0 && <span className="to-vote">{count(votes.votersLeft, 'person', 'people')} still to vote</span>}
      </p>
      {!me.approved && <p className="note">You can vote once an admin has approved you.</p>}
      {me.approved && !mine.has(city) && <p className="note">You're not sleeping in {stop.name}, so the others will choose this one.</p>}
      <ul className="stays" key={city}>
        {stays.map((stay) => (
            <li key={stay.id}>
              <Card stay={stay} beds={beds} trip={trip} state={state} tally={votes.tallies.find((t) => t.stayId === stay.id)!} leading={votes.leader === stay.id} canVote={me.approved && mine.has(city)} refresh={refresh} onEdit={mayEdit(stay, me, state.chosenStayId) ? () => onEdit(city, stay.id) : null} />
            </li>
        ))}
      </ul>
      {stays.length === 0 && <p className="note">No stays to vote on here yet.{me.approved && ' Found a place you like? Add it for everyone to see.'}</p>}
      {me.approved && trip.stays.length < MAX_STAYS && (
        <button type="button" className="button button-quiet add-stay" onClick={() => onEdit(city, null)}>
          <Plus size={18} aria-hidden="true" /> Add a place to stay
        </button>
      )}
      {stays.length > 0 && <p className="hint">Listed prices change, so check before you book.{trip.rate && ` Amounts in ${trip.rate.to} use the rate from ${longDay(trip.rate.date)}.`}</p>}
      {trip.admin && <Hidden stays={trip.hiddenStays.filter((s) => s.city === city)} refresh={refresh} />}
        </>
      )}
    </div>
  );
}

/** Stays an admin has taken off the list. Only admins see these. */
function Hidden({ stays, refresh }: { stays: Stay[]; refresh: () => Promise<void> }) {
  const { saving, problem, save } = useSave(refresh);
  if (stays.length === 0) return null;
  return (
    <section className="card hidden-stays" aria-labelledby="hidden-title">
      <h2 id="hidden-title">Off the list</h2>
      <p className="hint">Only admins see these. Votes come back with them.</p>
      <ul>
        {stays.map((s) => (
          <li key={s.id}>
            <span>{s.name}</span>
            <button type="button" className="text-button" aria-label={`Put back ${s.name}`} disabled={saving} onClick={() => void save(() => api.organise.hideStay(s.id, false))}>
              Put back
            </button>
          </li>
        ))}
      </ul>
      <Problem problem={problem} />
    </section>
  );
}

const VOTES = [
  { value: 'love', label: 'Love it', Icon: Heart },
  { value: 'happy', label: 'Good', Icon: ThumbsUp },
  { value: 'no', label: 'Not for me', Icon: ThumbsDown },
] as const satisfies readonly { value: VoteValue; label: string; Icon: unknown }[];

function Card({ stay, beds, trip, state, tally, leading, canVote, refresh, onEdit }: {
  stay: Stay;
  beds: number[];
  trip: TripState;
  state: StopState;
  tally: Tally;
  leading: boolean;
  canVote: boolean;
  refresh: () => Promise<void>;
  /** Null when this person may not change it. */
  onEdit: (() => void) | null;
}) {
  const { saving, problem, save } = useSave(refresh);
  const myVote = trip.votes.find((v) => v.personId === trip.me && v.stayId === stay.id);
  const saved = myVote?.value ?? null;
  const outdated = canVote && myVote?.outdated === true;
  const nameOf = (id: string | null) => trip.people.find((p) => p.id === id)?.name;
  const [adder, checker] = [nameOf(stay.addedBy), nameOf(stay.checkedBy)];
  // Shows the choice at once, then the saved one takes over.
  const [pending, setPending] = useState<VoteValue | null | undefined>(undefined);
  const mine = pending === undefined ? saved : pending;
  const [open, setOpen] = useState(false);
  const picture = stayPhoto(trip.plan, stay);
  const cost = stayCost(stay, beds);
  const warnings = stayWarnings(trip.plan, stay, beds);
  const most = Math.max(0, ...beds);
  const plan = bedPlan(most, stay.doubleBeds, stay.singleBeds);
  const chosen = state.chosenStayId === stay.id;
  const lovers = trip.votes.filter((v) => v.stayId === stay.id && v.value === 'love').map((v) => v.personId);

  const vote = async (value: VoteValue) => {
    // Tapping the same vote takes it back, unless the stay has changed: then it says "still true".
    const next = mine === value && !outdated ? null : value;
    setPending(next);
    await save(() => api.vote(stay.id, next));
    setPending(undefined);
  };

  return (
    <article className="stay" aria-labelledby={`stay-${stay.id}`}>
      <div className="stay-photo">
        <img src={picture.src} alt={picture.isStay ? `${stay.name}, from its listing` : ''} loading="lazy" />
        {!picture.isStay && <span className="photo-note">Photo of {stopFor(trip.plan, stay.city).name}, not the place itself</span>}
        {(chosen || leading) && <span className="stay-flag">{chosen ? (state.bookedCount === null ? 'Our pick' : 'Booked') : 'Leading'}</span>}
      </div>
      <div className="stay-body">
        <h2 id={`stay-${stay.id}`}>{stay.name}</h2>
        {stay.area && <p className="stay-area">{stay.area}</p>}
        {adder && <p className="stay-by">Added by {stay.addedBy === trip.me ? 'you' : adder}</p>}

        {cost ? (
          <p className="price">
            <Money amount={cost.eachPerNight} rate={trip.rate} />
            <span>each a night{cost.isQuote ? '' : ', as listed'}</span>
          </p>
        ) : (
          <p className="price price-none">
            <span className="money">Price to check</span>
            <span>No price shown for our nights yet</span>
          </p>
        )}
        {cost && !cost.isQuote && (
          <p className="hint">
            Seen {checker && `by ${stay.checkedBy === trip.me ? 'you' : checker} `}on {longDay(stay.checkedOn)}
          </p>
        )}

        <ul className="facts-row">
          <li>
            <Users size={16} aria-hidden="true" /> Sleeps {stay.sleeps}
          </li>
          {stay.doubleBeds > 0 && (
            <li>
              <BedDouble size={16} aria-hidden="true" /> {count(stay.doubleBeds, 'double')}
            </li>
          )}
          {stay.singleBeds > 0 && (
            <li>
              <BedSingle size={16} aria-hidden="true" /> {count(stay.singleBeds, 'single')}
            </li>
          )}
        </ul>
        {stay.goodToKnow[0] && <p className="stay-good">{stay.goodToKnow[0]}</p>}
        {warnings.includes('too-small') && <p className="caution"><TriangleAlert size={16} aria-hidden="true" /> Too small for {most} people</p>}
        {warnings.includes('over-budget') && <p className="caution"><TriangleAlert size={16} aria-hidden="true" /> Over {formatMoney(trip.plan.budgetEachPerNight!, trip.plan.priceCurrency)} each a night</p>}
        {warnings.includes('minimum-stay') && <p className="caution"><TriangleAlert size={16} aria-hidden="true" /> Wants at least {stay.minNights} nights</p>}

        {open && (
          <div className="stay-more">
            {cost && (
              <dl>
                {beds.length > 1 && (
                  <div>
                    <dt>Each, for {count(beds.length, 'night')}</dt>
                    <dd><Money amount={cost.each} rate={trip.rate} /></dd>
                  </div>
                )}
                <div>
                  <dt>Whole place{cost.isQuote ? ', quoted' : ''}</dt>
                  <dd><Money amount={cost.total} rate={trip.rate} /></dd>
                </div>
              </dl>
            )}
            <p>
              {stay.bedNote && `${stay.bedNote.replace(/\.$/, '')}. `}With {most} people,{' '}
              {plan.without > 0 ? `${plan.without} would need extra bedding` : plan.shared * 2 === most ? 'everyone shares a double' : plan.shared > 0 ? `${plan.shared * 2} would share` : 'nobody has to share'}.
            </p>
            <ul>
              {stay.goodToKnow.slice(1).map((n) => <li key={n}>{n}</li>)}
              {stay.watchOut.map((n) => <li key={n} className="is-caution">{n}</li>)}
            </ul>
          </div>
        )}
        <p className="stay-links">
          <button type="button" className="text-button" aria-expanded={open} onClick={() => setOpen(!open)}>
            {open ? 'Less' : 'More details'}
          </button>
          {stay.url && (
            <a className="text-button" href={stay.url} target="_blank" rel="noreferrer">
              See listing <ExternalLink size={15} aria-hidden="true" />
            </a>
          )}
        </p>

        {(onEdit || trip.admin) && (
          <p className="stay-links">
            {onEdit && (
              <button type="button" className="text-button" aria-label={`Edit ${stay.name}`} onClick={onEdit}>
                <Pencil size={15} aria-hidden="true" /> Edit
              </button>
            )}
            {trip.admin && !chosen && (
              <button type="button" className="text-button" aria-label={`Take off the list: ${stay.name}`} disabled={saving} onClick={() => void save(() => api.organise.hideStay(stay.id, true))}>
                <EyeOff size={15} aria-hidden="true" /> Take off the list
              </button>
            )}
          </p>
        )}
        {outdated && <p className="caution"><TriangleAlert size={16} aria-hidden="true" /> The price or beds changed after you voted. Tap your vote again to keep it, or pick another.</p>}

        <fieldset className="votes" disabled={saving || !canVote}>
          <legend className="sr-only">Your vote on {stay.name}</legend>
          {VOTES.map(({ value, label, Icon }) => (
            <button key={value} type="button" data-vote={value} aria-pressed={mine === value} onClick={() => void vote(value)}>
              <Icon size={20} aria-hidden="true" />
              <span>{label}</span>
              {tally[value] > 0 && <strong>{tally[value]}<span className="sr-only"> votes</span></strong>}
            </button>
          ))}
        </fieldset>
        {lovers.length > 0 && (
          <p className="lovers">
            <AvatarStack ids={lovers} size={24} /> <span>{lovers.length === 1 ? 'loves it' : 'love it'}</span>
          </p>
        )}
        <Problem problem={problem} />
        <Comments stay={stay} trip={trip} refresh={refresh} />
      </div>
    </article>
  );
}
