import { describe, expect, it } from 'vitest';
import { DEMO } from '../../shared/demo';
import { bedsFor, headcounts, planFor } from '../../shared/beds';
import { nightsOfTrip } from '../../shared/itinerary';
import { countVotes, openVotes, sharePaid, whosWhere } from '../../shared/trip';
import type { Stay, Traveller } from '../../shared/types';
import { START, day, group, person } from './people';

const bedNights = (p: Traveller) => planFor(DEMO, p).nights.filter((n) => n.need !== 'out').map((n) => Number(n.night.slice(8)));
const asks = (p: Traveller) => planFor(DEMO, p).questions.map((q) => q.kind);
const beds = (people: Traveller[]) => headcounts(DEMO, people, START).filter((c, i, all) => all.findIndex((x) => x.night === c.night) === i).map((c) => c.beds);
const everyone = (extra: object) => Object.fromEntries(group().map((p) => [p.name, extra]));

describe('who needs a bed, from the sheet', () => {
  it('gives 4, 7, 8, 8, 8 and 5 people from 13 to 18 October', () => {
    const counts = nightsOfTrip(DEMO).map((_, i) => group().filter((p) => planFor(DEMO, p).nights[i]!.need === 'in').length);
    expect(counts).toEqual([4, 7, 8, 8, 8, 5]);
  });

  it('puts the group in the right city each night', () => {
    expect(planFor(DEMO, group()[0]!).nights.map((n) => n.city)).toEqual(['bangkok', 'pattaya', 'pattaya', 'phuket', 'phuket', 'phuket']);
  });

  it('flags early check-in for a 07:00 landing on the 13th, but not at 15:00', () => {
    expect(planFor(DEMO, person('A', [13, '07:00'], 19)).flags).toContain('early-check-in');
    expect(planFor(DEMO, person('A', [13, '15:00'], 19)).flags).not.toContain('early-check-in');
    expect(planFor(DEMO, person('A', [13, '12:00'], 19)).flags).not.toContain('early-check-in');
  });

  it('flags missing times', () => {
    expect(planFor(DEMO, person('Maya', [13, null], 18)).flags).toEqual(['landing-time-missing', 'leaving-time-missing']);
  });
});

describe('landing times', () => {
  it('counts a landing just after midnight as the night before', () => {
    expect(bedNights(person('A', [14, '01:30'], 19))).toEqual([13, 14, 15, 16, 17, 18]);
    expect(bedNights(person('A', [14, '05:59'], 19))[0]).toBe(13);
    expect(bedNights(person('A', [14, '06:00'], 19))[0]).toBe(14);
  });

  it('asks everyone landing on the 14th about Bangkok, defaulting to Pattaya', () => {
    for (const time of ['07:00', '15:00']) {
      const p = person('A', [14, time], 19);
      expect(asks(p)).toEqual(['arrival-choice']);
      expect(planFor(DEMO, p).nights[1]).toMatchObject({ city: 'pattaya', need: 'in' });
    }
    expect(asks(person('A', [14, '01:30'], 19))).toEqual([]);
    expect(asks(person('A', [14, '07:00'], 19, { choice: 'straight' }))).toEqual([]);
  });

  it('gives a Bangkok bed on the 14th to someone who asks for one', () => {
    const p = person('A', [14, '15:00'], 19, { choice: 'near' });
    expect(planFor(DEMO, p).nights.map((n) => n.city)).toEqual(['bangkok', 'bangkok', 'pattaya', 'phuket', 'phuket', 'phuket']);
    expect(bedNights(p)).toEqual([14, 15, 16, 17, 18]);
  });

  it('makes someone landing at 22:00 on the 14th choose, and does not confirm that night until they do', () => {
    const undecided = person('A', [14, '22:00'], 19, { nights: true });
    expect(asks(undecided)).toEqual(['late-arrival']);
    expect(planFor(DEMO, undecided).nights[1]!.confirmed).toBe(false);
    expect(asks(person('A', [14, '19:59'], 19))).toEqual(['arrival-choice']);
    const decided = person('A', [14, '22:00'], 19, { nights: true, choice: 'late-ride' });
    expect(asks(decided)).toEqual([]);
    expect(planFor(DEMO, decided).nights[1]).toMatchObject({ city: 'pattaya', confirmed: true });
  });

  it('does not ask about Bangkok when they land in Phuket', () => {
    const p = person('A', [13, '07:00'], 19, { confirmIn: [day(16), '22:00', 'HKT'] });
    expect(asks(p)).toEqual([]);
    expect(bedNights(p)).toEqual([16, 17, 18]);
  });

  it('leaves out Pattaya for someone who lands in Phuket early', () => {
    expect(bedNights(person('A', [13, '07:00'], 19, { confirmIn: [day(14), '09:00', 'HKT'] }))).toEqual([16, 17, 18]);
  });

  it('warns when someone lands before the group booking starts', () => {
    expect(planFor(DEMO, person('A', [13, '02:00'], 19)).flags).toContain('lands-before-trip');
  });
});

