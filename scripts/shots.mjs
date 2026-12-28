// Takes pictures of the local site for review: node scripts/shots.mjs <folder> <name> [options as JSON]
import { readFileSync } from 'node:fs';
import { chromium, webkit } from '@playwright/test';

const [folder, name, json = '{}'] = process.argv.slice(2);
const o = { widths: [360, 1280], done: 0, hash: '', dark: false, engine: 'chromium', full: true, height: 780, wait: 1800, port: 5198, organiser: false, me: null, click: [], ...JSON.parse(json) };
const secret = (key) => new RegExp(`${key}=(\\S+)`).exec(readFileSync('.dev.vars', 'utf8'))[1];
const browser = await (o.engine === 'webkit' ? webkit : chromium).launch();
await Promise.all(
  o.widths.map(async (width) => {
    const context = await browser.newContext({ viewport: { width, height: o.height }, deviceScaleFactor: width < 700 ? 2 : 1, colorScheme: o.dark ? 'dark' : 'light', reducedMotion: o.motion ? 'no-preference' : 'reduce' });
    context.setDefaultTimeout(6000);
    const page = await context.newPage();
    page.on('pageerror', (e) => console.log(`[${name} ${width}] page error:`, e.message));
    page.on('console', (m) => m.type() === 'error' && console.log(`[${name} ${width}] console:`, m.text().slice(0, 300)));
    // Shows someone as signed in, or as finished, without touching the database.
    await page.route('**/api/trip', async (route) => {
      const reply = await route.fetch();
      const trip = await reply.json();
      if (trip.people) {
        trip.people.forEach((p, i) => i < o.done && Object.assign(p, { steps: { flights: true, nights: true, prefs: true }, nightsConfirmed: true, claimed: true }));
        if (o.me) {
          trip.me = o.me;
          const p = trip.people.find((x) => x.id === o.me);
          p.claimed = true;
          p.private = { prefs: p.steps.prefs ? { sharing: 'double', note: '', passport: true, visa: true, phuketFlight: true, arrivalCard: false } : null, tickets: [], locked: false };
        }
      }
      await route.fulfill({ response: reply, json: trip });
    });
    if (o.organiser) await page.goto(`http://localhost:${o.port}/o/${secret('ORGANISER_CODE')}`);
    await page.goto(`http://localhost:${o.port}/t/${secret('GROUP_CODE')}${o.hash}`);
    await page.waitForTimeout(o.wait);
    for (const target of o.click) await page.locator(target).first().click();
    if (o.click.length) await page.waitForTimeout(500);
    const wide = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    if (wide > 0) console.log(`[${name} ${width}] page is ${wide}px too wide`);
    await page.screenshot({ path: `${folder}/${name}-${width}.png`, fullPage: o.full });
  }),
);
await browser.close();
