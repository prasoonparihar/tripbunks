import { createExecutionContext } from 'cloudflare:test';
import { env } from 'cloudflare:workers';
import { beforeEach, describe, expect, it } from 'vitest';
import type { SiteState, TripState } from '../../shared/api';
import { BACKUP_TABLES, KEPT, readBackup, type Backup } from '../../shared/backup';
import type { Env } from '../../worker/env';
import worker from '../../worker/index';
import { networkOf, pieces } from '../../worker/site';
import { Phone, reset } from './helpers';

const PASSWORD = 'test-organiser-code'; // This test site is an older copy, whose owner's code is its password.
const enter = (phone: Phone, password = PASSWORD) => phone.call<SiteState>('POST', '/api/site/enter', { password });

beforeEach(async () => {
  await reset();
  await env.DB.prepare('DELETE FROM owner_tries').run();
});

/** The demo trip, with someone's answers in every table. */
async function filled(): Promise<Phone> {
  const phone = new Phone();
  const [rahul, second] = (await phone.trip()).people;
  await phone.claim(rahul!.id);
  await phone.raw('GET', `/o/${PASSWORD}`);
  await phone.call('POST', '/api/become-admin');
  await phone.call('PUT', '/api/me/flights', {
    in: { date: '2027-10-13', time: '10:00', flightNo: 'AB 123', airport: 'BKK', source: 'typed' },
    out: { date: '2027-10-19', time: '18:00', flightNo: null, airport: 'HKT', source: 'typed' },
  });
  const now = Date.now();
  const id = rahul!.id;
  await env.DB.batch([
    env.DB.prepare("INSERT OR REPLACE INTO nights VALUES (?, '2027-10-14', 'in', 'self')").bind(id),
    env.DB.prepare("INSERT OR REPLACE INTO prefs (member_id, sharing, note) VALUES (?, 'own-bed', 'Quote '' and <b>')").bind(id),
    env.DB.prepare("INSERT OR IGNORE INTO ticks SELECT ?, 'passport'").bind(id),
    env.DB.prepare("INSERT INTO votes (trip_id, member_id, stay_id, value) SELECT trip_id, ?, id, 'love' FROM stays LIMIT 1").bind(id),
    env.DB.prepare("UPDATE stops SET booked_by = ?, chosen_stay_id = (SELECT id FROM stays WHERE city = 'bangkok'), booked_count = 4, paid_minor = 123456, join_url = 'https://example.com/join' WHERE city = 'bangkok'").bind(id),
    env.DB.prepare('INSERT INTO tickets (id, member_id, mime, bytes, added_at) VALUES (?, ?, ?, 1, ?)').bind('ticket-1', second!.id, 'image/png', now),
    env.DB.prepare("UPDATE trips SET chat_link = 'https://chat.whatsapp.com/AbCdEf123456'"),
    env.DB.prepare("INSERT INTO updates (trip_id, at, who, text) VALUES ('first', 1, 'Asha', 'Booked'), ('first', 2, 'Asha', 'Two\nlines')"),
    env.DB.prepare("INSERT INTO comments (trip_id, stay_id, member_id, at, text, question) SELECT trip_id, id, ?, 3, 'Pool?', 1 FROM stays LIMIT 1").bind(id),
    env.DB.prepare("INSERT INTO comments (trip_id, stay_id, member_id, at, text, removed) SELECT trip_id, id, NULL, 4, '', 1 FROM stays LIMIT 1"),
    env.DB.prepare("INSERT INTO seen SELECT ?, 'updates', 1").bind(id),
    env.DB.prepare("INSERT INTO expenses (id, trip_id, at, what, currency, amount_minor, settled_minor, paid_by, added_by, split, revision) VALUES ('exp-1', 'first', 5, 'Taxi', 'INR', 101, 101, ?1, ?2, 'equal', 'r')").bind(id, second!.id),
    env.DB.prepare("INSERT INTO expense_shares VALUES ('exp-1', ?1, 1, 51), ('exp-1', ?2, 1, 50)").bind(id, second!.id),
    env.DB.prepare("INSERT INTO payments (id, trip_id, at, from_member, to_member, amount_minor) VALUES ('pay-1', 'first', 6, ?, ?, 50)").bind(second!.id, id),
  ]);
  return phone;
}

