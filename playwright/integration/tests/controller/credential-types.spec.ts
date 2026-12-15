import type { Locator, Page, Request } from '@playwright/test';
import { HttpResponse } from 'msw';
import {
  buildControllerCredential,
  buildControllerCredentialType,
  buildCustomControllerCredentialType,
  type ControllerCredentialType,
  controllerCredentialTypes,
} from '../../support/factories/controller-credentials';
import { expect, test } from '../../support/fixtures';
import { credentialOptionsHandler } from '../../support/handlers/controller-credentials';
import { collections } from '../../support/handlers/resources';
import { controller } from '../../support/http';
import { waitForBulkActionToClose } from '../../support/dialogs';

const listUrl = '/execution/infrastructure/credential-types';
const { controllerCredentialTypes: credentialTypes, controllerCredentials: credentials } =
  collections;

test.use({ handlers: [credentialOptionsHandler] });

/** Replaces the content of the Monaco editor inside `container`. */
async function fillEditor(page: Page, container: Locator, text: string) {
  await container.locator('.view-lines').click();
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.insertText(text);
}

const isApiRequest = (request: Request, method: string, pathname: string) =>
  request.method() === method && new URL(request.url()).pathname === pathname;

const typeNames = (types: ControllerCredentialType[]) => types.map((type) => type.name);

const machine = buildControllerCredentialType(controllerCredentialTypes.machine);
const googleComputeEngine = buildControllerCredentialType(
  controllerCredentialTypes.googleComputeEngine
);

