import { expect, test, type Browser, type Page } from '@playwright/test';
import { CODES } from './codes';
import { GROUP, OWNER, noFaults, phone, signIn } from './helpers';
import { SAMPLES } from './samples';

/** Rohan runs the trip in these tests. */
async function boss(browser: Browser): Promise<Page> {
  const page = await phone(browser, OWNER);
  await signIn(page, 'Rohan');
  await page.getByRole('button', { name: 'Become an admin' }).click();
  await expect(page.getByRole('heading', { name: 'Organise', level: 1 })).toBeVisible();
  return page;
}

const SET_UP = 'the creator sets up the trip, becomes the first admin and adds a second';

// So each of the other tests also works on its own.
test.beforeEach(async ({ request }, info) => {
  if (info.title === SET_UP) return;
  const headers = { 'X-Trip-Code': CODES.GROUP_CODE };
  await request.get(OWNER);
  const claimed = await request.post('/api/claim', { headers, data: { personId: 'rohan', pin: '4821' } });
  const became = await request.post('/api/become-admin', { headers });
  expect([claimed.status(), became.status()]).toEqual([200, 200]);
});

const next = (page: Page) => page.getByRole('button', { name: 'Looks right' }).click();

async function finish(page: Page, room = 'Happy to share'): Promise<void> {
  await page.getByRole('radio', { name: new RegExp(room) }).check();
  await page.getByRole('button', { name: 'Finish' }).click();
}

test(SET_UP, async ({ browser }) => {
  const friend = await phone(browser);
  await friend.emulateMedia({ reducedMotion: 'reduce' });
  await expect(friend.getByRole('heading', { name: "This trip isn't ready yet" })).toBeVisible();
  await expect(friend.getByRole('button', { name: 'Asha' })).toHaveCount(0);
  await noFaults(friend, 'not ready');

  const creator = await phone(browser, OWNER);
  await creator.emulateMedia({ reducedMotion: 'reduce' });
  await expect(creator.getByText("you'll be the first admin")).toBeVisible();
  await noFaults(creator, 'set up');
  await signIn(creator, 'Rohan');
  await expect(creator.getByRole('heading', { name: 'Be an admin, Rohan?' })).toBeVisible();
  await noFaults(creator, 'become an admin');
  await creator.getByRole('button', { name: 'Become an admin' }).click();
  await expect(creator.getByRole('heading', { name: 'Organise', level: 1 })).toBeVisible();
  const admins = creator.getByRole('region', { name: 'Admins' });
  await expect(admins.getByText('Rohan (you)')).toBeVisible();
  await expect(admins.getByRole('button', { name: 'Stop being an admin' })).toHaveCount(0);

  await friend.reload();
  await signIn(friend, 'Avi');
  await expect(friend.getByRole('heading', { name: 'Drop in your tickets' })).toBeVisible();
  await friend.getByRole('button', { name: 'Later' }).click();
  await expect(friend.getByRole('link', { name: 'Organise' })).toHaveCount(0);
  await expect(friend.locator('.group li').filter({ hasText: 'Rohan' })).toContainText('Admin');

  await creator.reload();
  await admins.getByLabel('Add an admin').selectOption({ label: 'Avi' });
  await admins.getByRole('button', { name: 'Make a link for Avi' }).click();
  const message = await admins.locator('blockquote').textContent();
  await noFaults(creator, 'admin link');
  // Opened in a tab that already has the trip, so only the part after # changes.
  await friend.goto(/http\S+/.exec(message!)![0]);
  await friend.getByRole('button', { name: 'Become an admin' }).click();
  await expect(friend.getByRole('heading', { name: 'Organise', level: 1 })).toBeVisible();

  // The second admin removes the first, who loses access at once.
  const theirs = friend.getByRole('region', { name: 'Admins' });
  await theirs.getByRole('button', { name: 'Remove Rohan as an admin' }).click();
  await theirs.getByRole('button', { name: 'Remove Rohan as an admin' }).click();
  await expect(theirs.locator('.admins li')).toHaveText([/Avi \(you\)/]);
  await friend.getByText('What admins changed').click();
  await expect(friend.getByRole('listitem').filter({ hasText: 'removed Rohan as an admin' })).toBeVisible();
  await creator.reload();
  await expect(creator.getByRole('heading', { name: 'Thailand', level: 1 })).toBeVisible();
  await expect(creator.getByRole('link', { name: 'Organise' })).toHaveCount(0);
});

test("the owner's link lets an admin who forgot their PIN back in", async ({ browser }) => {
  const page = await phone(browser, OWNER);
  await page.getByRole('button', { name: 'Rohan', exact: true }).click();
  await page.getByRole('button', { name: 'Forgotten it? Choose a new PIN' }).click();
  await page.getByLabel(/4-digit PIN/).fill('4821');
  await page.getByRole('button', { name: "Let's go" }).click();
  await page.getByRole('button', { name: 'Become an admin' }).click();
  await expect(page.getByRole('heading', { name: 'Organise', level: 1 })).toBeVisible();
});

