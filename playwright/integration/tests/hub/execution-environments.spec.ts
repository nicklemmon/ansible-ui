import type { MockDb } from '../../support/db';
import {
  buildHubEeImage,
  buildHubExecutionEnvironment,
  type HubExecutionEnvironment,
} from '../../support/factories/hub-execution-environments';
import { buildHubRemoteRegistry } from '../../support/factories/hub-remote-registries';
import { expect, test } from '../../support/fixtures';
import { hubSigningHandler } from '../../support/handlers/hub-collections';
import { hubExecutionEnvironmentCollections } from '../../support/handlers/hub-execution-environments';
import { hubRemoteRegistryCollections } from '../../support/handlers/hub-remote-registries';

const { hubExecutionEnvironments, hubEeImages } = hubExecutionEnvironmentCollections;
const listUrl = '/content/execution-environments';

const quay = buildHubRemoteRegistry({ name: 'quay' });
const awxEe = buildHubExecutionEnvironment({ name: 'awx-ee', registry: quay.id });

function seed(mockDb: MockDb, environments: HubExecutionEnvironment[] = [awxEe]) {
  mockDb.seed(hubRemoteRegistryCollections.hubRemoteRegistries, [quay]);
  mockDb.seed(hubExecutionEnvironments, environments);
}

const stored = (mockDb: MockDb, name: string) =>
  mockDb.all<HubExecutionEnvironment>(hubExecutionEnvironments).find((ee) => ee.name === name);

// Forms return to pages without revalidating them, so within SWR's 2 s
// deduping window they would show stale data. The live suite turns deduping
// off the same way (`playwright/commands/setup.ts`).
test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    (window as unknown as Record<string, unknown>).__SWR_DEDUPING_INTERVAL__ = 0;
  });
});

