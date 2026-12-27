import { defineConfig, devices } from '@playwright/test';

// Each browser gets its own server and database, so they can run side by side.
const browsers = [
  { name: 'chrome', port: 5297, use: devices['Pixel 7'] },
  { name: 'safari', port: 5298, use: devices['iPhone 14'] },
];

export default defineConfig({
  testDir: 'test/e2e',
  globalSetup: './test/e2e/samples.ts',
  timeout: 60_000,
  expect: { timeout: 8000 },
  workers: 2,
  reporter: 'list',
  projects: browsers.map(({ name, port, use }) => ({ name, use: { ...use, baseURL: `http://localhost:${port}` } })),
  webServer: browsers.map(({ port }) => ({ command: `node test/e2e/serve.mjs ${port}`, port, timeout: 60_000 })),
});
