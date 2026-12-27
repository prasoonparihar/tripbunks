/** The site owner's page: the setup password, every trip's link, and backups. Admins of a trip don't get any of this. */
import { BACKUP_FORMAT, BACKUP_TABLES, KEPT, MAX_BACKUP_BYTES, readBackup, type Backup, type BackupTable, type Row } from '../shared/backup';
import type { SiteState } from '../shared/api';
import { version } from '../package.json';
import { ownerCookie, sameSecret, sign } from './auth';
import type { Env } from './env';
import { Problem, readJson } from './problem';
import { linkOf, planOf, type TripRow } from './trips';

const MOST_TRIES = 10;
const HOUR = 60 * 60 * 1000;

/** One home or phone usually has a whole /64 of IPv6 addresses, so those count as one. */
export function networkOf(address: string): string {
  if (!address.includes(':')) return address;
  const [head = '', tail] = address.split('::');
  const left = head.split(':').filter(Boolean);
  const right = (tail ?? '').split(':').filter(Boolean);
  const groups = tail === undefined ? left : [...left, ...Array<string>(Math.max(0, 8 - left.length - right.length)).fill('0'), ...right];
  return groups.slice(0, 4).map((g) => g.replace(/^0+(?=.)/, '').toLowerCase()).join(':');
}

/** Each try is counted before it is checked, so many at once don't help. Only that network has to wait, never the owner elsewhere. */
export async function enterPassword(request: Request, env: Env): Promise<string> {
  const { password } = await readJson<{ password: string }>(request);
  const [who, now] = [await sign(env.SESSION_SECRET, `owner-try:${networkOf(request.headers.get('CF-Connecting-IP') ?? '')}`), Date.now()];
  const [, counted] = await env.DB.batch<{ tries: number }>([
    env.DB.prepare('DELETE FROM owner_tries WHERE since <= ?').bind(now - HOUR),
    env.DB.prepare('INSERT INTO owner_tries (who, tries, since) VALUES (?, 1, ?) ON CONFLICT (who) DO UPDATE SET tries = tries + 1 RETURNING tries').bind(who, now),
  ]);
  if (counted!.results[0]!.tries > MOST_TRIES) throw new Problem(429, 'Too many wrong passwords. Try again in an hour.');
  if (typeof password !== 'string' || !(await sameSecret(password, env.SETUP_PASSWORD || env.ORGANISER_CODE))) {
    throw new Problem(403, 'That password is not right.', { password: 'Wrong password.' });
  }
  await env.DB.prepare('DELETE FROM owner_tries WHERE who = ?').bind(who).run();
  return ownerCookie(request, env);
}

export async function siteState(env: Env): Promise<SiteState> {
  const { results } = await env.DB.prepare('SELECT * FROM trips WHERE deleted_at IS NULL ORDER BY archived_at IS NOT NULL, created_at').all<TripRow>();
  const trips = await Promise.all(results.map(async (row) => ({ id: row.id, name: planOf(row.plan).name, code: await linkOf(env, row), archived: row.archived_at !== null })));
  return { code: env.GROUP_CODE, trips };
}

const LIVE = 'SELECT id FROM trips WHERE deleted_at IS NULL';
const LIVE_MEMBERS = `SELECT id FROM members WHERE trip_id IN (${LIVE})`;
const ONLY: Partial<Record<BackupTable, string>> = {
  trips: 'deleted_at IS NULL',
  stay_rates: `stay_id IN (SELECT id FROM stays WHERE trip_id IN (${LIVE}))`,
  activity: `trip_id IN (${LIVE}) ORDER BY id`,
  updates: `trip_id IN (${LIVE}) ORDER BY id`,
  comments: `trip_id IN (${LIVE}) ORDER BY id`,
  expense_shares: `expense_id IN (SELECT id FROM expenses WHERE trip_id IN (${LIVE}))`,
};
const where = (table: BackupTable): string => ONLY[table] ?? ((KEPT[table] as readonly string[]).includes('trip_id') ? `trip_id IN (${LIVE})` : `member_id IN (${LIVE_MEMBERS})`);
const read = (column: string) => (column === 'claimed' ? '(profile_id IS NOT NULL OR reset_mac IS NOT NULL) AS claimed' : column);

