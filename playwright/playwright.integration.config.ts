import { defineConfig, devices } from '@playwright/test';
import path from 'node:path';

/**
 * Integration tests: the production UI build in a real browser, with every API
 * response mocked by MSW handlers and validated against OpenAPI contracts.
 * No AAP backend or credentials are needed. See playwright/integration/README.md.
 *
 * End-to-end tests against a real backend use playwright.config.ts instead.
 *
 * Build first: `npm run -w @ansible/playwright integration:build` (a lean build;
 *              `npm run -w @ansible/platform-ui build` also works)
 * Run:         `npm run -w @ansible/playwright integration`
 */
const isCI = !!process.env.CI;
// Not Vite's default preview port (4173), so another `vite preview` is never reused by mistake.
const port = Number(process.env.INTEGRATION_UI_PORT ?? 4180);
const baseURL = `http://localhost:${port}`;

export default defineConfig({
  testDir: './integration/tests',
  fullyParallel: true,
  forbidOnly: isCI,
  retries: 0,
  workers: isCI ? 4 : undefined,
  timeout: 30_000,
  expect: { timeout: 10_000 },
  reporter: isCI
    ? [
        ['list'],
        ['github'],
        ['junit', { outputFile: 'results-integration.xml' }],
        ['html', { outputFolder: 'integration-report', open: 'never' }],
      ]
    : [['list'], ['html', { outputFolder: 'integration-report', open: 'never' }]],
  use: {
    baseURL,
    // Traces cost about a third of the run time; CI keeps them for failures.
    trace: isCI ? 'retain-on-failure' : 'off',
    screenshot: 'only-on-failure',
    // Deterministic rendering of relative dates and locale-dependent text.
    locale: 'en-US',
    timezoneId: 'UTC',
  },
  // CI runs each project as its own job; run-msw-tests.sh runs Chromium unless
  // --project picks another.
  projects: [
    { name: 'integration chromium', use: { ...devices['Desktop Chrome'] } },
    {
      name: 'integration webkit',
      use: { ...devices['Desktop Safari'] },
      // WebKit is about four times slower on the Linux CI runners.
      ...(isCI ? { timeout: 60_000 } : {}),
    },
  ],
  webServer: {
    command: `node ../node_modules/vite/bin/vite.js preview --port ${port} --strictPort`,
    cwd: path.resolve(import.meta.dirname, '../platform'),
    url: baseURL,
    // Never proxy API calls to a real backend, even if the shell sets one.
    env: { DEV_SERVER_PROTOCOL: 'http', PLATFORM_SERVER: '' },
    reuseExistingServer: !isCI,
    timeout: 60_000,
  },
});
