import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Browser, type Page } from '@playwright/test';
import { CODES } from './codes';
import { SAMPLES } from './samples';

const GROUP = `/t/${CODES.GROUP_CODE}`;
const ORGANISER = `/o/${CODES.ORGANISER_CODE}`;

/** A separate phone, with its own cookies. */
async function phone(browser: Browser, path = GROUP): Promise<Page> {
  const { baseURL, ...device } = test.info().project.use;
  const page = await (await browser.newContext({ ...device, baseURL: baseURL! })).newPage();
  page.setDefaultTimeout(8000);
  page.on('pageerror', (error) => {
    throw error;
  });
  await page.goto(path);
  return page;
}

async function signIn(page: Page, name: string, pin = '4821'): Promise<void> {
  await page.getByRole('button', { name, exact: true }).click();
  await page.getByLabel(/4-digit PIN/).fill(pin);
  const go = page.getByRole('button', { name: "Let's go" });
  if (await go.isVisible()) await go.click();
}

const next = (page: Page) => page.getByRole('button', { name: 'Looks right' }).click();

async function finish(page: Page, room = 'Happy to share'): Promise<void> {
  await page.getByRole('radio', { name: new RegExp(room) }).check();
  await page.getByRole('button', { name: 'Finish' }).click();
}

async function noFaults(page: Page, where: string): Promise<void> {
  const wide = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  expect(wide, `${where} is too wide`).toBeLessThanOrEqual(0);
  const { violations } = await new AxeBuilder({ page }).analyze();
  expect(violations.map((v) => `${where}: ${v.id} on ${v.nodes.slice(0, 3).map((n) => n.target).join(' and ')}`)).toEqual([]);
}

test('nothing shows without the link', async ({ browser }) => {
  const page = await phone(browser, '/');
  await expect(page.getByRole('heading', { name: 'You need the group link' })).toBeVisible();
  await expect(page.getByText('Asha')).toHaveCount(0);
});

test('a ticket with a new date moves the plan, the beds and the cost together', async ({ browser }) => {
  const watcher = await phone(browser, ORGANISER);
  await expect(watcher.getByRole('heading', { name: 'Organise' })).toBeVisible();
  const phuket = watcher.getByRole('region', { name: 'Phuket' });
  await expect(phuket.getByRole('row', { name: /Sat 16/ })).toContainText('8');

  // Noor's sheet says the 13th. Their ticket says the 17th.
  const friend = await phone(browser);
  await signIn(friend, 'Noor');
  await expect(friend.getByRole('heading', { name: 'Drop in your tickets' })).toBeVisible();
  await friend.locator('input[type=file]').setInputFiles([`${SAMPLES}/lands-17.pdf`, `${SAMPLES}/home-19.pdf`]);
  await expect(friend.getByText('You land Sun 17 Oct at 10:25')).toBeVisible({ timeout: 20_000 });
  await expect(friend.getByText('You fly home Tue 19 Oct at 14:15')).toBeVisible({ timeout: 20_000 });
  await expect(friend.getByRole('region', { name: 'Into Thailand' })).toContainText('6E1067');
  await expect(friend.getByRole('region', { name: 'Flight home' })).toContainText('Phuket · 6E1932');
  await next(friend);

  await expect(friend.getByRole('heading', { name: 'Where are you joining?' })).toBeVisible();
  await expect(friend.getByText('You land on Sun 17 at 10:25.').first()).toBeVisible();
  await next(friend);
  await finish(friend);
  await expect(friend.getByRole('heading', { name: "You're in, Noor" })).toBeVisible();

  // The organiser's screen follows.
  await watcher.reload();
  const bangkok = watcher.getByRole('region', { name: 'Bangkok' });
  await expect(bangkok.getByRole('row', { name: /Wed 13/ }).getByRole('cell').first()).toHaveText('3');
  await expect(phuket.getByRole('row', { name: /Sat 16/ }).getByRole('cell').first()).toHaveText('7');
  await expect(phuket.getByRole('row', { name: /Sun 17/ }).getByRole('cell').first()).toHaveText('8');

  // So does everyone's calendar.
  await friend.getByRole('button', { name: 'See my trip' }).click();
  await friend.getByRole('link', { name: "Who's where" }).click();
  const total = friend.locator('.calendar-total');
  await expect(total).toHaveText('People' + '3' + '6' + '7' + '7' + '8' + '5');
  await friend.getByRole('button', { name: 'Sun 17 Oct' }).click();
  await expect(friend.getByText('Noor lands')).toBeVisible();
});

