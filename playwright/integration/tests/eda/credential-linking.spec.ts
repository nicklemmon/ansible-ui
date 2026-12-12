import { http, HttpResponse } from 'msw';
import type { Page } from '@playwright/test';
import {
  buildEdaCredential,
  buildEdaCredentialType,
  buildEdaOrganization,
  type EdaCredential,
  edaCredentialTypes,
} from '../../support/factories';
import {
  buildEdaCredentialInputSource,
  buildHashiVaultCredential,
  buildHashiVaultCredentialType,
  type EdaCredentialInputSource,
  hashiVaultCredentialType,
} from '../../support/factories/eda-credential-linking';
import { expect, test } from '../../support/fixtures';
import type { MockDb } from '../../support/db';
import { credentialLinkingCollections } from '../../support/handlers/eda-credential-linking';
import { collections } from '../../support/handlers/resources';

const { containerRegistry, sourceControl } = edaCredentialTypes;
const { edaCredentialInputSources } = credentialLinkingCollections;

function seedCredentialTypes(mockDb: MockDb) {
  mockDb.seed(collections.edaOrganizations, [buildEdaOrganization({ id: 1 })]);
  mockDb.seed(collections.edaCredentialTypes, [
    buildEdaCredentialType(sourceControl),
    buildEdaCredentialType(containerRegistry),
    buildHashiVaultCredentialType(),
  ]);
}

async function startCreate(page: Page, name: string, typeName: string) {
  await page.goto('/decisions/infrastructure/credentials/create');
  await page.getByRole('textbox', { name: 'Name', exact: true }).fill(name);
  await page.getByRole('button', { name: 'Organization' }).click();
  await page.getByRole('option', { name: 'Default' }).click();
  await page.getByRole('button', { name: 'Credential type' }).click();
  await page.getByRole('textbox', { name: 'Search input' }).fill(typeName);
  await page.getByRole('option', { name: typeName }).click();
}

/** Opens the secret management dialog of a field and selects an external credential. */
async function linkField(page: Page, field: string, externalCredential: string) {
  await page
    .getByTestId(`inputs-${field}-form-group`)
    // The key button has no accessible name, only a tooltip.
    .getByTestId('secret-management-input')
    .click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('heading', { name: 'Secret Management System' })).toBeVisible();
  await dialog.getByRole('button', { name: 'External credential' }).click();
  await page.getByRole('textbox', { name: 'Search input' }).fill(externalCredential);
  await page.getByRole('option', { name: externalCredential }).click();
  await dialog.getByRole('textbox', { name: 'Path to Secret' }).fill(`secret/${field}`);
  await dialog.getByRole('textbox', { name: 'Key Name' }).fill(field);
  return dialog;
}

const createCredential = async (page: Page) => {
  const createRequest = page.waitForRequest(
    (request) => request.method() === 'POST' && request.url().endsWith('/eda-credentials/')
  );
  await page.getByRole('button', { name: 'Create credential' }).click();
  return (await createRequest).postDataJSON() as Record<string, unknown>;
};

