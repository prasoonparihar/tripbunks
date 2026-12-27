import { defineConfig, devices } from '@playwright/test';

// Each browser gets its own server and database, so they can run side by side.
const FIRST_TRIP = /first-trip/;
const browsers = [
  { name: 'chrome', port: 5297, use: devices['Pixel 7'], testIgnore: FIRST_TRIP, args: '' },
  { name: 'safari', port: 5298, use: devices['iPhone 14'], testIgnore: FIRST_TRIP, args: '' },
  // Starts with no trip in it.
  { name: 'empty-site', port: 5299, use: devices['iPhone 14'], testMatch: FIRST_TRIP, args: ' empty' },
];

export default defineConfig({
  testDir: 'test/e2e',
  globalSetup: './test/e2e/samples.ts',
  timeout: 60_000,
  expect: { timeout: 8000 },
  workers: 2,
  reporter: 'list',
  projects: browsers.map(({ name, port, use, args: _, ...tests }) => ({ name, ...tests, use: { ...use, baseURL: `http://localhost:${port}` } })),
  webServer: browsers.map(({ port, args }) => ({ command: `node test/e2e/serve.mjs ${port}${args}`, port, timeout: 60_000 })),
});
