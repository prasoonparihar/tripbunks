import { expect, test } from '@playwright/test';
import { GROUP, OWNER, noFaults, phone } from './helpers';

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
