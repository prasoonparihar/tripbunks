// Loads seed/trip.json into an empty database: node scripts/seed.mjs --local | --remote [wrangler options]
import { spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { COUNT_PEOPLE, seedStatements } from '../seed/sql.ts';

const [where, ...more] = process.argv.slice(2);
if (where !== '--local' && where !== '--remote') {
  console.error('Say where: --local (this computer) or --remote (the live site).');
  process.exit(1);
}
const execute = (args, stdio) => spawnSync('wrangler', ['d1', 'execute', 'DB', where, '--yes', ...args, ...more], { stdio, encoding: 'utf8' });

const count = execute(['--json', '--command', COUNT_PEOPLE], ['ignore', 'pipe', 'inherit']);
if (count.status !== 0) {
  console.error(count.stdout ?? '', 'Could not read the database, so nothing was loaded. Have the migrations run?');
  process.exit(1);
}
const { people } = JSON.parse(count.stdout)[0].results[0];
if (people > 0) {
  console.log(`The database already has ${people} people, so nothing was changed.`);
  process.exit(0);
}
const data = JSON.parse(readFileSync(new URL('../seed/trip.json', import.meta.url), 'utf8'));
mkdirSync('.wrangler', { recursive: true });
const file = '.wrangler/seed.sql';
writeFileSync(file, `${seedStatements(data).join(';\n')};\n`);
process.exit(execute(['--file', file], 'inherit').status ?? 1);
