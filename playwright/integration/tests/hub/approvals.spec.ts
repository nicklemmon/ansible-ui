import type { MockDb } from '../../support/db';
import {
  buildHubCollectionVersion,
  type HubCollectionVersion,
} from '../../support/factories/hub-collections';
import { buildHubRepository } from '../../support/factories/hub-repositories';
import { expect, test } from '../../support/fixtures';
import { hubCollectionCollections } from '../../support/handlers/hub-collections';
import { hubRepositoryCollections } from '../../support/handlers/hub-repositories';

const { hubCollectionVersions } = hubCollectionCollections;
const approvalsUrl = '/content/administration/approvals';
const repositoriesPath = '/api/galaxy/pulp/api/v3/repositories/ansible/ansible/';

const staging = buildHubRepository({
  name: 'staging',
  index: 1,
  pulp_labels: { pipeline: 'staging' },
});
const published = buildHubRepository({
  name: 'published',
  index: 2,
  pulp_labels: { pipeline: 'approved' },
});
const rejected = buildHubRepository({
  name: 'rejected',
  index: 3,
  pulp_labels: { pipeline: 'rejected' },
});
const pending = buildHubCollectionVersion({ namespace: 'acme', name: 'tools' }, staging);

function seed(mockDb: MockDb) {
  mockDb.seed(hubRepositoryCollections.hubRepositories, [staging, published, rejected]);
  mockDb.seed(hubCollectionVersions, [pending]);
}

const repositoriesOf = (mockDb: MockDb) =>
  mockDb.all<HubCollectionVersion>(hubCollectionVersions).map((item) => item.repository.name);

const isApi =
  (method: string, pathname: string) => (request: { method(): string; url(): string }) =>
    request.method() === method && new URL(request.url()).pathname === pathname;

test.describe('Hub collection approvals', () => {
  test('should approve a collection into the approved repository', async ({ page, mockDb }) => {
    seed(mockDb);
    await page.goto(approvalsUrl);
    const row = page.getByRole('row').filter({ hasText: 'tools' });
    await expect(row).toContainText('Needs review');
    await row.getByRole('button', { name: 'Approve collection' }).click();

    const dialog = page.getByRole('dialog');
    await dialog.getByRole('checkbox').check();
    const move = page.waitForRequest(
      isApi('POST', `${repositoriesPath}${staging.id}/move_collection_version/`)
    );
    await dialog.getByTestId('submit').click();
    expect((await move).postDataJSON()).toMatchObject({
      collection_versions: [pending.collection_version.pulp_href],
      destination_repositories: [published.pulp_href],
    });
    await expect(dialog).toBeHidden();
    // The list shows collections that need review, so the approved one leaves it.
    await expect(row).toBeHidden();
    expect(repositoriesOf(mockDb)).toEqual(['published']);
  });

  test('should reject a collection', async ({ page, mockDb }) => {
    seed(mockDb);
    await page.goto(approvalsUrl);
    const row = page.getByRole('row').filter({ hasText: 'tools' });
    await row.getByRole('button', { name: 'Reject collection' }).click();

    const dialog = page.getByRole('dialog');
    await dialog.getByRole('checkbox').check();
    const move = page.waitForRequest(
      isApi('POST', `${repositoriesPath}${staging.id}/move_collection_version/`)
    );
    await dialog.getByTestId('submit').click();
    expect((await move).postDataJSON()).toMatchObject({
      destination_repositories: [rejected.pulp_href],
    });
    await expect(dialog).toBeHidden();
    expect(repositoriesOf(mockDb)).toEqual(['rejected']);

    await page
      .getByTestId('page-toolbar')
      .getByRole('button', { name: 'Clear all filters' })
      .click();
    await expect(page.getByRole('row').filter({ hasText: 'tools' })).toContainText('Rejected');
  });
});
