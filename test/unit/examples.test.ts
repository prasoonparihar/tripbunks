import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { landing } from '../../examples/read-a-ticket';
import { owed } from '../../examples/split-a-stay';

describe('the examples in docs/REUSE.md', () => {
  it('give the answers they promise', () => {
    expect(owed).toEqual({ asha: 7334, meera: 3333, ravi: 7333 });
    expect(landing).toEqual({ date: '2027-10-13', time: '05:40', flightNo: '6E1053', airport: 'BKK' });
  });
  it.each(['split-a-stay', 'read-a-ticket'])('%s is the same in the page and the file', (name) => {
    expect(readFileSync('docs/REUSE.md', 'utf8')).toContain(readFileSync(`examples/${name}.ts`, 'utf8').trim());
  });
});
