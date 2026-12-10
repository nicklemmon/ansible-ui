import { clickPageAction } from '@ansible/playwright/commands/clickPageAction';
import { clickTableRow } from '@ansible/playwright/commands/clickTableRow';
import { confirmAndAssertDeletion } from '@ansible/playwright/commands/confirmAndAssertDeletion';
import { deleteResourceFromDetailsPage } from '@ansible/playwright/commands/deleteResourceFromDetailsPage';
import { fillMonacoEditor } from '@ansible/playwright/commands/fillMonacoEditor';
import { navigateTo } from '@ansible/playwright/commands/navigateTo';
import { selectTableRow } from '@ansible/playwright/commands/selectTableRow';
import { setupAfter, setupBefore } from '@ansible/playwright/commands/setup';
import { expect, test } from 'playwright/test';
import { CredentialType } from '@ansible/playwright/utils';

// Filters, create, edit, delete, bulk delete, and the Credentials tab are
// covered by the MSW integration suite
// (playwright/integration/tests/controller/credential-types.spec.ts). These
// tests check rules the API enforces.
test.describe('Credential Types', { tag: ['@not_mock', '@local_debug'] }, () => {
  test.beforeEach(setupBefore({ path: '/execution/infrastructure/credential-types' }));
  test.afterEach(setupAfter);

  test.describe('Credential Types - Edit and Delete Actions', () => {
    test(
      'checks that editing a custom credential type which is being used by a credential and trying to add input/injector configs is not allowed',
      { tag: ['@not_mock'] },
      async ({ page }) => {
        // Create a credential type without configs
        const credentialTypeName = await CredentialType.ui.create(page);

        // Create a credential using this credential type
        await navigateTo(page, 'Automation Execution', 'Infrastructure', 'Credentials');
        await page.getByText('Create credential').click();

        const credentialName = `E2E credential ${Date.now()}`;

        // Wait for form to load and fill credential name
        await expect(page.getByPlaceholder('Enter credential name')).toBeVisible();
        await page.getByPlaceholder('Enter credential name').fill(credentialName);

        // Select the credential type
        await page.getByRole('button', { name: 'Credential type' }).click();
        await expect(page.getByRole('textbox', { name: 'Search input' })).toBeVisible();
        await page.getByRole('textbox', { name: 'Search input' }).fill(credentialTypeName);

        // Wait for the option to appear and click it (use locator for more flexibility)
        const credTypeOption = page
          .locator(`[role="option"]:has-text("${credentialTypeName}")`)
          .first();
        await expect(credTypeOption).toBeVisible();
        await credTypeOption.click();

        await page.getByRole('button', { name: 'Create credential' }).click();
        await expect(
          page.getByRole('heading', { name: credentialName, exact: true })
        ).toBeVisible();

        // Now try to edit the credential type and add input configuration
        await navigateTo(page, 'Automation Execution', 'Infrastructure', 'Credential Types');
        await clickTableRow({ filterLabel: 'Name', text: credentialTypeName }, page);
        await page.getByRole('button', { name: 'Edit credential type' }).click();

        await expect(
          page.getByRole('heading', { name: `Edit ${credentialTypeName}` })
        ).toBeVisible();

        // Try to add input configuration (Monaco editor)
        const inputConfig = JSON.stringify({
          fields: [{ id: 'api_key', type: 'string', label: 'API Key' }],
        });

        await fillMonacoEditor(
          page,
          inputConfig,
          page.locator('.monaco-editor').first().getByRole('textbox')
        );

        await page.getByRole('button', { name: 'Save credential type' }).click();

        // Verify error message
        await expect(
          page.getByText(
            /Modifications to inputs are not allowed for credential types that are in use/
          )
        ).toBeVisible();

        // Cancel the edit
        await page.getByRole('button', { name: 'Cancel' }).click();

        // Cleanup: Delete the credential first, then the credential type
        await navigateTo(page, 'Automation Execution', 'Infrastructure', 'Credentials');
        await clickTableRow({ filterLabel: 'Name', text: credentialName }, page);
        await clickPageAction('Delete credential', page);
        await confirmAndAssertDeletion(page);

        await deleteResourceFromDetailsPage(
          {
            resourceName: credentialTypeName,
            resourceType: 'credential type',
            navigationPath: ['Automation Execution', 'Infrastructure', 'Credential Types'],
          },
          page
        );
      }
    );

    test(
      'checks that deleting a managed credential type is not allowed',
      { tag: ['@not_mock'] },
      async ({ page }) => {
        await navigateTo(page, 'Automation Execution', 'Infrastructure', 'Credential Types');

        // Try to select and delete Google Compute Engine (managed type)
        await selectTableRow({ filterLabel: 'Name', filterValue: 'Google Compute Engine' }, page);

        await page.getByRole('button', { name: 'Actions' }).click();
        await page.getByRole('menuitem', { name: 'Delete credential types' }).click();

        // Verify warning message
        await expect(
          page.getByText(
            /of the selected credential types cannot be deleted because (it is|they are) read-only/
          )
        ).toBeVisible();

        await page.getByRole('button', { name: 'Close' }).click();
      }
    );
  });
});
