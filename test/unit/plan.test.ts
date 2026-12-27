import { describe, expect, it } from 'vitest';
import { DEMO } from '../../shared/demo';
import { nightsOfTrip } from '../../shared/itinerary';
import { EMPTY_PLACE, EMPTY_PLAN, PICTURES, buildPlan, movePlaceUp, mustCheckAgain, nextPicture, removePlace, toInput, type PlanInput } from '../../shared/plan';
import { group, person } from './people';

let n = 0;
const newId = () => `new-${(n += 1)}`;
const demo = (change: Partial<PlanInput> = {}): PlanInput => ({ ...toInput(DEMO), ...change });
const built = (input: Partial<PlanInput> | null, before = DEMO as typeof DEMO | null) => {
  const { plan, fields } = buildPlan(input, before, newId);
  if (!plan) throw new Error(JSON.stringify(fields));
  return plan;
};
const faults = (change: Partial<PlanInput>) => Object.keys(buildPlan(demo(change), DEMO, newId).fields ?? {});
const place = (name: string, nights: number, more = {}) => ({ city: null, name, nights, picture: 'phuket', airports: '', ...more });

describe('the trip form', () => {
  it('gives back the same trip when nothing is changed', () => {
    expect(built(demo())).toEqual(DEMO);
  });

  it('makes a simple trip from a name, a date and a place', () => {
    const plan = built({ ...EMPTY_PLAN, name: '  Coorg  weekend ', start: '2027-12-31', places: [place('Coorg', 2)] }, null);
    expect(plan).toMatchObject({ name: 'Coorg weekend', airports: {}, arrivesIn: null, together: null, priceCurrency: 'INR', budgetEachPerNight: null });
    expect(plan.stops).toMatchObject([{ name: 'Coorg', checkIn: '2027-12-31', checkOut: '2028-01-02' }]);
  });

  it('lines places up with no gaps, and keeps the ids of those already there', () => {
    const { places } = demo();
    const plan = built(demo({ start: '2027-10-20', places: [places[1]!, place('Krabi', 1), places[2]!] }));
    expect(plan.stops.map((s) => [s.name, s.checkIn, s.checkOut])).toEqual([['Pattaya', '2027-10-20', '2027-10-22'], ['Krabi', '2027-10-22', '2027-10-23'], ['Phuket', '2027-10-23', '2027-10-26']]);
    expect(plan.stops.map((s) => s.city)).toEqual(['pattaya', expect.stringMatching(/^new-/), 'phuket']);
    expect(nightsOfTrip(plan)).toHaveLength(6);
    expect(plan.arrivesIn).toBe('pattaya');
    expect(plan.airports).not.toHaveProperty('BKK');
    expect(plan.airports).toHaveProperty('CNX');
    // The group flight moves with its place, and leaves from the one before.
    expect(plan.together).toMatchObject({ date: '2027-10-23', toCity: 'phuket', fromCity: plan.stops[1]!.city, to: 'HKT' });
  });

  it('never takes an id it did not give, or the same one twice', () => {
    const [first] = demo().places;
    const plan = built(demo({ places: [first!, { ...first!, name: 'Copy', airports: '' }, place('Other', 1, { city: 'someone-elses' })], together: null }));
    expect(plan.stops[0]!.city).toBe('bangkok');
    expect(plan.stops.slice(1).every((s) => s.city.startsWith('new-'))).toBe(true);
  });

  it('says what is wrong, box by box', () => {
    expect(faults({ name: ' ' })).toEqual(['name']);
    expect(faults({ name: 'x'.repeat(41) })).toEqual(['name']);
    expect(faults({ start: '2027-02-30' })).toEqual(['start']);
    expect(faults({ places: [], together: null })).toEqual(['places']);
    expect(faults({ places: Array.from({ length: 9 }, (_, i) => place(`P${i}`, 1)), together: null })).toEqual(['places']);
    expect(faults({ places: [place('A', 20), place('B', 11)], together: null })).toEqual(['places']);
    expect(faults({ places: [place('A', 0), place('a', 1.5)], together: null })).toEqual(['places.0.nights', 'places.1.name', 'places.1.nights']);
    expect(faults({ places: [place('A', 1, { picture: '../secret', airports: 'BANGKOK' })], together: null })).toEqual(['places.0.picture', 'places.0.airports']);
    expect(faults({ places: [place('A', 1, { airports: 'BKK' }), place('B', 1, { airports: 'bkk' })], together: null })).toEqual(['places.1.airports']);
    expect(faults({ priceCurrency: 'toString', payCurrency: '' })).toEqual(['priceCurrency', 'payCurrency']);
    expect(faults({ budget: 'cheap' })).toEqual(['budget']);
    expect(faults({ checklist: [{ id: null, label: '', hint: '', link: 'javascript:alert(1)' }] })).toEqual(['checklist.0.label', 'checklist.0.link']);
    expect(faults({ together: { to: 0, name: '', from: '', leaves: '', lands: '', setOffBy: '', beThereBy: '' } })).toEqual(['together.to']);
    expect(faults({ together: { to: 1, name: '', from: 'x', leaves: '9', lands: '10:00', setOffBy: '', beThereBy: 'soon' } })).toEqual(['together.name', 'together.leaves', 'together.beThereBy']);
  });

  it.each([null, {}, { places: 'no' }, { places: [null, 5] }, { checklist: [null], places: [{}] }, { together: 5 }])('survives nonsense: %j', (input) => {
    expect(buildPlan(input as never, DEMO, newId).plan).toBeNull();
  });

  it('takes a train as well as a flight', () => {
    const plan = built({ ...EMPTY_PLAN, name: 'Goa', start: '2027-01-02', places: [place('Panjim', 2), place('Palolem', 2)], together: { to: 1, name: 'the 09:40 train', from: 'Karmali', leaves: '09:40', lands: '11:05', setOffBy: '', beThereBy: '' } }, null);
    expect(plan.together).toMatchObject({ flightNo: 'the 09:40 train', from: 'Karmali', to: 'Palolem', date: '2027-01-04', setOffBy: null });
  });
});

