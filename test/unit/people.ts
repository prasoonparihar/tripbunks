import type { ArrivalChoice, Flight, NightAnswer, Traveller } from '../../shared/types';

const flight = (date: string, time: string | null, source: Flight['source'], airport: string | null = null): Flight => ({
  date, time, flightNo: null, airport, source,
});

interface Extra {
  confirmIn?: [date: string, time: string | null, airport?: string];
  confirmOut?: [date: string, time: string | null];
  answers?: NightAnswer[];
  choice?: ArrivalChoice;
  nights?: boolean;
  approved?: boolean;
}

/** Oct day numbers keep the tests readable: day(13) is 2027-10-13. */
export const day = (d: number) => `2027-10-${String(d).padStart(2, '0')}`;

export function person(name: string, land: [number, string | null] | null, leave: number | null, extra: Extra = {}): Traveller {
  return {
    id: name.toLowerCase(),
    name,
    sheet: land && leave ? { in: flight(day(land[0]), land[1], 'sheet'), out: flight(day(leave), null, 'sheet') } : null,
    confirmed: {
      in: extra.confirmIn ? flight(extra.confirmIn[0], extra.confirmIn[1], 'ticket', extra.confirmIn[2] ?? null) : null,
      out: extra.confirmOut ? flight(extra.confirmOut[0], extra.confirmOut[1], 'ticket') : null,
    },
    answers: extra.answers ?? [],
    arrivalChoice: extra.choice ?? null,
    nightsConfirmed: extra.nights ?? false,
    approved: extra.approved ?? true,
  };
}

/** The eight people exactly as seed/trip.json has them. */
export const SHEET: Record<string, [[number, string | null], number]> = {
  Asha: [[13, '09:20'], 19],
  AJ: [[14, '16:40'], 18],
  Maya: [[13, null], 18],
  Rohan: [[13, '09:20'], 18],
  Priya: [[14, '10:35'], 19],
  Vikram: [[14, '10:35'], 19],
  Noor: [[13, '18:10'], 19],
  Avi: [[15, '11:15'], 19],
};

/** The group, with any changes for named people. */
export function group(changes: Record<string, Extra> = {}): Traveller[] {
  return Object.entries(SHEET).map(([name, [land, leave]]) => person(name, land, leave, changes[name]));
}

export const START = { bangkok: 4, pattaya: 5, phuket: 8 } as const;
