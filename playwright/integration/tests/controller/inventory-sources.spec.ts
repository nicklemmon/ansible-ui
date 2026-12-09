import { buildInventory } from '../../support/factories';
import {
  buildInventorySource,
  buildProject,
  buildSchedule,
  buildSlackNotificationTemplate,
  inventorySourceSummary,
  type ControllerInventorySource,
} from '../../support/factories/controller-inventories';
import { expect, test } from '../../support/fixtures';
import {
  inventoryCollections,
  inventoryPageHandlers,
} from '../../support/handlers/controller-inventories';
import { collections } from '../../support/handlers/resources';
import { apiRequest, confirmDelete, inventoryUrl } from './inventory-helpers';

const {
  controllerInventorySources,
  controllerInventorySourceNotifiers,
  controllerNotificationTemplates,
  controllerProjectInventoryFiles,
  controllerProjects,
  controllerSchedules,
} = inventoryCollections;

const inventory = buildInventory({ id: 1, name: 'Lab' });
const project = buildProject({ id: 2, name: 'Demo Project' });
const sourceUrl = (id: number, tab = 'details') =>
  `${inventoryUrl(1, 'inventory', 'sources')}/${id}/${tab}`;

test.beforeEach(({ network, mockDb }) => {
  network.use(...inventoryPageHandlers(mockDb));
  mockDb.seed(collections.controllerInventories, [inventory]);
  mockDb.seed(controllerProjects, [project]);
  mockDb.seed(controllerInventorySources, [
    buildInventorySource({
      id: 3,
      name: 'Lab source',
      inventory: 1,
      source_project: 2,
      summary_fields: inventorySourceSummary(inventory, project),
    }),
  ]);
});

test.describe('Inventory sources', () => {
  test('should edit a source from the Sources tab', async ({ page, mockDb }) => {
    mockDb.seed(controllerProjectInventoryFiles, [
      { id: 2, files: ['inventories/hello_world.yml', 'inventories/staging.yml'] },
    ]);
    await page.goto(inventoryUrl(1, 'inventory', 'sources'));

    await page
      .getByRole('row')
      .filter({ hasText: 'Lab source' })
      .getByRole('button', { name: 'Edit inventory source' })
      .click();
    await expect(
      page.getByRole('heading', { level: 1, name: 'Edit Lab source', exact: true })
    ).toBeVisible();
    await page.getByRole('textbox', { name: 'Description' }).fill('mock description');
    await page.getByRole('button', { name: 'Clear input value' }).click();
    await page.getByPlaceholder('Select inventory path').fill('hello_world');
    await page.getByRole('option', { name: 'inventories/hello_world.yml' }).click();
    await page.getByRole('checkbox', { name: 'Overwrite', exact: true }).check();

    const save = apiRequest(page, 'PATCH', '/api/controller/v2/inventory_sources/3/');
    await page.getByRole('button', { name: 'Save source' }).click();

    expect((await save).postDataJSON()).toMatchObject({
      description: 'mock description',
      source: 'scm',
      source_project: 2,
      source_path: 'inventories/hello_world.yml',
      overwrite: true,
      inventory: 1,
    });
    await expect(
      page.getByRole('heading', { level: 1, name: 'Lab source', exact: true })
    ).toBeVisible();
    await expect(page.getByText('mock description')).toBeVisible();
    await expect(page.getByText('inventories/hello_world.yml')).toBeVisible();
    await expect(page.getByText('Overwrite', { exact: true })).toBeVisible();
    expect(mockDb.get<ControllerInventorySource>(controllerInventorySources, 3)).toMatchObject({
      source_path: 'inventories/hello_world.yml',
      overwrite: true,
    });
  });

  test('should create an Amazon EC2 source', async ({ page, mockDb }) => {
    mockDb.seed(controllerInventorySources, []);
    await page.goto(inventoryUrl(1, 'inventory', 'sources'));

    await page.getByRole('link', { name: 'Create source' }).click();
    await page.getByRole('textbox', { name: 'Name' }).fill('Cloud hosts');
    await page.getByRole('button', { name: 'Select source' }).click();
    await page.getByRole('option', { name: 'Amazon EC2' }).click();
    const create = apiRequest(page, 'POST', '/api/controller/v2/inventory_sources/');
    await page.getByRole('button', { name: 'Create source' }).click();

    expect((await create).postDataJSON()).toMatchObject({
      name: 'Cloud hosts',
      source: 'ec2',
      inventory: 1,
    });
    await expect(
      page.getByRole('heading', { level: 1, name: 'Cloud hosts', exact: true })
    ).toBeVisible();
    await expect(page.getByText('Amazon EC2')).toBeVisible();
    expect(mockDb.all(controllerInventorySources)).toEqual([
      expect.objectContaining({ name: 'Cloud hosts', source: 'ec2', inventory: 1 }),
    ]);
  });

  test('should delete a schedule of a source', async ({ page, mockDb }) => {
    mockDb.seed(controllerSchedules, [
      buildSchedule({ id: 4, name: 'Nightly sync', unified_job_template: 3 }),
    ]);
    await page.goto(sourceUrl(3, 'schedules'));

    await page
      .getByRole('row')
      .filter({ hasText: 'Nightly sync' })
      .getByRole('button', { name: 'kebab dropdown toggle' })
      .click();
    await page.getByRole('menuitem', { name: 'Delete schedule' }).click();
    await confirmDelete(page, /^Delete schedule/);

    await expect(page.getByText('Nightly sync')).toBeHidden();
    expect(mockDb.all(controllerSchedules)).toEqual([]);
  });

  for (const { event, label } of [
    { event: 'started', label: 'start' },
    { event: 'success', label: 'success' },
    { event: 'error', label: 'failure' },
  ] as const) {
    test(`should enable a notifier on ${label} for a source`, async ({ page, mockDb }) => {
      mockDb.seed(controllerNotificationTemplates, [
        buildSlackNotificationTemplate({ id: 6, name: 'Ops Slack' }),
      ]);
      await page.goto(sourceUrl(3, 'notifications'));

      const row = page.getByRole('row').filter({ hasText: 'Ops Slack' });
      const toggle = row.getByRole('switch', { name: `Click to enable ${label}` });
      const enable = apiRequest(
        page,
        'POST',
        `/api/controller/v2/inventory_sources/3/notification_templates_${event}/`
      );
      await toggle.click();

      expect((await enable).postDataJSON()).toEqual({ id: 6 });
      await expect(row.getByRole('switch', { name: `Click to disable ${label}` })).toBeChecked();
      expect(mockDb.all(controllerInventorySourceNotifiers)).toEqual([
        expect.objectContaining({ source: 3, notifier: 6, event }),
      ]);
    });
  }
});
