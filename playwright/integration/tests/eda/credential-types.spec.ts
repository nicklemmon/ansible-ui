import type { Locator, Page } from '@playwright/test';
import { HttpResponse } from 'msw';
import {
  buildEdaCredential,
  buildEdaCredentialType,
  buildEdaOrganization,
  type EdaCredential,
  type EdaCredentialType,
  edaCredentialTypes,
} from '../../support/factories';
import {
  buildCustomEdaCredentialType,
  toCredentialTypeRef,
} from '../../support/factories/eda-credential-types';
import type { MockDb } from '../../support/db';
import { expect, test } from '../../support/fixtures';
import { collections } from '../../support/handlers/resources';
import { eda } from '../../support/http';
import { waitForBulkActionToClose } from '../../support/dialogs';

const listUrl = '/decisions/infrastructure/credential-types';

/** Replaces the content of the Monaco editor inside `container`. */
async function fillEditor(page: Page, container: Locator, text: string) {
  await container.locator('.view-lines').click();
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.insertText(text);
}

const usernameInputs = { fields: [{ id: 'username', type: 'string', label: 'Username' }] };

test.describe('EDA credential types list', () => {
  test('should bulk delete selected credential types', async ({ page, mockDb }) => {
    mockDb.seed(collections.edaCredentialTypes, [
      buildEdaCredentialType(edaCredentialTypes.sourceControl),
      buildCustomEdaCredentialType({ id: 11, name: 'Keep me' }),
      buildCustomEdaCredentialType({ id: 12, name: 'Obsolete A' }),
      buildCustomEdaCredentialType({ id: 13, name: 'Obsolete B' }),
    ]);
    await page.goto(listUrl);
    await expect(page.getByRole('row').filter({ hasText: 'Source Control' })).toContainText(
      'Read-only'
    );

    for (const name of ['Obsolete A', 'Obsolete B']) {
      await page
        .getByRole('row')
        .filter({ hasText: name })
        .getByRole('checkbox', { name: 'Select row' })
        .check();
    }
    await page.getByRole('button', { name: 'toolbar actions' }).click();
    await page.getByRole('menuitem', { name: 'Delete credential types' }).click();

    const dialog = page.getByRole('dialog');
    await dialog.getByRole('checkbox', { name: /Yes, I confirm/ }).check();
    await dialog.getByRole('button', { name: 'Delete credential types', exact: true }).click();
    await waitForBulkActionToClose(page);

    await expect(page.getByRole('link', { name: 'Obsolete A' })).toBeHidden();
    await expect(page.getByRole('link', { name: 'Obsolete B' })).toBeHidden();
    await expect(page.getByRole('link', { name: 'Keep me' })).toBeVisible();
    expect(
      mockDb.all<EdaCredentialType>(collections.edaCredentialTypes).map((type) => type.name)
    ).toEqual(['Source Control', 'Keep me']);
  });
});

