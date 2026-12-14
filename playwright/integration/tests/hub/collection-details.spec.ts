import type { Page } from '@playwright/test';
import type { MockDb } from '../../support/db';
import {
  buildHubCollectionVersion,
  type HubCollectionVersion,
} from '../../support/factories/hub-collections';
import { buildHubDistribution, buildHubRepository } from '../../support/factories/hub-repositories';
import { expect, test } from '../../support/fixtures';
import { hubCollectionCollections } from '../../support/handlers/hub-collections';
import { hubRepositoryCollections } from '../../support/handlers/hub-repositories';
import { waitForBulkActionToClose } from '../../support/dialogs';

const { hubCollectionVersions } = hubCollectionCollections;
const { hubRepositories, hubDistributions } = hubRepositoryCollections;
const detailsUrl = '/content/collections/published/acme/tools/details';
const repositoriesPath = '/api/galaxy/pulp/api/v3/repositories/ansible/ansible/';

const published = buildHubRepository({
  name: 'published',
  index: 2,
  pulp_labels: { pipeline: 'approved' },
});
const community = buildHubRepository({ name: 'community', index: 4 });
const tools = buildHubCollectionVersion({ namespace: 'acme', name: 'tools' }, published);

function seed(mockDb: MockDb, extra: HubCollectionVersion[] = []) {
  mockDb.seed(hubRepositories, [published, community]);
  mockDb.seed(hubDistributions, [
    buildHubDistribution({ name: 'published', index: 2, repository: published.pulp_href }),
    buildHubDistribution({ name: 'community', index: 4, repository: community.pulp_href }),
  ]);
  mockDb.seed(hubCollectionVersions, [tools, ...extra]);
}

/** Where each stored version is, as `namespace.name version @ repository`. */
const locations = (mockDb: MockDb) =>
  mockDb
    .all<HubCollectionVersion>(hubCollectionVersions)
    .map(
      ({ collection_version: cv, repository }) =>
        `${cv.namespace}.${cv.name} ${cv.version} @ ${repository.name}`
    )
    .sort();

const isApi =
  (method: string, pathname: string) => (request: { method(): string; url(): string }) =>
    request.method() === method && new URL(request.url()).pathname === pathname;

/** Runs a details kebab action through its confirmation and progress dialog. */
async function kebabActionAndConfirm(page: Page, action: string) {
  await page.getByTestId('actions-dropdown').click();
  await page.getByTestId(action).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByTestId('confirm').click();
  await dialog.getByTestId('submit').click();
  await waitForBulkActionToClose(page);
}

// Actions return to pages without revalidating them, so within SWR's 2 s
// deduping window they would show stale data. The live suite turns deduping
// off the same way (`playwright/commands/setup.ts`).
test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    (window as unknown as Record<string, unknown>).__SWR_DEDUPING_INTERVAL__ = 0;
  });
});

test.describe('Hub collection details', () => {
  test('should show the details and render the documentation', async ({ page, mockDb }) => {
    seed(mockDb);
    await page.goto(detailsUrl);
    await expect(page.getByRole('heading', { name: 'acme.tools' })).toBeVisible();
    await expect(page.getByText('The acme.tools collection')).toBeVisible();

    await page.getByRole('tab', { name: 'Documentation' }).click();
    await expect(page.getByPlaceholder('Find content')).toBeVisible();
    await expect(page.locator('main')).not.toContainText('Error');
  });

  test('should list the distributions that serve the collection', async ({ page, mockDb }) => {
    seed(mockDb);
    await page.goto(detailsUrl);
    await page.getByRole('tab', { name: 'Distributions' }).click();
    // The tab lists distributions as a data list, each with its CLI configuration.
    await expect(page.getByText('server_list = published')).toBeVisible();
    await expect(page.getByText('[galaxy_server.community]')).toBeHidden();
  });

  test('should delete a version from one repository', async ({ page, mockDb }) => {
    seed(mockDb, [buildHubCollectionVersion({ namespace: 'acme', name: 'tools' }, community)]);
    await page.goto(detailsUrl);
    const modify = page.waitForRequest(isApi('POST', `${repositoriesPath}${published.id}/modify/`));
    await kebabActionAndConfirm(page, 'delete-version-from-repository');
    expect((await modify).postDataJSON()).toMatchObject({
      remove_content_units: [tools.collection_version.pulp_href],
    });
    await expect.poll(() => locations(mockDb)).toEqual(['acme.tools 1.0.0 @ community']);
  });

  test('should delete the entire collection from the system', async ({ page, mockDb }) => {
    seed(mockDb, [buildHubCollectionVersion({ namespace: 'acme', name: 'tools' }, community)]);
    await page.goto(detailsUrl);
    const remove = page.waitForRequest(
      isApi(
        'DELETE',
        '/api/galaxy/v3/plugin/ansible/content/published/collections/index/acme/tools/'
      )
    );
    await kebabActionAndConfirm(page, 'delete-entire-collection-from-system');
    await remove;
    await expect.poll(() => locations(mockDb)).toEqual([]);
  });

  test('should copy a version to another repository', async ({ page, mockDb }) => {
    seed(mockDb);
    await page.goto(detailsUrl);
    await page.getByTestId('actions-dropdown').click();
    await page.getByTestId('copy-version-to-repositories').click();
    const dialog = page.getByRole('dialog');
    await expect(dialog.getByText('Select repositories')).toBeVisible();
    const table = dialog.getByTestId('hub-copy-to-repository-table');
    // The repository the version is already in is selected and listed first.
    await table
      .getByRole('listitem')
      .filter({ hasText: 'community' })
      .getByRole('checkbox')
      .check();
    const copy = page.waitForRequest(
      isApi('POST', `${repositoriesPath}${published.id}/copy_collection_version/`)
    );
    await dialog.getByRole('button', { name: 'Select' }).click();
    expect((await copy).postDataJSON()).toMatchObject({
      collection_versions: [tools.collection_version.pulp_href],
      destination_repositories: [community.pulp_href],
    });
    await expect(dialog).toBeHidden();
    expect(locations(mockDb)).toEqual([
      'acme.tools 1.0.0 @ community',
      'acme.tools 1.0.0 @ published',
    ]);
  });

  test('should deprecate and undeprecate a collection', async ({ page, mockDb }) => {
    seed(mockDb);
    const deprecated = () =>
      mockDb.get<HubCollectionVersion>(hubCollectionVersions, tools.id)?.is_deprecated;
    await page.goto(detailsUrl);
    await kebabActionAndConfirm(page, 'deprecate-collection');
    expect(deprecated()).toBe(true);

    await page.reload();
    await kebabActionAndConfirm(page, 'undeprecate-collection');
    expect(deprecated()).toBe(false);
  });
});
