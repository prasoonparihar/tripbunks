/** A calendar of people: one row each, one column a day, coloured by city. Tap a day for the details. */
import { Plane, PlaneLanding, PlaneTakeoff } from 'lucide-react';
import { useState } from 'react';
import type { PersonView, TripState } from '../../shared/api';
import { approvedOnly, currentFlight, planFor } from '../../shared/beds';
import { DAYS, GROUP_FLIGHT, STOPS, THAI_AIRPORTS, nightsOf } from '../../shared/itinerary';
import type { CityId } from '../../shared/types';
import { whosWhere, type DayView, type Movement } from '../../shared/trip';
import { count, dayNumber, longDay, weekday } from '../../shared/words';
import { photo } from '../lib/look';
import { Avatar, cityName } from '../ui';

interface Bar {
  city: CityId;
  /** Column of the first night, then how many nights. */
  from: number;
  nights: number;
  confirmed: boolean;
}

function barsFor(person: PersonView): Bar[] {
  const bars: Bar[] = [];
  planFor(person).nights.forEach((n, i) => {
    if (n.need === 'out') return;
    const last = bars[bars.length - 1];
    if (last && last.city === n.city && last.confirmed === n.confirmed && last.from + last.nights === i) last.nights += 1;
    else bars.push({ city: n.city, from: i, nights: 1, confirmed: n.confirmed });
  });
  return bars;
}

export function WhosWhere({ trip }: { trip: TripState }) {
  const [day, setDay] = useState(DAYS[0]!);
  const days = whosWhere(trip.people);
  const rows = approvedOnly(trip.people)
    .map((p) => ({ p, bars: barsFor(p), leaves: DAYS.indexOf(currentFlight(p, 'out')?.date ?? '') }))
    .sort((a, b) => (a.bars[0]?.from ?? 9) - (b.bars[0]?.from ?? 9) || a.p.name.localeCompare(b.p.name, 'en', { sensitivity: 'base' }));
  const column = DAYS.indexOf(day);

  return (
    <div className="page">
      <h1>Who's where</h1>
      <p className="lead">Tap a day to see who's arriving, leaving and sleeping where.</p>

      <div className="calendar" style={{ '--chosen': column } as React.CSSProperties}>
        <div className="calendar-cities" aria-hidden="true">
          {STOPS.map((s) => (
            <span key={s.city} data-city={s.city} style={{ gridColumn: `${DAYS.indexOf(s.checkIn) + 2} / span ${nightsOf(s).length}` }}>
              <span>{s.city === 'bangkok' ? <><i>BKK</i><b>Bangkok</b></> : s.name}</span>
            </span>
          ))}
        </div>
        <div className="calendar-days" role="group" aria-label="Choose a day">
          {DAYS.map((d) => (
            <button key={d} type="button" aria-pressed={d === day} onClick={() => setDay(d)}>
              <span>{weekday(d)}</span> <strong>{dayNumber(d)}</strong> <span className="sr-only">Oct</span>
            </button>
          ))}
        </div>
        <ul className="calendar-rows">
          {rows.map(({ p, bars, leaves }) => (
            <li key={p.id}>
              <span className="calendar-name">
                <Avatar id={p.id} size={26} />
                {p.name}
              </span>
              {bars.map((b) => (
                <span key={b.from} className={b.confirmed ? 'bar' : 'bar is-guess'} data-city={b.city} style={{ gridColumn: `${b.from + 2} / span ${b.nights}` }}>
                  <span>{cityName(b.city)}</span>
                </span>
              ))}
              {leaves > 0 && (
                <span className="leaves" style={{ gridColumn: leaves + 2 }}>
                  <PlaneTakeoff size={17} aria-hidden="true" />
                </span>
              )}
              <span className="sr-only">
                {bars.map((b) => `${cityName(b.city)} from ${longDay(DAYS[b.from]!)}, ${count(b.nights, 'night')}, ${b.confirmed ? 'confirmed' : 'not confirmed'}`).join('. ')}
              </span>
            </li>
          ))}
          <li className="calendar-total">
            <span className="calendar-name">People</span>
            {days.slice(0, -1).map((d, i) => (
              <span key={d.date} style={{ gridColumn: i + 2 }}>
                {d.sleeping.reduce((n, s) => n + s.people.length, 0)}
              </span>
            ))}
          </li>
        </ul>
      </div>
      <p className="hint legend">
        <span className="bar" data-city="phuket" /> Confirmed <span className="bar is-guess" data-city="phuket" /> Our best guess
      </p>

      <Day key={day} view={days[column]!} trip={trip} />
    </div>
  );
}

function Day({ view, trip }: { view: DayView; trip: TripState }) {
  const main = view.sleeping[0]?.city;
  const stayIn = (city: CityId) => trip.stays.find((s) => s.id === trip.stops.find((x) => x.city === city)?.chosenStayId);
  const move = (Icon: typeof Plane, label: string, moves: Movement[]) =>
    moves.map(({ time, people }) => (
      <li key={`${label}${time}`}>
        <span className="move-icon">
          <Icon size={18} aria-hidden="true" />
        </span>
        <span className="move-time">{time ?? 'TBC'}</span>
        <span>
          {people.map((p) => p.name).join(', ')} {label}
        </span>
      </li>
    ));

  return (
    <section className="day" aria-live="polite" aria-label={longDay(view.date)}>
      <header style={{ backgroundImage: `url(${photo(main ?? 'phuket', 'card')})` }}>
        <p>{longDay(view.date)}</p>
        <h2>{main ? cityName(main) : 'Heading home'}</h2>
      </header>
      <div className="day-body">
        {view.sleeping.map(({ city, people }) => (
          <div key={city}>
            <h3>
              {count(people.length, 'person', 'people')} sleeping in {cityName(city)}
              {stayIn(city) && (
                <small>
                  {' '}
                  at <a href={`#stays/${city}`}>{stayIn(city)!.name}</a>
                </small>
              )}
            </h3>
            <ul className="faces">
              {people.map((p) => (
                <li key={p.id}>
                  <Avatar id={p.id} size={30} />
                  <span>
                    {p.name}
                    {p.unsure ? <small>Not sure</small> : !p.confirmed && <small>Not confirmed</small>}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        ))}
        {(view.landing.length > 0 || view.leaving.length > 0 || view.groupFlight) && (
          <ul className="moves">
            {move(PlaneLanding, view.landing.flatMap((m) => m.people).length === 1 ? 'lands' : 'landing', view.landing)}
            {view.groupFlight && (
              <>
                <li>
                  <span className="move-icon" />
                  <span className="move-time">{GROUP_FLIGHT.leavePattayaBy}</span>
                  <span>
                    Leave Pattaya by about now, to be at {THAI_AIRPORTS[GROUP_FLIGHT.from]!.name.replace('Bangkok ', '')} by {GROUP_FLIGHT.beThereBy}
                  </span>
                </li>
                <li>
                  <span className="move-icon">
                    <Plane size={18} aria-hidden="true" />
                  </span>
                  <span className="move-time">{GROUP_FLIGHT.leaves}</span>
                  <span>
                    {GROUP_FLIGHT.flightNo} to Phuket, landing {GROUP_FLIGHT.lands}
                  </span>
                </li>
              </>
            )}
            {move(PlaneTakeoff, 'flying home', view.leaving)}
          </ul>
        )}
      </div>
    </section>
  );
}
