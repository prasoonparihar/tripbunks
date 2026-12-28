import { Check, FileText, Loader, Pencil, Trash2, TriangleAlert, Upload } from 'lucide-react';
import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { MAX_TICKETS_EACH, MAX_TICKET_BYTES, type PersonView } from '../../../shared/api';
import { addDays, flightWindow, hasFlights, stopFor, type TripPlan } from '../../../shared/itinerary';
import type { TicketReading } from '../../../shared/ticket';
import type { Leg } from '../../../shared/types';
import { travelWords } from '../../../shared/travelWords';
import { listOf, longDay } from '../../../shared/words';
import { CallError, api } from '../../lib/api';
import { FIELDS, cellsFor, isUndecided, toBody, withTicket, type Cell, type FieldName, type LegCells } from '../../lib/flightForm';
import { useSave } from '../../lib/hooks';
import { travelIcons } from '../../lib/look';
import { FlowFoot, type StepProps } from './Flow';
import { Field, Problem, usePlan } from '../../ui';

function datesFor(plan: TripPlan): string[] {
  const [earliest, latest] = flightWindow(plan);
  const dates: string[] = [];
  for (let d = earliest; d <= latest; d = addDays(d, 1)) dates.push(d);
  return dates;
}

const LEGS = [
  { leg: 'in', title: 'inTitle', time: 'inTime', missing: 'addInTime', icon: 'Arrive' },
  { leg: 'out', title: 'outTitle', time: 'outTime', missing: 'addOutTime', icon: 'Leave' },
] as const;

export function Flights({ me, refresh, onSaved, onGroupFlight }: StepProps & { onGroupFlight: () => void }) {
  const plan = usePlan();
  const [cells, setCells] = useState<Record<Leg, LegCells>>(() => ({ in: cellsFor(plan, me, 'in'), out: cellsFor(plan, me, 'out') }));
  const [editing, setEditing] = useState<Record<Leg, boolean>>(() => ({ in: cells.in.date.value === '', out: cells.out.date.value === '' }));
  const { saving, problem, save } = useSave(refresh);

  const change = (leg: Leg, name: FieldName, cell: Cell) => setCells((c) => ({ ...c, [leg]: { ...c[leg], [name]: cell } }));
  const applyReading = useCallback(
    (reading: TicketReading) => {
      setCells((c) => ({ in: reading.in ? withTicket(c.in, reading.in) : c.in, out: reading.out ? withTicket(c.out, reading.out) : c.out }));
      setEditing((e) => ({ in: reading.in?.date ? false : e.in, out: reading.out?.date ? false : e.out }));
      if (reading.within && reading.within.to === plan.together?.to) onGroupFlight();
    },
    [plan.together?.to, onGroupFlight],
  );

  // Open a flight's details when the server found something wrong with them.
  const faults = problem?.fields;
  useEffect(() => {
    if (faults) setEditing((e) => ({ in: e.in || Object.keys(faults).some((f) => f.startsWith('in.')), out: e.out || Object.keys(faults).some((f) => f.startsWith('out.')) }));
  }, [faults]);

  const undecided = isUndecided(cells.in) || isUndecided(cells.out);
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (await save(() => api.saveFlights({ in: toBody(cells.in), out: toBody(cells.out) }))) onSaved();
  };

  return (
    <form onSubmit={(e) => void submit(e)} noValidate>
      {hasFlights(plan) ? (
        <>
          <h1>Drop in your tickets</h1>
          <p className="lead">A PDF or a screenshot is enough. We'll read the flights for you.</p>
          <Tickets me={me} refresh={refresh} onRead={applyReading} />
        </>
      ) : (
        <>
          <h1>When are you coming?</h1>
          <p className="lead">We'll use this to work out which nights you need a bed.</p>
        </>
      )}
      <div className="flights">
        {LEGS.map((l) => (
          <FlightCard
            key={l.leg}
            {...l}
            cells={cells[l.leg]}
            editing={editing[l.leg]}
            faults={faults ?? {}}
            onEdit={() => setEditing((e) => ({ ...e, [l.leg]: !e[l.leg] }))}
            onChange={(name, cell) => change(l.leg, name, cell)}
          />
        ))}
      </div>
      <Problem problem={problem} />
      <FlowFoot label="Looks right" saving={saving} disabled={undecided} note={undecided ? 'Choose between your ticket and what you typed.' : undefined} />
    </form>
  );
}

const shown = (plan: TripPlan, name: FieldName, value: string) => (name === 'date' ? longDay(value) : name === 'airport' ? (plan.airports[value]?.name ?? value) : value);