test('nothing shows without the link', async ({ browser }) => {
  const page = await phone(browser, '/');
  await expect(page.getByRole('heading', { name: 'You need the group link' })).toBeVisible();
  await expect(page.getByText('Asha')).toHaveCount(0);
});

test('a ticket with a new date moves the plan, the beds and the cost together', async ({ browser }) => {
  const watcher = await boss(browser);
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
  await expect(friend.getByRole('region', { name: 'Flight there' })).toContainText('6E1067');
  await expect(friend.getByRole('region', { name: 'Flight home' })).toContainText('Phuket · 6E1932');
  await next(friend);

  await expect(friend.getByRole('heading', { name: 'Where are you joining?' })).toBeVisible();
  await expect(friend.getByText('You land on Sun 17 at 10:25.').first()).toBeVisible();
  await next(friend);
  await finish(friend);
  await expect(friend.getByRole('heading', { name: "You're in, Noor" })).toBeVisible();

  // The admin's screen follows.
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
  const landing = page.getByRole('region', { name: 'Flight there' });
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
  await second.getByRole('button', { name: 'Places' }).click();
  await second.getByRole('listitem').filter({ hasText: 'Pattaya' }).getByRole('radio', { name: 'Not me' }).first().check();
  await next(second);
  await second.getByRole('link', { name: "Who's where" }).click();
  await second.getByRole('button', { name: 'Thu 14 Oct' }).click();
  await expect(second.locator('.day-body')).not.toContainText('Asha');
  await expect(second.locator('.day-body')).toContainText('Priya');
});

test('an admin books a stay and is warned when numbers change', async ({ browser }) => {
  const admin = await boss(browser);
  const phuket = admin.getByRole('region', { name: 'Phuket' });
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
  for (const [name, left] of [['Vikram', 7], ['Avi', 6]] as const) {
    await admin.locator('summary').filter({ hasText: name }).click();
    await admin.getByRole('group', { name: `${name} in Phuket` }).getByRole('radio', { name: 'Not coming' }).check();
    // Saving moves the page, so wait for it before tapping again.
    await expect(phuket.getByText(`You booked for 8, but at most ${left} need a bed now.`)).toBeVisible();
  }
  await expect(admin.getByText(/still waiting for/)).toContainText('http://localhost');
});

test('a vote asks to be checked when the stay changes', async ({ browser }) => {
  const admin = await boss(browser);
  await admin.emulateMedia({ reducedMotion: 'reduce' });
  await admin.getByRole('link', { name: 'Stays', exact: true }).click();
  await admin.getByRole('button', { name: 'Pattaya' }).click();
  await admin.getByRole('button', { name: 'Add a place to stay' }).click();
  await admin.getByLabel(/^Name/).fill('Lantern House');
  await admin.getByLabel(/^Sleeps/).fill('8');
  await admin.getByLabel(/^Double beds/).fill('4');
  await admin.getByLabel(/^Total price/).fill('24,000');
  await admin.getByRole('button', { name: 'Add to the list' }).click();
  const card = admin.getByRole('article', { name: 'Lantern House' });
  const love = card.getByRole('button', { name: /Love it/ });
  await love.click();
  await expect(card.getByText('loves it')).toBeVisible();
  await card.getByRole('button', { name: 'Edit Lantern House' }).click();
  await admin.getByLabel(/^Total price/).fill('30,000');
  await admin.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(card).toContainText('changed after you voted');
  await noFaults(admin, 'a stay that changed');
  // The same tap that would take a vote back keeps it here.
  await love.click();
  await expect(card).not.toContainText('changed after you voted');
  await expect(love).toHaveAttribute('aria-pressed', 'true');
});

