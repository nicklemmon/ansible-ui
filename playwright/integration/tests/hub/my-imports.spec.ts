import type { MockDb } from '../../support/db';
import { buildHubCollectionVersion } from '../../support/factories/hub-collections';
import { buildHubCollectionImport, buildHubTask } from '../../support/factories/hub-imports';
import { buildHubNamespace } from '../../support/factories/hub-namespaces';
import { buildHubRepository } from '../../support/factories/hub-repositories';
import { expect, test } from '../../support/fixtures';
import { hubCollectionCollections } from '../../support/handlers/hub-collections';
import { hubImportCollections } from '../../support/handlers/hub-imports';
import { hubNamespaceCollections } from '../../support/handlers/hub-namespaces';
import { hubRepositoryCollections } from '../../support/handlers/hub-repositories';

const staging = buildHubRepository({ name: 'staging', pulp_labels: { pipeline: 'staging' } });

function seed(mockDb: MockDb) {
  mockDb.seed(hubNamespaceCollections.hubNamespaces, [
    buildHubNamespace({ id: 1, name: 'acme' }),
    buildHubNamespace({ id: 2, name: 'beta' }),
  ]);
  mockDb.seed(hubRepositoryCollections.hubRepositories, [staging]);
  mockDb.seed(hubCollectionCollections.hubCollectionVersions, [
    buildHubCollectionVersion({ namespace: 'acme', name: 'tools' }, staging),
  ]);
  mockDb.seed(hubImportCollections.hubCollectionImports, [
    buildHubCollectionImport({ namespace: 'acme', name: 'tools' }),
  ]);
}

test.describe('Hub my imports', () => {
  test('should open from a namespace and reset to the empty state', async ({ page, mockDb }) => {
    seed(mockDb);
    await page.goto('/content/namespaces');
    await page.locator('[data-cy="table-view"] button').click();
    await page
      .getByRole('row')
      .filter({ hasText: 'acme' })
      .getByTestId('actions-column-cell')
      .click();
    await page.getByRole('menuitem', { name: 'Imports' }).click();

    await expect(page.getByRole('heading', { name: 'My Imports' })).toBeVisible();
    await expect(page.locator('#namespace-selector')).toContainText('acme');

    await page.getByTestId('reset').click();
    await expect(page.getByText('No namespace selected.')).toBeVisible();
    await expect(page.getByText('No data')).toBeVisible();
    await expect(page.locator('#namespace-selector')).toContainText('Select namespace');
  });

  test('should show an import and its log', async ({ page, mockDb }) => {
    seed(mockDb);
    await page.goto('/content/my-imports?namespace=acme');
    const row = page.getByTestId('row-id-tools');
    await expect(row.locator('h4')).toContainText('tools v1.0.0');
    await expect(row).toContainText(/completed/i);
    await row.click();

    const log = page.getByTestId('import-log-content');
    await expect(log.locator('h3')).toContainText('acme.tools');
    await expect(log).toContainText('Completed');
    await expect(log).toContainText('1.0.0');
    await expect(log).toContainText('waiting for approval');
    await expect(page.getByTestId('import-console')).toContainText('Collection loading complete');
  });
});

test.describe('Hub task management', () => {
  test('should open a task and show its details', async ({ page, mockDb }) => {
    mockDb.seed(hubImportCollections.hubTasks, [
      buildHubTask({ name: 'pulp_ansible.app.tasks.collections.sync', index: 1 }),
      buildHubTask({ name: 'pulp_ansible.app.tasks.copy.move_collection', index: 2 }),
    ]);
    await page.goto('/content/administration/tasks');
    await expect(page.getByRole('heading', { name: 'Task Management' })).toBeVisible();
    await page
      .getByRole('row')
      .filter({ hasText: 'pulp_ansible.app.tasks.collections.sync' })
      .locator('[data-label="Name"]')
      .click();

    // The page title is the task's descriptive name.
    await expect(
      page.getByRole('heading', { name: 'pulp_ansible: Collection sync' })
    ).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Task detail' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Task groups' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Reserve resources' })).toBeVisible();
  });
});
