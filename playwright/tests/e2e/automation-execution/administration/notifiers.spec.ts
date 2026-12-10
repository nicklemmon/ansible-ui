import { test, expect } from '@playwright/test';
import { Notifier } from '@ansible/playwright/utils/notifier';
import { clickPageAction } from '@ansible/playwright/commands/clickPageAction';
import { clickTableRow } from '@ansible/playwright/commands/clickTableRow';
import { filterTable } from '@ansible/playwright/commands/filterTable';
import { navigateTo } from '@ansible/playwright/commands/navigateTo';
import { setupBefore, setupAfter } from '@ansible/playwright/commands/setup';

// Notifier create, edit, copy and delete flows are covered by the MSW integration suite
// (playwright/integration/tests/controller/notifiers.spec.ts). These tests need the server
// to send a test notification.
test.beforeEach(setupBefore({ path: '/execution/administration/notifiers' }));
test.afterEach(setupAfter);

test.describe('Notifiers - List View', () => {
  test(
    'should test a notifier and verify status changes',
    { tag: ['@not_mock'] },
    async ({ page }) => {
      test.setTimeout(180000);
      const notifierName = await Notifier.ui.createSlack(page);

      await navigateTo(page, 'Automation Execution', 'Administration', 'Notifiers');
      await filterTable({ filterLabel: 'Name', filterValue: notifierName }, page);

      const row = page.getByRole('row', { name: notifierName });
      await expect(row).toBeVisible();

      await row.getByTestId('test-notifier').click();

      const statusCell = row.getByTestId('status-column-cell');
      await expect(statusCell.getByText(/Pending|Running|Failed|Success/i)).toBeVisible({
        timeout: 30000,
      });

      // Use force-delete with retries since UI/API deletion is blocked while notifications are pending
      await Notifier.api.forceDeleteByName(page, notifierName);
    }
  );
});

test.describe('Notifiers - Details Page', () => {
  test(
    'should test and delete a notifier from details page',
    { tag: ['@not_mock'] },
    async ({ page }) => {
      test.setTimeout(180000);
      const notifierName = await Notifier.ui.createSlack(page);
      await navigateTo(page, 'Automation Execution', 'Administration', 'Notifiers');
      await clickTableRow({ text: notifierName }, page);
      await expect(page.getByRole('heading', { name: notifierName, exact: true })).toBeVisible();

      await clickPageAction('Test notifier', page);

      const statusLocator = page.getByTestId('status');
      await expect(statusLocator.getByText(/Pending|Running|Failed|Success/i)).toBeVisible({
        timeout: 30000,
      });

      // Use force-delete with retries since UI/API deletion is blocked while notifications are pending
      await Notifier.api.forceDeleteByName(page, notifierName);
    }
  );
});