const backupFrom = async (phone: Phone): Promise<Backup> => (await phone.call<Backup>('GET', '/api/site/backup')).body;
const wipe = () => env.DB.batch(['trips', 'profiles', 'phones'].map((t) => env.DB.prepare(`DELETE FROM ${t}`)));

describe('the setup password', () => {
  it('lets the owner in, and nobody without it', async () => {
    const phone = new Phone('');
    for (const path of ['/api/site', '/api/site/backup']) expect((await phone.call('GET', path)).status).toBe(401);
    expect((await phone.call('POST', '/api/site/restore', {})).status).toBe(401);
    expect((await enter(phone, 'wrong')).status).toBe(403);
    const inside = await enter(phone);
    expect([inside.status, inside.body.trips.length]).toEqual([200, 1]);
    expect((await phone.call('GET', '/api/site')).status).toBe(200);
  });
  it('is not enough to be an admin of a trip', async () => {
    const admin = await filled();
    const friend = new Phone();
    const other = (await friend.trip()).people.find((p) => !p.claimed)!;
    await friend.claim(other.id);
    expect((await friend.call('GET', '/api/site/backup')).status).toBe(401);
    // Being an admin is not enough either.
    expect((await admin.trip()).admin).toBe(true);
    expect((await admin.call('GET', '/api/site/backup')).status).toBe(401);
  });
  it('refuses a call another website could make', async () => {
    const phone = new Phone(null);
    expect((await phone.call('POST', '/api/site/enter', { password: PASSWORD })).status).toBe(401);
  });
  it('stops one network guessing, but not the owner somewhere else', async () => {
    const from = (address: string, password: string) =>
      new Phone('').raw('POST', '/api/site/enter', JSON.stringify({ password }), { 'CF-Connecting-IP': address }).then((r) => r.status);
    const tries = await Promise.all(Array.from({ length: 15 }, (_, i) => from('203.0.113.9', `guess-${i}`)));
    expect(tries.filter((s) => s === 403)).toHaveLength(10);
    expect(tries.filter((s) => s === 429)).toHaveLength(5);
    expect(await from('203.0.113.9', PASSWORD)).toBe(429);
    expect(await from('203.0.113.10', PASSWORD)).toBe(200);
    const { results } = await env.DB.prepare('SELECT who FROM owner_tries').all<{ who: string }>();
    expect(results.every((r) => !r.who.includes('203'))).toBe(true);
    await env.DB.prepare('UPDATE owner_tries SET since = since - 3600001').run();
    expect(await from('203.0.113.9', PASSWORD)).toBe(200);
  });
  it('treats a home IPv6 network as one address', () => {
    expect(networkOf('2001:db8:1:2:aaaa::1')).toBe(networkOf('2001:0db8:0001:0002:bbbb:cccc:dddd:eeee'));
    expect(networkOf('2001:db8:1:3::1')).not.toBe(networkOf('2001:db8:1:2::1'));
    expect(networkOf('2001:db8::1')).toBe('2001:db8:0:0');
    expect(networkOf('203.0.113.9')).toBe('203.0.113.9');
  });
});

describe('a new copy, with only a setup password', () => {
  const NEW = { ...env, GROUP_CODE: undefined, ORGANISER_CODE: undefined, SETUP_PASSWORD: 'correct horse battery' } as unknown as Env;
  const ask = (path: string, change: Partial<Env> = {}, init: RequestInit = {}) =>
    worker.fetch!(new Request(`https://trip.test${path}`, init) as never, { ...NEW, ...change } as Env, createExecutionContext());

  it('gives the owner a link that opens the site, and ends their cookie when the password changes', async () => {
    const reply = await ask('/api/site/enter', {}, { method: 'POST', headers: { 'X-Trip-Code': '' }, body: JSON.stringify({ password: 'correct horse battery' }) });
    expect(reply.status).toBe(200);
    const { code } = (await reply.json()) as SiteState;
    expect(code).toMatch(/^[0-9a-f]{32}$/);
    expect((await ask('/api/trip', {}, { headers: { 'X-Trip-Code': code } })).status).toBe(200);
    const headers = { 'X-Trip-Code': '', Cookie: reply.headers.get('Set-Cookie')!.split(';')[0]! };
    expect((await ask('/api/site', {}, { headers })).status).toBe(200);
    expect((await ask('/api/site', { SETUP_PASSWORD: 'another long password' }, { headers })).status).toBe(401);
  });
  it.each([
    ['SETUP_PASSWORD', undefined],
    ['SETUP_PASSWORD', 'changeme'],
    ['SETUP_PASSWORD', 'elevenchars'],
    ['SESSION_SECRET', undefined],
    ['GROUP_CODE', 'only-eleven'],
  ])('stays closed when %s is %s, and says which one without showing it', async (key, value) => {
    for (const path of ['/api/trip', '/', '/o/undefined', '/t/undefined']) expect((await ask(path, { [key]: value })).status).toBe(503);
    const text = await (await ask('/', { [key]: value })).text();
    expect(text).toContain(key);
    if (value && value !== 'changeme') expect(text).not.toContain(value);
  });
});

