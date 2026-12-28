/** Everything someone needs about a stay once it is booked: joining, paying, getting there and getting home. */
import { ExternalLink, KeyRound, LogOut, MapPin, Navigation, Phone, PlaneTakeoff, Wallet } from 'lucide-react';
import { isWebLink, type PersonView, type StopState, type TripState } from '../../../shared/api';
import { currentFlight, planFor } from '../../../shared/beds';
import { nightsOf, type Stop } from '../../../shared/itinerary';
import { leaveBy, sharePaid } from '../../../shared/trip';
import type { Stay } from '../../../shared/types';
import { count, shortDay } from '../../../shared/words';
import { GUIDES, mapRoute, mapSearch } from '../../lib/guide';
import { stayPhoto } from '../../lib/look';
import { Money, Paid } from '../../ui';
import { Comments } from './Comments';

export function Booked({ stay, stop, state, beds, me, trip, refresh }: { stay: Stay; stop: Stop; state: StopState; beds: number[]; me: PersonView; trip: TripState; refresh: () => Promise<void> }) {
  const { plan } = trip;
  const { together } = plan;
  const booking = state.booking;
  const picture = stayPhoto(plan, stay);
  const guide = GUIDES[stop.city];
  const booker = trip.people.find((p) => p.id === state.bookedBy);
  const share = booking?.paid ? sharePaid(plan, booking.paid, stop.city, beds, trip.people) : null;
  const mine = share?.owed?.get(me.id);
  const myNights = planFor(plan, me).nights.filter((n) => n.city === stop.city && n.need !== 'out').length;

  const address = booking?.address ?? null;
  const route = address && isWebLink(address) ? address : guide ? mapRoute(guide.from, address ?? guide.area) : address ? mapSearch(address) : null;
  const home = currentFlight(me, 'out');
  const setOffAt = guide && home?.time && home.airport === guide.home.airport ? leaveBy(home.time, guide.home.minutes) : null;

  return (
    <div className="villa">
      <section className="villa-top" aria-labelledby="booked-name">
        <div className="stay-photo">
          <img src={picture.src} alt={picture.isStay ? `${stay.name}, from its listing` : ''} />
          {!picture.isStay && <span className="photo-note">Photo of {stop.name}, not the place itself</span>}
          <span className="stay-flag">Booked</span>
        </div>
        <div className="villa-text">
          <h2 id="booked-name">{stay.name}</h2>
          <p>
            {shortDay(stop.checkIn)} to {shortDay(stop.checkOut)} · {count(nightsOf(stop).length, 'night')} · {state.bookedCount} guests
          </p>
          {booker && <p className="stay-area">Booked by {booker.id === me.id ? 'you' : booker.name}</p>}
          <div className="button-row">
            {booking?.joinUrl && (
              <a className="button" href={booking.joinUrl} target="_blank" rel="noreferrer">
                Join on Airbnb <ExternalLink size={18} aria-hidden="true" />
              </a>
            )}
            {route && (
              <a className="button button-quiet" href={route} target="_blank" rel="noreferrer">
                <Navigation size={18} aria-hidden="true" /> Directions
              </a>
            )}
          </div>
          {booking?.joinUrl && <p className="hint">Join with your own Airbnb account to see the booking, the map and the group messages. Keep this link in the group.</p>}
          <Comments stay={stay} trip={trip} refresh={refresh} />
        </div>
      </section>

      <div className="villa-grid">
        {mine !== undefined && share && (
          <section className="card" aria-labelledby="share-title">
            <h3 id="share-title">
              <Wallet size={19} aria-hidden="true" /> Your share
            </h3>
            <p className="big-money">
              <Paid amount={mine} rate={trip.rate} />
            </p>
            <p className="hint">
              For your {count(myNights, 'night')}, out of <Paid amount={share.total} rate={trip.rate} /> in all. Each night is split between the people there that night, so it changes if the numbers do.
            </p>
            <a className="text-button" href="#money">See who owes what</a>
          </section>
        )}

        <section className="card" aria-labelledby="where-title">
          <h3 id="where-title">
            <MapPin size={19} aria-hidden="true" /> Where and when
          </h3>
          <dl className="facts">
            <div>
              <dt>Address</dt>
              <dd>{address ? (isWebLink(address) ? <a href={address} target="_blank" rel="noreferrer">Open the exact spot on a map</a> : address) : `${stay.area}. ${booking?.joinUrl ? 'Airbnb shows the exact spot once you join.' : ''}`}</dd>
            </div>
            <div>
              <dt>Check-in</dt>
              <dd>{shortDay(stop.checkIn)}{booking?.checkIn ? ` from ${booking.checkIn}` : ''}</dd>
            </div>
            <div>
              <dt>Check-out</dt>
              <dd>{shortDay(stop.checkOut)}{booking?.checkOut ? ` by ${booking.checkOut}` : ''}</dd>
            </div>
          </dl>
          {booking?.note && (
            <p className="note">
              <KeyRound size={16} aria-hidden="true" /> {booking.note}
            </p>
          )}
        </section>

        {guide && (
          <section className="card" aria-labelledby="there-title">
            <h3 id="there-title">
              <Navigation size={19} aria-hidden="true" /> Getting there, {shortDay(stop.checkIn)}
            </h3>
            <ol className="timeline">
              {together?.toCity === stop.city && (
                <li>
                  <strong>{together.leaves}</strong>
                  <span>{together.flightNo} leaves {plan.airports[together.from]?.name ?? together.from}</span>
                </li>
              )}
              {guide.steps.map((s) => (
                <li key={s.time}>
                  <strong>{s.time}</strong>
                  <span>{s.text}</span>
                </li>
              ))}
            </ol>
            <ul className="rides">
              {guide.rides.map((r) => (
                <li key={r.name}>
                  <strong>{r.name}</strong>
                  <span className="ride-price">
                    <Money amount={r.price[0]} rate={trip.rate} /> to <Money amount={r.price[1]} rate={trip.rate} />
                  </span>
                  <span>{r.text}.</span>
                </li>
              ))}
            </ul>
            <p className="hint">{guide.tips.join(' ')}</p>
          </section>
        )}

        {guide && (
          <section className="card" aria-labelledby="home-title">
            <h3 id="home-title">
              <LogOut size={19} aria-hidden="true" /> Getting home
            </h3>
            {setOffAt && home ? (
              <p>
                <PlaneTakeoff size={16} aria-hidden="true" /> Your flight is at {home.time} on {shortDay(home.date)}, so leave {guide.home.leave} by <strong>{setOffAt}</strong>.
              </p>
            ) : (
              <p>Leave {guide.home.leave} at least {Math.floor(guide.home.minutes / 60)} hours {guide.home.minutes % 60} minutes before a flight from {plan.airports[guide.home.airport]?.name}.</p>
            )}
            <p className="hint">{guide.home.why}</p>
            <h4>Nearby</h4>
            <ul className="places">
              {guide.nearby.map((p) => (
                <li key={p.name}>
                  <a className="chip-button" href={mapSearch(p.query)} target="_blank" rel="noreferrer">
                    {p.name}
                  </a>
                </li>
              ))}
            </ul>
            <h4>If you need help</h4>
            <ul className="places">
              <li>
                <a className="chip-button" href="tel:1155">
                  <Phone size={15} aria-hidden="true" /> Tourist police 1155
                </a>
              </li>
              <li>
                <a className="chip-button" href="tel:1669">
                  <Phone size={15} aria-hidden="true" /> Ambulance 1669
                </a>
              </li>
            </ul>
          </section>
        )}
      </div>
    </div>
  );
}
