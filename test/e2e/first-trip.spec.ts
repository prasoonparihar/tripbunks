import { expect, test } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { CODES } from './codes';
import { GROUP, OWNER, noFaults, phone, signIn } from './helpers';

/** Runs on a site with nothing in it, as it is straight after installing. */
test('an empty site becomes a trip without flights, and a friend joins from the link', async ({ browser }) => {
  const early = await phone(browser);
  await expect(early.getByText('it has no trip in it yet')).toBeVisible();
  await expect(early.getByRole('heading', { name: 'Make your trip' })).toHaveCount(0);

  const maker = await phone(browser, OWNER);
  await maker.emulateMedia({ reducedMotion: 'reduce' });
  await expect(maker.getByRole('heading', { name: 'Make your trip' })).toBeVisible();
  await noFaults(maker, 'make a trip');
  await maker.getByRole('button', { name: 'Make the trip' }).click();
  await expect(maker.getByLabel(/^Name/)).toBeFocused();
  await noFaults(maker, 'an empty form');

  await maker.getByLabel(/^Name/).fill('Hills <b>weekend</b>');
  await maker.getByLabel('First night').fill('2028-02-12');
  await maker.getByLabel(/^Place 1/).fill('Coorg');
  await maker.getByRole('button', { name: 'Add a place' }).click();
  await maker.getByLabel(/^Place 2/).fill('Mysuru');
  for (let i = 0; i < 10; i += 1) await maker.getByRole('button', { name: 'One night more in Mysuru' }).click();
  await expect(maker.getByText('14 nights, home on')).toBeVisible();
  await maker.locator('.picture-choice summary').last().click();
  await maker.getByRole('radiogroup', { name: 'Photo for Mysuru' }).getByRole('radio', { name: 'Green hills' }).check();
  await noFaults(maker, 'choosing a photo');
  await maker.getByRole('button', { name: 'Move earlier: Mysuru' }).click();
  await expect(maker.getByLabel(/^Place 1/)).toHaveValue('Mysuru');
  await maker.getByRole('checkbox', { name: /We take the same flight/ }).check();
  await maker.getByLabel('Number or name').fill('Our minibus');
  await maker.getByLabel('Leaves from').fill('Mysuru hotel');
  await maker.getByLabel('Leaves at').fill('10:00');
  await maker.getByLabel('Arrives at').fill('13:00');
  await maker.getByLabel('Your name').fill('Meera');
  await maker.getByLabel('4-digit PIN').fill('4444');
  await noFaults(maker, 'a full form');
  await maker.getByRole('button', { name: 'Make the trip' }).click();

  await expect(maker.getByRole('heading', { name: 'Organise', level: 1 })).toBeVisible();
  const invite = maker.getByRole('region', { name: 'Invite everyone' });
  await expect(invite).toContainText('say when you arrive and leave');
  await noFaults(maker, 'a new trip');

  const friend = await phone(browser, GROUP);
  await friend.emulateMedia({ reducedMotion: 'reduce' });
  await friend.getByRole('button', { name: 'Someone else' }).click();
  await friend.getByLabel('Your name').fill('Zoya');
  await friend.getByLabel(/4-digit PIN/).fill('5555');
  await friend.getByRole('button', { name: "Let's go" }).click();
  await expect(friend.getByRole('heading', { name: 'When are you coming?' })).toBeVisible();
  await expect(friend.getByLabel('Flight number')).toHaveCount(0);
  await friend.getByRole('region', { name: 'Getting there' }).getByLabel('Date').selectOption('2028-02-12');
  await friend.getByRole('region', { name: 'Going home' }).getByLabel('Date').selectOption('2028-02-26');
  await noFaults(friend, 'travel times');
  await friend.getByRole('button', { name: 'Looks right' }).click();
  await expect(friend.getByRole('heading', { name: 'Where are you joining?' })).toBeVisible();
  await noFaults(friend, 'places');
  await friend.getByRole('button', { name: 'Looks right' }).click();
  await friend.getByRole('radio', { name: /Happy to share/ }).check();
  await friend.getByRole('button', { name: 'Finish' }).click();
  await friend.getByRole('button', { name: 'See my trip' }).click();
  await expect(friend.getByRole('heading', { name: 'Hills <b>weekend</b>', level: 1 })).toBeVisible();
  await expect(friend.getByRole('link', { name: 'Andrew Coelho' })).toBeVisible();
  await noFaults(friend, 'a trip without flights');
  await friend.getByRole('link', { name: 'Stays', exact: true }).click();
  await expect(friend.getByText('No stays to vote on here yet.')).toBeVisible();
  await noFaults(friend, 'no stays');

  await maker.reload();
  await maker.getByRole('region', { name: 'Waiting for approval' }).getByRole('button', { name: 'Approve' }).click();
  await friend.reload();
  await friend.getByRole('link', { name: "Who's where" }).click();
  await friend.getByRole('button', { name: 'Fri 25 Feb' }).click();
  await expect(friend.locator('.day-body')).toContainText('Zoya');
  await noFaults(friend, 'a long calendar');

  // The friend adds a stay from a link, and the trip's maker votes on it.
  await friend.getByRole('link', { name: 'Stays', exact: true }).click();
  await friend.getByRole('button', { name: 'Add a place to stay' }).click();
  await noFaults(friend, 'an empty stay form');
  await friend.getByLabel(/^Link/).fill('https://www.booking.com/hotel/in/misty-hill-house.en-gb.html?aid=1');
  await expect(friend.getByLabel(/^Name/)).toHaveValue('Misty Hill House');
  await friend.getByRole('button', { name: 'Add to the list' }).click();
  await expect(friend.getByLabel(/^Sleeps/)).toBeFocused();
  await noFaults(friend, 'a stay form with mistakes');
  await friend.getByLabel(/^Sleeps/).fill('4');
  await friend.getByLabel(/^Double beds/).fill('2');
  await friend.getByLabel(/^Total price/).fill('48,000');
  await friend.getByText('More details, all optional').click();
  await friend.getByLabel(/^Good to know/).fill('A fireplace\n<i>Bring socks</i>');
  await noFaults(friend, 'a full stay form');
  await friend.getByRole('button', { name: 'Add to the list' }).click();
  const theirs = friend.getByRole('article', { name: 'Misty Hill House' });
  await expect(theirs).toContainText('Added by you');
  await noFaults(friend, 'a stay someone added');

  await maker.getByRole('link', { name: 'Stays', exact: true }).click();
  await maker.reload();
  const card = maker.getByRole('article', { name: 'Misty Hill House' });
  await expect(card).toContainText('Added by Zoya');
  await maker.getByRole('button', { name: 'Take off the list: Misty Hill House' }).click();
  await expect(card).toHaveCount(0);
  await noFaults(maker, 'a stay off the list');
  await maker.getByRole('button', { name: 'Put back Misty Hill House' }).click();
  await expect(card).toBeVisible();
});