/** Every trip that isn't deleted, without PINs, sign-ins, one-time codes, links or ticket files. */
export async function makeBackup(env: Env): Promise<Backup> {
  // One batch, so the tables match each other even while people are saving.
  const read_ = await env.DB.batch<Row>(BACKUP_TABLES.map((t) => env.DB.prepare(`SELECT ${KEPT[t].map(read).join(', ')} FROM ${t} WHERE ${where(t)}`)));
  const tables = Object.fromEntries(BACKUP_TABLES.map((t, i) => [t, read_[i]!.results])) as Backup['tables'];
  // A trip from before plans were stored gets the plan it uses now.
  tables.trips = tables.trips.map((row) => ({ ...row, plan: JSON.stringify(planOf(row.plan as string | null)) }));
  return { app: 'tripbunks', format: BACKUP_FORMAT, version, madeAt: new Date().toISOString(), tables };
}

/** D1 takes up to 2 MB in one value, so long tables go in pieces. */
const PIECE = 500_000;
export function pieces(rows: Row[]): string[] {
  const out: string[] = [];
  let [piece, size] = [[] as string[], 0];
  for (const row of rows.map((r) => JSON.stringify(r))) {
    if (piece.length > 0 && size + row.length > PIECE) {
      out.push(`[${piece.join(',')}]`);
      [piece, size] = [[], 0];
    }
    piece.push(row);
    size += row.length;
  }
  return piece.length > 0 ? [...out, `[${piece.join(',')}]`] : out;
}

const field = (column: string) => `json_extract(value, '$.${column}')`;

function insert(env: Env, table: BackupTable, rows: string): D1PreparedStatement {
  const columns = KEPT[table].filter((c) => c !== 'claimed') as string[];
  const values = columns.map((c) => (c === 'chosen_stay_id' ? 'NULL' : field(c)));
  if (table === 'members') {
    // Someone who had a PIN needs a code from an admin, so nobody else with the link can take their name. No code matches this.
    columns.push('reset_mac', 'reset_expires');
    values.push(`CASE WHEN ${field('claimed')} = 1 THEN 'restored' END`, `CASE WHEN ${field('claimed')} = 1 THEN 0 END`);
  }
  if (table === 'admins') {
    columns.push('key');
    values.push('lower(hex(randomblob(16)))');
  }
  return env.DB.prepare(`INSERT INTO ${table} (${columns.join(', ')}) SELECT ${values.join(', ')} FROM json_each(?)`).bind(rows);
}

/** Puts a backup into a site with no trips. All of it or none of it. */
export async function restoreBackup(request: Request, env: Env): Promise<{ trips: number }> {
  const text = await request.text();
  if (text.length > MAX_BACKUP_BYTES) throw new Problem(413, 'That file is too big to be a TripBunks backup.');
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Problem(400, 'That is not a TripBunks backup.');
  }
  const backup = readBackup(data);
  if (typeof backup === 'string') throw new Problem(400, backup);
  const notEmpty = new Problem(409, 'This site already has a trip, or one deleted in the last 7 days. A backup can only go into an empty site.');
  const isEmpty = async () => (await env.DB.prepare('SELECT 1 FROM trips').first()) === null;
  if (!(await isEmpty())) throw notEmpty;
  try {
    await env.DB.batch([
      // Fails, and undoes everything, if someone made a trip a moment ago.
      env.DB.prepare("INSERT INTO settings (key, value) SELECT 'restoring', CASE WHEN EXISTS (SELECT 1 FROM trips) THEN NULL ELSE '1' END"),
      ...BACKUP_TABLES.flatMap((t) => pieces(backup.tables[t]).map((rows) => insert(env, t, rows))),
      // Places and stays point at each other, so the chosen stay goes in once the stays are there.
      ...pieces(backup.tables.stops).map((rows) =>
        env.DB.prepare(`UPDATE stops SET chosen_stay_id = given.stay FROM (SELECT ${field('trip_id')} AS trip, ${field('city')} AS city, ${field('chosen_stay_id')} AS stay FROM json_each(?)) AS given WHERE trip_id = given.trip AND stops.city = given.city`).bind(rows),
      ),
      env.DB.prepare("DELETE FROM settings WHERE key = 'restoring'"),
    ]);
  } catch (error) {
    if (!(await isEmpty())) throw notEmpty;
    // The database's message can quote what is in the file, so only its kind is logged.
    console.error('A backup did not fit', error instanceof Error ? error.name : 'unknown');
    throw new Problem(400, 'That backup is damaged, so nothing was restored.');
  }
  return { trips: backup.tables.trips.length };
}