test.describe('Hub execution environments', () => {
  test('should create, edit, and delete an execution environment', async ({ page, mockDb }) => {
    seed(mockDb, []);
    await page.goto(listUrl);
    await page.getByText('Create execution environment', { exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Create execution environment' })).toBeVisible();
    await page.getByTestId('name').fill('team-ee');
    await page.getByTestId('upstream-name').fill('acme/team-ee');
    await page.locator('#registry').click();
    await page.getByRole('option', { name: 'quay' }).click();
    await page.getByTestId('Submit').click();

    await page.getByRole('link', { name: 'team-ee', exact: true }).click();
    expect(stored(mockDb, 'team-ee')?.pulp.repository.remote).toMatchObject({
      upstream_name: 'acme/team-ee',
      registry: quay.id,
    });

    await page.getByTestId('edit-execution-environment').click();
    await page.getByTestId('description').fill('nice new description');
    await page.getByTestId('upstream-name').fill('pulp/pulp-fixtures/new');
    await page.getByTestId('Submit').click();
    await expect(page.getByTestId('description-column-cell')).toContainText('nice new description');
    expect(stored(mockDb, 'team-ee')?.pulp.repository.remote.upstream_name).toBe(
      'pulp/pulp-fixtures/new'
    );

    await page.getByTestId('actions-column-cell').getByTestId('actions-dropdown').click();
    await page.getByTestId('delete-execution-environment').click();
    await page.locator('#confirm').check();
    await page.getByRole('button', { name: 'Delete execution environments' }).click();
    await expect(page.getByText('Permanently delete execution environments')).toBeHidden();
    expect(stored(mockDb, 'team-ee')).toBeUndefined();
  });

  test('should add a README and then edit it', async ({ page, mockDb }) => {
    seed(mockDb);
    await page.goto(`${listUrl}/awx-ee`);
    const readme = page.getByTestId('readme');
    await page.getByRole('button', { name: 'Add' }).click();
    await readme.getByTestId('raw-markdown').fill('# Heading 1');
    await readme.getByText('Preview').click();
    await expect(readme.locator('h1')).toContainText('Heading 1');
    await readme.getByRole('button', { name: 'Save' }).click();
    await expect(readme.getByRole('button', { name: 'Edit' })).toBeVisible();
    expect(stored(mockDb, 'awx-ee')?.readme).toBe('# Heading 1');

    await readme.getByRole('button', { name: 'Edit' }).click();
    await readme.getByTestId('raw-markdown').fill('# Edited Heading 1\n**bold text**');
    await readme.getByText('Preview').click();
    await expect(readme.locator('strong')).toContainText('bold text');
    await readme.getByRole('button', { name: 'Save' }).click();
    await expect(readme.locator('h1')).toContainText('Edited Heading 1');
    expect(stored(mockDb, 'awx-ee')?.readme).toBe('# Edited Heading 1\n**bold text**');
  });

  test('should list images with their tags, layers, and size', async ({
    page,
    mockDb,
    browserName,
  }) => {
    seed(mockDb);
    const image = buildHubEeImage({ repository: 'awx-ee', tags: ['latest', '24.0.0'] });
    mockDb.seed(hubEeImages, [image]);
    // Only Chromium lets a test grant clipboard access.
    if (browserName === 'chromium') {
      await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
    }
    await page.goto(`${listUrl}/awx-ee`);
    await page.getByTestId('execution-environment-images-tab').click();

    const tags = page.getByTestId('tag-column-cell').first();
    await expect(tags).toContainText('latest');
    await expect(tags).toContainText('24.0.0');
    await expect(page.getByTestId('layers-column-cell').first()).toHaveText('2');
    await expect(page.getByTestId('size-column-cell').first()).toHaveText('3 MB');
    expect(
      decodeURIComponent(
        (await page
          .getByTestId('digest-column-cell')
          .first()
          .getByRole('link')
          .getAttribute('href')) ?? ''
      )
    ).toContain(image.digest);

    await page.getByRole('button', { name: 'Copy to clipboard' }).first().click();
    await expect(page.getByTestId('alert-toaster')).toBeVisible();
  });

  test('should show the tags each change added on the activity tab', async ({ page, mockDb }) => {
    seed(mockDb);
    mockDb.seed(hubEeImages, [buildHubEeImage({ repository: 'awx-ee', tags: ['latest'] })]);
    await page.goto(`${listUrl}/awx-ee`);
    await page.getByTestId('execution-environment-activity-tab').click();
    const table = page.getByTestId('activities-table');
    await expect(table.getByRole('columnheader', { name: 'Change' })).toBeVisible();
    await expect(table).toContainText('latest');
  });

  test('should show the empty activity state', async ({ page, mockDb }) => {
    seed(mockDb);
    await page.goto(`${listUrl}/awx-ee`);
    await page.getByTestId('execution-environment-activity-tab').click();
    await expect(page.getByText('No activities yet')).toBeVisible();
  });
});

test.describe('Hub execution environment signing', () => {
  test.use({ handlers: [hubSigningHandler] });

  test('should sign a synced execution environment', async ({ page, mockDb }) => {
    const synced = {
      ...awxEe,
      pulp: {
        ...awxEe.pulp,
        repository: {
          ...awxEe.pulp.repository,
          remote: { ...awxEe.pulp.repository.remote, last_sync_task: { state: 'completed' } },
        },
      },
    };
    seed(mockDb, [synced]);
    await page.goto(`${listUrl}/awx-ee/details`);
    await expect(page.getByText('Unsigned')).toBeVisible();
    await page.getByTestId('actions-dropdown').click();
    await page.getByRole('menuitem', { name: 'Sign execution environment' }).click();
    const modal = page.getByRole('dialog', { name: 'Sign environments' });
    await modal.getByTestId('confirm').check();
    await modal.getByRole('button', { name: 'Sign execution environments' }).click();
    await expect(modal).toBeHidden();
    expect(stored(mockDb, 'awx-ee')?.pulp.repository.sign_state).toBe('signed');
    await page.getByTestId('refresh').click();
    await expect(page.getByText('Signed', { exact: true })).toBeVisible();
  });
});
