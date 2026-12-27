import { applyD1Migrations } from 'cloudflare:test';
import { env } from 'cloudflare:workers';
import { expect, it } from 'vitest';
import { pinMac, sign } from '../../worker/auth';
import { Phone } from './helpers';

const run = (statements: string[]) => env.DB.batch(statements.map((sql) => env.DB.prepare(sql)));
const all = async (sql: string) => (await env.DB.prepare(sql).all()).results;

/** Back to the tables as they were before trips were stored, with a trip in use. */
async function oldSite(): Promise<void> {
  const tables = (await all("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_cf_%'")) as { name: string }[];
  // Newest first, so nothing is left pointing at a table that has gone.
  await run(tables.reverse().map((t) => `DROP TABLE ${t.name}`));
  await applyD1Migrations(env.DB, env.TEST_MIGRATIONS.slice(0, 4));
  const pin = await pinMac(env, 'asha', '4821');
  await run([
    "INSERT INTO settings VALUES ('reply_by', '2027-08-31'), ('book_by', '2027-09-07'), ('rate', '{\"inrPerThbE4\":27000,\"date\":\"2026-12-24\",\"fetchedAt\":99999999999999}')",
    `INSERT INTO people (id, name, position, pin_mac, session_version, arrival_choice, nights_confirmed, sheet_land_date, sheet_leave_date) VALUES
      ('asha', 'Asha', 1, '${pin}', 3, 'bangkok', 1, '2027-10-14', '2027-10-19'), ('rohan', 'Rohan', 2, 'abc', 1, 'late-ride', 0, NULL, NULL), ('maya', 'Maya', 3, NULL, 1, NULL, 0, NULL, NULL)`,
    "UPDATE people SET approved = 0, lock_level = 2 WHERE id = 'rohan'",
    "INSERT INTO flights VALUES ('asha', 'in', '2027-10-14', '22:00', 'AB1', 'BKK', 'ticket'), ('asha', 'out', '2027-10-19', NULL, NULL, NULL, 'typed')",
    "INSERT INTO nights VALUES ('asha', '2027-10-15', 'maybe', 'self'), ('rohan', '2027-10-16', 'out', 'organiser')",
    "INSERT INTO prefs VALUES ('asha', 'own-bed', 'Light sleeper', 1, 0, 1, 0)",
    "INSERT INTO stays (id, city, position, name, area, url, sleeps, double_beds, single_beds, checked_on, quote_satang) VALUES ('s1', 'phuket', 1, 'Villa', 'Beach', 'https://example.com/', 8, 4, 0, '2026-12-25', 123456)",
    "INSERT INTO stay_rates VALUES ('s1', '2027-10-16', 5000)",
    "INSERT INTO stops (city, start_count, booked_by, chosen_stay_id, booked_count, paid_paise, address) VALUES ('phuket', 8, 'asha', 's1', 7, 999, '12 Made Up Road'), ('bangkok', 4, NULL, NULL, NULL, NULL, NULL), ('pattaya', 5, NULL, NULL, NULL, NULL, NULL)",
    "INSERT INTO votes VALUES ('asha', 's1', 'love')",
    "INSERT INTO tickets VALUES ('t1', 'asha', 'image/png', 3, 1)",
    "INSERT INTO admins VALUES ('asha', 'the-key', 5)",
    "INSERT INTO activity (at, who, what) VALUES (7, 'Asha', 'approved Rohan')",
  ]);
}

const later = Math.floor(Date.now() / 1000) + 1000;
const oldCookie = async (kind: 'me' | 'admin', id: string, middle: string, expires = later) => {
  const payload = `${id}.${middle}.${expires}`;
  return `trip_${kind}=${payload}.${await sign(env.SESSION_SECRET, `${kind}:${payload}`)}`;
};
const ask = async (phone: Phone, Cookie: string) => (await (await phone.raw('GET', '/api/trip', undefined, { Cookie })).json()) as { me: string | null; admin: boolean };