test.describe('EDA external credentials', () => {
  test('should test and create a HashiCorp Vault credential', async ({ page, mockDb }) => {
    seedCredentialTypes(mockDb);
    await startCreate(page, 'Team vault', hashiVaultCredentialType.name);
    await page.getByRole('textbox', { name: 'Description' }).fill('Secrets for rulebooks');
    const testButton = page.getByRole('button', { name: 'Test', exact: true });
    await page.getByRole('textbox', { name: 'Server URL' }).fill('https://vault.example.com');
    await page.getByRole('textbox', { name: 'Token' }).fill('vault-token');

    await testButton.click();
    const dialog = page.getByRole('dialog');
    await expect(dialog.getByRole('heading', { name: 'Test external credential' })).toBeVisible();
    await dialog.getByRole('textbox', { name: 'Path to Secret' }).fill('secret/data/app');
    await dialog.getByRole('textbox', { name: 'Key Name' }).fill('password');
    const testRequest = page.waitForRequest((request) => request.url().endsWith('/test/'));
    await dialog.getByRole('button', { name: 'Run' }).click();
    const sentTest = await testRequest;
    expect(new URL(sentTest.url()).pathname).toBe(
      `/api/eda/v1/credential-types/${hashiVaultCredentialType.id}/test/`
    );
    // The test sends the unsaved form inputs, not stored values.
    expect(sentTest.postDataJSON()).toMatchObject({
      inputs: { url: 'https://vault.example.com', token: 'vault-token', api_version: 'v1' },
      metadata: { secret_path: 'secret/data/app', secret_key: 'password' },
    });
    await expect(page.getByText('Test passed.')).toBeVisible();
    await dialog.getByRole('button', { name: 'Cancel' }).click();
    await expect(dialog).toBeHidden();

    const body = await createCredential(page);
    expect(body).toMatchObject({
      name: 'Team vault',
      credential_type_id: hashiVaultCredentialType.id,
      inputs: { url: 'https://vault.example.com', token: 'vault-token' },
    });
    await expect(page.getByTestId('page-title')).toHaveText('Team vault');
    await expect(page.getByTestId('description')).toHaveText('Secrets for rulebooks');
    await expect(page.getByTestId('credential-type')).toHaveText(hashiVaultCredentialType.name);
    await expect(page.getByTestId('url')).toHaveText('https://vault.example.com');
    const [credential] = mockDb.all<EdaCredential>(collections.edaCredentials);
    expect(credential).toMatchObject({
      name: 'Team vault',
      credential_type: { id: hashiVaultCredentialType.id },
    });
  });

  test('should show the API error when an external credential test fails', async ({
    page,
    mockDb,
    network,
  }) => {
    seedCredentialTypes(mockDb);
    network.use(
      // The test endpoint is not in the committed EDA spec, so it uses plain msw `http`.
      http.post('/api/eda/v1/credential-types/:id/test/', () =>
        HttpResponse.json({ detail: 'permission denied' }, { status: 400 })
      )
    );
    await startCreate(page, 'Broken vault', hashiVaultCredentialType.name);
    await page.getByRole('textbox', { name: 'Server URL' }).fill('https://invalid.example.com');
    await page.getByRole('textbox', { name: 'Token' }).fill('invalid-token');

    await page.getByRole('button', { name: 'Test', exact: true }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByRole('textbox', { name: 'Path to Secret' }).fill('secret/data/app');
    await dialog.getByRole('textbox', { name: 'Key Name' }).fill('password');
    await dialog.getByRole('button', { name: 'Run' }).click();

    // The toast sits behind the modal, outside the accessibility tree, so match its text.
    await expect(
      page.getByText('Something went wrong with the request to test this credential.')
    ).toBeVisible();
    await expect(page.getByText('Bad Request', { exact: true })).toBeVisible();

    // A failed test does not block saving the credential.
    await dialog.getByRole('button', { name: 'Cancel' }).click();
    await createCredential(page);
    await expect(page.getByTestId('page-title')).toHaveText('Broken vault');
    expect(mockDb.all(collections.edaCredentials)).toHaveLength(1);
  });
});

test.describe('EDA credential field linking', () => {
  test('should link a field to an external credential and keep the link on edit', async ({
    page,
    mockDb,
  }) => {
    seedCredentialTypes(mockDb);
    mockDb.seed(collections.edaCredentials, [buildHashiVaultCredential({ id: 10, name: 'Vault' })]);
    await startCreate(page, 'Linked login', sourceControl.name);
    await expect(page.getByRole('textbox', { name: 'Password' })).toBeEnabled();

    const dialog = await linkField(page, 'password', 'Vault');
    await dialog.getByRole('button', { name: 'Finish' }).click();
    await expect(dialog).toBeHidden();
    await expect(page.getByRole('textbox', { name: 'Password' })).toBeDisabled();
    await page.getByRole('textbox', { name: 'Username' }).fill('robot');

    const inputSourceRequest = page.waitForRequest(
      (request) =>
        request.method() === 'POST' && request.url().endsWith('/credential-input-sources/')
    );
    await createCredential(page);
    await expect(page.getByTestId('page-title')).toHaveText('Linked login');
    const [credential] = mockDb
      .all<EdaCredential>(collections.edaCredentials)
      .filter((record) => record.name === 'Linked login');
    expect((await inputSourceRequest).postDataJSON()).toEqual({
      input_field_name: 'password',
      source_credential: 10,
      target_credential: credential.id,
      organization_id: 1,
      metadata: { secret_path: 'secret/password', secret_key: 'password' },
    });
    await expect(page.getByTestId('password-*')).toHaveText('External: Vault');

    await page.getByRole('button', { name: 'Edit credential' }).click();
    await expect(page.getByRole('heading', { name: 'Edit Linked login' })).toBeVisible();
    await expect(page.getByRole('textbox', { name: 'Password' })).toBeDisabled();
    await page
      .getByTestId('inputs-password-form-group')
      // The key button has no accessible name, only a tooltip.
      .getByTestId('secret-management-input')
      .click();
    await expect(dialog.getByRole('button', { name: 'External credential' })).toHaveText('Vault');
    await expect(dialog.getByRole('textbox', { name: 'Path to Secret' })).toHaveValue(
      'secret/password'
    );
    await dialog.getByRole('button', { name: 'Cancel' }).click();

    // Saving replaces the stored input sources with the form's links: the old
    // source is deleted and a new one is created.
    const [original] = mockDb.all<EdaCredentialInputSource>(edaCredentialInputSources);
    const deleteSource = page.waitForRequest(
      (request) =>
        request.method() === 'DELETE' &&
        request.url().endsWith(`/credential-input-sources/${original.id}/`)
    );
    const createSource = page.waitForRequest(
      (request) =>
        request.method() === 'POST' && request.url().endsWith('/credential-input-sources/')
    );
    await page.getByRole('button', { name: 'Save credential' }).click();
    await deleteSource;
    expect((await createSource).postDataJSON()).toMatchObject({
      input_field_name: 'password',
      source_credential: 10,
      target_credential: credential.id,
    });
    await expect(page.getByTestId('page-title')).toHaveText('Linked login');
    const sources = mockDb.all<EdaCredentialInputSource>(edaCredentialInputSources);
    expect(sources).toHaveLength(1);
    expect(sources[0].id).not.toBe(original.id);
    expect(sources[0]).toMatchObject({
      input_field_name: 'password',
      source_credential: 10,
      target_credential: credential.id,
    });
  });

  test('should clear a linked field and save the value typed in', async ({ page, mockDb }) => {
    seedCredentialTypes(mockDb);
    mockDb.seed(collections.edaCredentials, [buildHashiVaultCredential({ id: 10, name: 'Vault' })]);
    await startCreate(page, 'Manual login', sourceControl.name);

    const dialog = await linkField(page, 'password', 'Vault');
    const testRequest = page.waitForRequest((request) => request.url().endsWith('/test/'));
    await dialog.getByRole('button', { name: 'Test', exact: true }).click();
    const sentTest = await testRequest;
    expect(new URL(sentTest.url()).pathname).toBe('/api/eda/v1/eda-credentials/10/test/');
    expect(sentTest.postDataJSON()).toEqual({
      metadata: { secret_path: 'secret/password', secret_key: 'password' },
    });
    await expect(page.getByText('Test passed.')).toBeVisible();
    await dialog.getByRole('button', { name: 'Finish' }).click();

    const password = page.getByRole('textbox', { name: 'Password' });
    await expect(password).toBeDisabled();
    await page
      .getByTestId('inputs-password-form-group')
      .getByRole('button', { name: 'Clear' })
      .click();
    await expect(password).toBeEnabled();
    await password.fill('manual-password');
    await page.getByRole('textbox', { name: 'Username' }).fill('manual-user');

    const body = await createCredential(page);
    expect(body).toMatchObject({
      inputs: { username: 'manual-user', password: 'manual-password' },
    });
    await expect(page.getByTestId('page-title')).toHaveText('Manual login');
    await expect(page.getByTestId('username')).toHaveText('manual-user');
    expect(mockDb.all(edaCredentialInputSources)).toEqual([]);
  });

  test('should link fields to different external credentials', async ({ page, mockDb }) => {
    seedCredentialTypes(mockDb);
    mockDb.seed(collections.edaCredentials, [
      buildHashiVaultCredential({ id: 10, name: 'Vault primary' }),
      buildHashiVaultCredential({ id: 11, name: 'Vault secondary' }),
    ]);
    await startCreate(page, 'Multi link', sourceControl.name);

    for (const [field, source] of [
      ['username', 'Vault primary'],
      ['password', 'Vault secondary'],
    ]) {
      const dialog = await linkField(page, field, source);
      await dialog.getByRole('button', { name: 'Finish' }).click();
      await expect(dialog).toBeHidden();
    }
    await expect(page.getByRole('textbox', { name: 'Username' })).toBeDisabled();
    await expect(page.getByRole('textbox', { name: 'Password' })).toBeDisabled();

    await createCredential(page);
    await expect(page.getByTestId('page-title')).toHaveText('Multi link');
    await expect(page.getByTestId('username-*')).toHaveText('External: Vault primary');
    await expect(page.getByTestId('password-*')).toHaveText('External: Vault secondary');
    expect(
      mockDb
        .all<EdaCredentialInputSource>(edaCredentialInputSources)
        .map(({ input_field_name, source_credential, metadata }) => ({
          input_field_name,
          source_credential,
          metadata,
        }))
    ).toEqual([
      {
        input_field_name: 'username',
        source_credential: 10,
        metadata: { secret_path: 'secret/username', secret_key: 'username' },
      },
      {
        input_field_name: 'password',
        source_credential: 11,
        metadata: { secret_path: 'secret/password', secret_key: 'password' },
      },
    ]);
  });

  test('should only offer external credentials in the secret management dialog', async ({
    page,
    mockDb,
    browserName,
  }) => {
    test.fixme(
      browserName === 'webkit',
      'In WebKit the dialog focus trap takes focus from the select search input, so typing a filter does nothing.'
    );
    seedCredentialTypes(mockDb);
    mockDb.seed(collections.edaCredentials, [
      buildHashiVaultCredential({ id: 10, name: 'Vault' }),
      buildEdaCredential({ id: 11, name: 'GitHub token' }),
    ]);
    await startCreate(page, 'Registry login', containerRegistry.name);

    const listRequest = page.waitForRequest((request) =>
      request.url().includes('credential_type__kind=')
    );
    await page
      .getByTestId('inputs-password-form-group')
      // The key button has no accessible name, only a tooltip.
      .getByTestId('secret-management-input')
      .click();
    const dialog = page.getByRole('dialog');
    await dialog.getByRole('button', { name: 'External credential' }).click();
    expect(new URL((await listRequest).url()).searchParams.get('credential_type__kind')).toBe(
      'external'
    );
    await expect(page.locator('#id-select')).toContainText('Vault');
    await page.getByRole('textbox', { name: 'Search input' }).fill('Not a credential');
    await expect(page.locator('#id-select')).toContainText('No results found');
    await dialog.getByRole('heading', { name: 'Secret Management System' }).click();
    await dialog.getByRole('button', { name: 'Cancel' }).click();
    await expect(dialog).toBeHidden();

    await page.getByRole('textbox', { name: 'Username' }).fill('manual-user');
    await page.getByRole('textbox', { name: 'Password or Token' }).fill('manual-password');
    const body = await createCredential(page);
    expect(body).toMatchObject({
      inputs: { username: 'manual-user', password: 'manual-password' },
    });
    await expect(page.getByTestId('page-title')).toHaveText('Registry login');
    expect(mockDb.all(edaCredentialInputSources)).toEqual([]);
  });

  test('should show an existing link on the details page', async ({ page, mockDb }) => {
    mockDb.seed(collections.edaCredentials, [
      buildHashiVaultCredential({ id: 10, name: 'Vault' }),
      buildEdaCredential({ id: 12, name: 'Linked token' }),
    ]);
    mockDb.seed(edaCredentialInputSources, [
      buildEdaCredentialInputSource({
        id: 1,
        input_field_name: 'password',
        source_credential: 10,
        target_credential: 12,
        metadata: { secret_path: 'secret/git', secret_key: 'token' },
      }),
    ]);
    await page.goto('/decisions/infrastructure/credentials/12/details');

    await expect(page.getByTestId('page-title')).toHaveText('Linked token');
    await expect(page.getByTestId('username')).toHaveText('admin');
    const sourcesOfVault = page.waitForResponse((response) =>
      response.url().endsWith('/credential-input-sources/?target_credential=10')
    );
    await page.getByRole('link', { name: 'External: Vault' }).click();
    await expect(page.getByTestId('page-title')).toHaveText('Vault');
    await expect(page.getByTestId('url')).toHaveText('https://vault.example.com');
    await sourcesOfVault;
  });
});