test('a screenshot is read on the phone, and an unreadable one falls back to typing', async ({ browser }) => {
  const page = await phone(browser);
  await signIn(page, 'Vikram');
  await page.locator('input[type=file]').setInputFiles(`${SAMPLES}/lands-14.png`);
  await expect(page.getByText('You land Thu 14 Oct at 06:25')).toBeVisible({ timeout: 45_000 });
  await page.locator('input[type=file]').setInputFiles(`${SAMPLES}/holiday.png`);
  await expect(page.getByText("Saved, but we couldn't read the flight")).toBeVisible({ timeout: 45_000 });

  // Typing beats the ticket until they say otherwise.
  const landing = page.getByRole('region', { name: 'Into Thailand' });
  await landing.getByRole('button', { name: 'Edit' }).click();
  await landing.getByLabel('Lands at').fill('22:10');
  await landing.getByLabel('Flight number').fill('hello');
  await next(page);
  await expect(landing.getByText('Use the airline code and number')).toBeVisible();
  await landing.getByLabel('Flight number').fill('6E1067');
  await next(page);

  // Landing that late, they have to say where they'll sleep.
  await expect(page.getByRole('button', { name: 'Looks right' })).toBeDisabled();
  await page.getByRole('button', { name: 'A bed in Bangkok' }).click();
  await next(page);
  await finish(page, 'My own bed');
  await expect(page.getByRole('heading', { name: "You're in, Vikram" })).toBeVisible();
});

test('voting, coming back with a PIN, and changing your mind', async ({ browser }) => {
  const first = await phone(browser);
  await signIn(first, 'Asha', '1357');
  await next(first);
  await next(first);
  await finish(first);
  await first.getByRole('button', { name: 'Vote on stays' }).click();
  await expect(first.getByRole('heading', { name: 'Where we stay' })).toBeVisible();
  const villa = first.getByRole('article', { name: 'Marmalade Crab Villa' });
  await first.getByRole('button', { name: 'Phuket' }).click();
  await villa.getByRole('button', { name: /Love it/ }).click();
  await expect(villa.getByRole('button', { name: /Love it/ })).toHaveAttribute('aria-pressed', 'true');
  await expect(villa.getByText('loves it')).toBeVisible();

  const second = await phone(browser);
  await signIn(second, 'Asha', '0000');
  await expect(second.getByRole('alert')).toHaveText('That PIN is not right. 4 tries left.');
  await second.getByLabel(/4-digit PIN/).fill('1357');
  await expect(second.getByRole('heading', { name: 'Thailand', level: 1 })).toBeVisible();
  await second.getByRole('button', { name: 'Cities' }).click();
  await second.getByRole('listitem').filter({ hasText: 'Pattaya' }).getByRole('radio', { name: 'Not me' }).first().check();
  await next(second);
  await second.getByRole('link', { name: "Who's where" }).click();
  await second.getByRole('button', { name: 'Thu 14 Oct' }).click();
  await expect(second.locator('.day-body')).not.toContainText('Asha');
  await expect(second.locator('.day-body')).toContainText('Priya');
});