describe('leaving times', () => {
  it('ends on the night before the flight home', () => {
    expect(bedNights(person('AJ', [14, '15:00'], 18))).toEqual([14, 15, 16, 17]);
  });

  it('asks about the last bed for a 02:00 flight, and counts it until they answer', () => {
    const p = person('A', [13, '07:00'], 19, { confirmOut: [day(19), '02:00'], nights: true });
    expect(asks(p)).toEqual(['last-bed']);
    expect(planFor(DEMO, p).nights[5]).toMatchObject({ need: 'in', confirmed: false });
    const no = person('A', [13, '07:00'], 19, { confirmOut: [day(19), '02:00'], nights: true, answers: [{ night: day(18), answer: 'out', by: 'self' }] });
    expect(asks(no)).toEqual([]);
    expect(planFor(DEMO, no).nights[5]).toMatchObject({ need: 'out', confirmed: true });
  });
});

describe('answers', () => {
  it('always beat the flights, and question a bed outside them', () => {
    const p = person('A', [14, '07:00'], 19, { choice: 'straight', answers: [{ night: day(13), answer: 'in', by: 'self' }, { night: day(16), answer: 'out', by: 'self' }] });
    expect(bedNights(p)).toEqual([13, 14, 15, 17, 18]);
    expect(asks(p)).toEqual(['outside-flights']);
  });

  it('treats "not sure" as a bed that is not confirmed', () => {
    const p = person('A', [13, '07:00'], 19, { nights: true, answers: [{ night: day(16), answer: 'maybe', by: 'self' }] });
    expect(planFor(DEMO, p).nights[3]).toMatchObject({ need: 'maybe', confirmed: false });
  });

  it('gives no beds to someone who has not added flights', () => {
    const p = person('New', null, null);
    expect(bedNights(p)).toEqual([]);
    expect(planFor(DEMO, p).flags).toEqual(['no-landing', 'no-leaving']);
  });
});

