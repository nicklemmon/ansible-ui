import type { Page } from '@playwright/test';
import type { MockDb } from '../../support/db';
import {
  buildHubRemoteRegistry,
  type HubRemoteRegistry,
} from '../../support/factories/hub-remote-registries';
import { expect, test } from '../../support/fixtures';
import { hubRemoteRegistryCollections } from '../../support/handlers/hub-remote-registries';
import { waitForBulkActionToClose } from '../../support/dialogs';

const { hubRemoteRegistries } = hubRemoteRegistryCollections;
const listUrl = '/content/administration/remote-registries';
const registriesPath = '/api/galaxy/_ui/v1/execution-environments/registries/';

const isApi =
  (method: string, pathname: string) => (request: { method(): string; url(): string }) =>
    request.method() === method && new URL(request.url()).pathname === pathname;

const names = (mockDb: MockDb) =>
  mockDb.all<HubRemoteRegistry>(hubRemoteRegistries).map((registry) => registry.name);

const quay = buildHubRemoteRegistry({ name: 'quay', index: 1 });

async function confirmDelete(page: Page) {
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('checkbox', { name: /Yes, I confirm/ }).check();
  await dialog.getByRole('button', { name: 'Delete remote registries', exact: true }).click();
  await waitForBulkActionToClose(page);
}

async function rowAction(page: Page, name: string, action: string) {
  await page.getByRole('row').filter({ hasText: name }).getByTestId('actions-column-cell').click();
  await page.getByTestId(action).click();
}

// Saving returns to a page without revalidating it, so within SWR's 2 s
// deduping window it would show the old values. The live suite turns deduping
// off the same way (`playwright/commands/setup.ts`).
test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    (window as unknown as Record<string, unknown>).__SWR_DEDUPING_INTERVAL__ = 0;
  });
});

test.describe('Hub remote registries', () => {
  test('should show registries in card, list and table views and bulk delete them', async ({
    page,
    mockDb,
  }) => {
    mockDb.seed(hubRemoteRegistries, [quay, buildHubRemoteRegistry({ name: 'redhat', index: 2 })]);
    await page.goto(listUrl);
    const link = page.locator('a[href*="/details"]', { hasText: 'quay' });
    for (const view of ['card-view', 'list-view', 'table-view']) {
      await page.getByTestId(view).click();
      await expect(link).toBeVisible();
    }
    await page.getByRole('checkbox', { name: 'Select all' }).check();
    await page.getByTestId('page-toolbar').getByTestId('actions-dropdown').click();
    await page.getByTestId('delete-remote-registries').click();
    await confirmDelete(page);
    await expect(link).toBeHidden();
    expect(names(mockDb)).toEqual([]);
  });

  test('should sync a registry', async ({ page, mockDb }) => {
    mockDb.seed(hubRemoteRegistries, [quay]);
    await page.goto(listUrl);
    const status = page.getByTestId('sync-status-column-cell').first();
    await expect(status).toContainText('Never synced');
    const sync = page.waitForRequest(isApi('POST', `${registriesPath}${quay.id}/sync/`));
    await rowAction(page, 'quay', 'sync-remote-registry');
    await sync;
    await expect(status).toContainText('Completed');
  });

  test('should index execution environments only for registry.redhat.io', async ({
    page,
    mockDb,
  }) => {
    const redhat = buildHubRemoteRegistry({
      name: 'redhat',
      index: 2,
      url: 'https://registry.redhat.io/',
      is_indexable: true,
    });
    mockDb.seed(hubRemoteRegistries, [quay, redhat]);
    await page.goto(listUrl);

    const quayActions = page
      .getByRole('row')
      .filter({ hasText: 'quay' })
      .getByTestId('actions-column-cell');
    await quayActions.click();
    await expect(
      page.getByRole('menuitem', { name: 'Index execution environments' })
    ).toBeDisabled();
    // WebKit does not focus a clicked button, so Escape would not reach the
    // menu; close it with its toggle instead.
    await quayActions.click();
    await expect(page.getByRole('menuitem', { name: 'Index execution environments' })).toBeHidden();

    const index = page.waitForRequest(isApi('POST', `${registriesPath}${redhat.id}/index/`));
    await rowAction(page, 'redhat', 'index-execution-environments');
    await index;
  });

  test('should create a registry and delete it from the list', async ({ page, mockDb }) => {
    await page.goto(listUrl);
    await page.getByRole('link', { name: 'Create remote registry' }).click();
    await expect(page.getByRole('heading', { name: 'Create remote registry' })).toBeVisible();
    await page.getByTestId('name').fill('mirror');
    await page.getByTestId('url').fill('https://registry.example.com');
    const create = page.waitForRequest(isApi('POST', registriesPath));
    await page.getByTestId('Submit').click();
    expect((await create).postDataJSON()).toMatchObject({
      name: 'mirror',
      // The form adds a trailing slash to the URL.
      url: 'https://registry.example.com/',
    });
    await expect(page.getByRole('heading', { name: 'mirror', exact: true })).toBeVisible();

    await page.getByRole('link', { name: 'Remote registries', exact: true }).first().click();
    await rowAction(page, 'mirror', 'delete-remote-registry');
    await confirmDelete(page);
    await expect(page.getByRole('row').filter({ hasText: 'mirror' })).toBeHidden();
    expect(names(mockDb)).toEqual([]);
  });

  test('should edit a registry URL', async ({ page, mockDb }) => {
    mockDb.seed(hubRemoteRegistries, [quay]);
    await page.goto(listUrl);
    await page
      .getByRole('row')
      .filter({ hasText: 'quay' })
      .getByTestId('actions-column-cell')
      .click();
    await page.getByTestId('edit-remote-registry').click({ force: true });
    await expect(page.getByRole('heading', { name: 'Edit quay' })).toBeVisible();
    await page.getByTestId('url').fill('https://registry.redhat.io');
    const save = page.waitForRequest(isApi('PUT', `${registriesPath}${quay.id}/`));
    await page.getByRole('button', { name: 'Save remote registry', exact: true }).click();
    expect((await save).postDataJSON()).toMatchObject({
      // Unlike create, edit sends the URL without adding a trailing slash.
      url: 'https://registry.redhat.io',
    });
    await expect(page.getByRole('heading', { name: 'quay', exact: true })).toBeVisible();
    await expect(page.getByTestId('url')).toContainText('https://registry.redhat.io');
  });
});