function FlightCard({ leg, title, time, missing, icon, cells, editing, faults, onEdit, onChange }: (typeof LEGS)[number] & {
  cells: LegCells;
  editing: boolean;
  faults: Record<string, string>;
  onEdit: () => void;
  onChange: (name: FieldName, cell: Cell) => void;
}) {
  const plan = usePlan();
  const say = travelWords(plan);
  const flying = hasFlights(plan);
  const Icon = travelIcons(plan)[icon];
  const type = (name: FieldName) => (value: string) => onChange(name, { value, from: 'person' });
  const fault = (name: FieldName) => faults[`${leg}.${name}`];
  const rivals = FIELDS.filter((f) => cells[f].rival !== undefined);
  const source = cells.time.value !== '' && cells.time.from === 'ticket' ? 'From your ticket' : cells.date.from === 'sheet' && cells.date.value !== '' ? "From the group's sheet. Check it's right" : null;

  return (
    <section className="flight" aria-label={say[title]}>
      <div className="flight-top">
        <span className="flight-icon">
          <Icon size={20} />
        </span>
        <h2>{say[title]}</h2>
        <button type="button" className="text-button" onClick={onEdit} aria-expanded={editing}>
          {editing ? 'Done' : <><Pencil size={15} /> Edit</>}
        </button>
      </div>

      {editing ? (
        <div className="flight-fields">
          <Field label="Date" error={fault('date')}>
            <select value={cells.date.value} onChange={(e) => type('date')(e.target.value)}>
              <option value="">Choose a day</option>
              {datesFor(plan).map((d) => (
                <option key={d} value={d}>
                  {longDay(d)}
                </option>
              ))}
            </select>
          </Field>
          <Field label={say[time]} error={fault('time')}>
            <input type="time" value={cells.time.value} onChange={(e) => type('time')(e.target.value)} />
          </Field>
          {flying && (
            <>
              <Field label="Flight number" error={fault('flightNo')}>
                <input value={cells.flightNo.value} maxLength={8} placeholder="TG917" autoCapitalize="characters" autoComplete="off" spellCheck={false} onChange={(e) => type('flightNo')(e.target.value.toUpperCase())} />
              </Field>
              <Field label="Airport" error={fault('airport')}>
                <select value={cells.airport.value} onChange={(e) => type('airport')(e.target.value)}>
                  {(leg === 'out' || plan.arrivesIn === null) && <option value="">Not sure yet</option>}
                  {Object.entries(plan.airports).map(([code, { name }]) => (
                    <option key={code} value={code}>
                      {name}
                    </option>
                  ))}
                </select>
              </Field>
            </>
          )}
        </div>
      ) : (
        <div className="flight-facts">
          {cells.time.value ? (
            <p className="flight-time">{cells.time.value}</p>
          ) : (
            <button type="button" className="flight-missing" onClick={onEdit}>
              {say[missing]}
            </button>
          )}
          <p>
            <strong>{longDay(cells.date.value)}</strong>
            <span>{[cells.airport.value && shown(plan, 'airport', cells.airport.value), cells.flightNo.value].filter(Boolean).join(' · ')}</span>
          </p>
        </div>
      )}
      {source && !editing && (
        <p className="flight-source">
          {cells.time.from === 'ticket' && <Check size={15} />} {source}
        </p>
      )}
      {rivals.map((name) => {
        const cell = cells[name];
        return (
          <div key={name} className="rival" role="group" aria-label="Choose one">
            <p>
              Your ticket says <strong>{shown(plan, name, cell.rival!)}</strong>, but you had <strong>{shown(plan, name, cell.value)}</strong>.
            </p>
            <button type="button" className="chip-button" onClick={() => onChange(name, { value: cell.rival!, from: 'ticket' })}>
              Use {shown(plan, name, cell.rival!)}
            </button>
            <button type="button" className="chip-button" onClick={() => onChange(name, { value: cell.value, from: 'person' })}>
              Keep {shown(plan, name, cell.value)}
            </button>
          </div>
        );
      })}
    </section>
  );
}

// ---------- Tickets ----------

type Outcome = { kind: 'reading' } | { kind: 'read' | 'unread' | 'failed'; text: string };
interface Added {
  key: number;
  fileName: string;
  outcome: Outcome;
}

function describe(plan: TripPlan, reading: TicketReading): string | null {
  const when = (leg: { date: string | null; time: string | null }) => [leg.date && longDay(leg.date), leg.time && `at ${leg.time}`].filter(Boolean).join(' ');
  const parts: string[] = [];
  if (reading.in) parts.push(`you land ${when(reading.in)}`.trim());
  if (reading.out) parts.push(`you fly home ${when(reading.out)}`.trim());
  if (reading.within) {
    const { flightNo, date, to } = reading.within;
    const { together } = plan;
    const next = together && stopFor(plan, together.toCity).name;
    if (together && flightNo === together.flightNo && date === together.date) parts.push(`you're on the group flight to ${next}`);
    else if (together && to === together.to) parts.push(`you fly to ${next} ${when(reading.within)}. The group is on ${together.flightNo} at ${together.leaves}, so tell an admin`);
    else parts.push(`you have a flight during the trip ${when(reading.within)}`);
  }
  if (parts.length === 0) return null;
  const text = listOf(parts);
  return `${text[0]!.toUpperCase()}${text.slice(1)}`;
}