describe('beds to book', () => {
  it('starts at 4, 5 and 8 before anyone replies', () => {
    expect(beds(group())).toEqual([4, 5, 5, 8, 8, 8]);
  });

  it('drops Phuket\'s last night to 5 once AJ, Maya and Rohan confirm they leave on the 18th', () => {
    const one = group({ AJ: { confirmOut: [day(18), '20:00'] } });
    expect(bedsFor(DEMO, 'phuket', headcounts(DEMO, one, START))).toEqual([8, 8, 7]);
    const both = group({ AJ: { confirmOut: [day(18), '20:00'] }, Maya: { confirmOut: [day(18), '21:00'] } });
    expect(bedsFor(DEMO, 'phuket', headcounts(DEMO, both, START))).toEqual([8, 8, 6]);
    const all = group({ AJ: { confirmOut: [day(18), '20:00'] }, Maya: { confirmOut: [day(18), '21:00'] }, Rohan: { confirmOut: [day(18), '22:00'] } });
    expect(bedsFor(DEMO, 'phuket', headcounts(DEMO, all, START))).toEqual([8, 8, 5]);
  });

  it('takes a bed off Bangkok as soon as a ticket shows a later landing', () => {
    expect(beds(group({ Rohan: { confirmIn: [day(14), '07:00'] } }))[0]).toBe(3);
  });

  it('adds a bed when someone unexpected asks for one', () => {
    expect(beds(group({ Vikram: { answers: [{ night: day(13), answer: 'in', by: 'self' }] } }))[0]).toBe(5);
  });

  it('moves Pattaya from 5 to 6 when six confirm, and to 4 when three drop out', () => {
    const names = group().map((p) => p.name);
    expect(beds(group(Object.fromEntries(names.slice(0, 6).map((n) => [n, { nights: true }]))))[1]).toBe(6);
    const out = { answers: [{ night: day(14), answer: 'out' as const, by: 'self' as const }] };
    expect(beds(group(Object.fromEntries(names.slice(0, 1).map((n) => [n, out]))))[1]).toBe(5);
    expect(beds(group(Object.fromEntries(names.slice(0, 3).map((n) => [n, out]))))[1]).toBe(4);
  });

  it('is exact once everyone has replied', () => {
    expect(beds(group(everyone({ nights: true, choice: 'straight' })))).toEqual([4, 7, 8, 8, 8, 5]);
  });

  it('counts a ninth person once they confirm', () => {
    const extra = person('Zoya', null, null, { confirmIn: [day(16), '09:00', 'HKT'], confirmOut: [day(19), '18:00'], nights: true });
    expect(beds([...group(), person('Zoya', null, null)])).toEqual([4, 5, 5, 8, 8, 8]);
    expect(beds([...group(everyone({ nights: true })), extra])).toEqual([4, 7, 8, 9, 9, 6]);
  });

  it('lists a Bangkok bed on the 14th separately from Pattaya', () => {
    const counts = headcounts(DEMO, group({ AJ: { choice: 'near', nights: true } }), START).filter((c) => c.night === day(14));
    expect(counts.map((c) => [c.city, c.beds])).toEqual([['pattaya', 5], ['bangkok', 1]]);
  });

  it('never goes below the people confirmed or above those who could come, whatever the replies', () => {
    const names = group().map((p) => p.name);
    let seed = 20271013;
    const random = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
    for (let round = 0; round < 2000; round += 1) {
      const changes = Object.fromEntries(names.filter(() => random() < 0.6).map((n) => {
        const answers = nightsOfTrip(DEMO).filter(() => random() < 0.4).map((night) => ({ night, answer: (['in', 'maybe', 'out'] as const)[Math.floor(random() * 3)]!, by: 'self' as const }));
        return [n, { nights: random() < 0.5, answers, choice: 'straight' as const }];
      }));
      const people = group(changes);
      headcounts(DEMO, people, { bangkok: Math.floor(random() * 9), pattaya: Math.floor(random() * 9), phuket: Math.floor(random() * 9) }).forEach((c) => {
        const undecided = people.filter((p) => !planFor(DEMO, p).nights.find((n) => n.night === c.night)!.confirmed).length;
        expect(c.beds).toBeGreaterThanOrEqual(c.confirmed);
        expect(c.beds).toBeLessThanOrEqual(c.confirmed + undecided);
      });
    }
  });
});

describe('someone the organiser has not approved', () => {
  const added = { confirmIn: [day(13), '08:00'] as [string, string], confirmOut: [day(19), '18:00'] as [string, string], nights: true };
  const waiting = person('Zoya', null, null, { ...added, approved: false });
  const approved = person('Zoya', null, null, added);

  it('adds no beds, names, votes or costs until they are approved', () => {
    const [without, before, after] = [group(), [...group(), waiting], [...group(), approved]];
    expect(headcounts(DEMO, before, START)).toEqual(headcounts(DEMO, without, START));
    expect(headcounts(DEMO, after, START)).not.toEqual(headcounts(DEMO, without, START));
    expect(whosWhere(DEMO, before)).toEqual(whosWhere(DEMO, without));
    expect(sharePaid(DEMO, 100_000, 'phuket', [8, 8, 5], before)).toEqual(sharePaid(DEMO, 100_000, 'phuket', [8, 8, 5], without));
    expect(sharePaid(DEMO, 100_000, 'phuket', [9, 9, 6], after)!.owed!.has('zoya')).toBe(true);
    const stay = { id: 's', city: 'phuket' } as Stay;
    const vote = { personId: 'zoya', stayId: 's', value: 'no' as const };
    expect(countVotes(DEMO, 'phuket', [stay], [vote], before)).toMatchObject({ votersLeft: 8, tallies: [{ no: 0 }] });
    expect(countVotes(DEMO, 'phuket', [stay], [vote], after)).toMatchObject({ votersLeft: 8, tallies: [{ no: 1 }] });
  });

  it('has nothing to vote on, but still sees their own nights', () => {
    const trip = { stays: [{ id: 's', city: 'phuket' } as Stay], stops: [], votes: [] };
    expect(openVotes(DEMO, waiting, trip)).toEqual([]);
    expect(openVotes(DEMO, approved, trip)).toHaveLength(1);
    expect(bedNights(waiting)).toEqual([13, 14, 15, 16, 17, 18]);
  });
});