test.describe('Controller credential types list', () => {
  test.beforeEach(({ mockDb }) => {
    mockDb.seed(credentialTypes, [
      machine,
      buildCustomControllerCredentialType({ id: 101, name: 'Webhook token' }),
      buildCustomControllerCredentialType({
        id: 102,
        name: 'Ticketing API',
        description: 'Opens tickets for failed jobs',
      }),
    ]);
  });

  test('should search credential types by name and description', async ({ page }) => {
    await page.goto(listUrl);
    await expect(page.getByRole('link', { name: 'Ticketing API' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Webhook token' })).toBeVisible();

    const search = page.getByRole('textbox', { name: 'Type to filter' });
    await search.fill('webhook');
    await search.press('Enter');
    await expect(page.getByRole('link', { name: 'Webhook token' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Ticketing API' })).toBeHidden();

    await page.goto(listUrl);
    await expect(page.getByRole('link', { name: 'Webhook token' })).toBeVisible();
    await search.fill('failed jobs');
    await search.press('Enter');
    await expect(page.getByRole('link', { name: 'Ticketing API' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Webhook token' })).toBeHidden();
  });

  for (const { label, query } of [
    { label: 'Created by', query: 'created_by__username__icontains' },
    { label: 'Modified by', query: 'modified_by__username__icontains' },
  ]) {
    // The store keeps the user only in summary fields, so assert the query the UI sends.
    test(`should filter credential types by ${label.toLowerCase()}`, async ({ page }) => {
      await page.goto(listUrl);
      await expect(page.getByRole('link', { name: 'Webhook token' })).toBeVisible();

      await page.getByRole('button', { name: 'Search' }).click();
      await page.getByRole('option', { name: label, exact: true }).click();
      const filterRequest = page.waitForRequest(
        (request) =>
          isApiRequest(request, 'GET', '/api/controller/v2/credential_types/') &&
          new URL(request.url()).searchParams.has(query)
      );
      await page.getByRole('textbox', { name: 'Type to filter' }).fill('admin');
      await page.getByRole('button', { name: 'apply filter' }).click();

      expect(new URL((await filterRequest).url()).searchParams.get(query)).toBe('admin');
    });
  }

  test('should edit a credential type from its row and delete it from the kebab', async ({
    page,
    mockDb,
  }) => {
    await page.goto(listUrl);

    const row = page.getByRole('row').filter({ hasText: 'Webhook token' });
    await row.getByRole('button', { name: 'Edit credential type' }).click();
    await expect(page.getByRole('heading', { name: 'Edit Webhook token' })).toBeVisible();
    await page.getByRole('textbox', { name: 'Name', exact: true }).fill('Webhook secret');
    await page.getByRole('textbox', { name: 'Description' }).fill('Signs payloads');
    const patchRequest = page.waitForRequest((request) =>
      isApiRequest(request, 'PATCH', '/api/controller/v2/credential_types/101/')
    );
    await page.getByRole('button', { name: 'Save credential type' }).click();

    expect((await patchRequest).postDataJSON()).toMatchObject({
      name: 'Webhook secret',
      description: 'Signs payloads',
    });
    await expect(page.getByRole('heading', { name: 'Webhook secret', exact: true })).toBeVisible();
    await expect(page.getByTestId('description')).toHaveText('Signs payloads');

    await page.goto(listUrl);
    const editedRow = page.getByRole('row').filter({ hasText: 'Webhook secret' });
    await editedRow.getByRole('button', { name: 'kebab dropdown toggle' }).click();
    await page.getByRole('menuitem', { name: 'Delete credential type' }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByRole('checkbox', { name: /Yes, I confirm/ }).check();
    await dialog.getByRole('button', { name: 'Delete credential type', exact: true }).click();
    await waitForBulkActionToClose(page);

    await expect(page.getByRole('link', { name: 'Ticketing API' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Webhook secret' })).toBeHidden();
    expect(mockDb.get(credentialTypes, 101)).toBeUndefined();
  });

  test('should bulk delete custom credential types', async ({ page, mockDb }) => {
    await page.goto(listUrl);

    for (const name of ['Webhook token', 'Ticketing API']) {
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

    await expect(page.getByRole('link', { name: 'Webhook token' })).toBeHidden();
    await expect(page.getByRole('link', { name: 'Ticketing API' })).toBeHidden();
    expect(typeNames(mockDb.all(credentialTypes))).toEqual(['Machine']);
  });

  test('should warn that managed credential types cannot be bulk deleted', async ({
    page,
    mockDb,
  }) => {
    mockDb.seed(credentialTypes, [
      machine,
      googleComputeEngine,
      buildCustomControllerCredentialType({ id: 101, name: 'Webhook token' }),
    ]);
    await page.goto(listUrl);
    await expect(page.getByRole('link', { name: 'Webhook token' })).toBeVisible();

    await page.getByRole('checkbox', { name: 'Select all rows' }).check();
    await page.getByRole('button', { name: 'toolbar actions' }).click();
    await page.getByRole('menuitem', { name: 'Delete credential types' }).click();

    const dialog = page.getByRole('dialog');
    await expect(
      dialog.getByText(
        '2 of the selected credential types cannot be deleted because they are read-only.'
      )
    ).toBeVisible();
    await dialog.getByRole('checkbox', { name: /Yes, I confirm/ }).check();
    const deleteRequest = page.waitForRequest(
      (request) =>
        request.method() === 'DELETE' &&
        new URL(request.url()).pathname.startsWith('/api/controller/v2/credential_types/')
    );
    await dialog.getByRole('button', { name: 'Delete credential types', exact: true }).click();
    await waitForBulkActionToClose(page);

    // Only the custom type is deleted.
    expect(new URL((await deleteRequest).url()).pathname).toBe(
      '/api/controller/v2/credential_types/101/'
    );
    expect(typeNames(mockDb.all(credentialTypes))).toEqual(['Machine', 'Google Compute Engine']);
  });
});

test.describe('Controller credential type form', () => {
  test('should create a credential type with no configuration', async ({ page, mockDb }) => {
    await page.goto(listUrl);
    await page.getByRole('link', { name: 'Create credential type' }).click();

    await page.getByRole('textbox', { name: 'Name', exact: true }).fill('Webhook token');
    const createRequest = page.waitForRequest((request) =>
      isApiRequest(request, 'POST', '/api/controller/v2/credential_types/')
    );
    await page.getByRole('button', { name: 'Create credential type' }).click();

    expect((await createRequest).postDataJSON()).toEqual({
      name: 'Webhook token',
      description: '',
      inputs: {},
      injectors: {},
      kind: 'cloud',
    });
    await expect(page.getByRole('heading', { name: 'Webhook token', exact: true })).toBeVisible();
    const [created] = mockDb.all<ControllerCredentialType>(credentialTypes);
    await expect(page).toHaveURL(`${listUrl}/${created.id}/details`);
    expect(created).toMatchObject({ name: 'Webhook token', kind: 'cloud', managed: false });
  });

  const inputs = {
    fields: [
      { id: 'api_key', type: 'string', label: 'API Key', secret: true },
      { id: 'api_url', type: 'string', label: 'API URL', help_text: 'The base URL for the API' },
    ],
  };
  const injectors = { env: { MY_API_KEY: '{{ api_key }}', MY_API_URL: '{{ api_url }}' } };

  test('should create a credential type with JSON configurations', async ({ page, mockDb }) => {
    await page.goto(`${listUrl}/create`);

    await page.getByRole('textbox', { name: 'Name', exact: true }).fill('Ticketing API');
    await page.getByRole('textbox', { name: 'Description' }).fill('Opens tickets');
    await fillEditor(page, page.locator('#inputs'), JSON.stringify(inputs));
    await fillEditor(page, page.locator('#injectors'), JSON.stringify(injectors));
    const createRequest = page.waitForRequest((request) =>
      isApiRequest(request, 'POST', '/api/controller/v2/credential_types/')
    );
    await page.getByRole('button', { name: 'Create credential type' }).click();

    expect((await createRequest).postDataJSON()).toEqual({
      name: 'Ticketing API',
      description: 'Opens tickets',
      inputs,
      injectors,
      kind: 'cloud',
    });
    await expect(page.getByRole('heading', { name: 'Ticketing API', exact: true })).toBeVisible();
    await expect(page.getByTestId('description')).toHaveText('Opens tickets');
    expect(mockDb.all(credentialTypes)).toEqual([
      expect.objectContaining({ name: 'Ticketing API', inputs, injectors }),
    ]);
  });

  test('should create a credential type with YAML configurations', async ({ page }) => {
    await page.goto(`${listUrl}/create`);

    await page.getByRole('textbox', { name: 'Name', exact: true }).fill('Ticketing API');
    for (const id of ['inputs', 'injectors']) {
      await page
        .locator(`#${id}-form-group`)
        .getByRole('button', { name: 'Toggle to YAML' })
        .click();
    }
    // Flow-style YAML: the editor re-indents typed block-style lines.
    await fillEditor(
      page,
      page.locator('#inputs'),
      'fields: [{id: api_key, type: string, label: API Key, secret: true}]'
    );
    await fillEditor(page, page.locator('#injectors'), "env: {MY_API_KEY: '{{ api_key }}'}");
    const createRequest = page.waitForRequest((request) =>
      isApiRequest(request, 'POST', '/api/controller/v2/credential_types/')
    );
    await page.getByRole('button', { name: 'Create credential type' }).click();

    // The form sends YAML configurations as JSON objects.
    expect((await createRequest).postDataJSON()).toMatchObject({
      inputs: { fields: [{ id: 'api_key', type: 'string', label: 'API Key', secret: true }] },
      injectors: { env: { MY_API_KEY: '{{ api_key }}' } },
    });
    await expect(page.getByRole('heading', { name: 'Ticketing API', exact: true })).toBeVisible();
  });
});

test.describe('Controller credential type details', () => {
  const customType = buildCustomControllerCredentialType({ id: 101, name: 'Webhook token' });

  test('should edit and delete a credential type from its details page', async ({
    page,
    mockDb,
  }) => {
    mockDb.seed(credentialTypes, [customType]);
    await page.goto(`${listUrl}/101/details`);

    await page.getByRole('button', { name: 'Edit credential type' }).click();
    await expect(page.getByRole('heading', { name: 'Edit Webhook token' })).toBeVisible();
    await page.getByRole('textbox', { name: 'Name', exact: true }).fill('Webhook secret');
    await page.getByRole('textbox', { name: 'Description' }).fill('Signs payloads');
    await page.getByRole('button', { name: 'Save credential type' }).click();
    await expect(page.getByRole('heading', { name: 'Webhook secret', exact: true })).toBeVisible();
    await expect(page.getByTestId('description')).toHaveText('Signs payloads');
    expect(mockDb.get(credentialTypes, 101)).toMatchObject({
      name: 'Webhook secret',
      description: 'Signs payloads',
    });

    await page.getByRole('button', { name: 'kebab dropdown toggle' }).click();
    await page.getByRole('menuitem', { name: 'Delete credential type' }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByRole('checkbox', { name: /Yes, I confirm/ }).check();
    await dialog.getByRole('button', { name: 'Delete credential type', exact: true }).click();

    await expect(
      page.getByRole('heading', { name: 'Credential Types', exact: true })
    ).toBeVisible();
    expect(mockDb.all(credentialTypes)).toEqual([]);
  });

  test('should list the credentials of a type on its Credentials tab', async ({ page, mockDb }) => {
    mockDb.seed(credentialTypes, [machine, customType]);
    mockDb.seed(credentials, [
      buildControllerCredential({ id: 1, name: 'Ops login' }, machine),
      buildControllerCredential({ id: 2, name: 'Webhook A', inputs: {} }, customType),
    ]);
    await page.goto(`${listUrl}/101/details`);
    await expect(page.getByRole('heading', { name: 'Webhook token', exact: true })).toBeVisible();

    await page.getByRole('tab', { name: 'Credentials' }).click();

    await expect(page.getByRole('tab', { name: 'Credentials' })).toHaveAttribute(
      'aria-selected',
      'true'
    );
    await expect(page.getByRole('link', { name: 'Webhook A' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Ops login' })).toBeHidden();
  });

  test('should show the API error when deleting a type that credentials use', async ({
    page,
    mockDb,
    network,
  }) => {
    mockDb.seed(credentialTypes, [customType]);
    network.use(
      controller.delete('/api/controller/v2/credential_types/{id}/', ({ response }) =>
        response.untyped(
          HttpResponse.json(
            { detail: 'Credential types that are in use cannot be deleted.' },
            { status: 403 }
          )
        )
      )
    );
    await page.goto(`${listUrl}/101/details`);

    await page.getByRole('button', { name: 'kebab dropdown toggle' }).click();
    await page.getByRole('menuitem', { name: 'Delete credential type' }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByRole('checkbox', { name: /Yes, I confirm/ }).check();
    await dialog.getByRole('button', { name: 'Delete credential type', exact: true }).click();

    await expect(
      dialog.getByText('Credential types that are in use cannot be deleted.')
    ).toBeVisible();
    expect(mockDb.get(credentialTypes, 101)).toBeDefined();
  });
});
