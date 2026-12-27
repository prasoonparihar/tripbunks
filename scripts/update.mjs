// Brings a copy of TripBunks up to the newest release: node scripts/update.mjs [--replace]
// It keeps the copy's own settings and database ids, and stops if other files were changed by hand.
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const SOURCE = process.env.TRIPBUNKS_SOURCE ?? 'https://github.com/prasoonparihar/tripbunks.git';
const SETTINGS = ['wrangler.jsonc', 'pages/wrangler.jsonc'];
const stop = (why) => {
  console.error(why);
  process.exit(1);
};
const git = (...args) => {
  const { status, stdout, stderr } = spawnSync('git', args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  if (status !== 0) stop(`git ${args[0]} failed. ${stderr}`);
  return stdout;
};
const lines = (text) => text.split('\n').filter(Boolean);

if (git('status', '--porcelain', '--untracked-files=no').trim()) stop('Commit or undo your changes first.');
const now = `v${JSON.parse(readFileSync('package.json', 'utf8')).version}`;
git('fetch', '--quiet', '--no-tags', '--depth=1', SOURCE, '+refs/tags/v*:refs/tripbunks/v*');
const releases = lines(git('for-each-ref', '--sort=-version:refname', '--format=%(refname:lstrip=2)', 'refs/tripbunks')).filter((name) => /^v\d+\.\d+\.\d+$/.test(name));
const newest = releases[0];
if (!newest) stop('There are no releases yet.');
if (newest === now) {
  console.log(`Already on the newest release, ${now}.`);
  process.exit(0);
}
if (!releases.includes(now)) stop(`This copy says it is ${now}, which is not a release, so there is nothing to compare it with. Update it by hand.`);
const [from, to] = [`refs/tripbunks/${now}`, `refs/tripbunks/${newest}`];

// GitHub does not let a workflow change workflows, so those stay as they are.
const isOurs = (file) => !SETTINGS.includes(file) && !file.startsWith('.github/');
// Cloudflare's button puts the copy's own name in package.json. That alone is not a change made by hand.
const pack = (ref) => JSON.parse(git('show', `${ref}:package.json`));
const { name, ...mineNow } = pack('HEAD');
const { name: _, ...asReleased } = pack(from);
const onlyRenamed = JSON.stringify(mineNow) === JSON.stringify(asReleased);
const theirs = lines(git('diff', '--name-only', '--no-renames', from, 'HEAD')).filter((file) => isOurs(file) && !(file === 'package.json' && onlyRenamed));
const changed = lines(git('diff', '--name-only', '--no-renames', from, to));
const clash = theirs.filter((file) => changed.includes(file));
if (clash.length > 0 && !process.argv.includes('--replace')) {
  stop(`Nothing was updated. These files were changed in your copy and in ${newest}:\n${clash.map((f) => `  ${f}`).join('\n')}\nRun it again with "replace" to use the new ones, or merge them by hand.`);
}

// Settings first: if they can't be combined, nothing else has been touched.
const scratch = mkdtempSync(join(tmpdir(), 'tripbunks-'));
const has = (ref, file) => spawnSync('git', ['cat-file', '-e', `${ref}:${file}`]).status === 0;
const merged = SETTINGS.filter((file) => changed.includes(file) && [from, to, 'HEAD'].every((ref) => has(ref, file))).map((file) => {
  const [mine, base, next] = [['HEAD', 'mine'], [from, 'base'], [to, 'next']].map(([ref, name]) => {
    const path = join(scratch, name);
    writeFileSync(path, git('show', `${ref}:${file}`));
    return path;
  });
  const { status, stdout } = spawnSync('git', ['merge-file', '-p', mine, base, next], { encoding: 'utf8' });
  if (status !== 0) stop(`Nothing was updated. ${file} changed in your copy and in ${newest}, and the two could not be combined. Merge that file by hand.`);
  return [file, stdout];
});
for (const [file, text] of merged) writeFileSync(file, text);
for (const file of changed.filter(isOurs)) {
  if (has(to, file)) git('checkout', to, '--', file);
  else git('rm', '--quiet', '--ignore-unmatch', '--', file);
}
if (onlyRenamed) writeFileSync('package.json', readFileSync('package.json', 'utf8').replace(/"name": *"[^"]*"/, () => `"name": ${JSON.stringify(name)}`));
git('add', '--update');
git('commit', '--quiet', '-m', `Update TripBunks from ${now} to ${newest}`);
console.log(`Updated from ${now} to ${newest}.`);
if (changed.some((file) => file.startsWith('.github/'))) console.log('The release also changed files in .github, which were left alone.');
