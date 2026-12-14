import type { Page } from '@playwright/test';
import type { MockDb } from '../../support/db';
import { buildHubRemote } from '../../support/factories/hub-remotes';
import {
  buildHubDistribution,
  buildHubRepository,
  type HubRepository,
} from '../../support/factories/hub-repositories';
import { expect, test } from '../../support/fixtures';
import { hubRemoteCollections } from '../../support/handlers/hub-remotes';
import { hubRepositoryCollections } from '../../support/handlers/hub-repositories';
import { waitForBulkActionToClose } from '../../support/dialogs';

const { hubRepositories, hubDistributions } = hubRepositoryCollections;
const listUrl = '/content/administration/repositories';
const repositoriesPath = '/api/galaxy/pulp/api/v3/repositories/ansible/ansible/';

const isApi =
  (method: string, pathname: string) => (request: { method(): string; url(): string }) =>
    request.method() === method && new URL(request.url()).pathname === pathname;

const names = (mockDb: MockDb) =>
  mockDb.all<HubRepository>(hubRepositories).map((repository) => repository.name);

const upstream = buildHubRemote({ name: 'upstream' });
const validated = buildHubRepository({ name: 'validated', description: 'Checked content' });

function seed(mockDb: MockDb) {
  mockDb.seed(hubRemoteCollections.hubRemotes, [upstream]);
  mockDb.seed(hubRepositories, [validated]);
  mockDb.seed(hubDistributions, [
    buildHubDistribution({ name: 'validated', repository: validated.pulp_href }),
  ]);
}

// Saving returns to a page without revalidating it, so within SWR's 2 s
// deduping window it would show the old values. The live suite turns deduping
// off the same way (`playwright/commands/setup.ts`).
test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    (window as unknown as Record<string, unknown>).__SWR_DEDUPING_INTERVAL__ = 0;
  });
});

async function confirmDelete(page: Page) {
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('checkbox', { name: /Yes, I confirm/ }).check();
  await dialog.getByRole('button', { name: 'Delete repositories' }).click();
  await waitForBulkActionToClose(page);
}

test.describe('Hub repositories', () => {
  test('should create a repository and show its details', async ({ page, mockDb }) => {
    seed(mockDb);
    await page.goto(listUrl);
    // WebKit can drop a click made while the list is still rendering.
    await expect(page.getByRole('row').filter({ hasText: 'validated' })).toBeVisible();
    await page.getByTestId('create-repository').click();
    await expect(page.getByRole('heading', { name: 'Create repository' })).toBeVisible();
    await page.getByTestId('name').fill('community');
    await page.getByTestId('description').fill('Here goes description');
    const create = page.waitForRequest(isApi('POST', repositoriesPath));
    await page.getByTestId('Submit').click();
    expect((await create).postDataJSON()).toMatchObject({
      name: 'community',
      description: 'Here goes description',
      retain_repo_versions: 1,
      pulp_labels: {},
    });

    await expect(page.getByRole('heading', { name: 'community' })).toBeVisible();
    await expect(page.getByTestId('description')).toContainText('Here goes description');
    await expect(page.getByTestId('labels')).toContainText('None');
    await expect(page.getByTestId('remote')).toContainText('None');
    await expect(page.getByTestId('retained-repository-version-count')).toContainText('1');
  });

  test('should edit a repository with a pipeline label and a remote', async ({ page, mockDb }) => {
    seed(mockDb);
    await page.goto(listUrl);
    await page
      .getByRole('row', { name: /validated/ })
      .getByLabel('Edit repository')
      .click();
    await expect(page.getByRole('heading', { name: 'Edit validated' })).toBeVisible();

    await page.getByTestId('description').fill('Edited description');
    const retain = page.getByTestId('retain-repo-versions-form-group').locator('input').last();
    await retain.fill('10');
    await page.getByTestId('pipeline-form-group').last().click();
    await page.getByTestId('approved').click();
    await page.locator('#remote').click();
    await page.getByRole('option', { name: 'upstream' }).click();

    const save = page.waitForRequest(isApi('PUT', `${repositoriesPath}${validated.id}/`));
    await page.getByTestId('Submit').click();
    expect((await save).postDataJSON()).toMatchObject({
      description: 'Edited description',
      retain_repo_versions: 10,
      pulp_labels: { pipeline: 'approved' },
      remote: upstream.pulp_href,
    });

    await expect(page.getByRole('heading', { name: 'validated' })).toBeVisible();
    await expect(page.getByTestId('description')).toContainText('Edited description');
    await expect(page.getByTestId('retained-repository-version-count')).toContainText('10');
    await expect(page.getByTestId('labels')).toContainText('approved');
    await expect(page.getByTestId('remote')).toContainText('upstream');
  });

  test('should delete a repository from its details, but not a protected one', async ({
    page,
    mockDb,
  }) => {
    seed(mockDb);
    mockDb.insert(hubRepositories, buildHubRepository({ name: 'mirror', index: 2 }));

    // `validated` is one of Hub's protected repositories.
    await page.goto(`${listUrl}/validated/details`);
    await page.getByTestId('actions-dropdown').click();
    await expect(page.getByRole('menuitem', { name: 'Delete repository' })).toBeDisabled();
    await page.keyboard.press('Escape');

    await page.goto(`${listUrl}/mirror/details`);
    await expect(page.getByRole('heading', { name: 'mirror' })).toBeVisible();
    await page.getByTestId('actions-dropdown').click();
    await page.getByTestId('delete-repository').click();
    await confirmDelete(page);
    await expect(page.getByRole('heading', { name: 'Repositories' })).toBeVisible();
    expect(names(mockDb)).toEqual(['validated']);
  });

  test('should sync a repository from the list', async ({ page, mockDb }) => {
    seed(mockDb);
    mockDb.update<HubRepository>(hubRepositories, validated.id, { remote: upstream.pulp_href });
    await page.goto(listUrl);
    await page
      .getByRole('row', { name: /validated/ })
      .getByTestId('actions-column-cell')
      .click();
    await page.getByTestId('sync-repository').click();
    const dialog = page.getByRole('dialog');
    await expect(dialog.getByRole('heading', { name: 'Sync repository validated' })).toBeVisible();
    const sync = page.waitForRequest(isApi('POST', `${repositoriesPath}${validated.id}/sync/`));
    await dialog.getByRole('button', { name: 'Sync', exact: true }).click();
    await sync;
    await expect(page.getByText('Sync started for repository "validated".')).toBeVisible();
  });

  test('should copy the CLI configuration', async ({ page, mockDb, context, browserName }) => {
    // Only Chromium lets a test grant and read the clipboard.
    const readClipboard = browserName === 'chromium';
    if (readClipboard) await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    seed(mockDb);
    await page.goto(`${listUrl}/validated/details`);
    await page.getByTestId('actions-dropdown').click();
    await page.getByTestId('copy-cli-configuration').click();
    await expect(page.getByTestId('alert-toaster')).toBeVisible();
    if (readClipboard) {
      const copied = await page.evaluate(() => navigator.clipboard.readText());
      expect(copied).toMatch(/url=\S*\/validated\//);
    }
  });
});
