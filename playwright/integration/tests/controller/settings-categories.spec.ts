import type { Page } from '@playwright/test';
import type { MockDb } from '../../support/db';
import { expect, test } from '../../support/fixtures';
import {
  administrationCollections,
  settingsOptionsHandler,
} from '../../support/handlers/controller-administration';

test.use({ handlers: [settingsOptionsHandler] });

/** A setting the API stored for its category, or undefined before a save. */
const saved = (mockDb: MockDb, slug: string, key: string) =>
  mockDb.get<{ id: string } & Record<string, unknown>>(
    administrationCollections.controllerSettings,
    slug
  )?.[key];

async function toggleAndSave(page: Page, toggle: string) {
  await page.getByRole('button', { name: 'Edit', exact: true }).click();
  await page.getByTestId(toggle).click();
  await page.getByRole('button', { name: /^Save/ }).click();
}

// Details pages refresh after a save; deduping would serve the old values.
test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    (window as unknown as Record<string, unknown>).__SWR_DEDUPING_INTERVAL__ = 0;
  });
});

test.describe('Controller settings categories', () => {
  test('should disable role download in job settings', async ({ page, mockDb }) => {
    await page.goto('/settings/automation-execution/job-settings');
    const field = page.getByTestId('enable-role-download');
    await expect(field).toContainText('Enabled');
    await toggleAndSave(page, 'AWX_ROLES_ENABLED');
    await expect(field).toContainText('Disabled');
    expect(saved(mockDb, 'jobs', 'AWX_ROLES_ENABLED')).toBe(false);
  });

  test('should log system tracking facts individually', async ({ page, mockDb }) => {
    await page.goto('/settings/automation-execution/logging');
    const field = page.getByTestId('log-system-tracking-facts-individually');
    await expect(field).toContainText('Disabled');
    await toggleAndSave(page, 'LOG_AGGREGATOR_INDIVIDUAL_FACTS');
    await expect(field).toContainText('Enabled');
    expect(saved(mockDb, 'logging', 'LOG_AGGREGATOR_INDIVIDUAL_FACTS')).toBe(true);
  });

  test('should disable tmp dir cleanup in troubleshooting', async ({ page, mockDb }) => {
    await page.goto('/settings/automation-execution/troubleshooting');
    const field = page.getByTestId('enable-or-disable-tmp-dir-cleanup');
    await expect(field).toContainText('Enabled');
    await toggleAndSave(page, 'AWX_CLEANUP_PATHS');
    await expect(field).toContainText('Disabled');
    expect(saved(mockDb, 'debug', 'AWX_CLEANUP_PATHS')).toBe(false);
  });
});
