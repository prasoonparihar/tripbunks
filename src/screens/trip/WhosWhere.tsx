/** A calendar of people: one row each, one column a day, coloured by city. Tap a day for the details. */
import { useState } from 'react';
import type { PersonView, TripState } from '../../../shared/api';
import { approvedOnly, currentFlight, planFor } from '../../../shared/beds';
import { daysOf, nightsOf, stopFor, type Stop, type TripPlan } from '../../../shared/itinerary';
import type { CityId } from '../../../shared/types';
import { whosWhere, type DayView, type Movement } from '../../../shared/trip';
import { travelWords } from '../../../shared/travelWords';
import { count, dayNumber, longDay, weekday } from '../../../shared/words';
import { photo, travelIcons } from '../../lib/look';
import { Avatar, tone } from '../../ui';

interface Bar {
  city: CityId;
  /** Column of the first night, then how many nights. */
  from: number;
  nights: number;
  confirmed: boolean;
}

/** Two or three letters for a column too narrow for the name: an airport code if it has one. */
const shortName = (plan: TripPlan, stop: Stop): string => Object.keys(plan.airports).find((code) => plan.airports[code]!.city === stop.city) ?? stop.name.slice(0, 3);

function barsFor(plan: TripPlan, person: PersonView): Bar[] {
  const bars: Bar[] = [];
  planFor(plan, person).nights.forEach((n, i) => {
    if (n.need === 'out') return;
    const last = bars[bars.length - 1];
    if (last && last.city === n.city && last.confirmed === n.confirmed && last.from + last.nights === i) last.nights += 1;
    else bars.push({ city: n.city, from: i, nights: 1, confirmed: n.confirmed });
  });
  return bars;
}

export function WhosWhere({ trip }: { trip: TripState }) {
  const { plan } = trip;
  const dates = daysOf(plan);
  const [day, setDay] = useState(dates[0]!);
  const days = whosWhere(plan, trip.people);
  const rows = approvedOnly(trip.people)
    .map((p) => ({ p, bars: barsFor(plan, p), leaves: dates.indexOf(currentFlight(p, 'out')?.date ?? '') }))
    .sort((a, b) => (a.bars[0]?.from ?? 9) - (b.bars[0]?.from ?? 9) || a.p.name.localeCompare(b.p.name, 'en', { sensitivity: 'base' }));
  const { Leave } = travelIcons(plan);
  const column = dates.indexOf(day);

  return (
    <div className="page">
      <h1>Who's where</h1>
      <p className="lead">Tap a day to see who's arriving, leaving and sleeping where.</p>

      <div className="calendar" style={{ '--chosen': column, '--day-count': dates.length } as React.CSSProperties}>
        <div className="calendar-cities" aria-hidden="true">
          {plan.stops.map((s) => (
            <span key={s.city} data-place={tone(plan, s.city)} style={{ gridColumn: `${dates.indexOf(s.checkIn) + 2} / span ${nightsOf(s).length}` }}>
              <span>{nightsOf(s).length === 1 ? <><i>{shortName(plan, s)}</i><b>{s.name}</b></> : s.name}</span>
            </span>
          ))}
        </div>
        <div className="calendar-days" role="group" aria-label="Choose a day">
          {dates.map((d) => (
            <button key={d} type="button" aria-pressed={d === day} onClick={() => setDay(d)}>
              <span>{weekday(d)}</span> <strong>{dayNumber(d)}</strong> <span className="sr-only">{longDay(d).split(' ')[2]}</span>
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
                <span key={b.from} className={b.confirmed ? 'bar' : 'bar is-guess'} data-place={tone(plan, b.city)} style={{ gridColumn: `${b.from + 2} / span ${b.nights}` }}>
                  <span>{stopFor(plan, b.city).name}</span>
                </span>
              ))}
              {leaves > 0 && (
                <span className="leaves" style={{ gridColumn: leaves + 2 }}>
                  <Leave size={17} aria-hidden="true" />
                </span>
              )}
              <span className="sr-only">
                {bars.map((b) => `${stopFor(plan, b.city).name} from ${longDay(dates[b.from]!)}, ${count(b.nights, 'night')}, ${b.confirmed ? 'confirmed' : 'not confirmed'}`).join('. ')}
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
        <span className="bar" data-place={1} /> Confirmed <span className="bar is-guess" data-place={1} /> Our best guess
      </p>

      <Day key={day} view={days[column]!} trip={trip} />
    </div>
  );
}

function Day({ view, trip }: { view: DayView; trip: TripState }) {
  const { plan } = trip;
  const { together } = plan;
  const say = travelWords(plan);
  const start = together && (plan.airports[together.from]?.name ?? together.from);
  const icons = travelIcons(plan);
  const main = view.sleeping[0]?.city;
  const stayIn = (city: CityId) => trip.stays.find((s) => s.id === trip.stops.find((x) => x.city === city)?.chosenStayId);
  const move = (Icon: typeof icons.Leave, label: string, moves: Movement[]) =>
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
      <header style={{ backgroundImage: `url(${photo((main ? stopFor(plan, main) : plan.stops[plan.stops.length - 1]!).picture, 'card')})` }}>
        <p>{longDay(view.date)}</p>
        <h2>{main ? stopFor(plan, main).name : 'Heading home'}</h2>
      </header>
      <div className="day-body">
        {view.sleeping.map(({ city, people }) => (
          <div key={city}>
            <h3>
              {count(people.length, 'person', 'people')} sleeping in {stopFor(plan, city).name}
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
            {move(icons.Arrive, view.landing.flatMap((m) => m.people).length === 1 ? say.lands : say.landing, view.landing)}
            {together && view.groupFlight && (
              <>
                {(together.setOffBy ?? together.beThereBy) && (
                  <li>
                    <span className="move-icon" />
                    <span className="move-time">{together.setOffBy ?? together.beThereBy}</span>
                    <span>
                      {together.setOffBy ? `Leave ${stopFor(plan, together.fromCity).name} by about now` : `Be at ${start}`}
                      {together.setOffBy && together.beThereBy && `, to be at ${start} by ${together.beThereBy}`}
                    </span>
                  </li>
                )}
                <li>
                  <span className="move-icon">
                    <icons.Between size={18} aria-hidden="true" />
                  </span>
                  <span className="move-time">{together.leaves}</span>
                  <span>
                    {together.flightNo} to {stopFor(plan, together.toCity).name}, {say.landing} {together.lands}
                  </span>
                </li>
              </>
            )}
            {move(icons.Leave, say.goingHome, view.leaving)}
          </ul>
        )}
      </div>
    </section>
  );
}
