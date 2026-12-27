import { cloudflareTest, readD1Migrations } from '@cloudflare/vitest-plugin';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    projects: [
      { test: { name: 'unit', include: ['test/unit/**/*.test.ts'], environment: 'node' } },
      {
        // The API runs in Cloudflare's own runtime, against a throwaway database.
        plugins: [
          cloudflareTest(async () => ({
            wrangler: { configPath: './wrangler.jsonc' },
            miniflare: {
              bindings: {
                TEST_MIGRATIONS: await readD1Migrations('migrations'),
                GROUP_CODE: 'test-group-code',
                ORGANISER_CODE: 'test-organiser-code',
                SESSION_SECRET: 'only-for-tests-not-a-real-secret',
              },
            },
          })),
        ],
        test: { name: 'api', include: ['test/api/**/*.test.ts'], setupFiles: ['test/api/setup.ts'], testTimeout: 20_000 },
      },
    ],
  },
});
