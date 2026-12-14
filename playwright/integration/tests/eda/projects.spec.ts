import {
  buildActivation,
  buildEdaOrganization,
  buildEdaProject,
  type EdaProject,
} from '../../support/factories';
import { expect, test } from '../../support/fixtures';
import { collections } from '../../support/handlers/resources';
import { waitForBulkActionToClose } from '../../support/dialogs';

const restartAlert =
  'The following Rulebook Activations are configured to restart on project sync.';

test.describe('EDA projects list', () => {
  test('should edit a project name from its row action', async ({ page, mockDb }) => {
    mockDb.seed(collections.edaProjects, [buildEdaProject({ id: 1, name: 'Event rules' })]);
    await page.goto('/decisions/projects');

    const row = page.getByRole('row').filter({ hasText: 'Event rules' });
    await row.getByRole('button', { name: 'Edit project' }).click();
    await expect(page.getByRole('heading', { name: 'Edit Event rules' })).toBeVisible();
    await page.getByRole('textbox', { name: 'Name', exact: true }).fill('Event rules - edited');
    await page.getByRole('button', { name: 'Save project', exact: true }).click();

    await expect(page.getByTestId('page-title')).toHaveText('Event rules - edited');
    await expect(page.getByTestId('name')).toHaveText('Event rules - edited');
    expect(mockDb.get<EdaProject>(collections.edaProjects, 1)).toMatchObject({
      name: 'Event rules - edited',
    });
  });

  test('should bulk delete selected projects', async ({ page, mockDb }) => {
    mockDb.seed(collections.edaProjects, [
      buildEdaProject({ id: 1, name: 'Keep me' }),
      buildEdaProject({ id: 2, name: 'Obsolete A' }),
      buildEdaProject({ id: 3, name: 'Obsolete B' }),
    ]);
    await page.goto('/decisions/projects');

    for (const name of ['Obsolete A', 'Obsolete B']) {
      await page
        .getByRole('row')
        .filter({ hasText: name })
        .getByRole('checkbox', { name: 'Select row' })
        .check();
    }
    await page.getByRole('button', { name: 'toolbar actions' }).click();
    await page.getByRole('menuitem', { name: 'Delete projects' }).click();

    const dialog = page.getByRole('dialog');
    await dialog.getByRole('checkbox', { name: /Yes, I confirm/ }).check();
    await dialog.getByRole('button', { name: 'Delete projects', exact: true }).click();
    // The progress dialog closes itself after a successful delete.
    await expect(dialog).toBeHidden();

    await expect(page.getByRole('link', { name: 'Obsolete A' })).toBeHidden();
    await expect(page.getByRole('link', { name: 'Obsolete B' })).toBeHidden();
    await expect(page.getByRole('link', { name: 'Keep me' })).toBeVisible();
    expect(mockDb.all<EdaProject>(collections.edaProjects).map((p) => p.name)).toEqual(['Keep me']);
  });

  test('should hide the row sync action while a sync is pending or running', async ({
    page,
    mockDb,
  }) => {
    mockDb.seed(collections.edaProjects, [
      buildEdaProject({ id: 1, name: 'Synced', import_state: 'completed' }),
      buildEdaProject({ id: 2, name: 'Queued', import_state: 'pending' }),
      buildEdaProject({ id: 3, name: 'Importing', import_state: 'running' }),
    ]);
    await page.goto('/decisions/projects');

    const row = (name: string) => page.getByRole('row').filter({ hasText: name });
    await expect(row('Synced').getByRole('button', { name: 'Sync project' })).toBeVisible();
    await expect(row('Queued').getByRole('button', { name: 'Edit project' })).toBeVisible();
    await expect(row('Queued').getByRole('button', { name: 'Sync project' })).toBeHidden();
    await expect(row('Importing').getByRole('button', { name: 'Edit project' })).toBeVisible();
    await expect(row('Importing').getByRole('button', { name: 'Sync project' })).toBeHidden();
  });

  test('should sync a project after confirmation and hide the sync action', async ({
    page,
    mockDb,
  }) => {
    mockDb.seed(collections.edaProjects, [buildEdaProject({ id: 1, name: 'Event rules' })]);
    await page.goto('/decisions/projects');

    const row = page.getByRole('row').filter({ hasText: 'Event rules' });
    await row.getByRole('button', { name: 'Sync project' }).click();

    const dialog = page.getByRole('dialog');
    await expect(dialog).toContainText('Sync project Event rules');
    await expect(dialog).not.toContainText(restartAlert);
    await dialog.getByRole('checkbox', { name: /Yes, I confirm/ }).check();
    await dialog.getByRole('button', { name: 'Sync projects', exact: true }).click();
    await waitForBulkActionToClose(page);

    // The list refreshes with the queued import, which hides the sync action.
    await expect(row.getByText('Pending')).toBeVisible();
    await expect(row.getByRole('button', { name: 'Edit project' })).toBeVisible();
    await expect(row.getByRole('button', { name: 'Sync project' })).toBeHidden();
    expect(mockDb.get<EdaProject>(collections.edaProjects, 1)).toMatchObject({
      import_state: 'pending',
    });
  });

  test('should warn about activations that restart on project sync', async ({ page, mockDb }) => {
    mockDb.seed(collections.edaProjects, [buildEdaProject({ id: 1, name: 'Event rules' })]);
    mockDb.seed(collections.edaActivations, [
      buildActivation({
        id: 11,
        name: 'Restarts B',
        project_id: 1,
        restart_on_project_update: true,
      }),
      buildActivation({
        id: 12,
        name: 'Restarts A',
        project_id: 1,
        restart_on_project_update: true,
      }),
      buildActivation({ id: 13, name: 'Stays put', project_id: 1 }),
      buildActivation({
        id: 14,
        name: 'Other project',
        project_id: 2,
        restart_on_project_update: true,
      }),
    ]);
    await page.goto('/decisions/projects');

    await page
      .getByRole('row')
      .filter({ hasText: 'Event rules' })
      .getByRole('button', { name: 'Sync project' })
      .click();

    const dialog = page.getByRole('dialog');
    await expect(dialog).toContainText(restartAlert);
    // Only this project's restarting activations are listed, sorted by name.
    await expect(dialog).toContainText('Restarts A, Restarts B');
    await expect(dialog).not.toContainText('Stays put');
    await expect(dialog).not.toContainText('Other project');

    await dialog.getByRole('button', { name: 'Cancel' }).click();
    await expect(dialog).toBeHidden();
    expect(mockDb.get<EdaProject>(collections.edaProjects, 1)).toMatchObject({
      import_state: 'completed',
    });
  });
});