/** Runs after the test above, on the trip it made. */
test('an update for everyone, and a question about a stay', async ({ browser }) => {
  const maker = await phone(browser, OWNER);
  await maker.emulateMedia({ reducedMotion: 'reduce' });
  await maker.getByRole('button', { name: 'Meera', exact: true }).click();
  await maker.getByLabel(/4-digit PIN/).fill('4444');
  await maker.getByRole('button', { name: 'Become an admin' }).click();
  await maker.getByRole('link', { name: 'Organise', exact: true }).click();
  const post = maker.getByRole('region', { name: 'Post an update' });
  await post.getByRole('button', { name: 'Add expenses' }).click();
  await expect(post.getByLabel('Your update')).toHaveValue(/Money tab/);
  await post.getByLabel('Your update').fill('Pack <b>warm</b> socks');
  await post.getByRole('button', { name: 'Post it' }).click();
  await expect(post.getByRole('status')).toContainText('on the site');
  const message = new URL((await post.getByRole('link', { name: 'WhatsApp' }).getAttribute('href'))!).searchParams.get('text');
  expect(message).toContain('Pack <b>warm</b> socks');
  expect(message).toContain('/t/');
  const chat = maker.getByRole('region', { name: 'WhatsApp group' });
  await chat.getByLabel('Invite link').fill('https://evil.example/');
  await chat.getByRole('button', { name: 'Save' }).click();
  await expect(chat.getByRole('alert')).toBeVisible();
  await noFaults(maker, 'posting an update');
  await chat.getByLabel('Invite link').fill('https://chat.whatsapp.com/AbCdEf123456');
  await chat.getByRole('button', { name: 'Save' }).click();
  await expect(chat.getByRole('alert')).toHaveCount(0);

  const friend = await phone(browser, `${GROUP}#stays`);
  await friend.emulateMedia({ reducedMotion: 'reduce' });
  await friend.getByRole('button', { name: 'Zoya', exact: true }).click();
  await friend.getByLabel(/4-digit PIN/).fill('5555');
  await friend.getByRole('link', { name: 'Trip (new update)' }).click();
  const news = friend.getByRole('region', { name: /^Latest update/ });
  await expect(news).toContainText('Pack <b>warm</b> socks');
  await expect(news).toContainText('New');
  await expect(news.getByRole('link', { name: 'Open the WhatsApp group' })).toHaveAttribute('href', 'https://chat.whatsapp.com/AbCdEf123456');
  await noFaults(friend, 'a new update');

  // Zoya asks, and Meera answers.
  await friend.getByRole('link', { name: 'Stays', exact: true }).click();
  const theirs = friend.getByRole('article', { name: 'Misty Hill House' });
  await theirs.getByRole('button', { name: /^Ask or comment/ }).click();
  await theirs.getByLabel('Your comment').fill('Is there <i>parking</i>?');
  await theirs.getByLabel('This is a question').check();
  await theirs.getByRole('button', { name: 'Send' }).click();
  await expect(theirs.getByRole('button', { name: /^1 comment · 1 open question/ })).toBeVisible();
  await theirs.getByRole('button', { name: 'Ask on WhatsApp' }).click();
  await expect(theirs.getByText('about Misty Hill House: Is there <i>parking</i>?')).toBeVisible();
  await noFaults(friend, 'a question about a stay');

  await maker.reload();
  await maker.getByRole('link', { name: 'Stays (new comments)' }).click();
  const card = maker.getByRole('article', { name: 'Misty Hill House' });
  await card.getByRole('button', { name: /^1 comment/ }).click();
  await expect(card.getByText('Is there <i>parking</i>?')).toBeVisible();
  await expect(maker.getByRole('link', { name: 'Stays', exact: true })).toBeVisible();
  await card.getByLabel('Your comment').fill('Yes, for two cars.');
  await card.getByRole('button', { name: 'Send' }).click();
  await card.getByRole('button', { name: 'Mark answered' }).click();
  await expect(card.getByText('Answered', { exact: true })).toBeVisible();
  await noFaults(maker, 'an answered question');
});