test.describe('EDA credential type form', () => {
  test('should create a credential type with generated extra vars', async ({ page, mockDb }) => {
    await page.goto(listUrl);
    await page.getByRole('link', { name: 'Create credential type' }).click();

    await page.getByRole('textbox', { name: 'Name', exact: true }).fill('Webhook token');
    await page.getByRole('textbox', { name: 'Description' }).fill('Signs webhook payloads');
    await fillEditor(page, page.locator('#inputs'), JSON.stringify(usernameInputs));
    // In WebKit the injectors editor has once stayed empty after the first
    // click (one run in a full suite), so retry the click.
    await expect(async () => {
      await page.getByRole('button', { name: 'Generate extra vars' }).click();
      await expect(page.locator('#injectors')).toContainText('extra_vars:', { timeout: 2000 });
    }).toPass();
    const createRequest = page.waitForRequest(
      (request) => request.method() === 'POST' && request.url().endsWith('/credential-types/')
    );
    await page.getByRole('button', { name: 'Create credential type' }).click();

    expect((await createRequest).postDataJSON()).toEqual({
      name: 'Webhook token',
      description: 'Signs webhook payloads',
      inputs: usernameInputs,
      injectors: { extra_vars: { username: '{{username}}' } },
    });
    await expect(page.getByTestId('page-title')).toHaveText('Webhook token');
    await expect(page.getByTestId('description')).toHaveText('Signs webhook payloads');
    const [created] = mockDb.all<EdaCredentialType>(collections.edaCredentialTypes);
    expect(created).toMatchObject({
      name: 'Webhook token',
      inputs: usernameInputs,
      injectors: { extra_vars: { username: '{{username}}' } },
    });
    await expect(page).toHaveURL(`${listUrl}/${created.id}/details`);
  });

  test('should show the API error when the input configuration is rejected', async ({
    page,
    mockDb,
    network,
  }) => {
    const message = 'schema must be in dict format';
    network.use(
      eda.post('/api/eda/v1/credential-types/', ({ response }) =>
        response.untyped(HttpResponse.json({ inputs: [message] }, { status: 400 }))
      )
    );
    await page.goto(`${listUrl}/create`);

    await page.getByRole('textbox', { name: 'Name', exact: true }).fill('Broken type');
    await fillEditor(page, page.locator('#inputs'), 'random');
    const createRequest = page.waitForRequest(
      (request) => request.method() === 'POST' && request.url().endsWith('/credential-types/')
    );
    await page.getByRole('button', { name: 'Create credential type' }).click();

    expect((await createRequest).postDataJSON()).toMatchObject({
      name: 'Broken type',
      inputs: 'random',
    });
    await expect(page.getByText(message)).toBeVisible();
    await expect(page.getByTestId('page-title')).toHaveText('Create credential type');
    expect(mockDb.all(collections.edaCredentialTypes)).toEqual([]);
  });

  test('should edit a credential type from its details page', async ({ page, mockDb }) => {
    mockDb.seed(collections.edaCredentialTypes, [
      buildCustomEdaCredentialType({ id: 1, name: 'Webhook token', description: 'Old' }),
    ]);
    await page.goto(`${listUrl}/1/details`);

    await page.getByRole('button', { name: 'Edit credential type' }).click();
    await expect(page.getByRole('heading', { name: 'Edit Webhook token' })).toBeVisible();
    await page.getByRole('textbox', { name: 'Name', exact: true }).fill('Webhook secret');
    await page.getByRole('textbox', { name: 'Description' }).fill('Updated description');
    const patchRequest = page.waitForRequest(
      (request) => request.method() === 'PATCH' && request.url().endsWith('/credential-types/1/')
    );
    await page.getByRole('button', { name: 'Save credential type' }).click();

    expect((await patchRequest).postDataJSON()).toMatchObject({
      name: 'Webhook secret',
      description: 'Updated description',
      inputs: usernameInputs,
    });
    await expect(page.getByTestId('page-title')).toHaveText('Webhook secret');
    await expect(page.getByTestId('description')).toHaveText('Updated description');
    expect(mockDb.get<EdaCredentialType>(collections.edaCredentialTypes, 1)).toMatchObject({
      name: 'Webhook secret',
      description: 'Updated description',
      inputs: usernameInputs,
    });
  });

  test('should render custom fields in the credential form', async ({ page, mockDb }) => {
    mockDb.seed(collections.edaOrganizations, [buildEdaOrganization({ id: 1 })]);
    mockDb.seed(collections.edaCredentialTypes, [
      buildCustomEdaCredentialType({
        id: 1,
        name: 'Custom login',
        inputs: {
          fields: [
            { id: 'checkbox_field', type: 'boolean', label: 'Checkbox' },
            { id: 'username', type: 'string', label: 'Username', default: 'default_value' },
            { id: 'required_field', type: 'string', label: 'Required Field' },
          ],
          required: ['required_field'],
        },
      }),
    ]);
    await page.goto('/decisions/infrastructure/credentials/create');

    await page.getByRole('textbox', { name: 'Name', exact: true }).fill('Custom credential');
    await page.getByRole('button', { name: 'Credential type' }).click();
    await page.getByRole('textbox', { name: 'Search input' }).fill('Custom login');
    await page.getByRole('option', { name: 'Custom login' }).click();

    await expect(page.getByRole('checkbox', { name: 'Checkbox' })).toBeVisible();
    await expect(page.getByRole('textbox', { name: 'Username' })).toHaveValue('default_value');
    await page.getByRole('button', { name: 'Create credential' }).click();
    await expect(page.getByText('Required Field is required.')).toBeVisible();
    expect(mockDb.all(collections.edaCredentials)).toEqual([]);
  });
});

test.describe('EDA credential type credentials tab', () => {
  const customType = buildCustomEdaCredentialType({ id: 5, name: 'Webhook token' });

  function seedCredentials(mockDb: MockDb) {
    mockDb.seed(collections.edaCredentialTypes, [
      buildEdaCredentialType(edaCredentialTypes.sourceControl),
      customType,
    ]);
    mockDb.seed(collections.edaCredentials, [
      buildEdaCredential({ id: 1, name: 'GitHub token' }),
      buildEdaCredential({
        id: 2,
        name: 'Webhook A',
        credential_type: toCredentialTypeRef(customType),
        inputs: { username: 'robot' },
      }),
      buildEdaCredential({
        id: 3,
        name: 'Webhook B',
        credential_type: toCredentialTypeRef(customType),
        inputs: { username: 'robot' },
      }),
    ]);
  }

  test('should list only credentials of the type and open one', async ({ page, mockDb }) => {
    seedCredentials(mockDb);
    await page.goto(`${listUrl}/5/details`);
    await expect(page.getByTestId('page-title')).toHaveText('Webhook token');

    await page.getByRole('tab', { name: 'Credentials' }).click();
    await expect(page.getByRole('link', { name: 'Webhook A' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Webhook B' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'GitHub token' })).toBeHidden();

    await page.getByRole('link', { name: 'Webhook A' }).click();
    await expect(page.getByTestId('page-title')).toHaveText('Webhook A');
    await expect(page.getByTestId('credential-type')).toHaveText('Webhook token');
  });

  test('should delete a credential from the credentials tab', async ({ page, mockDb }) => {
    seedCredentials(mockDb);
    await page.goto(`${listUrl}/5/credentials`);

    await page
      .getByRole('row')
      .filter({ hasText: 'Webhook A' })
      .getByRole('checkbox', { name: 'Select row' })
      .check();
    await page.getByRole('button', { name: 'toolbar actions' }).click();
    await page.getByRole('menuitem', { name: 'Delete credentials' }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByRole('checkbox', { name: /Yes, I confirm/ }).check();
    await dialog.getByRole('button', { name: 'Delete credentials', exact: true }).click();
    await waitForBulkActionToClose(page);

    await expect(page.getByRole('link', { name: 'Webhook A' })).toBeHidden();
    await expect(page.getByRole('link', { name: 'Webhook B' })).toBeVisible();
    expect(mockDb.all<EdaCredential>(collections.edaCredentials).map((c) => c.name)).toEqual([
      'GitHub token',
      'Webhook B',
    ]);
  });
});
