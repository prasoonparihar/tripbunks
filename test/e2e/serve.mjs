// Runs the built site with its own empty database, so browser tests never touch real answers.
// It runs as a Worker, or as a Pages project when E2E_TARGET is "pages".
import { spawn, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { CODES } from './codes.ts';

mkdirSync('.wrangler', { recursive: true });
const store = resolve(mkdtempSync('.wrangler/e2e-'));
const run = (command, args) => {
  const { status } = spawnSync(command, args, { stdio: 'inherit' });
  if (status !== 0) process.exit(status ?? 1);
};
run('wrangler', ['d1', 'migrations', 'apply', 'DB', '--local', '--persist-to', store]);
// "empty" leaves the site as it is straight after installing.
if (process.argv[3] !== 'empty') run('node', ['scripts/seed.mjs', '--local', '--persist-to', store]);

const shared = ['--port', process.argv[2] ?? '5297', '--persist-to', store, '--show-interactive-dev-session=false'];
const pairs = Object.entries(CODES).map(([key, value]) => `${key}=${value}`);
if (process.env.E2E_TARGET === 'pages') {
  spawn('wrangler', ['pages', 'dev', '--cwd', 'pages', ...shared, ...pairs.flatMap((pair) => ['--binding', pair])], { stdio: 'inherit' });
} else {
  const file = join(store, 'codes.env');
  writeFileSync(file, pairs.join('\n'));
  spawn('wrangler', ['dev', '--env-file', file, ...shared], { stdio: 'inherit' });
}