describe('a backup', () => {
  it('decides about every column, so a new one is never forgotten or leaked', async () => {
    const LEFT_OUT: Record<string, string[]> = {
      trips: ['link_version', 'deleted_at', 'was_first'],
      members: ['profile_id', 'pin_fails', 'locked_until', 'lock_level', 'reset_mac', 'reset_expires', 'reset_fails', 'old_session'],
      admins: ['key'],
      activity: ['id'],
      updates: ['id'],
      comments: ['id'],
    };
    const TABLES_LEFT_OUT = ['settings', 'profiles', 'phones', 'phone_members', 'tickets', 'admin_invites', 'owner_tries', 'seen'];
    const { results } = await env.DB.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'old!_%' ESCAPE '!' AND name NOT LIKE 'sqlite!_%' ESCAPE '!' AND name NOT LIKE '!_cf%' ESCAPE '!' AND name <> 'd1_migrations'").all<{ name: string }>();
    expect(results.map((r) => r.name).sort()).toEqual([...BACKUP_TABLES, ...TABLES_LEFT_OUT].sort());
    for (const table of BACKUP_TABLES) {
      const columns = (await env.DB.prepare(`SELECT name FROM pragma_table_info('${table}')`).all<{ name: string }>()).results.map((c) => c.name);
      expect(columns.sort(), table).toEqual([...KEPT[table].filter((c) => c !== 'claimed'), ...(LEFT_OUT[table] ?? [])].sort());
    }
  });

  it('survives being wiped and restored, without PINs or sign-ins', async () => {
    const phone = await filled();
    await enter(phone);
    const before = await backupFrom(phone);
    for (const table of BACKUP_TABLES) expect(before.tables[table].length, table).toBeGreaterThan(0);
    const secrets = (await env.DB.prepare('SELECT pin_mac AS s FROM profiles UNION SELECT key FROM admins UNION SELECT id FROM phones').all<{ s: string }>()).results;
    expect(secrets.length).toBeGreaterThan(2);
    for (const { s } of secrets) expect(JSON.stringify(before)).not.toContain(s);
    expect((await phone.call('POST', '/api/site/restore', before)).status).toBe(409);

    await wipe();
    expect(await phone.call('POST', '/api/site/restore', before)).toMatchObject({ status: 200, body: { trips: 1 } });
    expect((await backupFrom(phone)).tables).toEqual(before.tables);
    expect((await env.DB.prepare("SELECT 1 FROM settings WHERE key = 'restoring'").first())).toBeNull();
  });

  it("keeps a restored person's name safe until the owner or an admin lets them back in", async () => {
    const phone = await filled();
    await enter(phone);
    const before = await backupFrom(phone);
    await wipe();
    await phone.call('POST', '/api/site/restore', before);
    const stranger = new Phone();
    const me = (await stranger.trip()).people.find((p) => p.claimed || p.resetting)!;
    expect(me.resetting).toBe(true);
    for (const body of [{}, { code: 'restored' }, { code: '' }]) expect((await stranger.call('POST', '/api/claim', { personId: me.id, pin: '9999', ...body })).status).toBe(403);
    // The owner chooses a new PIN, becomes an admin again, and finds their answers.
    const owner = new Phone();
    await enter(owner);
    expect((await owner.call('POST', '/api/claim', { personId: me.id, pin: '1234', replacePin: true })).status).toBe(200);
    expect((await owner.call('POST', '/api/become-admin')).status).toBe(200);
    const trip = (await owner.call<TripState>('GET', '/api/trip')).body;
    expect([trip.admin, trip.people.find((p) => p.id === me.id)!.name]).toEqual([true, me.name]);
  });

  it('leaves out deleted trips', async () => {
    const phone = await filled();
    const { plan } = await phone.trip();
    expect((await phone.call('POST', '/api/organise/delete', { name: plan.name })).status).toBe(200);
    await enter(phone);
    const { tables } = await backupFrom(phone);
    for (const table of BACKUP_TABLES) expect(tables[table], table).toEqual([]);
  });

  it('puts back all of a damaged file or none of it', async () => {
    const phone = await filled();
    await enter(phone);
    const good = await backupFrom(phone);
    await wipe();
    const change = (edit: (b: Backup) => void) => {
      const copy = structuredClone(good);
      edit(copy);
      return copy;
    };
    const bad = [
      {}, [], { ...good, app: 'other' }, { ...good, format: 3 },
      change((b) => void (b.tables.trips = [])),
      change((b) => void (b.tables.trips[0]!.plan = '{}')),
      change((b) => void (b.tables.stays[0]!.url = 'javascript:alert(1)')),
      change((b) => void (b.tables.votes[0]!.stay_id = 'nowhere')),
      change((b) => void (b.tables.stops[0]!.chosen_stay_id = 'nowhere')),
      change((b) => void (b.tables.members[0]!.name = null)),
      change((b) => void ((b.tables.members[0] as Record<string, unknown>).name = { a: 1 })),
      change((b) => void (b.tables.trips[0]!.chat_link = 'https://evil.example/')),
      change((b) => void (b.tables.expenses[0]!.paid_by = 'nowhere')),
      change((b) => void (b.tables.expense_shares[0]!.member_id = 'nowhere')),
      change((b) => void (b.tables.payments[0]!.to_member = 'nowhere')),
      change((b) => void (b.tables.comments[0]!.stay_id = 'nowhere')),
      change((b) => void delete (b.tables as Partial<Backup['tables']>).expenses),
      change((b) => void delete (b.tables as Partial<Backup['tables']>).nights),
    ];
    for (const [i, file] of bad.entries()) {
      expect((await phone.call('POST', '/api/site/restore', file)).status, String(i)).toBe(400);
      expect(await env.DB.prepare('SELECT (SELECT COUNT(*) FROM trips) + (SELECT COUNT(*) FROM members) AS n').first('n'), String(i)).toBe(0);
    }
    expect((await phone.raw('POST', '/api/site/restore', 'not json')).status).toBe(400);
    expect((await phone.call('POST', '/api/site/restore', good)).status).toBe(200);
  });

  it('can still restore a file from before there were expenses and comments', async () => {
    const phone = await filled();
    await enter(phone);
    const old = structuredClone(await backupFrom(phone)) as unknown as { format: number; tables: Record<string, Record<string, unknown>[]> };
    old.format = 1;
    for (const table of ['updates', 'comments', 'expenses', 'expense_shares', 'payments']) delete old.tables[table];
    for (const trip of old.tables.trips!) delete trip.chat_link;
    await wipe();
    expect((await phone.call('POST', '/api/site/restore', old)).status).toBe(200);
    const { tables } = await backupFrom(phone);
    expect([tables.members.length, tables.expenses.length]).toEqual([old.tables.members!.length, 0]);
  });

  it('ignores columns it does not know', () => {
    const tables = Object.fromEntries(BACKUP_TABLES.map((t) => [t, []])) as unknown as Backup['tables'];
    tables.trips = [{ id: 'a', plan: '{"name":"A","stops":[{}]}', link_version: 9, 'x); DROP TABLE trips': 1 }];
    const read = readBackup({ app: 'tripbunks', format: 1, tables });
    expect(typeof read === 'string' ? read : Object.keys(read.tables.trips[0]!)).toEqual([...KEPT.trips]);
  });

  it('splits long tables into pieces that fit, and loses no rows', () => {
    const rows = Array.from({ length: 30 }, (_, i) => ({ i, text: 'x'.repeat(50_000) }));
    const split = pieces(rows);
    expect(split.length).toBeGreaterThan(1);
    expect(split.flatMap((p) => JSON.parse(p) as unknown[])).toEqual(rows);
    expect(pieces([])).toEqual([]);
  });
});
