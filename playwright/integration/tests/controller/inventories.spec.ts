import {
  buildControllerOrganization,
  buildInventory,
  type ControllerInventory,
} from '../../support/factories';
import {
  buildConstructedInventory,
  buildInstanceGroup,
} from '../../support/factories/controller-inventories';
import { expect, test } from '../../support/fixtures';
import {
  inventoryCollections,
  inventoryPageHandlers,
} from '../../support/handlers/controller-inventories';
import { collections } from '../../support/handlers/resources';
import {
  apiRequest,
  confirmDelete,
  fillCodeEditor,
  inventoriesUrl,
  inventoryUrl,
} from './inventory-helpers';

const listUrl = inventoriesUrl;

test.beforeEach(async ({ page, network, mockDb }) => {
  network.use(...inventoryPageHandlers(mockDb));
  // Saving an inventory navigates to its details without revalidating it, so
  // within SWR's 2 s deduping window the page shows the old values. The live
  // suite turns deduping off the same way (`playwright/commands/setup.ts`).
  await page.addInitScript(() => {
    (window as unknown as Record<string, unknown>).__SWR_DEDUPING_INTERVAL__ = 0;
  });
});

test.describe('Inventories', () => {
  test('should list inventories', async ({ page, mockDb }) => {
    mockDb.seed(collections.controllerInventories, [
      buildInventory({ id: 1, name: 'Production' }),
      buildInventory({ id: 2, name: 'Staging' }),
    ]);

    await page.goto(listUrl);

    await expect(
      page.getByRole('heading', { level: 1, name: 'Inventories', exact: true })
    ).toBeVisible();
    await expect(page.getByRole('link', { name: 'Production' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Staging' })).toBeVisible();
  });

  test('should show inventory details', async ({ page, mockDb }) => {
    mockDb.seed(collections.controllerInventories, [
      buildInventory({ id: 3, name: 'Edge sites', description: 'Retail stores' }),
    ]);

    await page.goto(inventoryUrl(3));

    await expect(
      page.getByRole('heading', { level: 1, name: 'Edge sites', exact: true })
    ).toBeVisible();
    await expect(page.getByText('Retail stores')).toBeVisible();
  });

  test('should create an inventory and show its details', async ({ page, mockDb }) => {
    mockDb.seed(collections.controllerOrganizations, [buildControllerOrganization({ id: 1 })]);

    await page.goto(`${listUrl}/inventory/create`);

    await page.getByRole('textbox', { name: 'Name' }).fill('Lab hosts');
    await page.getByRole('button', { name: 'Organization' }).click();
    await page.getByRole('option', { name: 'Default' }).click();
    await page.getByRole('button', { name: 'Create inventory' }).click();

    await expect(
      page.getByRole('heading', { level: 1, name: 'Lab hosts', exact: true })
    ).toBeVisible();
    expect(mockDb.all(collections.controllerInventories)).toEqual([
      expect.objectContaining({ name: 'Lab hosts', organization: 1 }),
    ]);
  });

  test('should create an inventory with all fields and delete it from its details', async ({
    page,
    mockDb,
  }) => {
    mockDb.seed(collections.controllerOrganizations, [buildControllerOrganization({ id: 1 })]);
    mockDb.seed(inventoryCollections.controllerInstanceGroups, [
      buildInstanceGroup({ id: 5, name: 'Edge group' }),
    ]);
    await page.goto(`${listUrl}/inventory/create`);

    await page.getByRole('textbox', { name: 'Name' }).fill('Edge hosts');
    await page.getByRole('textbox', { name: 'Description' }).fill('Hosts at the edge');
    await page.getByRole('button', { name: 'Organization' }).click();
    await page.getByRole('option', { name: 'Default' }).click();
    await page.getByLabel('Instance groups').click();
    await page.getByRole('textbox', { name: 'Search input' }).fill('Edge');
    await page.getByRole('menuitem', { name: 'Edge group' }).click();
    await page.getByPlaceholder('Select or create labels').fill('edge');
    await page.getByRole('option', { name: 'Create "edge"' }).click();
    await page.getByRole('textbox', { name: 'Policy enforcement' }).fill('test/opa');
    await fillCodeEditor(page, 'test_var: test_value');
    await page.getByRole('checkbox', { name: 'Prevent instance group fallback' }).check();

    const create = apiRequest(page, 'POST', '/api/controller/v2/inventories/');
    const instanceGroup = apiRequest(page, 'POST', /\/inventories\/\d+\/instance_groups\/$/);
    const label = apiRequest(page, 'POST', /\/inventories\/\d+\/labels\/$/);
    await page.getByRole('button', { name: 'Create inventory' }).click();

    expect((await create).postDataJSON()).toMatchObject({
      name: 'Edge hosts',
      description: 'Hosts at the edge',
      organization: 1,
      opa_query_path: 'test/opa',
      variables: 'test_var: test_value',
      prevent_instance_group_fallback: true,
    });
    expect((await instanceGroup).postDataJSON()).toEqual({ id: 5 });
    expect((await label).postDataJSON()).toEqual({ name: 'edge', organization: 1 });

    await expect(
      page.getByRole('heading', { level: 1, name: 'Edge hosts', exact: true })
    ).toBeVisible();
    await expect(page.getByText('Hosts at the edge')).toBeVisible();
    await expect(page.getByText('test/opa')).toBeVisible();
    await expect(page.getByRole('link', { name: 'Edge group' })).toBeVisible();
    await expect(page.getByText('edge', { exact: true })).toBeVisible();
    await expect(page.getByText('Prevent instance group fallback')).toBeVisible();

    await page.getByRole('button', { name: 'kebab dropdown toggle' }).click();
    await page.getByRole('menuitem', { name: 'Delete inventory' }).click();
    await confirmDelete(page, /^Delete inventor/);

    await expect(
      page.getByRole('heading', { level: 1, name: 'Inventories', exact: true })
    ).toBeVisible();
    expect(mockDb.all(collections.controllerInventories)).toEqual([]);
  });

  test('should edit an inventory from its details and from the list', async ({ page, mockDb }) => {
    mockDb.seed(collections.controllerOrganizations, [buildControllerOrganization({ id: 1 })]);
    mockDb.seed(collections.controllerInventories, [buildInventory({ id: 7, name: 'Lab' })]);
    await page.goto(inventoryUrl(7));

    await page.getByRole('button', { name: 'Edit inventory' }).click();
    await expect(
      page.getByRole('heading', { level: 1, name: 'Edit Lab', exact: true })
    ).toBeVisible();
    await fillCodeEditor(page, 'test_var: edited');
    const variables = apiRequest(page, 'PATCH', '/api/controller/v2/inventories/7/');
    await page.getByRole('button', { name: 'Save inventory' }).click();

    expect((await variables).postDataJSON()).toMatchObject({ variables: 'test_var: edited' });
    await expect(page.getByRole('heading', { level: 1, name: 'Lab', exact: true })).toBeVisible();
    expect(mockDb.get<ControllerInventory>(collections.controllerInventories, 7)?.variables).toBe(
      'test_var: edited'
    );

    await page.getByRole('tab', { name: 'Back to Inventories' }).click();
    await page
      .getByRole('row')
      .filter({ hasText: 'Lab' })
      .getByRole('button', { name: 'Edit inventory' })
      .click();
    await page.getByRole('textbox', { name: 'Name' }).fill('Lab renamed');
    const rename = apiRequest(page, 'PATCH', '/api/controller/v2/inventories/7/');
    await page.getByRole('button', { name: 'Save inventory' }).click();

    expect((await rename).postDataJSON()).toMatchObject({ name: 'Lab renamed' });
    await expect(
      page.getByRole('heading', { level: 1, name: 'Lab renamed', exact: true })
    ).toBeVisible();
  });

  test('should duplicate an inventory from its details and the list, then bulk delete', async ({
    page,
    mockDb,
  }) => {
    mockDb.seed(collections.controllerInventories, [buildInventory({ id: 8, name: 'Golden' })]);
    await page.goto(inventoryUrl(8));

    const copy = apiRequest(page, 'POST', '/api/controller/v2/inventories/8/copy/');
    await page.getByRole('button', { name: 'kebab dropdown toggle' }).click();
    await page.getByRole('menuitem', { name: 'Duplicate inventory' }).click();
    expect((await copy).postDataJSON()).toEqual({
      name: expect.stringMatching(/^Golden @ /) as unknown,
    });
    await expect(page.getByText('Golden duplicated.')).toBeVisible();

    await page.getByRole('tab', { name: 'Back to Inventories' }).click();
    await expect(page.getByRole('link', { name: /^Golden @ / })).toBeVisible();
    const row = page.getByRole('row').filter({
      has: page.getByRole('link', { name: 'Golden', exact: true }),
    });
    await row.getByRole('button', { name: 'kebab dropdown toggle' }).click();
    await page.getByRole('menuitem', { name: 'Duplicate inventory' }).click();
    await expect(page.getByRole('link', { name: /^Golden @ / })).toHaveCount(2);
    expect(mockDb.all(collections.controllerInventories)).toHaveLength(3);

    await page.getByRole('checkbox', { name: 'Select all' }).check();
    await page.getByRole('button', { name: 'toolbar actions' }).click();
    await page.getByRole('menuitem', { name: 'Delete inventories' }).click();
    await confirmDelete(page, 'Delete inventories');

    await expect(page.getByRole('link', { name: 'Golden', exact: true })).toBeHidden();
    expect(mockDb.all(collections.controllerInventories)).toEqual([]);
  });

  test('should delete an inventory from its row actions', async ({ page, mockDb }) => {
    mockDb.seed(collections.controllerInventories, [
      buildInventory({ id: 9, name: 'Keep me' }),
      buildInventory({ id: 10, name: 'Obsolete' }),
    ]);
    await page.goto(listUrl);

    await page
      .getByRole('row')
      .filter({ hasText: 'Obsolete' })
      .getByRole('button', { name: 'kebab dropdown toggle' })
      .click();
    await page.getByRole('menuitem', { name: 'Delete inventory' }).click();
    await confirmDelete(page, /^Delete inventor/);

    await expect(page.getByRole('link', { name: 'Keep me' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Obsolete' })).toBeHidden();
    expect(
      mockDb.all<ControllerInventory>(collections.controllerInventories).map((i) => i.id)
    ).toEqual([9]);
  });
});

test.describe('Smart inventories', () => {
  test('should create, edit, and delete a smart inventory', async ({ page, mockDb }) => {
    mockDb.seed(collections.controllerOrganizations, [buildControllerOrganization({ id: 1 })]);
    await page.goto(listUrl);

    // Accessibility gap: the create menu toggle is named "dropdown toggle", not "Create inventory".
    await page.getByRole('button', { name: 'dropdown toggle' }).click();
    await page.getByRole('menuitem', { name: 'Create smart inventory' }).click();
    await page.getByRole('textbox', { name: 'Name' }).fill('Smart hosts');
    await page.getByRole('textbox', { name: 'Description' }).fill('description');
    await page.getByRole('textbox', { name: 'Smart host filter' }).fill('name=host1');
    await page.getByRole('button', { name: 'Organization' }).click();
    await page.getByRole('option', { name: 'Default' }).click();
    const create = apiRequest(page, 'POST', '/api/controller/v2/inventories/');
    await page.getByRole('button', { name: 'Create inventory' }).click();

    expect((await create).postDataJSON()).toMatchObject({
      kind: 'smart',
      name: 'Smart hosts',
      description: 'description',
      host_filter: 'name=host1',
      organization: 1,
    });
    await expect(
      page.getByRole('heading', { level: 1, name: 'Smart hosts', exact: true })
    ).toBeVisible();
    await expect(page.getByText('name=host1')).toBeVisible();
    await expect(page.getByText('Smart inventory', { exact: true })).toBeVisible();

    await page.getByRole('button', { name: 'Edit inventory' }).click();
    await page.getByRole('textbox', { name: 'Smart host filter' }).fill('name=host2');
    await page.getByRole('textbox', { name: 'Description' }).fill('updated description');
    const edit = apiRequest(page, 'PATCH', /\/api\/controller\/v2\/inventories\/\d+\/$/);
    await page.getByRole('button', { name: 'Save inventory' }).click();

    expect((await edit).postDataJSON()).toMatchObject({
      host_filter: 'name=host2',
      description: 'updated description',
    });
    await expect(page.getByText('updated description')).toBeVisible();
    await expect(page.getByText('name=host2')).toBeVisible();

    await page.getByRole('button', { name: 'kebab dropdown toggle' }).click();
    await page.getByRole('menuitem', { name: 'Delete inventory' }).click();
    await confirmDelete(page, /^Delete inventor/);
    await expect(
      page.getByRole('heading', { level: 1, name: 'Inventories', exact: true })
    ).toBeVisible();
    expect(mockDb.all(collections.controllerInventories)).toEqual([]);
  });
});

test.describe('Constructed inventories', () => {
  const constructedUrl = (id: number) => inventoryUrl(id, 'constructed_inventory');

  test('should create a constructed inventory with all fields and delete it', async ({
    page,
    mockDb,
  }) => {
    mockDb.seed(collections.controllerOrganizations, [buildControllerOrganization({ id: 1 })]);
    mockDb.seed(collections.controllerInventories, [
      buildInventory({ id: 1, name: 'East' }),
      buildInventory({ id: 2, name: 'West' }),
    ]);
    await page.goto(`${listUrl}/constructed-inventory/create`);

    await page.getByRole('textbox', { name: 'Name' }).fill('All regions');
    await page.getByRole('textbox', { name: 'Description' }).fill('Both regions');
    await page.getByRole('button', { name: 'Organization' }).click();
    await page.getByRole('option', { name: 'Default' }).click();
    await page.getByLabel('Input inventories').click();
    for (const name of ['West', 'East']) {
      await page.getByRole('textbox', { name: 'Search input' }).fill(name);
      await page.getByRole('menuitem', { name }).click();
    }
    // Close the menu; it covers the fields below it.
    await page.getByLabel('Input inventories').click();
    await expect(page.getByRole('textbox', { name: 'Search input' })).toBeHidden();
    await page.getByRole('spinbutton', { name: /Cache timeout/ }).fill('5');
    await page.getByLabel('Verbosity').click();
    await page.getByRole('option', { name: '2 (More Verbose)' }).click();
    await page.getByRole('textbox', { name: 'Limit' }).fill('web');
    await fillCodeEditor(page, 'plugin: constructed');

    const create = apiRequest(page, 'POST', '/api/controller/v2/constructed_inventories/');
    await page.getByRole('button', { name: 'Create inventory' }).click();

    expect((await create).postDataJSON()).toMatchObject({
      name: 'All regions',
      description: 'Both regions',
      organization: 1,
      update_cache_timeout: 5,
      verbosity: 2,
      limit: 'web',
      source_vars: 'plugin: constructed',
    });
    await expect(
      page.getByRole('heading', { level: 1, name: 'All regions', exact: true })
    ).toBeVisible();
    await expect(page.getByText('Constructed inventory', { exact: true })).toBeVisible();
    await expect(page.getByRole('link', { name: 'West' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'East' })).toBeVisible();
    const created = mockDb
      .all<ControllerInventory>(collections.controllerInventories)
      .find((inventory) => inventory.name === 'All regions')!;
    expect(created.kind).toBe('constructed');
    expect(
      mockDb
        .all<{
          id: number;
          inventory: number;
          input_inventory: number;
        }>(inventoryCollections.controllerInputInventories)
        .map((link) => [link.inventory, link.input_inventory])
    ).toEqual([
      [created.id, 2],
      [created.id, 1],
    ]);

    await page.getByRole('button', { name: 'kebab dropdown toggle' }).click();
    await page.getByRole('menuitem', { name: 'Delete inventory' }).click();
    await confirmDelete(page, /^Delete inventor/);
    await expect(
      page.getByRole('heading', { level: 1, name: 'Inventories', exact: true })
    ).toBeVisible();
    expect(mockDb.get(collections.controllerInventories, created.id)).toBeUndefined();
  });

  test('should reorder input inventories', async ({ page, mockDb }) => {
    mockDb.seed(collections.controllerOrganizations, [buildControllerOrganization({ id: 1 })]);
    mockDb.seed(collections.controllerInventories, [
      buildInventory({ id: 1, name: 'First' }),
      buildInventory({ id: 2, name: 'Second' }),
      buildInventory({ id: 3, name: 'Third' }),
      buildConstructedInventory({ id: 20, name: 'Ordered' }) as ControllerInventory,
    ]);
    mockDb.seed(inventoryCollections.controllerInputInventories, [
      { id: 101, inventory: 20, input_inventory: 1 },
      { id: 102, inventory: 20, input_inventory: 2 },
      { id: 103, inventory: 20, input_inventory: 3 },
    ]);
    await page.goto(constructedUrl(20));
    await expect(page.getByRole('link', { name: 'First' })).toBeVisible();

    await page.getByRole('button', { name: 'Edit inventory' }).click();
    await expect(
      page.getByRole('heading', { level: 1, name: 'Edit Ordered', exact: true })
    ).toBeVisible();
    // Removing a chip also opens the input inventory menu.
    await page.getByRole('button', { name: 'Close First' }).click();
    await page.getByRole('textbox', { name: 'Search input' }).fill('First');
    await page.getByRole('menuitem', { name: 'First' }).click();

    const associations: unknown[] = [];
    page.on('request', (request) => {
      if (
        request.method() === 'POST' &&
        new URL(request.url()).pathname === '/api/controller/v2/inventories/20/input_inventories/'
      ) {
        associations.push(request.postDataJSON());
      }
    });
    await page.getByRole('button', { name: 'Save inventory' }).click();
    await expect(
      page.getByRole('heading', { level: 1, name: 'Ordered', exact: true })
    ).toBeVisible();

    // The form disassociates every input inventory, then associates them in the new order.
    expect(associations).toEqual([
      { id: 1, disassociate: true },
      { id: 2, disassociate: true },
      { id: 3, disassociate: true },
      { id: 2 },
      { id: 3 },
      { id: 1 },
    ]);
    await page.reload();
    await expect(page.getByRole('link', { name: 'First' })).toBeVisible();
    const inputs = page
      .getByRole('list', { name: 'Label group category' })
      .filter({ hasText: 'Second' });
    await expect(inputs.getByRole('listitem')).toHaveText(['Second', 'Third', 'First']);
  });
});
