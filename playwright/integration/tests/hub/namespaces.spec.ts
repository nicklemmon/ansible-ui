import type { Page } from '@playwright/test';
import type { MockDb } from '../../support/db';
import { buildHubNamespace, type HubNamespace } from '../../support/factories/hub-namespaces';
import { expect, test } from '../../support/fixtures';
import { hubNamespaceCollections } from '../../support/handlers/hub-namespaces';
import { waitForBulkActionToClose } from '../../support/dialogs';

const { hubNamespaces } = hubNamespaceCollections;
const listUrl = '/content/namespaces';

const isApi =
  (method: string, pathname: string) => (request: { method(): string; url(): string }) =>
    request.method() === method && new URL(request.url()).pathname === pathname;

const names = (mockDb: MockDb) =>
  mockDb.all<HubNamespace>(hubNamespaces).map((namespace) => namespace.name);

async function confirmDelete(page: Page) {
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('checkbox', { name: /Yes, I confirm/ }).check();
  await dialog.getByRole('button', { name: 'Delete namespaces', exact: true }).click();
  await waitForBulkActionToClose(page);
}

const existing = buildHubNamespace({
  id: 1,
  name: 'acme',
  company: 'Acme',
  description: 'Acme content',
  links: [{ name: 'Docs', url: 'https://docs.example.com' }],
});

// Saving returns to the previous page without revalidating it, so within SWR's
// 2 s deduping window it would show the old values. The live suite turns
// deduping off the same way (`playwright/commands/setup.ts`).
test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    (window as unknown as Record<string, unknown>).__SWR_DEDUPING_INTERVAL__ = 0;
  });
});

test.describe('Hub namespaces', () => {
  test('should create a namespace with resources and links, then delete it', async ({
    page,
    mockDb,
  }) => {
    await page.goto(listUrl);
    await page.getByText('Create namespace', { exact: true }).click();
    await expect(page).toHaveURL(/\/namespaces\/create/);

    await page.getByTestId('name').fill('new_space');
    await page.getByTestId('company').fill('Test company');
    await page.getByRole('textbox', { name: 'Editor content' }).focus();
    await page.keyboard.press('ControlOrMeta+a');
    await page.keyboard.insertText('# Example resources');
    await page.getByText('Preview', { exact: true }).click();
    await expect(page.getByTestId('resources-form-group')).toContainText('Example resources');
    await page.getByText('Markdown', { exact: true }).click();
    await page.getByTestId('link-text-0').fill('Docs');
    await page.getByTestId('link-url-0').fill('https://docs.example.com');

    const create = page.waitForRequest(isApi('POST', '/api/galaxy/_ui/v1/namespaces/'));
    await page.getByTestId('Submit').click();
    expect((await create).postDataJSON()).toMatchObject({
      name: 'new_space',
      company: 'Test company',
      resources: '# Example resources',
      links: [{ name: 'Docs', url: 'https://docs.example.com' }],
    });
    await expect(page).toHaveURL(/\/namespaces\/new_space\/details/);
    await expect(page.getByRole('heading', { name: 'Example resources' })).toBeVisible();

    await page.getByTestId('actions-dropdown').click();
    await page.getByTestId('delete-namespace').click();
    await confirmDelete(page);
    await expect(page).not.toHaveURL(/new_space/);
    expect(names(mockDb)).toEqual([]);
  });

  test('should show the CLI configuration URL', async ({ page, mockDb }) => {
    mockDb.seed(hubNamespaces, [existing]);
    await page.goto(`${listUrl}/acme/details`);
    await page.getByTestId('namespace-cli-tab').click();
    await expect(page.locator('.pf-v6-c-truncate__start')).toContainText('/api/galaxy');
  });

  test('should show an empty collections tab', async ({ page, mockDb }) => {
    mockDb.seed(hubNamespaces, [existing]);
    await page.goto(`${listUrl}/acme/details`);
    await page.getByTestId('collections-tab').click();
    await expect(page.getByText('No collections yet')).toBeVisible();
    await expect(page.getByText('Upload collection')).toBeVisible();
  });

  test('should edit a namespace', async ({ page, mockDb }) => {
    mockDb.seed(hubNamespaces, [existing]);
    await page.goto(`${listUrl}/acme/details`);
    await page.getByTestId('edit-namespace').click();
    await expect(page.getByRole('heading', { name: 'Edit acme' })).toBeVisible();

    await page.getByTestId('company').fill('New company');
    await page.getByTestId('description').fill('New description');
    const save = page.waitForRequest(isApi('PUT', '/api/galaxy/_ui/v1/my-namespaces/acme/'));
    await page.getByTestId('Submit').click();
    expect((await save).postDataJSON()).toMatchObject({
      company: 'New company',
      description: 'New description',
    });
    await expect(page.getByTestId('company')).toHaveText('New company');
    await expect(page.getByTestId('description')).toHaveText('New description');
    expect(mockDb.get<HubNamespace>(hubNamespaces, 1)).toMatchObject({ company: 'New company' });
  });

  test('should bulk delete namespaces from the list', async ({ page, mockDb }) => {
    mockDb.seed(hubNamespaces, [
      existing,
      buildHubNamespace({ id: 2, name: 'beta' }),
      buildHubNamespace({ id: 3, name: 'gamma' }),
    ]);
    await page.goto(listUrl);
    await page.locator('[data-cy="table-view"] button').click();
    for (const name of ['beta', 'gamma']) {
      await page.getByRole('row').filter({ hasText: name }).getByRole('checkbox').check();
    }
    await page.getByTestId('page-toolbar').getByTestId('actions-dropdown').click();
    await page.getByTestId('delete-namespaces').click();
    await confirmDelete(page);
    await expect(page.getByRole('row').filter({ hasText: 'gamma' })).toBeHidden();
    expect(names(mockDb)).toEqual(['acme']);
  });
});
