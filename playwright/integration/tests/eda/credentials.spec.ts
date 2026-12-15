import { HttpResponse } from 'msw';
import {
  buildEdaCredential,
  buildEdaCredentialType,
  buildEdaOrganization,
  type EdaCredential,
  edaCredentialTypes,
} from '../../support/factories';
import { expect, test } from '../../support/fixtures';
import { collections } from '../../support/handlers/resources';
import { eda } from '../../support/http';
import type { MockDb } from '../../support/db';
import { waitForBulkActionToClose } from '../../support/dialogs';

const { containerRegistry, sourceControl } = edaCredentialTypes;

function seedCredentialTypes(mockDb: MockDb) {
  mockDb.seed(collections.edaOrganizations, [buildEdaOrganization({ id: 1 })]);
  mockDb.seed(collections.edaCredentialTypes, [
    buildEdaCredentialType(sourceControl),
    buildEdaCredentialType(containerRegistry),
  ]);
}

const registryCredential = (overrides: Partial<EdaCredential> = {}) =>
  buildEdaCredential({
    credential_type: {
      id: containerRegistry.id,
      name: containerRegistry.name,
      namespace: containerRegistry.namespace,
      kind: containerRegistry.kind,
    },
    inputs: { host: 'quay.io', username: 'robot', password: '$encrypted$', verify_ssl: true },
    ...overrides,
  });