describe('who must check their nights again', () => {
  const ready = person('Asha', [13, '09:20'], 19, { nights: true });
  it('is nobody when only names and money change', () => {
    expect(mustCheckAgain(DEMO, built(demo({ name: 'Other', budget: '' })), [ready])).toEqual([]);
  });
  it('is everyone whose nights move, if they had confirmed', () => {
    const later = built(demo({ start: '2027-10-14' }));
    expect(mustCheckAgain(DEMO, later, [ready, { ...ready, id: 'x', nightsConfirmed: false }]).map((p) => p.id)).toEqual([ready.id]);
    expect(mustCheckAgain(DEMO, later, group())).toEqual([]);
  });
});

describe('removing and moving places in the form', () => {
  const names = (input: PlanInput) => input.places.map((p) => p.name);
  it('keeps the group journey with the place it goes to', () => {
    const first = removePlace(demo(), 0);
    expect([names(first), first.together?.to]).toEqual([['Pattaya', 'Phuket'], 1]);
    const moved = movePlaceUp(demo(), 2);
    expect([names(moved), moved.together?.to]).toEqual([['Bangkok', 'Phuket', 'Pattaya'], 1]);
  });
  it('drops the journey when its place goes, or comes first', () => {
    expect(removePlace(demo(), 2).together).toBeNull();
    expect(movePlaceUp(movePlaceUp(demo(), 2), 1).together).toBeNull();
  });
  it('leaves the first place where it is, and works without a journey', () => {
    expect(names(movePlaceUp(demo(), 0))).toEqual(names(demo()));
    expect(movePlaceUp(demo({ together: null }), 1).together).toBeNull();
  });
});

it('gives each new place a photo that is not used yet', () => {
  expect(nextPicture([])).toBe('pattaya');
  expect(nextPicture(demo().places)).toBe('coast-road');
  expect(nextPicture(PICTURES.map((p) => ({ ...EMPTY_PLACE, picture: p.id })))).toBe('pattaya');
});