test.describe('EDA project details', () => {
  test('should edit a project from its details page', async ({ page, mockDb }) => {
    mockDb.seed(collections.edaProjects, [buildEdaProject({ id: 1, name: 'Event rules' })]);
    await page.goto('/decisions/projects/1/details');

    await page.getByTestId('edit-project').click();
    await expect(
      page.getByRole('heading', { name: 'Edit Event rules', exact: true })
    ).toBeVisible();
    await page.getByRole('textbox', { name: 'Name', exact: true }).fill('Event rules edited');
    await page.getByRole('button', { name: 'Save project', exact: true }).click();

    await expect(page.getByTestId('page-title')).toHaveText('Event rules edited');
    await expect(page.getByTestId('name')).toHaveText('Event rules edited');
    expect(mockDb.get<EdaProject>(collections.edaProjects, 1)).toMatchObject({
      name: 'Event rules edited',
    });
  });

  test('should delete a project from its details page', async ({ page, mockDb }) => {
    mockDb.seed(collections.edaProjects, [buildEdaProject({ id: 1, name: 'Event rules' })]);
    await page.goto('/decisions/projects/1/details');
    await expect(page.getByTestId('page-title')).toHaveText('Event rules');

    await page.getByRole('button', { name: 'kebab dropdown toggle' }).click();
    await page.getByRole('menuitem', { name: 'Delete project' }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByRole('checkbox', { name: /Yes, I confirm/ }).check();
    await dialog.getByRole('button', { name: 'Delete projects', exact: true }).click();

    await expect(page.getByTestId('page-title')).toHaveText('Projects');
    expect(mockDb.get(collections.edaProjects, 1)).toBeUndefined();
  });

  test('should not list update revision on launch when it is disabled', async ({
    page,
    mockDb,
  }) => {
    mockDb.seed(collections.edaProjects, [buildEdaProject({ id: 1, name: 'Event rules' })]);
    await page.goto('/decisions/projects/1/details');

    await expect(page.getByTestId('page-title')).toHaveText('Event rules');
    await expect(page.getByText('Verify SSL')).toBeVisible();
    await expect(page.getByText('Update revision on launch')).toBeHidden();
    await expect(page.getByText('0 seconds')).toBeVisible();
  });
});

test.describe('EDA project form', () => {
  test('should create a project and show its details', async ({ page, mockDb }) => {
    mockDb.seed(collections.edaOrganizations, [buildEdaOrganization({ id: 1 })]);

    await page.goto('/decisions/projects/create');

    await page.getByRole('textbox', { name: 'Name' }).fill('Event rules');
    await page.getByRole('button', { name: 'Organization' }).click();
    await page.getByRole('option', { name: 'Default' }).click();
    await page
      .getByRole('textbox', { name: 'Source control URL' })
      .fill('https://github.com/example/rules');
    await page.getByRole('button', { name: 'Create project' }).click();

    await expect(page.getByRole('heading', { level: 1, name: 'Event rules' })).toBeVisible();
    expect(mockDb.all(collections.edaProjects)).toEqual([
      expect.objectContaining({ name: 'Event rules', url: 'https://github.com/example/rules' }),
    ]);
  });

  test('should create a project that updates its revision on launch', async ({ page, mockDb }) => {
    mockDb.seed(collections.edaOrganizations, [buildEdaOrganization({ id: 1 })]);
    await page.goto('/decisions/projects/create');

    await page.getByRole('textbox', { name: 'Name', exact: true }).fill('Event rules');
    await page.getByRole('textbox', { name: 'Description' }).fill('Updates on launch');
    await page
      .getByRole('textbox', { name: 'Source control URL' })
      .fill('https://github.com/example/rules');
    await page.getByRole('button', { name: 'Organization' }).click();
    await page.getByRole('option', { name: 'Default' }).click();

    const updateOnLaunch = page.getByRole('checkbox', { name: 'Update revision on launch' });
    await expect(updateOnLaunch).not.toBeChecked();
    await updateOnLaunch.check();
    await expect(page.getByText('Option Details')).toBeVisible();
    const cacheTimeout = page.getByRole('spinbutton', { name: 'Cache Timeout' });
    await expect(cacheTimeout).toHaveValue('0');
    await cacheTimeout.fill('300');
    await page.getByRole('button', { name: 'Create project' }).click();

    await expect(page.getByRole('heading', { level: 1, name: 'Event rules' })).toBeVisible();
    await expect(page.getByText('Update revision on launch')).toBeVisible();
    await expect(page.getByText('Cache timeout')).toBeVisible();
    await expect(page.getByText('300 seconds')).toBeVisible();
    expect(mockDb.all(collections.edaProjects)).toEqual([
      expect.objectContaining({ update_revision_on_launch: true, scm_update_cache_timeout: 300 }),
    ]);
  });

  test('should show the cache timeout only while update revision on launch is checked', async ({
    page,
  }) => {
    await page.goto('/decisions/projects/create');

    const updateOnLaunch = page.getByRole('checkbox', { name: 'Update revision on launch' });
    const cacheTimeout = page.getByRole('spinbutton', { name: 'Cache Timeout' });
    await expect(updateOnLaunch).not.toBeChecked();
    await expect(cacheTimeout).toBeHidden();
    await expect(page.getByText('Option Details')).toBeHidden();

    await updateOnLaunch.check();
    await expect(page.getByText('Option Details')).toBeVisible();
    await expect(cacheTimeout).toBeVisible();

    await updateOnLaunch.uncheck();
    await expect(cacheTimeout).toBeHidden();
    await expect(page.getByText('Option Details')).toBeHidden();
  });

  test('should enable update revision on launch when editing a project', async ({
    page,
    mockDb,
  }) => {
    mockDb.seed(collections.edaProjects, [buildEdaProject({ id: 1, name: 'Event rules' })]);
    await page.goto('/decisions/projects/edit/1');

    const updateOnLaunch = page.getByRole('checkbox', { name: 'Update revision on launch' });
    await expect(updateOnLaunch).not.toBeChecked();
    await updateOnLaunch.check();
    await page.getByRole('spinbutton', { name: 'Cache Timeout' }).fill('600');
    await page.getByRole('button', { name: 'Save project', exact: true }).click();

    await expect(page.getByRole('heading', { level: 1, name: 'Event rules' })).toBeVisible();
    await expect(page.getByText('Update revision on launch')).toBeVisible();
    await expect(page.getByText('Cache timeout')).toBeVisible();
    await expect(page.getByText('600 seconds')).toBeVisible();
    expect(mockDb.get<EdaProject>(collections.edaProjects, 1)).toMatchObject({
      update_revision_on_launch: true,
      scm_update_cache_timeout: 600,
    });
  });

  test('should load the saved cache timeout into the edit form', async ({ page, mockDb }) => {
    mockDb.seed(collections.edaProjects, [
      buildEdaProject({
        id: 1,
        name: 'Event rules',
        update_revision_on_launch: true,
        scm_update_cache_timeout: 120,
      }),
    ]);
    await page.goto('/decisions/projects/edit/1');

    await expect(page.getByRole('heading', { name: 'Edit Event rules' })).toBeVisible();
    await expect(page.getByRole('checkbox', { name: 'Update revision on launch' })).toBeChecked();
    await expect(page.getByRole('spinbutton', { name: 'Cache Timeout' })).toHaveValue('120');
  });
});
