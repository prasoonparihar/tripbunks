import { expect, it } from 'vitest';
import { DEMO } from '../../shared/demo';
import type { PersonView } from '../../shared/api';
import { isReady } from '../../shared/api';
import { adminMessage } from '../../shared/message';

it('puts the admin link on a line of its own and says who it is for', () => {
  const lines = adminMessage(DEMO, 'https://trip.test/t/code#admin/abc', 'Asha').split('\n');
  expect(lines[1]).toBe('https://trip.test/t/code#admin/abc');
  expect(lines[0]).toMatch(/^Asha, .*only for you/);
});

it('opens a trip once it has an admin, or people already use it', () => {
  const someone = (admin: boolean, claimed: boolean) => ({ admin, claimed }) as PersonView;
  expect(isReady([])).toBe(false);
  expect(isReady([someone(false, false)])).toBe(false);
  expect(isReady([someone(false, false), someone(true, true)])).toBe(true);
  expect(isReady([someone(false, true)])).toBe(true);
});
