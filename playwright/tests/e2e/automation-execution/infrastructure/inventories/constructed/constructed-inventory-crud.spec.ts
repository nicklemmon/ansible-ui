import { Inventory, InventoryHost, Organization } from '@ansible/playwright/utils';
import { expect, test, type Page } from '@playwright/test';
import { clickPageAction } from '../../../../../../commands/clickPageAction';
import { createE2EName } from '../../../../../../commands/createE2EName';
import { setupAfter, setupBefore } from '../../../../../../commands/setup';
import { syncConstructedInventoryAndWait } from '../../../../../../commands/syncConstructedInventoryAndWait';

/** Upload source variables directly; Monaco select-all/type can concatenate YAML in live Chromium. */
async function setSourceVarsYaml(page: Page, yaml: string) {
  await page.locator('#code-editor-dropzone-input').setInputFiles({
    name: 'source_vars.yml',
    mimeType: 'text/yaml',
    buffer: Buffer.from(yaml),
  });
  await expect(page.getByText('File uploaded')).toBeVisible();
}

test.beforeEach(setupBefore({ path: '/execution/infrastructure/inventories' }));
test.afterEach(setupAfter);

// Constructed inventory forms, details, and input inventory order are covered by
// playwright/integration/tests/controller/inventories.spec.ts; these need real syncs.
test.describe('Constructed Inventory', () => {
  test(
    'should edit description and source_vars, then sync inventory successfully',
    { tag: ['@not_mock'] },
    async ({ page }) => {
      const inventory1Name = createE2EName('inventory');
      const constructedInventoryName = createE2EName('constructed-inventory');
      const description = 'Edit action: New description created by Playwright';

      // Create resources using utilities
      const organization = await Organization.api.create(page);
      await Inventory.api.create(page, {
        name: inventory1Name,
        organization: organization.id,
      });

      try {
        // Create basic constructed inventory
        await Inventory.ui.createConstructed(page, {
          name: constructedInventoryName,
          organizationName: organization.name,
          inputInventoryNames: [inventory1Name],
          sourceVars: 'plugin: constructed',
        });

        // Navigate to edit page
        await clickPageAction('Edit inventory', page);
        await expect(page.getByRole('heading', { name: 'Edit' })).toBeVisible();

        // Edit description and source vars
        await page.getByPlaceholder('Enter description').clear();
        await page.getByPlaceholder('Enter description').fill(description);
        await setSourceVarsYaml(page, 'plugin: constructed');
        await page.getByRole('button', { name: 'Save inventory' }).click();

        // Verify changes were saved
        await expect(
          page.getByRole('heading', { name: constructedInventoryName, exact: true })
        ).toBeVisible();
        await expect(page.getByTestId('description')).toHaveText(description);

        await syncConstructedInventoryAndWait(page, 'successful');
        // Reload so Inventory sources with active failures reflects the finished update.
        await page.reload();
        await expect(page.getByTestId('inventory-sources-with-active-failures')).toHaveText('0', {
          timeout: 15000,
        });
      } finally {
        // Cleanup - Organization.api.deleteByName handles dependent inventories
        await Organization.api.deleteByName(page, organization.name);
      }
    }
  );

  test(
    'should fail sync when strict mode is enabled with bad variables',
    { tag: ['@not_mock'] },
    async ({ page }) => {
      const inputInventoryName = createE2EName('inventory');
      const constructedInventoryName = createE2EName('constructed-inventory');

      // Create resources using utilities
      const organization = await Organization.api.create(page);
      const inputInventory = await Inventory.api.create(page, {
        name: inputInventoryName,
        organization: organization.id,
      });

      // Add a host to the input inventory
      await InventoryHost.api.create(page, {
        name: createE2EName('host'),
        inventory: inputInventory.id,
      });

      try {
        // Create constructed inventory via UI with basic source vars
        await Inventory.ui.createConstructed(page, {
          name: constructedInventoryName,
          organizationName: organization.name,
          inputInventoryNames: [inputInventoryName],
          sourceVars: 'plugin: constructed',
        });

        // Edit to add strict mode with bad variables
        await clickPageAction('Edit inventory', page);
        await expect(page.getByRole('heading', { name: 'Edit' })).toBeVisible();

        await setSourceVarsYaml(
          page,
          [
            'plugin: constructed',
            'strict: true',
            'groups:',
            '  is_shutdown: not_a_valid_jinja',
          ].join('\n')
        );

        await expect(page.getByText('The plugin parameter is required.')).toBeHidden();

        // Save and wait for navigation
        await page.getByRole('button', { name: 'Save inventory' }).click();

        // Verify we're back on details page
        await expect(
          page.getByRole('heading', { name: constructedInventoryName, exact: true })
        ).toBeVisible({ timeout: 10000 });

        await syncConstructedInventoryAndWait(page, 'failed');
        // Reload so Inventory sources with active failures reflects the finished update.
        await page.reload();
        await expect(page.getByTestId('inventory-sources-with-active-failures')).toHaveText('1', {
          timeout: 15000,
        });
      } finally {
        // Cleanup - Organization.api.deleteByName handles dependent inventories
        await Organization.api.deleteByName(page, organization.name);
      }
    }
  );
});
