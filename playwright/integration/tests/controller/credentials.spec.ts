import type { Page, Request } from '@playwright/test';
import { HttpResponse } from 'msw';
import type { MockDb } from '../../support/db';
import { buildControllerOrganization, buildJobTemplate } from '../../support/factories';
import {
  buildControllerCredential,
  buildControllerCredentialType,
  buildCustomControllerCredentialType,
  type ControllerCredential,
  type ControllerCredentialInputSource,
  controllerCredentialTypes,
} from '../../support/factories/controller-credentials';
import { expect, test } from '../../support/fixtures';
import { credentialOptionsHandler } from '../../support/handlers/controller-credentials';
import { collections } from '../../support/handlers/resources';
import { controller } from '../../support/http';
import { waitForBulkActionToClose } from '../../support/dialogs';

const listUrl = '/execution/infrastructure/credentials';
const {
  controllerCredentials: credentials,
  controllerCredentialTypes: credentialTypes,
  controllerCredentialInputSources: inputSources,
} = collections;

test.use({ handlers: [credentialOptionsHandler] });

// The credential form returns to the previous page without revalidating it, so a
// save within SWR's 2 s deduping window shows the cached record. The live suite
// turns deduping off the same way (`playwright/commands/setup.ts`).
test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    (window as unknown as Record<string, unknown>).__SWR_DEDUPING_INTERVAL__ = 0;
  });
});

const machine = buildControllerCredentialType(controllerCredentialTypes.machine);
const vault = buildControllerCredentialType(controllerCredentialTypes.vault);
const aws = buildControllerCredentialType(controllerCredentialTypes.amazonWebServices);
const hashiVault = buildControllerCredentialType(controllerCredentialTypes.hashiVaultSecretLookup);

function seedTypes(mockDb: MockDb) {
  mockDb.seed(collections.controllerOrganizations, [buildControllerOrganization({ id: 1 })]);
  mockDb.seed(credentialTypes, [machine, vault, aws, hashiVault]);
}

const isApiRequest = (request: Request, method: string, pathname: string) =>
  request.method() === method && new URL(request.url()).pathname === pathname;

const waitForApi = (page: Page, method: string, pathname: string) =>
  page.waitForRequest((request) => isApiRequest(request, method, pathname));

const credentialNames = (mockDb: MockDb) =>
  mockDb.all<ControllerCredential>(credentials).map((credential) => credential.name);

/** A detail value, located by the label of its description list term. */
const detail = (page: Page, label: string) =>
  page.getByRole('term').filter({ hasText: label }).locator('xpath=following-sibling::*[1]');

const hashiVaultCredential = (overrides: { id?: number; name?: string } = {}) =>
  buildControllerCredential(
    {
      id: 10,
      name: 'Team vault',
      inputs: {
        url: 'https://vault.example.com',
        token: '$encrypted$',
        api_version: 'v1',
      },
      ...overrides,
    },
    hashiVault
  );

async function startCreate(page: Page, name: string, typeName: string) {
  await page.goto(`${listUrl}/create`);
  await page.getByRole('textbox', { name: 'Name', exact: true }).fill(name);
  await page.getByRole('button', { name: 'Credential type' }).click();
  await page.getByRole('textbox', { name: 'Search input' }).fill(typeName);
  // The search re-renders the options; in a slow WebKit run the click can land
  // on a replaced node and be lost, so click until the menu closes.
  const option = page.getByRole('option', { name: typeName, exact: true });
  await expect(async () => {
    if (await option.isVisible()) await option.click();
    await expect(option).toBeHidden({ timeout: 2000 });
  }).toPass();
}

async function confirmDelete(page: Page, action: string) {
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('checkbox', { name: /Yes, I confirm/ }).check();
  await dialog.getByRole('button', { name: action, exact: true }).click();
  await waitForBulkActionToClose(page);
}

