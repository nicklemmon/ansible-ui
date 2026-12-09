import { expect, test } from '@playwright/test';
import { clickTableRow } from '../../../../../../commands/clickTableRow';
import { createE2EName } from '../../../../../../commands/createE2EName';
import { getTableRow } from '../../../../../../commands/getTableRow';
import { runAdHocCommandWizard } from '../../../../../../commands/runAdHocCommandWizard';
import { setupAfter, setupBefore } from '../../../../../../commands/setup';
import {
  Organization,
  Credential,
  ExecutionEnvironment,
  Inventory,
  InventoryGroup,
} from '@ansible/playwright/utils';

test.beforeEach(setupBefore({ path: '/execution/infrastructure/inventories' }));
test.afterEach(setupAfter);

test.describe('Inventory Groups - List View', () => {
  test('can run ad-hoc command against group', { tag: ['@not_mock'] }, async ({ page }) => {
    test.setTimeout(90000);
    const organizationName = await Organization.ui.create(page);
    const credentialName = await Credential.ui.create(page, { credentialType: 'Machine' });
    const executionEnvironmentName = await ExecutionEnvironment.ui.create(page, {
      organizationName,
    });
    const inventoryName = await Inventory.ui.create(page, { organizationName });
    await InventoryGroup.ui.createGroup(page, { inventoryName });
    await page.getByRole('tab', { name: 'Back to Groups' }).click();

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

    await Inventory.ui.delete(page, inventoryName);
    await Credential.ui.delete(page, credentialName);
    await ExecutionEnvironment.ui.delete(page, executionEnvironmentName);
    await Organization.ui.delete(page, organizationName);
  });

  test(
    'can run ad-hoc command with credential passwords (Prompt on launch)',
    { tag: ['@not_mock'] },
    async ({ page }) => {
      test.setTimeout(90000);
      const organizationName = await Organization.ui.create(page);

      // Create credential with "Prompt on launch" enabled for password
      const credentialName = await Credential.ui.create(page, {
        credentialType: 'Machine',
        promptOnLaunchPassword: true,
      });
      const executionEnvironmentName = await ExecutionEnvironment.ui.create(page, {
        organizationName,
      });
      const inventoryName = await Inventory.ui.create(page, { organizationName });
      await InventoryGroup.ui.createGroup(page, { inventoryName });
      await page.getByRole('tab', { name: 'Back to Groups' }).click();

      await page.getByRole('button', { name: 'Run command' }).click();

      // Run ad-hoc command wizard with SSH password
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
          sshPassword: 'test-password',
        },
        page
      );

      await Inventory.ui.delete(page, inventoryName);
      await Credential.ui.delete(page, credentialName);
      await ExecutionEnvironment.ui.delete(page, executionEnvironmentName);
      await Organization.ui.delete(page, organizationName);
    }
  );
});

test.describe('Inventory Groups - Related Groups', () => {
  test('can run ad-hoc command against related group', { tag: ['@not_mock'] }, async ({ page }) => {
    test.setTimeout(90000);
    const organizationName = await Organization.ui.create(page);
    const credentialName = await Credential.ui.create(page, { credentialType: 'Machine' });
    const executionEnvironmentName = await ExecutionEnvironment.ui.create(page, {
      organizationName,
    });

    const relatedGroupName = createE2EName('related-group');
    const inventoryName = await Inventory.ui.create(page, { organizationName });
    const groupName = await InventoryGroup.ui.createGroup(page, { inventoryName });

    await page.getByRole('tab', { name: 'Related Groups' }).click();
    await page.getByRole('button', { name: 'Create group' }).click();

    await page.getByRole('textbox', { name: 'Name', exact: true }).fill(relatedGroupName);
    await page.getByRole('button', { name: 'Create group' }).click();

    await expect(page.getByRole('heading', { name: groupName, exact: true })).toBeVisible();
    await expect(page.getByRole('link', { name: relatedGroupName })).toBeVisible();

    await page.getByRole('tab', { name: 'Back to Groups' }).click();
    await clickTableRow({ text: groupName }, page);
    await page.getByRole('tab', { name: 'Related Groups' }).click();

    const relatedGroupRow = await getTableRow(page, relatedGroupName);
    await relatedGroupRow.getByRole('checkbox').check();

    await page.getByRole('button', { name: 'Run command' }).click();

    await runAdHocCommandWizard(
      {
        module: 'shell',
        moduleArgs: 'echo "Hello World"',
        verbosity: '0',
        limit: relatedGroupName,
        forks: 2,
        showChanges: true,
        becomeEnabled: true,
        executionEnvironmentName,
        credentialName,
      },
      page
    );

    await Inventory.ui.delete(page, inventoryName);
    await Credential.ui.delete(page, credentialName);
    await ExecutionEnvironment.ui.delete(page, executionEnvironmentName);
    await Organization.ui.delete(page, organizationName);
  });
});

test.describe('Inventory Groups - Hosts Tab', () => {
  test('can run ad-hoc command against group hosts', { tag: ['@not_mock'] }, async ({ page }) => {
    test.setTimeout(90000);
    const organizationName = await Organization.ui.create(page);
    const credentialName = await Credential.ui.create(page, { credentialType: 'Machine' });
    const executionEnvironmentName = await ExecutionEnvironment.ui.create(page, {
      organizationName,
    });

    const inventoryName = await Inventory.ui.create(page, { organizationName });
    const hostName = await InventoryGroup.ui.createHost(page, { inventoryName });
    const groupName = await InventoryGroup.ui.createGroup(page, { inventoryName });

    await page.getByRole('tab', { name: 'Back to Groups' }).click();
    await clickTableRow({ text: groupName }, page);
    await page.getByRole('tab', { name: 'Hosts' }).click();

    // Add host to the group before running command
    await page.getByRole('button', { name: 'Add existing host' }).click();
    const hostRow = await getTableRow(page, hostName);
    await hostRow.getByRole('checkbox').check();
    await page.getByRole('button', { name: 'Add host' }).click();
    await expect(page.getByRole('link', { name: hostName })).toBeVisible();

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

    await Inventory.ui.delete(page, inventoryName);
    await Credential.ui.delete(page, credentialName);
    await ExecutionEnvironment.ui.delete(page, executionEnvironmentName);
    await Organization.ui.delete(page, organizationName);
  });
});
