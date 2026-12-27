import { expect, it } from 'vitest';
import { initialsFor } from '../../shared/words';

it('gives everyone different initials', () => {
  expect(initialsFor(['Asha', 'Asim', 'Avi', 'AJ'])).toEqual(['As', 'Ai', 'Av', 'AJ']);
});