test('the organiser books a stay and is warned when numbers change', async ({ browser }) => {
  const boss = await phone(browser, ORGANISER);
  const phuket = boss.getByRole('region', { name: 'Phuket' });
  await phuket.getByLabel('Staying at').selectOption({ label: 'Marmalade Crab Villa' });
  await phuket.getByLabel('Who books it').selectOption({ label: 'Priya' });
  await phuket.getByRole('button', { name: /Mark as booked for 8/ }).click();
  await expect(phuket.getByText('Booked for 8')).toBeVisible();
  await phuket.getByText('Type in real quotes').click();
  await phuket.getByRole('textbox', { name: 'Marmalade Crab Villa' }).fill('18,900');
  await phuket.locator('form').filter({ hasText: 'Marmalade Crab Villa' }).getByRole('button', { name: 'Save' }).click();
  await phuket.getByText('What each person owes').click();
  await expect(phuket.locator('.shares li').first()).toContainText('₹');

  // Everyone who has signed in can now find it, pay for it and join it.
  const details = phuket.locator('.booking-form');
  await details.getByLabel(/Exact address/).fill('12 Made Up Road, Patong');
  await details.getByLabel('Check-in from').fill('15:00');
  await details.getByLabel(/Total paid/).fill('1,05,432.10');
  await details.getByLabel(/Invitation link/).fill('https://www.airbnb.com/l/made-up');
  await details.getByRole('button', { name: 'Save details' }).click();
  await expect(phuket.locator('.shares li').first()).toContainText('₹');

  const friend = await phone(browser);
  await friend.emulateMedia({ reducedMotion: 'reduce' });
  const seenWithoutSigningIn = await friend.evaluate(async (c) => (await fetch('/api/trip', { headers: { 'X-Trip-Code': c } })).text(), CODES.GROUP_CODE);
  expect(seenWithoutSigningIn).not.toMatch(/made-up|Made Up Road/);
  await signIn(friend, 'AJ');
  await friend.getByRole('button', { name: 'Later' }).click();
  await friend.getByRole('link', { name: /Phuket.*Marmalade Crab Villa/ }).click();
  await expect(friend.getByRole('link', { name: 'Join on Airbnb' })).toHaveAttribute('href', 'https://www.airbnb.com/l/made-up');
  await expect(friend.getByRole('link', { name: 'Directions' })).toHaveAttribute('href', /google\.com\/maps\/dir.*Made%20Up%20Road/);
  await expect(friend.getByText('Sat 16 from 15:00')).toBeVisible();
  await expect(friend.locator('.big-money')).toContainText('₹');
  await noFaults(friend, 'booked stay');

  // Two people drop out of Phuket.
  for (const name of ['Vikram', 'Avi']) {
    await boss.locator('summary').filter({ hasText: name }).click();
    await boss.getByRole('group', { name: `${name} in Phuket` }).getByRole('radio', { name: 'Not coming' }).check();
  }
  await expect(phuket.getByText('You booked for 8, but at most 6 need a bed now.')).toBeVisible();
  await expect(boss.getByText(/still waiting for/)).toContainText('http://localhost');
});

test('someone new waits for approval, and the organiser can remove them', async ({ browser }) => {
  const page = await phone(browser);
  await page.getByRole('button', { name: 'Someone else' }).click();
  await page.getByLabel('Your name').fill('Test Person');
  await page.getByLabel(/4-digit PIN/).fill('2468');
  await page.getByRole('button', { name: "Let's go" }).click();
  await expect(page.getByRole('heading', { name: 'Drop in your tickets' })).toBeVisible();
  await page.getByRole('button', { name: 'Later' }).click();
  const waiting = page.getByText("The organiser hasn't approved you yet.");
  await expect(waiting).toBeVisible();
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await noFaults(page, 'waiting for approval');

  const boss = await phone(browser, ORGANISER);
  await boss.emulateMedia({ reducedMotion: 'reduce' });
  const newcomer = boss.getByRole('region', { name: 'Waiting for approval' }).getByRole('group', { name: 'Test Person' });
  await expect(newcomer).toBeVisible();
  await expect(boss.locator('summary').filter({ hasText: 'Test Person' })).toHaveCount(0);
  await noFaults(boss, 'approval');
  await newcomer.getByRole('button', { name: 'Approve' }).click();
  await boss.locator('summary').filter({ hasText: 'Test Person' }).click();
  // They still have steps to do, so opening the page again takes them back to the first one.
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Drop in your tickets' })).toBeVisible();
  await page.getByRole('button', { name: 'Later' }).click();
  await expect(page.getByRole('heading', { name: 'Thailand', level: 1 })).toBeVisible();
  await expect(waiting).toHaveCount(0);

  await boss.getByRole('button', { name: 'Remove Test Person' }).click();
  await boss.getByRole('button', { name: 'Remove Test Person' }).click();
  await expect(boss.locator('summary').filter({ hasText: 'Test Person' })).toHaveCount(0);
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Who are you?' })).toBeVisible();
});