const ACCEPT = 'application/pdf,image/png,image/jpeg,image/webp';

function Tickets({ me, refresh, onRead }: { me: PersonView; refresh: () => Promise<void>; onRead: (reading: TicketReading) => void }) {
  const plan = usePlan();
  const [added, setAdded] = useState<Added[]>([]);
  const [over, setOver] = useState(false);
  const { problem, save } = useSave(refresh);
  const next = useRef(1);
  const stored = me.private?.tickets ?? [];
  const full = stored.length >= MAX_TICKETS_EACH;

  const add = useCallback(
    async (files: File[]) => {
      for (const file of files) {
        const key = next.current++;
        const finish = (outcome: Outcome) => setAdded((all) => all.map((a) => (a.key === key ? { ...a, outcome } : a)));
        setAdded((all) => [...all, { key, fileName: file.name, outcome: { kind: 'reading' } }]);
        if (file.size > MAX_TICKET_BYTES) {
          finish({ kind: 'failed', text: 'Over 10 MB. Try a screenshot of it instead.' });
          continue;
        }
        // Reading happens here on this device while the file is stored.
        const [upload, reading] = await Promise.allSettled([api.addTicket(file), import('../../lib/readTicket').then((m) => m.readTicket(plan, file))]);
        if (upload.status === 'rejected') {
          finish({ kind: 'failed', text: upload.reason instanceof CallError ? upload.reason.message : "Couldn't save it. Try again." });
          continue;
        }
        void refresh();
        if (reading.status === 'rejected') console.warn('Ticket could not be read', reading.reason);
        const text = reading.status === 'fulfilled' ? describe(plan, reading.value) : null;
        if (reading.status === 'fulfilled' && text) onRead(reading.value);
        finish(text ? { kind: 'read', text } : { kind: 'unread', text: "Saved, but we couldn't read the flight. Tap Edit below to type it." });
      }
    },
    [onRead, refresh],
  );

  // Pasting a screenshot works too.
  useEffect(() => {
    const paste = (event: ClipboardEvent) => {
      const files = [...(event.clipboardData?.files ?? [])];
      if (files.length > 0) void add(files);
    };
    window.addEventListener('paste', paste);
    return () => window.removeEventListener('paste', paste);
  }, [add]);

  const names = new Map(added.map((a) => [a.key, a]));
  return (
    <div className="tickets">
      <label
        className={`drop${over ? ' is-over' : ''}${full ? ' is-full' : ''}`}
        onDragOver={(e) => {
          e.preventDefault();
          setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setOver(false);
          void add([...e.dataTransfer.files]);
        }}
      >
        <input
          type="file"
          accept={ACCEPT}
          multiple
          disabled={full}
          onChange={(e) => {
            void add([...(e.target.files ?? [])]);
            e.target.value = '';
          }}
        />
        <span className="drop-icon">
          <Upload size={24} />
        </span>
        <strong>{full ? `${MAX_TICKETS_EACH} tickets added` : 'Add tickets'}</strong>
        <span>{full ? 'Remove one to add another' : 'Only you and the admins can open them'}</span>
      </label>

      <ul className="files" aria-live="polite">
        {[...names.values()].map((a) => (
          <li key={a.key} data-outcome={a.outcome.kind}>
            <span className="file-icon">
              {a.outcome.kind === 'reading' ? <Loader size={18} className="spin" /> : a.outcome.kind === 'read' ? <Check size={18} /> : <TriangleAlert size={18} />}
            </span>
            <span>
              <strong>{a.outcome.kind === 'reading' ? 'Reading your ticket…' : a.outcome.text}</strong>
              <span>{a.fileName}</span>
            </span>
          </li>
        ))}
        {stored.length > 0 && added.length === 0 &&
          stored.map((t, i) => (
            <li key={t.id}>
              <span className="file-icon">
                <FileText size={18} />
              </span>
              <a href={`/api/tickets/${t.id}`} target="_blank" rel="noreferrer">
                Ticket {i + 1}
              </a>
              <button type="button" className="round-button" aria-label={`Remove ticket ${i + 1}`} onClick={() => void save(() => api.removeTicket(t.id))}>
                <Trash2 size={18} />
              </button>
            </li>
          ))}
      </ul>
      <Problem problem={problem} />
    </div>
  );
}
