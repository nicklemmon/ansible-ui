import type { Page } from '@playwright/test';
import type { MockDb } from '../../support/db';
import { buildHubRemote, type HubRemote } from '../../support/factories/hub-remotes';
import { expect, test } from '../../support/fixtures';
import { hubRemoteCollections } from '../../support/handlers/hub-remotes';
import { waitForBulkActionToClose } from '../../support/dialogs';

const { hubRemotes } = hubRemoteCollections;
const listUrl = '/content/administration/remotes';
const remotesPath = '/api/galaxy/pulp/api/v3/remotes/ansible/collection/';

const isApi =
  (method: string, pathname: string) => (request: { method(): string; url(): string }) =>
    request.method() === method && new URL(request.url()).pathname === pathname;

const names = (mockDb: MockDb) => mockDb.all<HubRemote>(hubRemotes).map((remote) => remote.name);

/** Replaces the content of the form's only Monaco editor. */
async function fillCodeEditor(page: Page, text: string) {
  await page.getByRole('textbox', { name: 'Editor content' }).focus();
  await page.keyboard.press('ControlOrMeta+a');
  if (text) await page.keyboard.insertText(text);
  else await page.keyboard.press('Backspace');
}

async function confirmDelete(page: Page) {
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('checkbox', { name: /Yes, I confirm/ }).check();
  await dialog.getByRole('button', { name: 'Delete remotes', exact: true }).click();
  await waitForBulkActionToClose(page);
}

// Saving returns to a page without revalidating it, so within SWR's 2 s
// deduping window it would show the old values. The live suite turns deduping
// off the same way (`playwright/commands/setup.ts`).
test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    (window as unknown as Record<string, unknown>).__SWR_DEDUPING_INTERVAL__ = 0;
  });
});