it('turns the trip that was there into the first of several, and keeps every answer', async () => {
  await oldSite();
  await applyD1Migrations(env.DB, env.TEST_MIGRATIONS);

  for (const table of ['flights', 'nights', 'prefs', 'stays', 'stay_rates', 'stops', 'votes', 'tickets', 'admins', 'activity']) {
    const [was, is] = [await all(`SELECT * FROM old_${table}`), await all(`SELECT * FROM ${table}`)];
    expect([table, is.length]).toEqual([table, was.length]);
    expect(was.length).toBeGreaterThan(0);
  }
  expect(await all('PRAGMA foreign_key_check')).toEqual([]);

  // On the phone Asha was already signed in on, as an admin.
  const asha = new Phone();
  const Cookie = `${await oldCookie('me', 'asha', '3')}; ${await oldCookie('admin', 'asha', 'the-key')}`;
  expect(await ask(asha, Cookie)).toMatchObject({ me: 'asha', admin: true });
  const trip = await asha.trip();
  expect(trip).toMatchObject({ me: 'asha', admin: true, replyBy: '2027-08-31', bookBy: '2027-09-07' });
  expect(trip.plan.name).toBe('Thailand');
  const me = trip.people.find((p) => p.id === 'asha')!;
  expect(me).toMatchObject({
    arrivalChoice: 'near', nightsConfirmed: true, approved: true, claimed: true,
    confirmed: { in: { date: '2027-10-14', time: '22:00', flightNo: 'AB1', airport: 'BKK', source: 'ticket' }, out: { date: '2027-10-19', time: null } },
    answers: [{ night: '2027-10-15', answer: 'maybe', by: 'self' }],
    private: { prefs: { sharing: 'own-bed', note: 'Light sleeper', passport: true, visa: false, phuketFlight: true, arrivalCard: false }, tickets: [{ id: 't1', mime: 'image/png', bytes: 3 }] },
  });
  expect(trip.people.map((p) => [p.name, p.claimed, p.approved])).toEqual([['Asha', true, true], ['Rohan', true, false], ['Maya', false, true]]);
  expect(trip.people[1]!.private!.lockouts).toBe(2);
  expect(trip.stops.map((s) => [s.city, s.startCount])).toEqual([['bangkok', 4], ['pattaya', 5], ['phuket', 8]]);
  expect(trip.stops[2]).toMatchObject({ bookedBy: 'asha', chosenStayId: 's1', bookedCount: 7, booking: { paidPaise: 999, address: '12 Made Up Road' } });
  expect(trip.stays[0]).toMatchObject({ id: 's1', quote: 123456, rates: [5000, null, null] });
  expect(trip.votes).toEqual([{ personId: 'asha', stayId: 's1', value: 'love' }]);
});

it('opens for old PINs, but not for old sign-ins that had ended', async () => {
  await oldSite();
  await applyD1Migrations(env.DB, env.TEST_MIGRATIONS);
  expect((await new Phone().claim('asha', '4821')).status).toBe(200);
  expect((await new Phone().claim('asha', '4822')).status).toBe(403);
  const good = await oldCookie('me', 'asha', '3');
  for (const bad of [await oldCookie('me', 'asha', '2'), await oldCookie('me', 'asha', '3', later - 5000), good.replace('asha', 'rohan'), 'trip_me=asha.3', await oldCookie('me', 'nobody', '1')]) {
    expect((await ask(new Phone(), bad)).me).toBeNull();
  }
  expect(await ask(new Phone(), `${good}; ${await oldCookie('admin', 'asha', 'other-key')}`)).toMatchObject({ me: 'asha', admin: false });

  const boss = new Phone();
  await ask(boss, `${good}; ${await oldCookie('admin', 'asha', 'the-key')}`);
  await boss.call('POST', '/api/organise/pin-reset', { personId: 'asha' });
  expect((await ask(new Phone(), good)).me).toBeNull();
});

it('forgets someone in the safety copy too when they are removed', async () => {
  await oldSite();
  await applyD1Migrations(env.DB, env.TEST_MIGRATIONS);
  const boss = new Phone();
  await ask(boss, `${await oldCookie('me', 'asha', '3')}; ${await oldCookie('admin', 'asha', 'the-key')}`);
  expect((await boss.call('DELETE', '/api/organise/people/rohan')).status).toBe(200);
  expect(await all("SELECT id FROM old_people WHERE id = 'rohan' UNION ALL SELECT person_id FROM old_nights WHERE person_id = 'rohan' UNION ALL SELECT id FROM profiles WHERE id = 'rohan'")).toEqual([]);
});

it('leaves an empty database empty', async () => {
  await oldSite();
  await run(['DELETE FROM activity', 'DELETE FROM admins', 'DELETE FROM votes', 'DELETE FROM stops', 'DELETE FROM stay_rates', 'DELETE FROM stays', 'DELETE FROM people', 'DELETE FROM settings']);
  await applyD1Migrations(env.DB, env.TEST_MIGRATIONS);
  expect(await all('SELECT id FROM trips')).toEqual([]);
  expect((await new Phone().call('GET', '/api/trip')).status).toBe(503);
});
