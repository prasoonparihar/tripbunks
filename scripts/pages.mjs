// Builds the site for its own address: the pages, the same Worker code, and which paths need it.
import { spawnSync } from 'node:child_process';
import { copyFileSync, cpSync, rmSync, writeFileSync } from 'node:fs';

const run = (command, args) => {
  const { status } = spawnSync(command, args, { stdio: ['ignore', 'ignore', 'inherit'] });
  if (status !== 0) process.exit(status ?? 1);
};
run('vite', ['build']);
run('wrangler', ['deploy', '--dry-run', '--outdir', 'build/worker']);
rmSync('build/pages', { recursive: true, force: true });
cpSync('dist', 'build/pages', { recursive: true });
copyFileSync('build/worker/index.js', 'build/pages/_worker.js');
writeFileSync('build/pages/_routes.json', JSON.stringify({ version: 1, include: ['/', '/api/*', '/o/*', '/t/*'], exclude: [] }));
console.log('Built build/pages');
