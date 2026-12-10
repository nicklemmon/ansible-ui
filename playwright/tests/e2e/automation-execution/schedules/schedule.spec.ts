import { clickPageAction } from '@ansible/playwright/commands/clickPageAction';
import { clickTableRow } from '@ansible/playwright/commands/clickTableRow';
import { navigateTo } from '@ansible/playwright/commands/navigateTo';
import { setupAfter, setupBefore } from '@ansible/playwright/commands/setup';
import { expect, test } from '@playwright/test';
import { Inventory, JobTemplate, Schedule } from '@ansible/playwright/utils';

test.beforeEach(setupBefore({ path: '/execution/schedules' }));
test.afterEach(setupAfter);

// Schedule forms, rules, exceptions, prompts, toggling and bulk delete are covered by the
// MSW integration suite (playwright/integration/tests/controller/schedules.spec.ts). This
// smoke checks that the API accepts a schedule created through the wizard.
test.describe('Schedules - CRUD Operations', () => {
  test('create, edit, and delete', { tag: ['@not_mock'] }, async ({ page }) => {
    test.setTimeout(5 * 20 * 1000);
    const { scheduleName, jobTemplateName, inventoryName } =
      await Schedule.ui.createJobTemplateSchedule(page, {});

    await navigateTo(page, 'Automation Execution', 'Schedules');
    await clickTableRow({ text: scheduleName, filterLabel: 'Name', clearFilters: false }, page);
    await clickPageAction('Edit schedule', page);
    await page.getByRole('textbox', { name: 'Schedule name' }).click();
    await page.getByRole('textbox', { name: 'Schedule name' }).fill(`${scheduleName}-edited`);
    await page.getByRole('button', { name: 'Next' }).click();
    await page.getByRole('button', { name: 'Next' }).click();
    await page.getByRole('button', { name: 'Next' }).click();
    await expect(page.locator('#name')).toContainText(`${scheduleName}-edited`);
    await page.getByRole('button', { name: 'Finish' }).click();
    await expect(
      page.getByRole('heading', { name: `${scheduleName}-edited`, exact: true }).first()
    ).toBeVisible();

    await Schedule.ui.delete(page, `${scheduleName}-edited`);
    await JobTemplate.ui.delete(page, jobTemplateName);
    await Inventory.ui.delete(page, inventoryName);
  });
});