test.describe('Hub remotes', () => {
  test('should create a remote, find it in the list and delete it from its row', async ({
    page,
    mockDb,
  }) => {
    await page.goto(listUrl);
    await page.getByText('Create remote', { exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Create remote' })).toBeVisible();
    await page.getByTestId('name').fill('upstream');
    await page.getByTestId('url').fill('https://console.redhat.com/api/automation-hub/');
    const create = page.waitForRequest(isApi('POST', remotesPath));
    await page.getByTestId('Submit').click();
    expect((await create).postDataJSON()).toMatchObject({
      name: 'upstream',
      url: 'https://console.redhat.com/api/automation-hub/',
    });
    await expect(page.getByRole('heading', { name: 'upstream' })).toBeVisible();

    await page.getByLabel('Breadcrumb').getByRole('link', { name: 'Remotes' }).click();
    const row = page.getByRole('row').filter({ hasText: 'upstream' });
    await row.getByTestId('actions-column-cell').click();
    await page.getByTestId('delete-remote').click();
    await confirmDelete(page);
    await expect(row).toBeHidden();
    expect(names(mockDb)).toEqual([]);
  });

  test('should bulk delete remotes', async ({ page, mockDb }) => {
    mockDb.seed(
      hubRemotes,
      ['alpha', 'beta', 'gamma'].map((name, index) => buildHubRemote({ name, index: index + 1 }))
    );
    await page.goto(listUrl);
    await expect(page.getByRole('row').filter({ hasText: 'gamma' })).toBeVisible();
    await page.getByTestId('selections-column-header').getByRole('checkbox').check();
    await page.getByTestId('page-toolbar').getByTestId('actions-dropdown').click();
    await page.getByTestId('delete-remotes').click();
    await confirmDelete(page);
    await expect(page.getByRole('row').filter({ hasText: 'alpha' })).toBeHidden();
    expect(names(mockDb)).toEqual([]);
  });

  test('should edit a remote with advanced options', async ({ page, mockDb }) => {
    const remote = buildHubRemote({ name: 'upstream', signed_only: true, sync_dependencies: true });
    mockDb.seed(hubRemotes, [remote]);
    await page.goto(listUrl);
    await page.getByTestId('edit-remote').click();
    await expect(page.getByRole('heading', { name: 'Edit upstream' })).toBeVisible();

    await page.getByTestId('url').fill('https://galaxy.ansible.com/api/');
    await page.getByTestId('username').fill('testuser');
    await page.getByTestId('password').fill('testpassword');
    await page.getByTestId('token').fill('test-token-123');
    await page.getByRole('textbox', { name: 'SSO URL' }).fill('https://sso.example.com/');
    const show = page.getByText('Show advanced options');
    if (await show.isVisible()) await show.click();
    await page.getByRole('textbox', { name: 'Proxy URL' }).fill('https://proxy.example.com:8080');
    await page.getByRole('textbox', { name: 'Proxy username' }).fill('proxyuser');
    await page.getByRole('textbox', { name: 'Proxy password' }).fill('proxypass');
    await page.getByRole('spinbutton', { name: 'Download concurrency' }).fill('10');
    await page.getByRole('spinbutton', { name: 'Rate limit' }).fill('5');
    await page.getByTestId('tls_validation').uncheck();
    await fillCodeEditor(page, 'collections:\n  - name: community.general');

    const save = page.waitForRequest(isApi('PUT', `${remotesPath}${remote.id}/`));
    await page.getByRole('button', { name: 'Save remote', exact: true }).click();
    expect((await save).postDataJSON()).toMatchObject({
      url: 'https://galaxy.ansible.com/api/',
      username: 'testuser',
      password: 'testpassword',
      token: 'test-token-123',
      auth_url: 'https://sso.example.com/',
      proxy_url: 'https://proxy.example.com:8080',
      download_concurrency: 10,
      rate_limit: 5,
      tls_validation: false,
    });

    await expect(page.getByRole('heading', { name: 'upstream' })).toBeVisible();
    await expect(page.getByTestId('server-url')).toContainText('https://galaxy.ansible.com/api/');
    await expect(page.getByTestId('proxy-url')).toContainText('https://proxy.example.com:8080');
    await expect(page.getByTestId('tls-validation')).toContainText('Disabled');
    await expect(page.getByTestId('rate-limit')).toContainText('5');
    await expect(page.getByTestId('download-concurrency')).toContainText('10');
    await expect(page.getByTestId('download-only-signed-collections')).toContainText('True');
    await expect(
      page.getByTestId('include-all-dependencies-when-syncing-a-collection')
    ).toContainText('True');
    await expect(page.getByTestId('code-block-value')).toContainText('community.general');
  });

  test('should create a remote with an empty requirements file', async ({ page, mockDb }) => {
    await page.goto(`${listUrl}/create`);
    await page.getByTestId('name').fill('everything');
    await page.getByTestId('url').fill('https://console.redhat.com/api/automation-hub/');
    await page.getByTestId('sync_dependencies').check();
    await fillCodeEditor(page, '');
    await page.getByTestId('Submit').click();
    await expect(page.getByRole('heading', { name: 'everything' })).toBeVisible();
    await expect(page.getByTestId('yaml-requirements')).toContainText('Sync everything');
    expect(mockDb.all<HubRemote>(hubRemotes)).toEqual([
      expect.objectContaining({ name: 'everything', sync_dependencies: true }),
    ]);
  });

  test('should save an edit that clears a field it typed into', async ({ page, mockDb }) => {
    const remote = buildHubRemote({ name: 'upstream' });
    mockDb.seed(hubRemotes, [remote]);
    await page.goto(listUrl);
    await page.getByTestId('edit-remote').click();
    await expect(page.getByRole('heading', { name: 'Edit upstream' })).toBeVisible();
    await page.getByTestId('username').fill('abc');
    await page.getByTestId('username').fill('');
    const save = page.waitForRequest(isApi('PUT', `${remotesPath}${remote.id}/`));
    await page.getByRole('button', { name: 'Save remote', exact: true }).click();
    await save;
    await expect(page.getByRole('heading', { name: 'upstream' })).toBeVisible();
    await expect(page.getByText(/error/i)).toBeHidden();
  });
});
