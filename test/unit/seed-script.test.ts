import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, expect, it } from 'vitest';

const store = mkdtempSync(join(tmpdir(), 'trip-seed-'));
afterAll(() => rmSync(store, { recursive: true, force: true }));

const run = (command: string, ...args: string[]): string => {
  const { status, stdout, stderr } = spawnSync(command, [...args, '--local', '--persist-to', store], { encoding: 'utf8' });
  if (status !== 0) throw new Error(stdout + stderr);
  return stdout;
};
const sql = (command: string): unknown =>
  (JSON.parse(run('npx', 'wrangler', 'd1', 'execute', 'DB', '--json', '--command', command)) as { results: unknown }[])[0]!.results;

it('fills an empty database once, then leaves it alone', () => {
  run('npx', 'wrangler', 'd1', 'migrations', 'apply', 'DB');
  run('node', 'scripts/seed.mjs');
  expect(sql('SELECT COUNT(*) AS n FROM members')).toEqual([{ n: 8 }]);

  // A stay the seed file doesn't have, with a vote on it.
  sql("UPDATE stays SET id = 'our-own' WHERE id = (SELECT MIN(id) FROM stays)");
  sql("INSERT INTO votes (trip_id, member_id, stay_id, value) VALUES ('first', 'asha', 'our-own', 'love')");
  expect(run('node', 'scripts/seed.mjs')).toContain('already has 8 people, so nothing was changed');
  expect(sql('SELECT stay_id FROM votes')).toEqual([{ stay_id: 'our-own' }]);
}, 90_000);
