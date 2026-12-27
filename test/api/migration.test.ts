import { applyD1Migrations } from 'cloudflare:test';
import { env } from 'cloudflare:workers';
import { expect, it } from 'vitest';
import { Phone, seed } from './helpers';

const TABLES = ['settings', 'people', 'flights', 'nights', 'prefs', 'stays', 'stay_rates', 'stops', 'votes', 'tickets'];
const everything = async () => Object.fromEntries(await Promise.all(TABLES.map(async (t) => [t, (await env.DB.prepare(`SELECT * FROM ${t}`).all()).results] as const)));

it('approves everyone already there, and keeps every answer', async () => {
  // Back to the tables as they were before the third migration, with answers in them.
  await env.DB.batch(['activity', 'admin_invites', 'admins', ...[...TABLES].reverse(), 'd1_migrations'].map((t) => env.DB.prepare(`DROP TABLE ${t}`)));
  await applyD1Migrations(env.DB, env.TEST_MIGRATIONS.slice(0, 2));
  await seed();
  await env.DB.batch(
    [
      "INSERT INTO people (id, name, position, pin_mac) VALUES ('extra', 'Meera', 9, 'abc')",
      "INSERT INTO flights (person_id, leg, date, source) VALUES ('extra', 'in', '2027-10-13', 'typed')",
      "INSERT INTO nights (person_id, night, answer, set_by) VALUES ('extra', '2027-10-14', 'maybe', 'self')",
      "INSERT INTO prefs (person_id, sharing) VALUES ('extra', 'double')",
      "INSERT INTO votes (person_id, stay_id, value) VALUES ('extra', 'hkt-1', 'love')",
      "INSERT INTO tickets (id, person_id, mime, bytes, added_at) VALUES ('t1', 'extra', 'image/png', 3, 1)",
      "UPDATE stops SET address = '12 Made Up Road'",
    ].map((sql) => env.DB.prepare(sql)),
  );
  const before = await everything();

  await applyD1Migrations(env.DB, env.TEST_MIGRATIONS);

  const after = await everything();
  for (const table of TABLES) {
    expect(after[table]!.length).toBeGreaterThan(0);
    expect(after[table]).toMatchObject(before[table]!);
  }
  const { people } = await new Phone().trip();
  expect(people).toHaveLength(9);
  expect(people.every((p) => p.approved)).toBe(true);
  expect(people.some((p) => p.admin)).toBe(false);
});
