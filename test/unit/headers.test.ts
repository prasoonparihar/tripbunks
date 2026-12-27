import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { CSP } from '../../worker/csp';

it('sends the same content policy on paths that never reach the Worker', () => {
  const policy = /^ {2}Content-Security-Policy: (.+)$/m.exec(readFileSync('public/_headers', 'utf8'))?.[1];
  expect(policy).toBe(CSP);
});
