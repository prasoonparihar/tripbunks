import { describe, expect, it } from 'vitest';
import { planFor } from '../../shared/beds';
import { DEMO } from '../../shared/demo';
import type { TripPlan } from '../../shared/itinerary';
import { inviteMessage } from '../../shared/message';
import { reasonFor } from '../../shared/reasons';
import { capital, travelWords } from '../../shared/travelWords';
import { checkFlight } from '../../shared/trip';
import { person } from './people';

/** The same trip, by road. */
const BY_ROAD: TripPlan = { ...DEMO, airports: {}, arrivesIn: null, together: null };

describe('words for journeys', () => {
  it('talks about flights only when the trip has airports', () => {
    expect([travelWords(DEMO).step, travelWords(BY_ROAD).step]).toEqual(['Flights', 'Travel']);
    expect(inviteMessage(DEMO, 'link', '2027-09-01')).toContain('add your flights');
    const { flags, ...words } = travelWords(BY_ROAD);
    const said = [...Object.values(words), ...Object.values(flags), inviteMessage(BY_ROAD, 'link', '2027-09-01')].join('. ');
    expect(said).not.toMatch(/flight|\bland|\bfl(y|ies)/i);
  });
  it('checks and explains journeys by road without mentioning flights', () => {
    const early = { date: '2027-10-13', time: null, flightNo: null, airport: null };
    const late = { ...early, date: '2027-10-15' };
    expect(checkFlight(BY_ROAD, 'in', late, early)).toEqual({ date: 'This is after you head home.' });
    expect(checkFlight(BY_ROAD, 'out', early, late)).toEqual({ date: 'This is before you arrive.' });
    expect(checkFlight(BY_ROAD, 'in', { ...early, date: '' }, null)).toEqual({ date: 'Add the date you arrive.' });
    const me = person('Me', [14, '12:00'], 17);
    const said = planFor(BY_ROAD, me).nights.map((n) => reasonFor(BY_ROAD, n, me)).filter(Boolean).join(' ');
    expect(said).toContain('You arrive on');
    expect(said).toContain('You head home on');
    expect(said).not.toMatch(/\bland|\bfly/);
  });
  it('starts a sentence', () => expect(capital('head home')).toBe('Head home'));
});
