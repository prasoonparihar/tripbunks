import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';

const { scripts } = JSON.parse(readFileSync('package.json', 'utf8')) as { scripts: Record<string, string> };

/** A script with every "npm run x" inside it written out. */
const written = (name: string): string => scripts[name]!.replace(/npm run ([\w:]+)/g, (_, inner: string) => written(inner));

it('updates the tables when deploying, but never loads the demo trip', () => {
  expect(written('deploy')).toContain('migrations apply DB --remote');
  for (const name of ['deploy', 'deploy:pages', 'db:live']) expect(written(name)).not.toContain('seed');
});
