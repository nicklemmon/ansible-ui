// UI behavior of EDA credential types (list, bulk delete, create, edit, custom
// credential fields, and the Credentials tab) is covered by the MSW integration
// spec playwright/integration/tests/eda/credential-types.spec.ts. This file keeps
// the check that the real API rejects an invalid input configuration.
import { isSaaS } from '@ansible/playwright/commands/getTopologyType';
import { createE2EName } from '@ansible/playwright/commands/createE2EName';
import { fillMonacoEditor } from '@ansible/playwright/commands/fillMonacoEditor';
import { navigateTo } from '@ansible/playwright/commands/navigateTo';
import { setupAfter, setupBefore } from '@ansible/playwright/commands/setup';
import { EdaCredentialType } from '@ansible/playwright/utils';
import { expect, test } from '@playwright/test';

test.beforeAll(() => {
  if (isSaaS()) {
    test.skip(true, 'EDA credential types not available on SaaS deployments');
  }
});

test.beforeEach(setupBefore({ path: '/decisions/infrastructure/credential-types' }));
test.afterEach(setupAfter);

test.describe('EDA Credential Types - CRUD Operations', () => {
  test('should reject an invalid input configuration', { tag: ['@not_mock'] }, async ({ page }) => {
    const name = createE2EName('credential_type');

    try {
      await test.step('Navigate and start creation', async () => {
        await navigateTo(page, 'Automation Decisions', 'Infrastructure', 'Credential Types');
        await expect(
          page.getByRole('heading', { name: 'Credential Types', exact: true })
        ).toBeVisible();
        await page.getByText('Create credential type').click();
      });

      await test.step('Verify error on invalid input configuration', async () => {
        await page.getByPlaceholder('Enter credential type name').fill(name);
        await page.getByPlaceholder('Enter description').fill('temp');
        await fillMonacoEditor(
          page,
          'random',
          page.locator('#inputs').getByRole('textbox', { name: 'Editor content' })
        );
        await page.getByRole('button', { name: 'Create credential type' }).click();
        await expect(page.getByText('schema must be in dict format')).toBeVisible();
      });
    } finally {
      await EdaCredentialType.api.deleteByName(page, name);
    }
  });
});