test.describe('Controller credentials list', () => {
  test.beforeEach(({ mockDb }) => {
    seedTypes(mockDb);
    mockDb.seed(credentials, [
      buildControllerCredential({ id: 1, name: 'Ops login' }, machine),
      buildControllerCredential({ id: 2, name: 'Deploy key' }, machine),
      buildControllerCredential(
        {
          id: 3,
          name: 'Cloud account',
          inputs: { username: 'AKIA', password: '$encrypted$' },
        },
        aws
      ),
    ]);
  });

  test('should list credentials and show their details', async ({ page }) => {
    await page.goto(listUrl);

    await expect(page.getByRole('row').filter({ hasText: 'Cloud account' })).toContainText(
      'Amazon Web Services'
    );
    await page.getByRole('link', { name: 'Ops login' }).click();

    await expect(page.getByRole('heading', { name: 'Ops login', exact: true })).toBeVisible();
    await expect(detail(page, 'Credential type')).toHaveText('Machine');
    await expect(detail(page, 'Username')).toHaveText('admin');
    await expect(detail(page, 'Password')).toHaveText('Encrypted');
  });

  test('should search credentials by name', async ({ page }) => {
    await page.goto(listUrl);
    await expect(page.getByRole('link', { name: 'Cloud account' })).toBeVisible();

    const search = page.getByRole('textbox', { name: 'Type to filter' });
    await search.fill('ops');
    await search.press('Enter');

    await expect(page.getByRole('link', { name: 'Ops login' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Cloud account' })).toBeHidden();
    await expect(page.getByRole('link', { name: 'Deploy key' })).toBeHidden();
  });

  test('should edit a credential from its row action', async ({ page, mockDb }) => {
    await page.goto(listUrl);

    await page
      .getByRole('row')
      .filter({ hasText: 'Ops login' })
      .getByRole('button', { name: 'Edit credential' })
      .click();
    await expect(page.getByRole('heading', { name: 'Edit Ops login' })).toBeVisible();
    await page.getByRole('textbox', { name: 'Name', exact: true }).fill('Ops login edited');
    const patchRequest = waitForApi(page, 'PATCH', '/api/controller/v2/credentials/1/');
    await page.getByRole('button', { name: 'Save credential' }).click();

    // The stored secret is sent back as `$encrypted$` so the API keeps it.
    expect((await patchRequest).postDataJSON()).toMatchObject({
      name: 'Ops login edited',
      credential_type: machine.id,
      inputs: { username: 'admin', password: '$encrypted$' },
    });
    await expect(page.getByRole('link', { name: 'Ops login edited' })).toBeVisible();
    expect(mockDb.get(credentials, 1)).toMatchObject({
      name: 'Ops login edited',
      inputs: { username: 'admin', password: '$encrypted$' },
    });
  });

  test('should delete a credential from its row actions', async ({ page, mockDb }) => {
    await page.goto(listUrl);

    await page
      .getByRole('row')
      .filter({ hasText: 'Deploy key' })
      .getByRole('button', { name: 'kebab dropdown toggle' })
      .click();
    await page.getByRole('menuitem', { name: 'Delete credential' }).click();
    await confirmDelete(page, 'Delete credential');

    await expect(page.getByRole('link', { name: 'Ops login' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Deploy key' })).toBeHidden();
    expect(credentialNames(mockDb)).toEqual(['Ops login', 'Cloud account']);
  });

  test('should bulk delete credentials from the toolbar', async ({ page, mockDb }) => {
    await page.goto(listUrl);

    for (const name of ['Ops login', 'Deploy key']) {
      await page
        .getByRole('row')
        .filter({ hasText: name })
        .getByRole('checkbox', { name: 'Select row' })
        .check();
    }
    await page.getByRole('button', { name: 'toolbar actions' }).click();
    await page.getByRole('menuitem', { name: 'Delete credentials' }).click();
    await confirmDelete(page, 'Delete credential');

    await expect(page.getByRole('link', { name: 'Cloud account' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Ops login' })).toBeHidden();
    expect(credentialNames(mockDb)).toEqual(['Cloud account']);
  });

  test('should duplicate a credential from its row action', async ({ page, mockDb }) => {
    await page.goto(listUrl);

    const copyRequest = waitForApi(page, 'POST', '/api/controller/v2/credentials/1/copy/');
    await page
      .getByRole('row')
      .filter({ has: page.getByRole('link', { name: 'Ops login', exact: true }) })
      .getByRole('button', { name: 'Duplicate credential' })
      .click();

    const { name } = (await copyRequest).postDataJSON() as { name: string };
    expect(name).toMatch(/^Ops login @ \d{2}-\d{2}-\d{2}$/);
    await expect(page.getByText('Ops login duplicated.')).toBeVisible();
    await expect(page.getByRole('link', { name })).toBeVisible();
    expect(credentialNames(mockDb)).toEqual(['Ops login', 'Deploy key', 'Cloud account', name]);
  });
});

test.describe('Controller credential details', () => {
  test.beforeEach(({ mockDb }) => {
    seedTypes(mockDb);
    mockDb.seed(credentials, [buildControllerCredential({ id: 1, name: 'Ops login' }, machine)]);
  });

  test('should edit a credential from its details page', async ({ page, mockDb }) => {
    await page.goto(`${listUrl}/1/details`);

    await page.getByRole('button', { name: 'Edit credential' }).click();
    await expect(page.getByRole('heading', { name: 'Edit Ops login' })).toBeVisible();
    await page.getByRole('textbox', { name: 'Name', exact: true }).fill('Ops login edited');
    await page.getByRole('textbox', { name: 'Description' }).fill('Used by patch jobs');
    await page.getByRole('button', { name: 'Save credential' }).click();

    await expect(
      page.getByRole('heading', { name: 'Ops login edited', exact: true })
    ).toBeVisible();
    await expect(detail(page, 'Description')).toHaveText('Used by patch jobs');
    expect(mockDb.get(credentials, 1)).toMatchObject({
      name: 'Ops login edited',
      description: 'Used by patch jobs',
    });
  });

  test('should delete a credential from its details page', async ({ page, mockDb }) => {
    await page.goto(`${listUrl}/1/details`);
    await expect(page.getByRole('heading', { name: 'Ops login', exact: true })).toBeVisible();

    await page.getByRole('button', { name: 'kebab dropdown toggle' }).click();
    await page.getByRole('menuitem', { name: 'Delete credential' }).click();
    await confirmDelete(page, 'Delete credential');

    await expect(page.getByRole('heading', { name: 'Credentials', exact: true })).toBeVisible();
    expect(mockDb.all(credentials)).toEqual([]);
  });

  test('should list the job templates that use a credential', async ({ page, mockDb }) => {
    mockDb.seed(collections.controllerJobTemplates, [
      buildJobTemplate({ id: 7, name: 'Patch Linux Hosts' }),
    ]);
    await page.goto(`${listUrl}/1/details`);

    const templatesRequest = page.waitForRequest(
      (request) =>
        isApiRequest(request, 'GET', '/api/controller/v2/job_templates/') &&
        new URL(request.url()).searchParams.get('credentials__id') === '1'
    );
    await page.getByRole('tab', { name: 'Job Templates' }).click();

    await templatesRequest;
    await expect(page.getByRole('link', { name: 'Patch Linux Hosts' })).toBeVisible();
  });
});

test.describe('Controller credential form', () => {
  test.beforeEach(({ mockDb }) => seedTypes(mockDb));

  test('should create a Vault credential and lock its vault identifier on edit', async ({
    page,
    mockDb,
  }) => {
    await startCreate(page, 'Playbook vault', 'Vault');
    await page.getByRole('textbox', { name: 'Vault Identifier' }).fill('prod');
    await page.getByRole('textbox', { name: 'Vault Password' }).fill('vault-pass');
    const createRequest = waitForApi(page, 'POST', '/api/controller/v2/credentials/');
    await page.getByRole('button', { name: 'Create credential' }).click();

    expect((await createRequest).postDataJSON()).toMatchObject({
      name: 'Playbook vault',
      credential_type: vault.id,
      inputs: { vault_id: 'prod', vault_password: 'vault-pass' },
    });
    await expect(page.getByRole('heading', { name: 'Playbook vault', exact: true })).toBeVisible();
    await expect(detail(page, 'Vault Identifier')).toHaveText('prod');
    await expect(detail(page, 'Vault Password')).toHaveText('Encrypted');

    await page.getByRole('button', { name: 'Edit credential' }).click();
    await expect(page.getByRole('textbox', { name: 'Vault Identifier' })).toBeDisabled();
    await expect(page.getByRole('textbox', { name: 'Vault Identifier' })).toHaveValue('prod');
    const [created] = mockDb.all<ControllerCredential>(credentials);
    expect(created.inputs).toEqual({ vault_id: 'prod', vault_password: '$encrypted$' });
  });

  test('should create and edit a credential with a cloud sub form', async ({ page, mockDb }) => {
    await startCreate(page, 'Cloud account', 'Amazon Web Services');
    await page.getByRole('textbox', { name: 'Description' }).fill('Provisioning');
    await page.getByRole('textbox', { name: 'Access Key' }).fill('AKIAEXAMPLE');
    await page.getByRole('textbox', { name: 'Secret Key' }).fill('secret');
    await page.getByRole('textbox', { name: 'STS Token' }).fill('session-token');
    const createRequest = waitForApi(page, 'POST', '/api/controller/v2/credentials/');
    await page.getByRole('button', { name: 'Create credential' }).click();

    expect((await createRequest).postDataJSON()).toMatchObject({
      name: 'Cloud account',
      description: 'Provisioning',
      credential_type: aws.id,
      inputs: { username: 'AKIAEXAMPLE', password: 'secret', security_token: 'session-token' },
    });
    await expect(page.getByRole('heading', { name: 'Cloud account', exact: true })).toBeVisible();
    await expect(detail(page, 'Credential type')).toHaveText('Amazon Web Services');
    await expect(detail(page, 'Access Key')).toHaveText('AKIAEXAMPLE');
    await expect(detail(page, 'Secret Key')).toHaveText('Encrypted');
    await expect(detail(page, 'STS Token')).toHaveText('Encrypted');

    await page.getByRole('button', { name: 'Edit credential' }).click();
    await page.getByRole('textbox', { name: 'Name', exact: true }).fill('Cloud account edited');
    const [created] = mockDb.all<ControllerCredential>(credentials);
    const patchRequest = waitForApi(page, 'PATCH', `/api/controller/v2/credentials/${created.id}/`);
    await page.getByRole('button', { name: 'Save credential' }).click();

    expect((await patchRequest).postDataJSON()).toMatchObject({
      name: 'Cloud account edited',
      inputs: { username: 'AKIAEXAMPLE', password: '$encrypted$', security_token: '$encrypted$' },
    });
    await expect(
      page.getByRole('heading', { name: 'Cloud account edited', exact: true })
    ).toBeVisible();
    await expect(detail(page, 'Secret Key')).toHaveText('Encrypted');
  });

  test('should set machine passwords to prompt on launch', async ({ page, mockDb }) => {
    mockDb.seed(credentials, [buildControllerCredential({ id: 1, name: 'Ops login' }, machine)]);
    await page.goto(`${listUrl}/1/details`);
    await page.getByRole('button', { name: 'Edit credential' }).click();
    await expect(page.getByRole('heading', { name: 'Edit Ops login' })).toBeVisible();

    const prompts = page.getByRole('checkbox', { name: 'Prompt on launch', exact: true });
    await prompts.nth(0).check();
    await prompts.nth(1).check();
    const patchRequest = waitForApi(page, 'PATCH', '/api/controller/v2/credentials/1/');
    await page.getByRole('button', { name: 'Save credential' }).click();

    expect((await patchRequest).postDataJSON()).toMatchObject({
      inputs: { password: 'ASK', ssh_key_unlock: 'ASK' },
    });
    await expect(page.getByRole('heading', { name: 'Ops login', exact: true })).toBeVisible();
    await expect(detail(page, 'Password').first()).toHaveText('Prompt on launch');
    await expect(detail(page, 'Private Key Passphrase')).toHaveText('Prompt on launch');
  });

  test('should render privilege escalation fields for a machine credential', async ({ page }) => {
    await startCreate(page, 'Ops login', 'Machine');

    await expect(page.getByText('Type Details')).toBeVisible();
    await expect(page.getByText('Privilege Escalation Method')).toBeVisible();
    await page.getByRole('textbox', { name: 'Username', exact: true }).fill('ops');
    await page.getByRole('textbox', { name: 'Privilege Escalation Username' }).fill('root');
    const createRequest = waitForApi(page, 'POST', '/api/controller/v2/credentials/');
    await page.getByRole('button', { name: 'Create credential' }).click();

    expect((await createRequest).postDataJSON()).toMatchObject({
      name: 'Ops login',
      credential_type: machine.id,
      inputs: { username: 'ops', become_username: 'root' },
    });
    await expect(page.getByRole('heading', { name: 'Ops login', exact: true })).toBeVisible();
    await expect(detail(page, 'Privilege Escalation Username')).toHaveText('root');
  });

  test('should create a credential of a custom credential type', async ({ page, mockDb }) => {
    mockDb.seed(credentialTypes, [
      buildCustomControllerCredentialType({
        id: 101,
        name: 'Ticketing API',
        inputs: {
          fields: [
            { id: 'api_url', type: 'string', label: 'API URL' },
            { id: 'api_key', type: 'string', label: 'API Key', secret: true },
          ],
          required: ['api_url'],
        },
      }),
    ]);
    await startCreate(page, 'Ticketing login', 'Ticketing API');

    await page.getByRole('button', { name: 'Create credential' }).click();
    await expect(page.getByText('API URL is required.')).toBeVisible();
    await page.getByRole('textbox', { name: 'API URL' }).fill('https://tickets.example.com');
    await page.getByRole('textbox', { name: 'API Key' }).fill('key');
    const createRequest = waitForApi(page, 'POST', '/api/controller/v2/credentials/');
    await page.getByRole('button', { name: 'Create credential' }).click();

    expect((await createRequest).postDataJSON()).toMatchObject({
      credential_type: 101,
      inputs: { api_url: 'https://tickets.example.com', api_key: 'key' },
    });
    await expect(page.getByRole('heading', { name: 'Ticketing login', exact: true })).toBeVisible();
    await expect(detail(page, 'API URL')).toHaveText('https://tickets.example.com');
    await expect(detail(page, 'API Key')).toHaveText('Encrypted');
  });
});

test.describe('Controller credential sub-key validation', () => {
  const customCloud = (fields: Record<string, unknown>[]) =>
    buildCustomControllerCredentialType({
      id: 100,
      name: 'Custom Cloud',
      inputs: { fields, required: ['api_endpoint'] },
    });
  const endpoint = { id: 'api_endpoint', type: 'string', label: 'API Endpoint' };
  const region = { id: 'region', type: 'string', label: 'Region' };
  const patternError = 'API endpoint must start with https://';
  const withPatterns = [
    { ...endpoint, pattern: '^https://', pattern_description: patternError },
    { id: 'api_key', type: 'string', label: 'API Key', secret: true },
    {
      ...region,
      pattern: '^[a-z]{2}-[a-z]+-\\d+$',
      pattern_description: 'Region must be in format like us-east-1',
    },
  ];

  for (const { title, fields, value, error } of [
    {
      title: 'should show the pattern description when an input violates the pattern',
      fields: withPatterns,
      value: 'http://example.com',
      error: true,
    },
    {
      title: 'should accept an input that matches the pattern',
      fields: withPatterns,
      value: 'https://api.example.com',
      error: false,
    },
    {
      title: 'should not validate inputs when the type defines no patterns',
      fields: [endpoint, region],
      value: 'http://anything-goes',
      error: false,
    },
  ]) {
    test(title, async ({ page, mockDb }) => {
      mockDb.seed(credentialTypes, [customCloud(fields)]);
      await startCreate(page, 'Cloud login', 'Custom Cloud');

      await page.getByRole('textbox', { name: 'API Endpoint' }).fill(value);
      await page.getByRole('textbox', { name: 'Region' }).fill('us-east-1');
      if (error) {
        await expect(page.getByText(patternError)).toBeVisible();
        return;
      }
      const createRequest = waitForApi(page, 'POST', '/api/controller/v2/credentials/');
      await page.getByRole('button', { name: 'Create credential' }).click();
      expect((await createRequest).postDataJSON()).toMatchObject({
        inputs: { api_endpoint: value, region: 'us-east-1' },
      });
      await expect(page.getByRole('heading', { name: 'Cloud login', exact: true })).toBeVisible();
      await expect(page.getByText(patternError)).toBeHidden();
    });
  }
});

test.describe('Controller external credential tests', () => {
  test.beforeEach(({ mockDb }) => seedTypes(mockDb));

  async function openTest(page: Page) {
    await page.getByRole('button', { name: 'Test', exact: true }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog.getByRole('heading', { name: 'Test external credential' })).toBeVisible();
    await dialog.getByRole('textbox', { name: 'Path to Secret' }).fill('secret/data/app');
    await dialog.getByRole('textbox', { name: 'Key Name' }).fill('password');
    return dialog;
  }

  test('should test an external credential from the create form', async ({ page }) => {
    await startCreate(page, 'Team vault', 'HashiCorp Vault Secret Lookup');
    await page.getByRole('textbox', { name: 'Server URL' }).fill('https://vault.example.com');
    await page.getByRole('textbox', { name: 'Token' }).fill('vault-token');

    const dialog = await openTest(page);
    const testRequest = waitForApi(
      page,
      'POST',
      `/api/controller/v2/credential_types/${hashiVault.id}/test/`
    );
    await dialog.getByRole('button', { name: 'Run' }).click();

    // The test sends the unsaved form inputs.
    expect((await testRequest).postDataJSON()).toEqual({
      inputs: { url: 'https://vault.example.com', token: 'vault-token', api_version: 'v1' },
      metadata: { secret_path: 'secret/data/app', secret_key: 'password' },
    });
    await expect(page.getByText('Test passed.')).toBeVisible();
    await expect(dialog).toBeHidden();
  });

  test('should show an error toast when an external credential test fails', async ({
    page,
    network,
  }) => {
    network.use(
      controller.post('/api/controller/v2/credential_types/{id}/test/', ({ response }) =>
        response.untyped(HttpResponse.json({ inputs: 'permission denied' }, { status: 400 }))
      )
    );
    await startCreate(page, 'Team vault', 'HashiCorp Vault Secret Lookup');
    await page.getByRole('textbox', { name: 'Server URL' }).fill('https://vault.example.com');
    await page.getByRole('textbox', { name: 'Token' }).fill('bad-token');

    const dialog = await openTest(page);
    await dialog.getByRole('button', { name: 'Run' }).click();

    await expect(
      page.getByText('Something went wrong with the request to test this credential.')
    ).toBeVisible();
    await expect(dialog).toBeVisible();
  });

  test('should test a saved external credential from the edit form', async ({ page, mockDb }) => {
    mockDb.seed(credentials, [hashiVaultCredential()]);
    await page.goto(`${listUrl}/10/details`);
    await page.getByRole('button', { name: 'Edit credential' }).click();
    await expect(page.getByRole('heading', { name: 'Edit Team vault' })).toBeVisible();

    const dialog = await openTest(page);
    const testRequest = waitForApi(page, 'POST', '/api/controller/v2/credentials/10/test/');
    await dialog.getByRole('button', { name: 'Run' }).click();

    expect((await testRequest).postDataJSON()).toMatchObject({
      inputs: { url: 'https://vault.example.com', api_version: 'v1' },
      metadata: { secret_path: 'secret/data/app', secret_key: 'password' },
    });
    await expect(page.getByText('Test passed.')).toBeVisible();
  });
});

test.describe('Controller credential input sources', () => {
  test.beforeEach(({ mockDb }) => {
    seedTypes(mockDb);
    mockDb.seed(credentials, [hashiVaultCredential()]);
  });

  /** Links the password field to the Team vault credential in the secret management dialog. */
  async function openSecretManagement(page: Page) {
    // The key button has no accessible name, only a tooltip.
    await page.getByTestId('password-form-group').getByTestId('secret-management-input').click();
    const dialog = page.getByRole('dialog');
    await expect(dialog.getByRole('heading', { name: 'Secret Management System' })).toBeVisible();
    await dialog.getByRole('button', { name: 'Credential', exact: true }).click();
    await page.getByRole('textbox', { name: 'Search input' }).fill('Team vault');
    await page.getByRole('option', { name: 'Team vault' }).click();
    await dialog.getByRole('textbox', { name: 'Path to Secret' }).fill('secret/data/ops');
    await dialog.getByRole('textbox', { name: 'Key Name' }).fill('password');
    return dialog;
  }

  async function linkPassword(page: Page) {
    const dialog = await openSecretManagement(page);
    await dialog.getByRole('button', { name: 'Finish' }).click();
    await expect(dialog).toBeHidden();
  }

  test('should test the external credential from the secret management dialog', async ({
    page,
  }) => {
    await startCreate(page, 'Linked login', 'Machine');
    const dialog = await openSecretManagement(page);
    const testRequest = waitForApi(page, 'POST', '/api/controller/v2/credentials/10/test/');
    await dialog.getByRole('button', { name: 'Test', exact: true }).click();

    expect((await testRequest).postDataJSON()).toEqual({
      metadata: { secret_path: 'secret/data/ops', secret_key: 'password' },
    });
    await expect(page.getByText('Test passed.')).toBeVisible();
  });

  test('should link a field on create and not re-create the link on edit', async ({
    page,
    mockDb,
  }) => {
    await startCreate(page, 'Linked login', 'Machine');
    await page.getByRole('textbox', { name: 'Username', exact: true }).fill('ops');
    await linkPassword(page);

    const inputSourceRequest = waitForApi(
      page,
      'POST',
      '/api/controller/v2/credential_input_sources/'
    );
    const createRequest = waitForApi(page, 'POST', '/api/controller/v2/credentials/');
    await page.getByRole('button', { name: 'Create credential' }).click();

    const body = (await createRequest).postDataJSON() as { inputs: Record<string, unknown> };
    expect(body.inputs).toEqual(expect.objectContaining({ username: 'ops' }));
    expect(body.inputs).not.toHaveProperty('password');
    await expect(page.getByRole('heading', { name: 'Linked login', exact: true })).toBeVisible();
    const created = mockDb
      .all<ControllerCredential>(credentials)
      .find((credential) => credential.name === 'Linked login')!;
    expect((await inputSourceRequest).postDataJSON()).toEqual({
      input_field_name: 'password',
      source_credential: 10,
      target_credential: created.id,
      metadata: { secret_path: 'secret/data/ops', secret_key: 'password' },
    });
    await expect(detail(page, 'Password *')).toContainText('Team vault');

    // Editing another field keeps the stored link without posting it again.
    const inputSourcePosts: string[] = [];
    page.on('request', (request) => {
      if (isApiRequest(request, 'POST', '/api/controller/v2/credential_input_sources/')) {
        inputSourcePosts.push(request.url());
      }
    });
    await page.getByRole('button', { name: 'Edit credential' }).click();
    await expect(page.getByRole('heading', { name: 'Edit Linked login' })).toBeVisible();
    await page.getByRole('textbox', { name: 'Description' }).fill('Updated description');
    const patchRequest = waitForApi(page, 'PATCH', `/api/controller/v2/credentials/${created.id}/`);
    await page.getByRole('button', { name: 'Save credential' }).click();
    await patchRequest;
    await expect(page.getByRole('heading', { name: 'Linked login', exact: true })).toBeVisible();
    await expect(detail(page, 'Password *')).toContainText('Team vault');
    expect(inputSourcePosts).toEqual([]);
    expect(mockDb.all(inputSources)).toHaveLength(1);
  });

  test('should create one input source when a link is added on edit', async ({ page, mockDb }) => {
    mockDb.seed(credentials, [
      hashiVaultCredential(),
      buildControllerCredential({ id: 1, name: 'Ops login' }, machine),
    ]);
    await page.goto(`${listUrl}/1/details`);
    await page.getByRole('button', { name: 'Edit credential' }).click();
    await expect(page.getByRole('heading', { name: 'Edit Ops login' })).toBeVisible();

    const inputSourcePosts: Request[] = [];
    page.on('request', (request) => {
      if (isApiRequest(request, 'POST', '/api/controller/v2/credential_input_sources/')) {
        inputSourcePosts.push(request);
      }
    });
    // The stored password is encrypted; replace it before linking the field.
    await page
      .getByTestId('password-form-group')
      .getByRole('button', { name: 'Replace field with new value' })
      .click();
    await linkPassword(page);
    await page.getByRole('button', { name: 'Save credential' }).click();

    await expect(page.getByRole('heading', { name: 'Ops login', exact: true })).toBeVisible();
    await expect(detail(page, 'Password *')).toContainText('Team vault');
    expect(inputSourcePosts.map((request) => request.postDataJSON() as unknown)).toEqual([
      {
        input_field_name: 'password',
        source_credential: 10,
        target_credential: 1,
        metadata: { secret_path: 'secret/data/ops', secret_key: 'password' },
      },
    ]);
    expect(mockDb.all<ControllerCredentialInputSource>(inputSources)).toEqual([
      expect.objectContaining({ input_field_name: 'password', target_credential: 1 }),
    ]);
  });
});
