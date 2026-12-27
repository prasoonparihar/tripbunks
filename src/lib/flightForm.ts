/** The flights form: what is in each box, and who put it there. */
import type { FlightBody, PersonView } from '../../shared/api';
import type { TripPlan } from '../../shared/itinerary';
import type { TicketLeg } from '../../shared/ticket';
import type { Leg } from '../../shared/types';

export type FieldName = 'date' | 'time' | 'flightNo' | 'airport';
export const FIELDS: readonly FieldName[] = ['date', 'time', 'flightNo', 'airport'];

export interface Cell {
  value: string;
  /** The person's own words beat the sheet's, and a ticket never silently replaces them. */
  from: 'sheet' | 'person' | 'ticket';
  /** A ticket that disagrees with what the person had. */
  rival?: string;
}
export type LegCells = Record<FieldName, Cell>;

export function cellsFor(plan: TripPlan, person: PersonView, leg: Leg): LegCells {
  const confirmed = person.confirmed[leg];
  const flight = confirmed ?? person.sheet?.[leg];
  const from = confirmed ? (confirmed.source === 'ticket' ? 'ticket' : 'person') : 'sheet';
  // Most people arrive at the first airport of the first place, so start there.
  const usual = Object.keys(plan.airports).find((code) => plan.arrivesIn !== null && plan.airports[code]!.city === plan.arrivesIn);
  return {
    date: { value: flight?.date ?? '', from },
    time: { value: flight?.time ?? '', from },
    flightNo: { value: flight?.flightNo ?? '', from },
    airport: { value: flight?.airport ?? (leg === 'in' ? (usual ?? '') : ''), from },
  };
}

/** Puts a ticket's details into the form. Where they disagree with the person, both are kept so they can choose. */
export function withTicket(cells: LegCells, ticket: TicketLeg): LegCells {
  const merge = (name: FieldName): Cell => {
    const [now, next] = [cells[name], ticket[name]];
    if (!next) return now;
    if (next !== now.value && now.from === 'person' && now.value !== '') return { ...now, rival: next };
    return { value: next, from: 'ticket' };
  };
  return { date: merge('date'), time: merge('time'), flightNo: merge('flightNo'), airport: merge('airport') };
}

export const isUndecided = (cells: LegCells): boolean => FIELDS.some((f) => cells[f].rival !== undefined);

export function toBody(cells: LegCells): FlightBody {
  const filled = FIELDS.filter((f) => cells[f].value !== '');
  return {
    date: cells.date.value,
    time: cells.time.value || null,
    flightNo: cells.flightNo.value || null,
    airport: cells.airport.value || null,
    source: cells.time.from === 'ticket' && filled.every((f) => cells[f].from !== 'person') ? 'ticket' : 'typed',
  };
}
