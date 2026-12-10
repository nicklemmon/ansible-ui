import { expect, test } from '@playwright/test';
import { clickTableRow } from '../../../../../commands/clickTableRow';
import { createE2EName } from '../../../../../commands/createE2EName';
import { getTableRow } from '../../../../../commands/getTableRow';
import { navigateTo } from '../../../../../commands/navigateTo';
import { runAdHocCommandWizard } from '../../../../../commands/runAdHocCommandWizard';
import { setupAfter, setupBefore } from '../../../../../commands/setup';
import {
  Organization,
  Project,
  JobTemplate,
  Credential,
  ExecutionEnvironment,
  Inventory,
  InventoryHost,
} from '@ansible/playwright/utils';

test.describe('Inventory Host - Regular Inventory Tests', () => {
  test.describe.configure({ timeout: 5 * 60 * 1000 });

  let organizationName: string;
  let inventoryName: string;

  test.beforeEach(async ({ page }, testInfo) => {
    await setupBefore({ path: '/execution/infrastructure/inventories' })({ page }, testInfo);

    // Create shared resources on first test (resource optimization). API create
    // keeps isolated Currents retries inside the hook budget; UI create of org +
    // inventory plus login does not fit the default 60s beforeEach timeout.
    if (!organizationName) {
      const organization = await Organization.api.create(page);
      organizationName = organization.name;
      const inventory = await Inventory.api.create(page, {
        name: createE2EName('inventory'),
        organization: organization.id,
      });
      inventoryName = inventory.name;
    }
  });

  test.afterEach(setupAfter);

  test(
    'can launch a job template that uses an inventory with a particular host and view the job on the host jobs tab inside the inventory',
    { tag: ['@not_mock'] },
    async ({ page }) => {
      test.setTimeout(4 * 60 * 1000);

      const hostName = await InventoryHost.ui.create(page, inventoryName);

      const projectName = await Project.ui.create(page, { organizationName });
      const jobTemplateName = await JobTemplate.ui.create(page, { inventoryName, projectName });

      await navigateTo(page, 'Automation Execution', 'Infrastructure', 'Inventories');
      await clickTableRow({ text: inventoryName }, page);
      await page.getByRole('tab', { name: 'Job Templates' }).click();
      const templateRow = await getTableRow(page, jobTemplateName);
      await templateRow.getByLabel('Launch template').click();
      await expect(page.getByRole('heading', { name: jobTemplateName }).first()).toBeVisible();
      await expect(page.getByRole('tab', { name: 'Output' })).toBeVisible();

      await InventoryHost.ui.navigateToDetails(inventoryName, hostName, page);
      await page.getByRole('tab', { name: 'Jobs' }).click();
      await expect(page.locator('tbody')).toContainText(jobTemplateName, { timeout: 30000 });

      await JobTemplate.ui.delete(page, jobTemplateName);

      await InventoryHost.ui.navigateToInventoryHostsTab(inventoryName, page);
      await InventoryHost.ui.deleteFromList(page, inventoryName, hostName);
      await Project.ui.delete(page, projectName);
    }
  );

  test(
    'can run ad-hoc command from inventory hosts tab and from groups tab',
    { tag: ['@not_mock'] },
    async ({ page }) => {
      test.setTimeout(5 * 60 * 1000);

      const executionEnvironmentName = await ExecutionEnvironment.ui.create(page, {
        organizationName,
      });
      const credentialName = await Credential.ui.create(page, { credentialType: 'Machine' });

      await InventoryHost.ui.create(page, inventoryName);

      await InventoryHost.ui.navigateToInventoryHostsTab(inventoryName, page);

      await expect(page.getByRole('button', { name: 'Run command', exact: true })).toBeVisible();

      await page.getByRole('button', { name: 'Run command', exact: true }).click();

      await runAdHocCommandWizard(
        {
          module: 'shell',
          moduleArgs: 'echo "Hello World"',
          verbosity: '0',
          limit: 'all',
          forks: 2,
          showChanges: true,
          becomeEnabled: true,
          executionEnvironmentName,
          credentialName,
        },
        page
      );

      const groupName = createE2EName('group');
      await navigateTo(page, 'Automation Execution', 'Infrastructure', 'Inventories');
      await clickTableRow({ text: inventoryName }, page);
      await page.getByRole('tab', { name: 'Groups' }).click();
      await page.getByText('Create group', { exact: true }).click();
      await page.getByRole('textbox', { name: 'Name', exact: true }).fill(groupName);
      await page.getByRole('button', { name: 'Create group', exact: true }).click();
      await page.getByRole('tab', { name: 'Hosts' }).click();
      await page.getByText('Add existing host', { exact: true }).click();
      const dialog = page.getByRole('dialog');
      await expect(dialog).toBeVisible();
      await dialog.getByLabel('Select all').check();
      await page.getByRole('button', { name: 'Add hosts', exact: true }).click();

      await page.getByRole('button', { name: 'Run command' }).click();

      await runAdHocCommandWizard(
        {
          module: 'shell',
          moduleArgs: 'echo "Hello World"',
          verbosity: '0',
          limit: 'all',
          forks: 2,
          showChanges: true,
          becomeEnabled: true,
          executionEnvironmentName,
          credentialName,
        },
        page
      );

      // Clean up hosts via API with retry - hosts may still be in use by running jobs
      await InventoryHost.api.deleteAllByInventoryName(page, inventoryName);

      await Credential.ui.delete(page, credentialName);
      await ExecutionEnvironment.ui.delete(page, executionEnvironmentName);
    }
  );
});