test.describe('EDA credentials list', () => {
  test('should list credentials and open one', async ({ page, mockDb }) => {
    mockDb.seed(collections.edaCredentials, [
      buildEdaCredential({ id: 1, name: 'GitHub token' }),
      registryCredential({ id: 2, name: 'Quay robot', description: 'Pulls decision environments' }),
    ]);
    await page.goto('/decisions/infrastructure/credentials');

    await expect(page.getByRole('row').filter({ hasText: 'GitHub token' })).toContainText(
      'Source Control'
    );
    await page.getByRole('link', { name: 'Quay robot' }).click();

    await expect(page.getByTestId('page-title')).toHaveText('Quay robot');
    await expect(page.getByTestId('description')).toHaveText('Pulls decision environments');
    await expect(page.getByTestId('credential-type')).toHaveText('Container Registry');
    await expect(page.getByTestId('username')).toHaveText('robot');
  });

  test('should filter credentials by name', async ({ page, mockDb }) => {
    mockDb.seed(collections.edaCredentials, [
      buildEdaCredential({ id: 1, name: 'GitHub token' }),
      registryCredential({ id: 2, name: 'Quay robot' }),
      registryCredential({ id: 3, name: 'Quay mirror' }),
    ]);
    await page.goto('/decisions/infrastructure/credentials');
    await expect(page.getByRole('link', { name: 'GitHub token' })).toBeVisible();

    await page.getByRole('textbox', { name: 'Type to filter' }).fill('quay');
    await page.getByRole('button', { name: 'apply filter' }).click();

    await expect(page.getByRole('link', { name: 'GitHub token' })).toBeHidden();
    await expect(page.getByRole('link', { name: 'Quay robot' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Quay mirror' })).toBeVisible();
  });

  test('should bulk delete selected credentials', async ({ page, mockDb }) => {
    mockDb.seed(collections.edaCredentials, [
      buildEdaCredential({ id: 1, name: 'Keep me' }),
      buildEdaCredential({ id: 2, name: 'Obsolete A' }),
      buildEdaCredential({ id: 3, name: 'Obsolete B' }),
    ]);
    await page.goto('/decisions/infrastructure/credentials');

    for (const name of ['Obsolete A', 'Obsolete B']) {
      await page
        .getByRole('row')
        .filter({ hasText: name })
        .getByRole('checkbox', { name: 'Select row' })
        .check();
    }
    await page.getByRole('button', { name: 'toolbar actions' }).click();
    await page.getByRole('menuitem', { name: 'Delete credentials' }).click();

    const dialog = page.getByRole('dialog');
    await dialog.getByRole('checkbox', { name: /Yes, I confirm/ }).check();
    await dialog.getByRole('button', { name: 'Delete credentials', exact: true }).click();
    await waitForBulkActionToClose(page);

    await expect(page.getByRole('link', { name: 'Obsolete A' })).toBeHidden();
    await expect(page.getByRole('link', { name: 'Keep me' })).toBeVisible();
    expect(mockDb.all<EdaCredential>(collections.edaCredentials).map((c) => c.name)).toEqual([
      'Keep me',
    ]);
  });
});

test.describe('EDA credential form', () => {
  for (const { type, password } of [
    { type: containerRegistry, password: 'Password or Token' },
    { type: sourceControl, password: 'Password' },
  ]) {
    test(`should create a ${type.name} credential`, async ({ page, mockDb }) => {
      seedCredentialTypes(mockDb);
      await page.goto('/decisions/infrastructure/credentials/create');

      await page.getByRole('textbox', { name: 'Name', exact: true }).fill('Automation login');
      await page.getByRole('textbox', { name: 'Description' }).fill('Used by rulebooks');
      await page.getByRole('button', { name: 'Organization' }).click();
      await page.getByRole('option', { name: 'Default' }).click();
      await page.getByRole('button', { name: 'Credential type' }).click();
      await page.getByRole('textbox', { name: 'Search input' }).fill(type.name);
      await page.getByRole('option', { name: type.name }).click();
      await page.getByRole('textbox', { name: 'Username' }).fill('admin');
      await page.getByRole('textbox', { name: password }).fill('s3cret');
      const createRequest = page.waitForRequest(
        (request) => request.method() === 'POST' && request.url().endsWith('/eda-credentials/')
      );
      await page.getByRole('button', { name: 'Create credential' }).click();

      await expect(page.getByTestId('page-title')).toHaveText('Automation login');
      await expect(page.getByTestId('description')).toHaveText('Used by rulebooks');
      await expect(page.getByTestId('credential-type')).toHaveText(type.name);
      await expect(page.getByTestId('username')).toHaveText('admin');
      expect((await createRequest).postDataJSON()).toMatchObject({
        name: 'Automation login',
        credential_type_id: type.id,
        organization_id: 1,
        inputs: { username: 'admin', password: 's3cret' },
      });
      const [credential] = mockDb.all<EdaCredential>(collections.edaCredentials);
      expect(credential).toMatchObject({
        name: 'Automation login',
        credential_type: { id: type.id },
        organization: { id: 1 },
        inputs: { username: 'admin', password: '$encrypted$' },
      });
    });
  }

  test('should edit a credential from its details page', async ({ page, mockDb }) => {
    seedCredentialTypes(mockDb);
    mockDb.seed(collections.edaCredentials, [buildEdaCredential({ id: 1, name: 'GitHub token' })]);
    await page.goto('/decisions/infrastructure/credentials/1/details');

    await page.getByRole('button', { name: 'Edit credential' }).click();
    await expect(page.getByRole('heading', { name: 'Edit GitHub token' })).toBeVisible();
    await page.getByRole('textbox', { name: 'Name', exact: true }).fill('GitHub bot token');
    await page.getByRole('textbox', { name: 'Description' }).fill('Rotated quarterly');
    const patchRequest = page.waitForRequest((request) => request.method() === 'PATCH');
    await page.getByRole('button', { name: 'Save credential' }).click();
    // The form sends the masked secret back unchanged, so the API keeps it.
    expect((await patchRequest).postDataJSON()).toMatchObject({
      name: 'GitHub bot token',
      inputs: { username: 'admin', password: '$encrypted$' },
    });

    await expect(page.getByTestId('page-title')).toHaveText('GitHub bot token');
    await expect(page.getByTestId('description')).toHaveText('Rotated quarterly');
    expect(mockDb.get<EdaCredential>(collections.edaCredentials, 1)).toMatchObject({
      name: 'GitHub bot token',
      description: 'Rotated quarterly',
      inputs: { username: 'admin', password: '$encrypted$' },
    });
  });
});

test.describe('EDA credential delete', () => {
  test('should delete a credential from its details page', async ({ page, mockDb }) => {
    mockDb.seed(collections.edaCredentials, [buildEdaCredential({ id: 1, name: 'GitHub token' })]);
    await page.goto('/decisions/infrastructure/credentials/1/details');
    await expect(page.getByTestId('page-title')).toHaveText('GitHub token');

    await page.getByRole('button', { name: 'kebab dropdown toggle' }).click();
    await page.getByRole('menuitem', { name: 'Delete credential' }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByRole('checkbox', { name: /Yes, I confirm/ }).check();
    await dialog.getByRole('button', { name: 'Delete credentials', exact: true }).click();

    await expect(page.getByTestId('page-title')).toHaveText('Credentials');
    expect(mockDb.get(collections.edaCredentials, 1)).toBeUndefined();
  });

  test('should warn and force delete a credential that is in use', async ({ page, mockDb }) => {
    mockDb.seed(collections.edaCredentials, [
      buildEdaCredential({
        id: 1,
        name: 'GitHub token',
        references: [
          {
            id: 7,
            name: 'Event rules',
            type: 'Project',
            url: 'https://eda.example.com/projects/7/',
          },
        ],
      }),
    ]);
    await page.goto('/decisions/infrastructure/credentials/1/details');
    await expect(page.getByTestId('page-title')).toHaveText('GitHub token');

    await page.getByRole('button', { name: 'kebab dropdown toggle' }).click();
    await page.getByRole('menuitem', { name: 'Delete credential' }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toContainText('The following credentials are in use: GitHub token');
    await dialog.getByRole('checkbox', { name: /Yes, I confirm/ }).check();
    const deleteRequest = page.waitForRequest((request) => request.method() === 'DELETE');
    await dialog.getByRole('button', { name: 'Delete credentials', exact: true }).click();

    expect(new URL((await deleteRequest).url()).searchParams.get('force')).toBe('true');
    await expect(page.getByTestId('page-title')).toHaveText('Credentials');
    expect(mockDb.get(collections.edaCredentials, 1)).toBeUndefined();
  });

  test('should show the API error when a credential cannot be deleted', async ({
    page,
    mockDb,
    network,
  }) => {
    mockDb.seed(collections.edaCredentials, [buildEdaCredential({ id: 1, name: 'Stream auth' })]);
    const message =
      'Credential Stream auth is being referenced by some event streams and cannot be deleted';
    network.use(
      eda.delete('/api/eda/v1/eda-credentials/{id}/', ({ response }) =>
        response.untyped(HttpResponse.json({ detail: message }, { status: 409 }))
      )
    );
    await page.goto('/decisions/infrastructure/credentials/1/details');
    await expect(page.getByTestId('page-title')).toHaveText('Stream auth');

    await page.getByRole('button', { name: 'kebab dropdown toggle' }).click();
    await page.getByRole('menuitem', { name: 'Delete credential' }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByRole('checkbox', { name: /Yes, I confirm/ }).check();
    await dialog.getByRole('button', { name: 'Delete credentials', exact: true }).click();

    await expect(dialog).toContainText(message);
    await dialog.getByRole('contentinfo').getByRole('button', { name: 'Close' }).click();
    await expect(page.getByTestId('page-title')).toHaveText('Stream auth');
    expect(mockDb.get(collections.edaCredentials, 1)).toBeDefined();
  });
});
