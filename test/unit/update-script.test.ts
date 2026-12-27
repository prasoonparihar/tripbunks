import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { beforeEach, expect, it } from 'vitest';

const SCRIPT = resolve('scripts/update.mjs');
let [source, copy] = ['', ''];

const run = (cwd: string, command: string, args: string[]) => spawnSync(command, args, { cwd, encoding: 'utf8', env: { ...process.env, TRIPBUNKS_SOURCE: source } });
const git = (cwd: string, ...args: string[]) => {
  const done = run(cwd, 'git', args);
  if (done.status !== 0) throw new Error(done.stderr);
  return done.stdout;
};
const write = (cwd: string, files: Record<string, string>) => {
  for (const [name, text] of Object.entries(files)) {
    mkdirSync(join(cwd, name, '..'), { recursive: true });
    writeFileSync(join(cwd, name), text);
  }
};
const commit = (cwd: string, message: string) => {
  git(cwd, 'add', '-A');
  git(cwd, '-c', 'user.name=T', '-c', 'user.email=t@example.org', 'commit', '-q', '-m', message);
};
const start = (name: string) => {
  const folder = mkdtempSync(join(tmpdir(), name));
  git(folder, 'init', '-q', '-b', 'main');
  git(folder, 'config', 'user.name', 'T');
  git(folder, 'config', 'user.email', 't@example.org');
  return folder;
};
const read = (name: string) => readFileSync(join(copy, name), 'utf8');
const update = (...args: string[]) => run(copy, process.execPath, [SCRIPT, ...args]);

/** As Cloudflare's button leaves it: only the name is different. */
const pack = (version: string, name = 'tripbunks') => `{\n  "name": "${name}",\n  "about": "${version}",\n  "version": "${version}"\n}\n`;
const settings = (id: string, crons = '') => `{\n  "name": "tripbunks",\n  "main": "a",\n  "date": "b",\n\n  "d1": [\n    { "database_id": "${id}" }\n  ],\n\n  "x": 1,\n  "y": 2,\n  "z": 3${crons}\n}\n`;
const V1 = { 'package.json': pack('1.0.0'), 'app.ts': 'one', 'old.ts': 'old', 'same.ts': 'same', 'wrangler.jsonc': settings('zeros'), '.github/workflows/ci.yml': 'one' };

beforeEach(() => {
  source = start('source-');
  write(source, V1);
  commit(source, 'one');
  git(source, 'tag', 'v1.0.0');
  // Cloudflare's button makes a copy with a history of its own.
  copy = start('copy-');
  write(copy, { ...V1, 'package.json': pack('1.0.0', 'my-trips'), 'wrangler.jsonc': settings('mine') });
  commit(copy, 'copy');
});

const release = (version: string, files: Record<string, string>) => {
  git(source, 'rm', '-q', '--ignore-unmatch', 'old.ts');
  write(source, { 'package.json': pack(version), ...files });
  commit(source, version);
  git(source, 'tag', `v${version}`);
};

it('brings in the newest release and keeps the database id', () => {
  release('1.9.0', { 'app.ts': 'nine' });
  release('1.10.0', { 'app.ts': 'ten', 'new.ts': 'new', 'wrangler.jsonc': settings('zeros', ',\n  "crons": 1'), '.github/workflows/ci.yml': 'two' });
  const done = update();
  expect(done.stdout + done.stderr).toContain('Updated from v1.0.0 to v1.10.0');
  expect([read('app.ts'), read('new.ts'), read('same.ts'), existsSync(join(copy, 'old.ts')), read('.github/workflows/ci.yml')]).toEqual(['ten', 'new', 'same', false, 'one']);
  expect(read('wrangler.jsonc')).toBe(settings('mine', ',\n  "crons": 1'));
  expect(read('package.json')).toBe(pack('1.10.0', 'my-trips'));
  expect(git(copy, 'status', '--porcelain')).toBe('');
  expect(update().stdout).toContain('Already on the newest release');
});

it('stops without touching anything when a changed file was also changed by hand', () => {
  release('1.1.0', { 'app.ts': 'two' });
  write(copy, { 'app.ts': 'my own', 'same.ts': 'mine too' });
  commit(copy, 'my change');
  const before = git(copy, 'rev-parse', 'HEAD');
  const done = update();
  expect([done.status, done.stderr]).toEqual([1, expect.stringContaining('app.ts')]);
  expect(done.stderr).not.toContain('same.ts');
  expect([git(copy, 'rev-parse', 'HEAD'), read('app.ts')]).toEqual([before, 'my own']);
  expect(update('--replace').status).toBe(0);
  expect([read('app.ts'), read('same.ts')]).toEqual(['two', 'mine too']);
});

it('stops when the settings cannot be combined', () => {
  release('1.1.0', { 'app.ts': 'two', 'wrangler.jsonc': settings('changed-by-us') });
  const done = update();
  expect([done.status, done.stderr, read('app.ts')]).toEqual([1, expect.stringContaining('wrangler.jsonc'), 'one']);
});

it('counts any other change to package.json as made by hand', () => {
  release('1.1.0', { 'app.ts': 'two' });
  write(copy, { 'package.json': pack('1.0.0', 'my-trips').replace('about', 'extra') });
  commit(copy, 'my change');
  expect(update().stderr).toContain('package.json');
});