test('a forgotten PIN is reset with a code from the organiser', async ({ browser }) => {
  const page = await phone(browser);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await signIn(page, 'Maya', '1111');
  await expect(page.getByRole('heading', { name: 'Drop in your tickets' })).toBeVisible();
  const boss = await phone(browser, ORGANISER);
  await boss.locator('summary').filter({ hasText: 'Maya' }).click();
  await boss.getByRole('button', { name: 'Reset PIN' }).click();
  await boss.getByRole('button', { name: 'Reset PIN' }).click();
  const code = await boss.getByText('Send Maya this code').locator('strong').textContent();

  await page.reload();
  await page.getByRole('button', { name: 'Maya', exact: true }).click();
  await noFaults(page, 'new PIN');
  await page.getByLabel('Code from the organiser').fill('WRONG-WRONG');
  await page.getByLabel(/4-digit PIN/).fill('2222');
  await page.getByRole('button', { name: "Let's go" }).click();
  await expect(page.getByRole('alert')).toHaveText('That code is not right. Check it and try again.');
  await page.getByLabel('Code from the organiser').fill(code!);
  await page.getByLabel(/4-digit PIN/).fill('2222');
  await page.getByRole('button', { name: "Let's go" }).click();
  await expect(page.getByRole('heading', { name: 'Drop in your tickets' })).toBeVisible();
});

test('pages that skip the Worker send the same content policy', async ({ request }) => {
  const policy = async (path: string) => (await request.get(path)).headers()['content-security-policy'];
  expect(await policy('/icon.svg')).toContain("frame-ancestors 'none'");
  expect(await policy('/anything-else')).toBe(await policy(GROUP));
});

test('every screen fits and is accessible', async ({ browser }) => {
  const page = await phone(browser);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.reload();
  await noFaults(page, 'cover');
  await signIn(page, 'Priya');
  await expect(page.getByRole('heading', { name: 'Where are you joining?' })).toBeVisible();
  await noFaults(page, 'cities');
  await next(page);
  await noFaults(page, 'room');
  await finish(page);
  await expect(page.getByRole('heading', { name: "You're in, Priya" })).toBeVisible();
  await page.getByRole('button', { name: 'See my trip' }).click();
  await noFaults(page, 'trip');
  for (const size of [page.viewportSize()!, { width: 1280, height: 800 }]) {
    await page.setViewportSize(size);
    await page.getByRole('link', { name: "Who's where" }).click();
    await noFaults(page, `calendar at ${size.width}`);
    await page.getByRole('link', { name: 'Stays', exact: true }).click();
    for (const city of ['Bangkok', 'Pattaya', 'Phuket']) {
      await page.getByRole('button', { name: city }).click();
      await noFaults(page, `${city} stays at ${size.width}`);
    }
  }
  await page.goto(ORGANISER);
  await expect(page.getByRole('heading', { name: 'Organise', level: 1 })).toBeVisible();
  await noFaults(page, 'organise');
});
