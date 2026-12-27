import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { PICTURES } from '../../shared/plan';
import { CREDITS } from '../../src/lib/credits';

const readme = readFileSync('README.md', 'utf8');

describe('photos to pick from', () => {
  it.each(PICTURES.map((p) => p.id))('%s has every shape, a credit and a line in the README', (id) => {
    expect(['card', 'tall', 'wide'].filter((shape) => !existsSync(`public/photos/${id}-${shape}.webp`))).toEqual([]);
    expect(CREDITS[id]?.source).toMatch(/^https:\/\//);
    expect(readme).toContain(`\`${id}-*\``);
  });
  it('are all different, and none is credited without being offered', () => {
    expect(new Set(PICTURES.map((p) => p.id)).size).toBe(PICTURES.length);
    expect(Object.keys(CREDITS).sort()).toEqual(PICTURES.map((p) => p.id).sort());
  });
});
