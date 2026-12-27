// Runs everything on this computer with the made-up trip. No Cloudflare account needed: npm start
import { spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';

const KEYS = ['GROUP_CODE', 'ORGANISER_CODE', 'SESSION_SECRET'];
if (!existsSync('.dev.vars')) {
  writeFileSync('.dev.vars', KEYS.map((key) => `${key}=${randomBytes(16).toString('hex')}\n`).join(''), { mode: 0o600 });
  console.log('Made .dev.vars with random codes for this computer.');
}
const codes = readFileSync('.dev.vars', 'utf8');
const code = (key) => new RegExp(`^${key}=["']?([^"'\\s]+)`, 'm').exec(codes)?.[1];

const run = (command, args) => {
  const { status } = spawnSync(command, args, { stdio: 'inherit' });
  if (status !== 0) process.exit(status ?? 1);
};
run('npm', ['run', 'db:local']);
run('npm', ['run', 'build']);
console.log(`
Owner's link, open it first: http://localhost:5199/o/${code('ORGANISER_CODE')}
Group's link: http://localhost:5199/t/${code('GROUP_CODE')}
Open them once it says Ready. Press Ctrl+C to stop.
`);
run('wrangler', ['dev', '--port', '5199', '--show-interactive-dev-session=false']);
