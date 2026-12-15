import type { Page } from '@playwright/test';
import type { MockDb } from '../../support/db';
import {
  buildHubCollectionVersion,
  type HubCollectionVersion,
} from '../../support/factories/hub-collections';
import { buildHubDistribution, buildHubRepository } from '../../support/factories/hub-repositories';
import { expect, test } from '../../support/fixtures';
import {
  hubCollectionCollections,
  hubSigningHandler,
} from '../../support/handlers/hub-collections';
import { hubRepositoryCollections } from '../../support/handlers/hub-repositories';

const { hubCollectionVersions } = hubCollectionCollections;
const { hubRepositories, hubDistributions } = hubRepositoryCollections;
const detailsUrl = '/content/collections/published/acme/tools/details';

const published = buildHubRepository({
  name: 'published',
  index: 2,
  pulp_labels: { pipeline: 'approved' },
});
const community = buildHubRepository({ name: 'community', index: 4 });

function seed(mockDb: MockDb, versions = ['1.0.0']) {
  mockDb.seed(hubRepositories, [published, community]);
  mockDb.seed(hubDistributions, [
    buildHubDistribution({ name: 'published', index: 2, repository: published.pulp_href }),
    buildHubDistribution({ name: 'community', index: 4, repository: community.pulp_href }),
  ]);
  mockDb.seed(
    hubCollectionVersions,
    versions.map((version, index) => ({
      ...buildHubCollectionVersion(
        { namespace: 'acme', name: 'tools', version, index: index + 1 },
        published
      ),
      is_highest: index === versions.length - 1,
    }))
  );
}

/** Each stored version as `version @ repository`, with `signed` when it is signed. */
const state = (mockDb: MockDb) =>
  mockDb
    .all<HubCollectionVersion>(hubCollectionVersions)
    .map(
      ({ collection_version: cv, repository, is_signed }) =>
        `${cv.version} @ ${repository.name}${is_signed ? ' signed' : ''}`
    )
    .sort();

async function confirm(page: Page) {
  const dialog = page.getByRole('dialog');
  await dialog.getByTestId('confirm').click();
  await dialog.getByTestId('submit').click();
  await dialog.getByRole('button', { name: 'Close' }).last().click();
  await expect(dialog).toBeHidden();
}

async function switchVersion(page: Page, version: string) {
  await page.getByTestId('version-selector').click();
  await page
    .getByRole('option')
    .filter({ hasText: new RegExp(`^${version.replace(/\./g, '\\.')}`) })
    .click();
  await page.waitForURL(new RegExp(`version=${version.replace(/\./g, '\\.')}`));
}

// Actions return to pages without revalidating them; deduping would show stale data.
test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    (window as unknown as Record<string, unknown>).__SWR_DEDUPING_INTERVAL__ = 0;
  });
});

test.describe('Hub collection signing', () => {
  test.use({ handlers: [hubSigningHandler] });

  test('should sign a collection from the details page', async ({ page, mockDb }) => {
    seed(mockDb);
    await page.goto(detailsUrl);
    await page.getByTestId('collection-detail-tab').click();
    await expect(page.getByTestId('signed-state')).toContainText('Unsigned');
    await page.getByTestId('actions-dropdown').click();
    await page.getByTestId('sign-collection').click();
    await confirm(page);
    expect(state(mockDb)).toEqual(['1.0.0 @ published signed']);
    // The page does not refetch after signing; the live test waits for a refresh.
    await page.reload();
    await page.getByTestId('collection-detail-tab').click();
    await expect(page.getByTestId('signed-state')).toContainText('Signed');
  });

  test('should sign only the selected version', async ({ page, mockDb }) => {
    seed(mockDb, ['1.0.0', '2.0.0']);
    await page.goto(detailsUrl);
    await page.getByTestId('collection-detail-tab').click();
    await switchVersion(page, '1.0.0');
    await page.getByTestId('actions-dropdown').click();
    await page.getByTestId('sign-version').click();
    await confirm(page);
    expect(state(mockDb)).toEqual(['1.0.0 @ published signed', '2.0.0 @ published']);
    await page.reload();
    await page.getByTestId('collection-detail-tab').click();
    await expect(page.getByTestId('signed-state')).toContainText('Signed');

    await switchVersion(page, '2.0.0');
    await expect(page.getByTestId('signed-state')).toContainText('Unsigned');
  });

  test('should sign a collection from the list view', async ({ page, mockDb }) => {
    seed(mockDb);
    await page.goto('/content/collections');
    await page.getByTestId('list-view').click();
    await expect(page.getByTestId('data-list-name')).toContainText('tools');
    await page.getByTestId('data-list-action').getByTestId('actions-dropdown').click();
    await page.getByTestId('sign-collection').click();
    await confirm(page);
    expect(state(mockDb)).toEqual(['1.0.0 @ published signed']);
  });
});

test.describe('Hub collection versions', () => {
  test('should delete the selected version after switching versions', async ({ page, mockDb }) => {
    seed(mockDb, ['1.0.0', '2.0.0']);
    await page.goto(detailsUrl);
    await page.getByTestId('collection-detail-tab').click();
    await switchVersion(page, '1.0.0');
    await page.getByTestId('actions-dropdown').click();
    await page.getByTestId('delete-version-from-repository').click();
    await confirm(page);
    await expect.poll(() => state(mockDb)).toEqual(['2.0.0 @ published']);
  });
});

test.describe('Hub collections list actions', () => {
  test('should copy a version to a repository from the list view', async ({ page, mockDb }) => {
    seed(mockDb);
    await page.goto('/content/collections');
    await expect(page.getByTestId('data-list-name')).toContainText('tools');
    await page.getByTestId('data-list-action').getByTestId('actions-dropdown').click();
    await page.getByTestId('copy-version-to-repositories').click();
    const dialog = page.getByRole('dialog');
    const table = dialog.getByTestId('hub-copy-to-repository-table');
    await table
      .getByRole('listitem')
      .filter({ hasText: 'community' })
      .getByRole('checkbox')
      .check();
    await dialog.getByRole('button', { name: 'Select' }).click();
    await expect(dialog).toBeHidden();
    expect(state(mockDb)).toEqual(['1.0.0 @ community', '1.0.0 @ published']);
  });

  test('should delete a collection from a repository in the table view', async ({
    page,
    mockDb,
  }) => {
    seed(mockDb);
    await page.goto('/content/collections');
    await page.getByTestId('table-view').click();
    const row = page.getByRole('row').filter({ hasText: 'tools' });
    await row.getByTestId('actions-dropdown').click();
    await page.getByTestId('delete-entire-collection-from-repository').click();
    await confirm(page);
    await expect.poll(() => state(mockDb)).toEqual([]);
  });
});