test('an admin edits the trip and sees what it changes for others', async ({ browser }) => {
  const admin = await boss(browser);
  await admin.emulateMedia({ reducedMotion: 'reduce' });
  await admin.getByRole('button', { name: 'Edit the trip' }).click();
  await expect(admin.getByLabel(/^Name/)).toHaveValue('Thailand');
  await noFaults(admin, 'edit the trip');

  // The group journey goes with the place it leads to.
  const together = admin.getByRole('checkbox', { name: /We take the same flight/ });
  await expect(together).toBeChecked();
  await admin.getByRole('button', { name: 'Remove Pattaya' }).click();
  await expect(together).toBeChecked();
  await admin.getByRole('button', { name: 'Remove Bangkok' }).click();
  await expect(together).toHaveCount(0);
  await expect(admin.getByText("The journey you make together comes off the trip.")).toBeVisible();
  await expect(admin.getByText('Saving deletes Pattaya, with its stays and votes.')).toBeVisible();
  await noFaults(admin, 'edit warnings');

  // Closing keeps everything as it was.
  await admin.getByRole('button', { name: 'Close without saving' }).click();
  await admin.getByRole('button', { name: 'Edit the trip' }).click();
  await expect(together).toBeChecked();
  await admin.getByLabel(/^Name/).fill('');
  await admin.getByRole('button', { name: 'Save the trip' }).click();
  await expect(admin.getByText('Give the trip a name, up to 40 characters.')).toBeVisible();
  await expect(admin.getByLabel(/^Name/)).toBeFocused();
  await noFaults(admin, 'edit mistakes');
  await admin.getByLabel(/^Name/).fill('Thailand');
  await admin.getByRole('button', { name: 'Add something to do' }).click();
  await admin.getByRole('textbox', { name: /^Thing 5/ }).fill('Buy travel insurance');
  await admin.getByRole('button', { name: 'Save the trip' }).click();
  await expect(admin.getByRole('heading', { name: 'Organise', level: 1 })).toBeVisible();

  const people = admin.getByRole('region', { name: 'People' });
  await people.getByLabel(/Add a name/).fill('Meera');
  await people.getByRole('button', { name: 'Add', exact: true }).click();
  await expect(people.locator('summary').filter({ hasText: 'Meera' })).toContainText('Not started');
  await people.locator('summary').filter({ hasText: 'Meera' }).click();
  await people.getByRole('button', { name: 'Remove Meera' }).click();
  await people.getByRole('button', { name: 'Remove Meera' }).click();
  await expect(people.locator('summary').filter({ hasText: 'Meera' })).toHaveCount(0);
});

test('someone new waits for approval, and an admin can remove them', async ({ browser }) => {
  const page = await phone(browser);
  await page.getByRole('button', { name: 'Someone else' }).click();
  await page.getByLabel('Your name').fill('Test Person');
  await page.getByLabel(/4-digit PIN/).fill('2468');
  await page.getByRole('button', { name: "Let's go" }).click();
  await expect(page.getByRole('heading', { name: 'Drop in your tickets' })).toBeVisible();
  await page.getByRole('button', { name: 'Later' }).click();
  const waiting = page.getByText("An admin hasn't approved you yet.");
  await expect(waiting).toBeVisible();
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await noFaults(page, 'waiting for approval');

  const admin = await boss(browser);
  await admin.emulateMedia({ reducedMotion: 'reduce' });
  const newcomer = admin.getByRole('region', { name: 'Waiting for approval' }).getByRole('group', { name: 'Test Person' });
  await expect(newcomer).toBeVisible();
  await expect(admin.locator('summary').filter({ hasText: 'Test Person' })).toHaveCount(0);
  await noFaults(admin, 'approval');
  await newcomer.getByRole('button', { name: 'Approve' }).click();
  await admin.locator('summary').filter({ hasText: 'Test Person' }).click();
  // They still have steps to do, so opening the page again takes them back to the first one.
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Drop in your tickets' })).toBeVisible();
  await page.getByRole('button', { name: 'Later' }).click();
  await expect(page.getByRole('heading', { name: 'Thailand', level: 1 })).toBeVisible();
  await expect(waiting).toHaveCount(0);

  await admin.getByRole('button', { name: 'Remove Test Person' }).click();
  await admin.getByRole('button', { name: 'Remove Test Person' }).click();
  await expect(admin.locator('summary').filter({ hasText: 'Test Person' })).toHaveCount(0);
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Who are you?' })).toBeVisible();
});

test('a forgotten PIN is reset with a code from an admin', async ({ browser }) => {
  const page = await phone(browser);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await signIn(page, 'Maya', '1111');
  await expect(page.getByRole('heading', { name: 'Drop in your tickets' })).toBeVisible();
  const admin = await boss(browser);
  await admin.locator('summary').filter({ hasText: 'Maya' }).click();
  await admin.getByRole('button', { name: 'Reset PIN' }).click();
  await admin.getByRole('button', { name: 'Reset PIN' }).click();
  const code = await admin.getByText('Send Maya this code').locator('strong').textContent();

  await page.reload();
  await page.getByRole('button', { name: 'Maya', exact: true }).click();
  await noFaults(page, 'new PIN');
  await page.getByLabel('Code from an admin').fill('WRONG-WRONG');
  await page.getByLabel(/4-digit PIN/).fill('2222');
  await page.getByRole('button', { name: "Let's go" }).click();
  await expect(page.getByRole('alert')).toHaveText('That code is not right. Check it and try again.');
  await page.getByLabel('Code from an admin').fill(code!);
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
  await page.goto(OWNER);
  await page.getByRole('button', { name: 'Become an admin' }).click();
  await expect(page.getByRole('heading', { name: 'Organise', level: 1 })).toBeVisible();
  await noFaults(page, 'organise');
});
