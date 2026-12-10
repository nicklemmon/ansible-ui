import { expect, test } from '@playwright/test';
import { clickPageAction } from '../../../../../commands/clickPageAction';
import { createE2EName } from '../../../../../commands/createE2EName';
import { navigateTo } from '../../../../../commands/navigateTo';
import { setupAfter, setupBefore } from '../../../../../commands/setup';

// List, details, edit, delete, copy, type-specific forms, external credential
// tests, and input sources are covered by the MSW integration suite
// (playwright/integration/tests/controller/credentials.spec.ts).

test.beforeEach(setupBefore({ path: '/execution/infrastructure/credentials' }));
test.afterEach(setupAfter);

// Smoke test: the API derives the credential kind and summary fields.
test.describe('Credentials - Create', () => {
  test(
    'can create credential using custom credential type',
    { tag: ['@not_mock'] },
    async ({ page }) => {
      const credentialName = createE2EName('credential');

      await navigateTo(page, 'Automation Execution', 'Infrastructure', 'Credentials');
      await page.getByText('Create credential', { exact: true }).click();
      await page.getByPlaceholder('Enter credential name').fill(credentialName);
      await page.getByRole('button', { name: 'Credential type' }).click();
      await page.getByRole('textbox', { name: 'Search input' }).fill('Machine');
      await page.getByRole('option', { name: 'Machine' }).click();
      await page.getByRole('textbox', { name: 'Username', exact: true }).fill('testuser');
      await page.getByRole('textbox', { name: 'Password', exact: true }).fill('testpass');
      await page.getByRole('button', { name: 'Create credential' }).click();
      await expect(page.getByRole('heading', { name: credentialName, exact: true })).toBeVisible();
      await clickPageAction('Delete credential', page);
      await page.locator('#confirm').click();
      await page.getByRole('button', { name: 'Delete credential' }).click();
      await expect(page.getByRole('heading', { name: 'Credentials' })).toBeVisible();
    }
  );
});
