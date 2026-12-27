/** What a backup file holds. It is a list of what goes in, so anything new or secret stays out until someone adds it here. */
import { chatLink } from './talk';

export const BACKUP_FORMAT = 2;
export const MAX_BACKUP_BYTES = 5 * 1024 * 1024;

type Value = string | number | null;
export type Row = Record<string, Value>;

/** In the order a restore puts them back. */
export const KEPT = {
  trips: ['id', 'plan', 'reply_by', 'book_by', 'is_first', 'created_at', 'version', 'archived_at', 'chat_link'],
  members: [
    'id', 'trip_id', 'name', 'position', 'approved', 'sheet_land_date', 'sheet_land_time', 'sheet_leave_date', 'sheet_leave_time', 'arrival_choice', 'nights_confirmed',
    // 1 if someone had chosen a PIN. The PIN itself is never in the file.
    'claimed',
  ],
  flights: ['member_id', 'leg', 'date', 'time', 'flight_no', 'airport', 'source'],
  nights: ['member_id', 'night', 'answer', 'set_by'],
  prefs: ['member_id', 'sharing', 'note'],
  ticks: ['member_id', 'item'],
  stops: ['trip_id', 'city', 'start_count', 'booked_by', 'chosen_stay_id', 'booked_count', 'paid_minor', 'join_url', 'address', 'check_in', 'check_out', 'house_note'],
  stays: [
    'id', 'trip_id', 'city', 'position', 'name', 'area', 'url', 'sleeps', 'double_beds', 'single_beds', 'bed_note', 'min_nights', 'checked_on', 'good_to_know', 'watch_out',
    'quote_minor', 'added_by', 'checked_by', 'hidden', 'revision', 'changes',
  ],
  stay_rates: ['stay_id', 'night', 'amount_minor'],
  votes: ['trip_id', 'member_id', 'stay_id', 'value', 'changes_seen'],
  admins: ['member_id', 'added_at'],
  activity: ['trip_id', 'at', 'who', 'what'],
  updates: ['trip_id', 'at', 'who', 'text'],
  comments: ['trip_id', 'stay_id', 'member_id', 'at', 'text', 'question', 'answered', 'removed'],
  expenses: ['id', 'trip_id', 'at', 'what', 'currency', 'amount_minor', 'settled_minor', 'paid_by', 'added_by', 'split', 'revision', 'edited', 'cancelled_by'],
  expense_shares: ['expense_id', 'member_id', 'weight', 'owed_minor'],
  payments: ['id', 'trip_id', 'at', 'from_member', 'to_member', 'amount_minor', 'confirmed', 'cancelled_by'],
} as const satisfies Record<string, readonly string[]>;
export type BackupTable = keyof typeof KEPT;
/** Not in files from format 1. */
const SINCE_2: readonly BackupTable[] = ['updates', 'comments', 'expenses', 'expense_shares', 'payments'];
export const BACKUP_TABLES = Object.keys(KEPT) as BackupTable[];

export interface Backup {
  app: 'tripbunks';
  format: number;
  version: string;
  madeAt: string;
  tables: Record<BackupTable, Row[]>;
}

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const isValue = (v: unknown): v is Value => v === null || typeof v === 'string' || (typeof v === 'number' && Number.isFinite(v));
const isWeb = (v: Value | undefined): boolean => v === null || v === undefined || (typeof v === 'string' && (v === '' || /^https?:\/\//i.test(v)));

function hasPlan(row: Row): boolean {
  try {
    const plan: unknown = JSON.parse(String(row.plan));
    return isObject(plan) && typeof plan.name === 'string' && Array.isArray(plan.stops) && plan.stops.length > 0;
  } catch {
    return false; // Not JSON, so not a plan.
  }
}

/** Checks a backup file, and keeps only the columns a backup may hold. Answers with what is wrong if it can't be used. */
export function readBackup(data: unknown): Backup | string {
  if (!isObject(data) || data.app !== 'tripbunks' || !isObject(data.tables)) return 'That is not a TripBunks backup.';
  if (data.format !== 1 && data.format !== BACKUP_FORMAT) return 'That backup is from a different version of TripBunks. Update this site first, then try again.';
  const tables = {} as Record<BackupTable, Row[]>;
  for (const table of BACKUP_TABLES) {
    const rows = data.format === 1 && SINCE_2.includes(table) ? [] : data.tables[table];
    if (!Array.isArray(rows)) return 'That backup is incomplete.';
    tables[table] = [];
    for (const row of rows as unknown[]) {
      if (!isObject(row)) return 'That backup is damaged.';
      const kept = Object.fromEntries(KEPT[table].map((column) => [column, row[column] ?? null]));
      if (!Object.values(kept).every(isValue)) return 'That backup is damaged.';
      tables[table].push(kept as Row);
    }
  }
  if (tables.trips.length === 0) return 'That backup has no trips in it.';
  if (!tables.trips.every((t) => hasPlan(t) && (t.chat_link === null || chatLink(String(t.chat_link)) === t.chat_link)) || !tables.stays.every((s) => isWeb(s.url)) || !tables.stops.every((s) => isWeb(s.join_url))) return 'That backup is damaged.';
  return { app: 'tripbunks', format: BACKUP_FORMAT, version: String(data.version), madeAt: String(data.madeAt), tables };
}
