import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it } from 'vitest';

/** Runs the script with a stand-in for Wrangler that has these secrets. Answers with what it saved. */
function deploy(listed: string, status = 0): { exit: number | null; saved: string | null; said: string } {
  const folder = mkdtempSync(join(tmpdir(), 'secret-'));
  const saved = join(folder, 'saved');
  writeFileSync(join(folder, 'wrangler'), `#!/bin/sh\nif [ "$2" = list ]; then echo '${listed}'; exit ${status}; fi\necho "$3" > "${saved}"; cat >> "${saved}"\n`);
  chmodSync(join(folder, 'wrangler'), 0o755);
  const done = spawnSync(process.execPath, ['scripts/secret.mjs'], { encoding: 'utf8', env: { ...process.env, PATH: `${folder}:${process.env.PATH}` } });
  return { exit: done.status, saved: existsSync(saved) ? readFileSync(saved, 'utf8') : null, said: done.stdout + done.stderr };
}

it('makes a signing key only when there is none, and never prints it', () => {
  const fresh = deploy('[{"name":"SETUP_PASSWORD"}]');
  const key = /^SESSION_SECRET\n([0-9a-f]{64})$/.exec(fresh.saved ?? '')?.[1];
  expect([fresh.exit, key]).toEqual([0, expect.any(String)]);
  expect(fresh.said).not.toContain(key);
  expect(deploy('[{"name":"SESSION_SECRET"},{"name":"ORGANISER_CODE"}]')).toMatchObject({ exit: 0, saved: null, said: '' });
});

it('leaves the key alone when it cannot tell whether there is one', () => {
  for (const [text, status] of [['no', 0], ['', 1], ['[]', 1]] as const) expect(deploy(text, status)).toMatchObject({ exit: 1, saved: null });
});

it('asks for the password when there is no way in for the owner', () => {
  expect(deploy('[]').said).toContain('SETUP_PASSWORD');
});
