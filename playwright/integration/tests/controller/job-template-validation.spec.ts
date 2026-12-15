import type { Page } from '@playwright/test';
import { buildInventory } from '../../support/factories';
import {
  buildControllerCredential,
  buildControllerCredentialType,
  controllerCredentialTypes,
} from '../../support/factories/controller-credentials';
import { buildProject } from '../../support/factories/controller-inventories';
import { expect, test } from '../../support/fixtures';
import { administrationCollections } from '../../support/handlers/controller-administration';
import { collections } from '../../support/handlers/resources';

const createUrl = '/execution/templates/job-template/create';
const machine = buildControllerCredentialType(controllerCredentialTypes.machine);
const vault = buildControllerCredentialType(controllerCredentialTypes.vault);

/** Fills the required fields; Demo Project has one playbook, which the form selects. */
async function fillRequiredFields(page: Page) {
  await page.getByPlaceholder('Enter job template name').fill('Configure routers');
  await page.getByRole('button', { name: 'Inventory' }).click();
  await page.getByRole('option', { name: 'Demo Inventory', exact: true }).click();
  await page.locator('#project-select').click();
  await page.getByRole('option', { name: 'Demo Project' }).click();
  await expect(page.getByTestId('playbook-form-group').locator('input')).toHaveValue(
    'hello_world.yml'
  );
}

async function selectCredentials(page: Page, labels: string[]) {
  await page.getByRole('button', { name: 'Credentials' }).click();
  for (const label of labels) {
    await page.getByRole('checkbox', { name: label }).check();
  }
}

test.describe('Job template form validation', () => {
  test.beforeEach(({ mockDb }) => {
    mockDb.seed(collections.controllerInventories, [
      buildInventory({ id: 1, name: 'Demo Inventory' }),
    ]);
    mockDb.seed(administrationCollections.controllerProjects, [
      buildProject({ id: 1, name: 'Demo Project' }),
    ]);
    mockDb.seed(collections.controllerCredentialTypes, [machine, vault]);
  });

  test('should reject two machine credentials', async ({ page, mockDb }) => {
    mockDb.seed(collections.controllerCredentials, [
      buildControllerCredential({ id: 1, name: 'Ops login' }, machine),
      buildControllerCredential({ id: 2, name: 'Deploy login' }, machine),
    ]);
    await page.goto(createUrl);
    await fillRequiredFields(page);
    await selectCredentials(page, ['Ops login | Machine', 'Deploy login | Machine']);

    await page.getByRole('button', { name: 'Create job template' }).click();

    await expect(
      page
        .getByTestId('credential-form-group')
        .getByText(
          'Cannot assign multiple credentials of the same type. Duplicated credential types are: Machine'
        )
    ).toBeVisible();
    expect(mockDb.all(collections.controllerJobTemplates)).toEqual([]);
  });

  test('should reject two vault credentials with the same vault id', async ({ page, mockDb }) => {
    mockDb.seed(collections.controllerCredentials, [
      buildControllerCredential(
        { id: 1, name: 'Prod vault', inputs: { vault_password: '$encrypted$', vault_id: 'prod' } },
        vault
      ),
      buildControllerCredential(
        {
          id: 2,
          name: 'Prod vault copy',
          inputs: { vault_password: '$encrypted$', vault_id: 'prod' },
        },
        vault
      ),
    ]);
    await page.goto(createUrl);
    await fillRequiredFields(page);
    await selectCredentials(page, ['Prod vault | Vault', 'Prod vault copy | Vault']);

    await page.getByRole('button', { name: 'Create job template' }).click();

    await expect(
      page
        .getByTestId('credential-form-group')
        .getByText('Cannot assign multiple vault credentials of the same vault id.')
    ).toBeVisible();
    expect(mockDb.all(collections.controllerJobTemplates)).toEqual([]);
  });

  // Regression test for AAP-93178: invalid YAML used to be re-dumped as a block
  // scalar, which grew on every render until the tab crashed.
  test('should not grow invalid YAML in extra variables', async ({ page, mockDb }) => {
    await page.goto(createUrl);
    await page.getByPlaceholder('Enter job template name').fill('aap-93178-extra-vars-regression');

    const editor = page.getByTestId('extra-vars').getByRole('textbox', { name: 'Editor content' });
    await editor.focus();
    await page.keyboard.press('ControlOrMeta+a');
    await page.keyboard.insertText('  ---\n  a: b');
    await page.getByPlaceholder('Enter job template name').click();

    await expect(page.getByTestId('extra-vars').locator('.view-lines')).not.toContainText('|2-');
    const parseError = page
      .getByTestId('extra-vars-form-group')
      .getByText(/end of the stream or a document separator is expected/i);
    await expect(parseError).toBeVisible();

    await page.getByRole('button', { name: 'Create job template' }).click();
    await expect(page.getByRole('heading', { name: 'Create Job Template' })).toBeVisible();
    await expect(parseError).toBeVisible();
    expect(mockDb.all(collections.controllerJobTemplates)).toEqual([]);
  });
});
