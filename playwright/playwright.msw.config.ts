import { defineConfig, devices } from '@playwright/test';
import path from 'node:path';

/**
 * MSW integration layer: the production UI build in a real browser, with every
 * API response mocked by MSW handlers and validated against OpenAPI contracts.
 * No AAP backend or credentials are needed. See playwright/msw/README.md.
 *
 * Build first: `npm run -w @ansible/platform-ui build`
 * Run:         `npm run -w @ansible/playwright msw`
 */
const isCI = !!process.env.CI;
const port = Number(process.env.MSW_UI_PORT ?? 4173);
const baseURL = `http://localhost:${port}`;

export default defineConfig({
  testDir: './tests/msw',
  fullyParallel: true,
  forbidOnly: isCI,
  retries: 0,
  workers: isCI ? 4 : undefined,
  timeout: 30_000,
  expect: { timeout: 10_000 },
  reporter: isCI
    ? [
        ['list'],
        ['junit', { outputFile: 'results-msw.xml' }],
        ['html', { outputFolder: 'msw-report', open: 'never' }],
      ]
    : [['list'], ['html', { outputFolder: 'msw-report', open: 'never' }]],
  use: {
    baseURL,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    // Deterministic rendering of relative dates and locale-dependent text.
    locale: 'en-US',
    timezoneId: 'UTC',
  },
  projects: [{ name: 'msw chromium', use: { ...devices['Desktop Chrome'] } }],
  webServer: {
    command: `node ../node_modules/vite/bin/vite.js preview --port ${port} --strictPort`,
    cwd: path.resolve(import.meta.dirname, '../platform'),
    url: baseURL,
    env: { DEV_SERVER_PROTOCOL: 'http' },
    reuseExistingServer: !isCI,
    timeout: 60_000,
  },
});
