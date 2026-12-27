// The last part of `npm run deploy`. Makes the site's signing key the first time, and never touches one that is there:
// every PIN depends on it, so a new key would make them all stop working.
import { spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';

const wrangler = (args, input) => spawnSync('wrangler', args, { encoding: 'utf8', input: input ?? '', stdio: ['pipe', 'pipe', 'inherit'] });
const stop = (why) => {
  console.error(`${why}\nThe site is deployed, but may still say it is not set up yet. In the Cloudflare dashboard, open it, then Settings, then Variables and Secrets.\nIf SESSION_SECRET is not in the list, add it with any random text of 24 characters or more. Never change it later.`);
  process.exit(1);
};

const listed = wrangler(['secret', 'list', '--format', 'json']);
let names;
try {
  names = JSON.parse(listed.stdout).map((secret) => secret.name);
} catch {
  names = null;
}
if (listed.status !== 0 || !names) stop('Could not see which secrets the site has, so none was made.');
if (!names.includes('SESSION_SECRET')) {
  if (wrangler(['secret', 'put', 'SESSION_SECRET'], randomBytes(32).toString('hex')).status !== 0) stop('Could not save the signing key.');
  console.log('Made the signing key (SESSION_SECRET).');
}
if (!names.includes('SETUP_PASSWORD') && !names.includes('ORGANISER_CODE')) {
  console.log('One thing left: run `npx wrangler secret put SETUP_PASSWORD` and choose a password of 12 characters or more.');
}