/** Runs after the tests above, on the same trip. */
test('a shared taxi that gets paid back, changed and cancelled', async ({ browser }) => {
  const [maker, friend] = [await phone(browser, `${GROUP}#trip`), await phone(browser, `${GROUP}#trip`)];
  for (const [page, name, pin] of [[maker, 'Meera', '4444'], [friend, 'Zoya', '5555']] as const) {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await signIn(page, name, pin);
  }
  await friend.getByRole('link', { name: 'Money', exact: true }).click();
  await expect(friend.getByRole('heading', { name: 'Nothing to share yet' })).toBeVisible();
  await noFaults(friend, 'no expenses');
  await friend.getByRole('button', { name: 'Add an expense' }).click();
  await friend.getByRole('button', { name: 'Add it' }).click();
  await expect(friend.getByLabel('What for')).toBeFocused();
  await noFaults(friend, 'an empty expense');
  await friend.getByLabel('What for').fill('Taxi & <b>snacks</b>');
  await friend.getByLabel(/^Amount/).fill('1,000.01');
  await friend.getByRole('radio', { name: 'Exact' }).check();
  await friend.getByRole('textbox', { name: /^Meera/ }).fill('400');
  await friend.getByRole('textbox', { name: /^Zoya/ }).fill('500');
  await expect(friend.getByRole('alert').filter({ hasText: 'These add up to 900' })).toBeVisible();
  await noFaults(friend, 'exact amounts that do not add up');
  await friend.getByRole('radio', { name: 'Equally' }).check();
  await friend.getByRole('checkbox', { name: /Meera/ }).check();
  await friend.getByRole('checkbox', { name: /Zoya/ }).check();
  await friend.getByRole('button', { name: 'Add it' }).click();
  await expect(friend.getByRole('heading', { name: 'You get back' })).toBeVisible();
  await friend.locator('.entry summary').first().click();
  await expect(friend.locator('.entry').first()).toContainText('Taxi & <b>snacks</b>');
  await noFaults(friend, 'an expense');

  await maker.getByRole('link', { name: 'Money', exact: true }).click();
  await expect(maker.getByRole('heading', { name: 'You owe' })).toBeVisible();
  await maker.getByRole('button', { name: /^I've paid/ }).click();
  await maker.getByLabel('Amount in INR').fill('300');
  await noFaults(maker, 'paying someone back');
  await maker.getByRole('button', { name: "I've paid", exact: true }).click();
  await expect(maker.getByRole('region', { name: 'Waiting for a yes' })).toContainText('You paid Zoya ₹300');
  await noFaults(maker, 'a payment waiting');
  await friend.reload();
  await friend.getByRole('button', { name: 'Yes, I got it' }).click();
  await expect(friend.getByRole('region', { name: 'Waiting for a yes' })).toHaveCount(0);
  await expect(friend.getByRole('region', { name: 'To settle up' })).toContainText('Meera pays you');
  await expect(friend.getByRole('region', { name: 'What was paid' })).toContainText('Meera paid you');
  const [file] = await Promise.all([friend.waitForEvent('download'), friend.getByRole('button', { name: 'Download as a spreadsheet' }).click()]);
  expect(file.suggestedFilename()).toMatch(/^expenses-.*\.csv$/);

  // It can be changed, then cancelled without disappearing.
  await friend.locator('.entry summary').first().click();
  await friend.getByRole('button', { name: 'Change', exact: true }).click();
  await expect(friend.getByLabel(/^Amount/)).toHaveValue('1,000.01');
  await friend.getByLabel(/^Amount/).fill('600');
  await friend.getByRole('button', { name: 'Save' }).click();
  await expect(friend.getByRole('heading', { name: "You're settled up" })).toBeVisible();
  await friend.locator('.entry summary').first().click();
  await friend.getByRole('button', { name: 'Cancel this expense' }).click();
  await friend.getByRole('button', { name: 'Yes, cancel it' }).click();
  await expect(friend.getByText('Cancelled by Zoya')).toBeVisible();
  await expect(friend.getByRole('heading', { name: 'You owe' })).toBeVisible();
  await noFaults(friend, 'a cancelled expense');
});

/** Runs after the tests above, on the same trip. */
test('a second trip: copied, joined with one tap, given a new link, archived, deleted and brought back', async ({ browser }) => {
  // The owner's link always leads back in.
  const maker = await phone(browser, OWNER);
  await maker.emulateMedia({ reducedMotion: 'reduce' });
  await maker.getByRole('button', { name: 'Meera', exact: true }).click();
  await maker.getByLabel(/4-digit PIN/).fill('4444');
  await maker.getByRole('button', { name: 'Become an admin' }).click();
  await maker.getByRole('link', { name: 'Trip', exact: true }).click();
  await maker.getByRole('button', { name: 'Your trips' }).click();
  await expect(maker.getByRole('link', { name: /Hills/ })).toBeVisible();
  await noFaults(maker, 'your trips');
  await maker.getByRole('button', { name: 'Copy this trip' }).click();
  await expect(maker.getByLabel(/^Place 1/)).toHaveValue('Mysuru');
  await expect(maker.getByRole('checkbox', { name: 'Zoya' })).toBeChecked();
  await expect(maker.getByRole('checkbox', { name: /Copy the places to stay/ })).toBeChecked();
  await noFaults(maker, 'copying a trip');
  await maker.getByLabel(/^Name/).fill('Hills again');
  await maker.getByRole('button', { name: 'Make the trip' }).click();
  await expect(maker.getByLabel('First night')).toBeFocused();
  await maker.getByLabel('First night').fill('2029-02-09');
  await maker.getByRole('button', { name: 'Make the trip' }).click();
  await expect(maker.getByRole('heading', { name: 'Organise', level: 1 })).toBeVisible();
  await expect(maker.getByText('Hills again, 9')).toBeVisible();
  const secondTrip = new URL(maker.url()).pathname;
  expect(secondTrip).not.toBe(GROUP);

  // Zoya is signed in on the first trip. The new link needs one tap and no PIN.
  const friend = await phone(browser, GROUP);
  await friend.emulateMedia({ reducedMotion: 'reduce' });
  await friend.getByRole('button', { name: 'Zoya', exact: true }).click();
  await friend.getByLabel(/4-digit PIN/).fill('5555');
  await expect(friend.getByRole('button', { name: 'Your trips' })).toBeVisible();
  await friend.goto(secondTrip);
  await noFaults(friend, 'joining as yourself');
  await friend.getByRole('button', { name: 'Join as Zoya' }).click();
  await expect(friend.getByRole('heading', { name: 'When are you coming?' })).toBeVisible();

  const link = maker.getByRole('region', { name: 'Group link' });
  await link.getByRole('button', { name: /wrong person/ }).click();
  await noFaults(maker, 'changing the link');
  await link.getByRole('button', { name: 'Change the link' }).click();
  await expect.poll(() => new URL(maker.url()).pathname).not.toBe(secondTrip);
  const stranger = await phone(browser, secondTrip);
  await expect(stranger.getByRole('heading', { name: 'You need the group link' })).toBeVisible();
  await friend.reload();
  await expect.poll(() => new URL(friend.url()).pathname).toBe(new URL(maker.url()).pathname);

  const finish = maker.getByRole('region', { name: 'When the trip is over' });
  await finish.getByRole('button', { name: 'Archive the trip' }).click();
  await expect(maker.getByRole('heading', { name: 'This trip is archived' })).toBeVisible();
  await friend.goto(`${new URL(maker.url()).pathname}#trip`);
  await friend.reload();
  await expect(friend.getByText('This trip is archived.')).toBeVisible();
  await noFaults(friend, 'an archived trip');

  await maker.getByRole('button', { name: 'Delete the trip' }).click();
  const erase = maker.getByRole('form', { name: 'Delete the trip' });
  await erase.getByLabel(/^Type/).fill('Hills');
  await erase.getByRole('button', { name: 'Delete the trip' }).click();
  await expect(erase.getByRole('alert')).toContainText("isn't the trip's name");
  await noFaults(maker, 'deleting a trip');
  await erase.getByLabel(/^Type/).fill('Hills again');
  await erase.getByRole('button', { name: 'Delete the trip' }).click();
  await expect(maker.getByRole('heading', { name: 'Deleted' })).toBeVisible();
  await noFaults(maker, 'a deleted trip');
  await friend.reload();
  await expect(friend.getByRole('link', { name: /Open Hills/ })).toBeVisible();
  await maker.getByRole('button', { name: 'Undo deleting Hills again' }).click();
  await expect(maker.getByRole('link', { name: /Hills again/ })).toBeVisible();
});

test("the owner gets in with the setup password and downloads a backup", async ({ browser }) => {
  const owner = await phone(browser, '/');
  await owner.emulateMedia({ reducedMotion: 'reduce' });
  await owner.getByRole('link', { name: 'I run this site' }).click();
  await noFaults(owner, 'the setup password');
  await owner.getByLabel(/^Setup password/).fill('not the password');
  await owner.getByRole('button', { name: 'Continue' }).click();
  await expect(owner.getByText('Wrong password.')).toBeVisible();
  await owner.getByLabel(/^Setup password/).fill(CODES.ORGANISER_CODE);
  await owner.getByRole('button', { name: 'Continue' }).click();
  await expect(owner.getByRole('heading', { name: 'Every trip on this site' })).toBeVisible();
  await noFaults(owner, "the owner's page");
  const waiting = owner.waitForEvent('download');
  await owner.getByRole('button', { name: 'Download a backup' }).click();
  const file = await waiting;
  expect(file.suggestedFilename()).toMatch(/^tripbunks-backup-.*\.json$/);
  const backup = JSON.parse(readFileSync(await file.path(), 'utf8')) as { app: string; tables: { trips: unknown[] } };
  expect([backup.app, backup.tables.trips.length > 0]).toEqual(['tripbunks', true]);
  await owner.getByRole('main').getByRole('link').first().click();
  await expect(owner.getByRole('heading', { name: 'Who are you?' })).toBeVisible();
});
