import { HttpResponse } from 'msw';
import type { MockDb } from '../../support/db';
import { buildInventory } from '../../support/factories';
import {
  buildGroup,
  buildHost,
  childGroup,
  hostInGroup,
  type ControllerGroup,
  type ControllerHost,
} from '../../support/factories/controller-hosts-groups';
import { expect, test } from '../../support/fixtures';
import { hostsGroupsCollections } from '../../support/handlers/controller-hosts-groups';
import { collections } from '../../support/handlers/resources';
import { controller } from '../../support/http';
import type { Page, Request } from '@playwright/test';
import { waitForBulkActionToClose } from '../../support/dialogs';

const { controllerHosts, controllerGroups, controllerHostGroups, controllerGroupChildren } =
  hostsGroupsCollections;

const inventory = buildInventory({ id: 1, name: 'Lab inventory' });
const inventoriesUrl = '/execution/infrastructure/inventories';
const inventoryUrl = `${inventoriesUrl}/inventory/1`;

function seedInventory(
  mockDb: MockDb,
  { hosts = [], groups = [] }: { hosts?: string[]; groups?: string[] } = {}
) {
  mockDb.seed(collections.controllerInventories, [inventory]);
  mockDb.seed(
    controllerHosts,
    hosts.map((name, index) => buildHost({ id: 11 + index, name }, inventory))
  );
  mockDb.seed(
    controllerGroups,
    groups.map((name, index) => buildGroup({ id: 21 + index, name }, inventory))
  );
}

const hostNames = (mockDb: MockDb) =>
  mockDb.all<ControllerHost>(controllerHosts).map((host) => host.name);
const groupNames = (mockDb: MockDb) =>
  mockDb.all<ControllerGroup>(controllerGroups).map((group) => group.name);

/** Waits for a request to an API path (relative to `/api/controller/v2`) with a method. */
function waitForApi(page: Page, method: string, path: string) {
  return page.waitForRequest(
    (request: Request) =>
      request.method() === method && new URL(request.url()).pathname === `/api/controller/v2${path}`
  );
}

/** Fills the YAML variables editor; `insertText` avoids Monaco's auto-closing. */
async function fillVariables(page: Page, text: string) {
  await page.getByRole('textbox', { name: 'Editor content' }).focus();
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.insertText(text);
}

async function confirmBulkDialog(page: Page, button: RegExp | string) {
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('checkbox', { name: /Yes, I confirm/ }).check();
  await dialog.getByRole('button', { name: button }).click();
  await waitForBulkActionToClose(page);
}

// The host and group edit forms return to a details page without revalidating
// the cached record, so within SWR's 2 s deduping window the page shows the old
// values. The live suite turns deduping off the same way (`playwright/commands/setup.ts`).
test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    (window as unknown as Record<string, unknown>).__SWR_DEDUPING_INTERVAL__ = 0;
  });
});

test.describe('Hosts', () => {
  test('should create a host and show its details', async ({ page, mockDb }) => {
    seedInventory(mockDb);
    await page.goto('/execution/infrastructure/hosts/create');

    await page.getByRole('textbox', { name: 'Name' }).fill('web-01.example.test');
    await page.getByRole('textbox', { name: 'Description' }).fill('Front end web server');
    await page.getByRole('button', { name: 'Inventory' }).click();
    await page.getByRole('option', { name: 'Lab inventory' }).click();
    const createRequest = waitForApi(page, 'POST', '/hosts/');
    await page.getByRole('button', { name: 'Create host' }).click();

    expect((await createRequest).postDataJSON()).toMatchObject({
      name: 'web-01.example.test',
      description: 'Front end web server',
      inventory: 1,
      enabled: true,
    });
    await expect(
      page.getByRole('heading', { level: 1, name: 'web-01.example.test' })
    ).toBeVisible();
    const [host] = mockDb.all<ControllerHost>(controllerHosts);
    expect(host).toMatchObject({ name: 'web-01.example.test', inventory: 1 });
    await expect(page).toHaveURL(`/execution/infrastructure/hosts/${host.id}/details`);
  });

  test('should edit a host from the list and delete it from its details', async ({
    page,
    mockDb,
  }) => {
    seedInventory(mockDb, { hosts: ['web-01.example.test'] });
    await page.goto('/execution/infrastructure/hosts');

    const row = page.getByRole('row').filter({ hasText: 'web-01.example.test' });
    await row.getByRole('button', { name: 'Edit host' }).click();
    await expect(
      page.getByRole('heading', { level: 1, name: 'Edit web-01.example.test' })
    ).toBeVisible();
    await page.getByRole('textbox', { name: 'Description' }).fill('Edited description');
    const patchRequest = waitForApi(page, 'PATCH', '/hosts/11/');
    await page.getByRole('button', { name: 'Save host' }).click();

    expect((await patchRequest).postDataJSON()).toMatchObject({
      name: 'web-01.example.test',
      description: 'Edited description',
    });
    await expect(page).toHaveURL('/execution/infrastructure/hosts/11/details');
    await expect(page.getByText('Edited description')).toBeVisible();
    expect(mockDb.get(controllerHosts, 11)).toMatchObject({ description: 'Edited description' });

    await page.getByRole('button', { name: 'kebab dropdown toggle' }).click();
    await page.getByRole('menuitem', { name: 'Delete host' }).click();
    await confirmBulkDialog(page, /^Delete host/);
    await expect(page).toHaveURL(/\/execution\/infrastructure\/hosts\?/);
    expect(mockDb.get(controllerHosts, 11)).toBeUndefined();
  });

  test('should bulk delete hosts from the list', async ({ page, mockDb }) => {
    seedInventory(mockDb, {
      hosts: ['keep.example.test', 'old-a.example.test', 'old-b.example.test'],
    });
    await page.goto('/execution/infrastructure/hosts');

    for (const name of ['old-a.example.test', 'old-b.example.test']) {
      await page
        .getByRole('row')
        .filter({ hasText: name })
        .getByRole('checkbox', { name: 'Select row' })
        .check();
    }
    await page.getByRole('button', { name: 'toolbar actions' }).click();
    await page.getByRole('menuitem', { name: 'Delete hosts' }).click();
    await confirmBulkDialog(page, 'Delete hosts');

    await expect(page.getByRole('link', { name: 'keep.example.test' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'old-a.example.test' })).toBeHidden();
    expect(hostNames(mockDb)).toEqual(['keep.example.test']);
  });

  test('should show the facts of a host', async ({ page, mockDb }) => {
    seedInventory(mockDb, { hosts: ['web-01.example.test'] });
    mockDb.seed(hostsGroupsCollections.controllerHostFacts, [
      {
        id: 11,
        facts: {
          ansible_dns: { search: ['cluster.local'], nameservers: ['10.43.0.10'] },
        },
      },
    ]);
    await page.goto('/execution/infrastructure/hosts/11/details');

    await page.getByRole('tab', { name: 'Facts' }).click();

    const facts = page.getByRole('code');
    await expect(facts).toContainText('ansible_dns');
    await expect(facts).toContainText('cluster.local');
    await expect(facts).toContainText('10.43.0.10');
  });

  test('should associate, edit, and disassociate groups of a host', async ({ page, mockDb }) => {
    seedInventory(mockDb, { hosts: ['web-01.example.test'], groups: ['web', 'db'] });
    await page.goto('/execution/infrastructure/hosts/11/groups');

    await page.getByRole('button', { name: 'Associate groups' }).click();
    const dialog = page.getByRole('dialog', { name: 'Select groups' });
    await dialog.getByRole('row').filter({ hasText: 'web' }).getByRole('checkbox').check();
    const associateRequest = waitForApi(page, 'POST', '/hosts/11/groups/');
    await dialog.getByRole('button', { name: 'Confirm', exact: true }).click();

    expect((await associateRequest).postDataJSON()).toEqual({ id: 21 });
    await expect(page.getByRole('link', { name: 'web', exact: true })).toBeVisible();
    await expect(page.getByRole('link', { name: 'db', exact: true })).toBeHidden();
    expect(mockDb.all(controllerHostGroups)).toEqual([hostInGroup(11, 21)]);

    await page
      .getByRole('row')
      .filter({ hasText: 'web' })
      .getByRole('button', { name: 'Edit group' })
      .click();
    await expect(page.getByRole('heading', { level: 1, name: 'Edit web' })).toBeVisible();
    await page.getByRole('textbox', { name: 'Name' }).fill('web-servers');
    const patchRequest = waitForApi(page, 'PATCH', '/groups/21/');
    await page.getByRole('button', { name: 'Save group' }).click();
    expect((await patchRequest).postDataJSON()).toMatchObject({ name: 'web-servers' });
    await expect(page.getByRole('heading', { level: 1, name: 'web-servers' })).toBeVisible();

    await page.goto('/execution/infrastructure/hosts/11/groups');
    await page
      .getByRole('row')
      .filter({ hasText: 'web-servers' })
      .getByRole('checkbox', { name: 'Select row' })
      .check();
    await page.getByRole('button', { name: 'Disassociate groups' }).click();
    const disassociateRequest = waitForApi(page, 'POST', '/hosts/11/groups/');
    await confirmBulkDialog(page, /^Disassociate group/);

    expect((await disassociateRequest).postDataJSON()).toEqual({ id: 21, disassociate: true });
    await expect(page.getByText('There are currently no groups.')).toBeVisible();
    expect(mockDb.all(controllerHostGroups)).toEqual([]);
  });
});

test.describe('Inventory hosts', () => {
  test('should create, edit, and delete a host from the inventory hosts tab', async ({
    page,
    mockDb,
  }) => {
    seedInventory(mockDb);
    await page.goto(`${inventoryUrl}/hosts`);

    await page.getByRole('link', { name: 'Create host' }).click();
    await page.getByRole('textbox', { name: 'Name' }).fill('db-01.example.test');
    await page.getByRole('textbox', { name: 'Description' }).fill('Database server');
    const createRequest = waitForApi(page, 'POST', '/hosts/');
    await page.getByRole('button', { name: 'Create host' }).click();

    expect((await createRequest).postDataJSON()).toMatchObject({
      name: 'db-01.example.test',
      description: 'Database server',
      inventory: 1,
    });
    await expect(page.getByRole('heading', { level: 1, name: 'db-01.example.test' })).toBeVisible();
    const [host] = mockDb.all<ControllerHost>(controllerHosts);
    await expect(page).toHaveURL(`${inventoryUrl}/hosts/${host.id}/details`);

    await page.getByRole('tab', { name: 'Back to Hosts' }).click();
    await page
      .getByRole('row')
      .filter({ hasText: 'db-01.example.test' })
      .getByRole('button', { name: 'Edit host' })
      .click();
    await expect(
      page.getByRole('heading', { level: 1, name: 'Edit db-01.example.test' })
    ).toBeVisible();
    await page.getByRole('textbox', { name: 'Description' }).fill('Primary database');
    const patchRequest = waitForApi(page, 'PATCH', `/hosts/${host.id}/`);
    await page.getByRole('button', { name: 'Save host' }).click();

    expect((await patchRequest).postDataJSON()).toMatchObject({ description: 'Primary database' });
    await expect(page).toHaveURL(`${inventoryUrl}/hosts/${host.id}/details`);
    await expect(page.getByText('Primary database')).toBeVisible();

    await page.getByRole('tab', { name: 'Back to Hosts' }).click();
    const row = page.getByRole('row').filter({ hasText: 'db-01.example.test' });
    await row.getByRole('button', { name: 'kebab dropdown toggle' }).click();
    await page.getByRole('menuitem', { name: 'Delete host' }).click();
    await confirmBulkDialog(page, /^Delete host/);

    await expect(row).toBeHidden();
    expect(hostNames(mockDb)).toEqual([]);
  });

  test('should edit and delete an inventory host from its details page', async ({
    page,
    mockDb,
  }) => {
    seedInventory(mockDb, { hosts: ['db-01.example.test'] });
    await page.goto(`${inventoryUrl}/hosts/11/details`);

    await page.getByRole('button', { name: 'Edit host' }).click();
    await page.getByRole('textbox', { name: 'Description' }).fill('Primary database');
    const patchRequest = waitForApi(page, 'PATCH', '/hosts/11/');
    await page.getByRole('button', { name: 'Save host' }).click();
    expect((await patchRequest).postDataJSON()).toMatchObject({ description: 'Primary database' });
    await expect(page.getByText('Primary database')).toBeVisible();
    await expect(page.getByRole('heading', { level: 1, name: 'db-01.example.test' })).toBeVisible();

    await page.getByRole('button', { name: 'kebab dropdown toggle' }).click();
    await page.getByRole('menuitem', { name: 'Delete host' }).click();
    await confirmBulkDialog(page, /^Delete host/);

    await expect(page).toHaveURL(new RegExp(`${inventoryUrl}/hosts\\?`));
    expect(mockDb.get(controllerHosts, 11)).toBeUndefined();
  });

  test('should bulk delete hosts from the inventory hosts tab', async ({ page, mockDb }) => {
    seedInventory(mockDb, {
      hosts: ['keep.example.test', 'old-a.example.test', 'old-b.example.test'],
    });
    await page.goto(`${inventoryUrl}/hosts`);

    for (const name of ['old-a.example.test', 'old-b.example.test']) {
      await page
        .getByRole('row')
        .filter({ hasText: name })
        .getByRole('checkbox', { name: 'Select row' })
        .check();
    }
    await page.getByRole('button', { name: 'toolbar actions' }).click();
    await page.getByRole('menuitem', { name: 'Delete hosts' }).click();
    await confirmBulkDialog(page, 'Delete hosts');

    await expect(page.getByRole('link', { name: 'keep.example.test' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'old-b.example.test' })).toBeHidden();
    expect(hostNames(mockDb)).toEqual(['keep.example.test']);
  });

  test('should associate and disassociate groups on an inventory host', async ({
    page,
    mockDb,
  }) => {
    seedInventory(mockDb, { hosts: ['db-01.example.test'], groups: ['databases', 'linux'] });
    await page.goto(`${inventoryUrl}/hosts/11/groups`);

    await page.getByRole('button', { name: 'Associate groups' }).click();
    const dialog = page.getByRole('dialog', { name: 'Select groups' });
    await dialog.getByRole('checkbox', { name: 'Select all rows' }).check();
    const associateRequests: unknown[] = [];
    page.on('request', (request) => {
      if (request.method() === 'POST' && request.url().endsWith('/hosts/11/groups/')) {
        associateRequests.push(request.postDataJSON());
      }
    });
    await dialog.getByRole('button', { name: 'Confirm', exact: true }).click();

    await expect(page.getByRole('link', { name: 'databases' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'linux' })).toBeVisible();
    expect(associateRequests).toEqual(expect.arrayContaining([{ id: 21 }, { id: 22 }]));
    expect(mockDb.all(controllerHostGroups)).toHaveLength(2);

    await page
      .getByRole('row')
      .filter({ hasText: 'linux' })
      .getByRole('checkbox', { name: 'Select row' })
      .check();
    await page.getByRole('button', { name: 'Disassociate groups' }).click();
    const disassociateRequest = waitForApi(page, 'POST', '/hosts/11/groups/');
    await confirmBulkDialog(page, /^Disassociate group/);

    expect((await disassociateRequest).postDataJSON()).toEqual({ id: 22, disassociate: true });
    await expect(page.getByRole('link', { name: 'linux' })).toBeHidden();
    await expect(page.getByRole('link', { name: 'databases' })).toBeVisible();
    expect(mockDb.all(controllerHostGroups)).toEqual([hostInGroup(11, 21)]);
  });

  test('should not offer edit, delete, or facts for smart inventory hosts', async ({
    page,
    mockDb,
  }) => {
    mockDb.seed(collections.controllerInventories, [
      inventory,
      buildInventory({
        id: 2,
        name: 'Web hosts',
        kind: 'smart',
        host_filter: 'name__icontains=web',
      }),
    ]);
    mockDb.seed(controllerHosts, [
      buildHost({ id: 11, name: 'web-01.example.test' }, inventory),
      buildHost({ id: 12, name: 'db-01.example.test' }, inventory),
    ]);
    await page.goto(`${inventoriesUrl}/smart_inventory/2/hosts`);

    const row = page.getByRole('row').filter({ hasText: 'web-01.example.test' });
    await expect(row).toBeVisible();
    await expect(page.getByRole('link', { name: 'db-01.example.test' })).toBeHidden();
    await expect(row.getByRole('button', { name: 'Edit host' })).toBeHidden();
    await expect(row.getByRole('button', { name: 'kebab dropdown toggle' })).toBeHidden();

    await row.getByRole('link', { name: 'web-01.example.test' }).click();
    await expect(page.getByRole('tab', { name: 'Details' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Edit host' })).toBeHidden();
    await expect(page.getByRole('tab', { name: 'Facts' })).toBeHidden();
    await expect(page.getByRole('tab', { name: 'Groups' })).toBeHidden();
    await expect(page.getByRole('tab', { name: 'Jobs' })).toBeHidden();
  });

  test('should hide edit and delete but show facts for constructed inventory hosts', async ({
    page,
    mockDb,
    network,
  }) => {
    const constructed = buildInventory({ id: 3, name: 'Constructed hosts' });
    // The committed Controller spec has no constructed inventory endpoints.
    network.use(
      controller.untyped.get('/api/controller/v2/constructed_inventories/:id/', () =>
        HttpResponse.json({ ...constructed, kind: 'constructed', source_vars: '', limit: '' })
      )
    );
    mockDb.seed(collections.controllerInventories, [constructed]);
    mockDb.seed(controllerHosts, [
      buildHost(
        {
          id: 11,
          name: 'web-01.example.test',
          summary_fields: {
            ...buildHost({}, constructed).summary_fields,
            inventory: { id: 3, name: 'Constructed hosts', kind: 'constructed' },
          },
        },
        constructed
      ),
    ]);
    await page.goto(`${inventoriesUrl}/constructed_inventory/3/hosts`);

    const row = page.getByRole('row').filter({ hasText: 'web-01.example.test' });
    await expect(row).toBeVisible();
    await expect(row.getByRole('button', { name: 'Edit host' })).toBeHidden();
    await expect(row.getByRole('button', { name: 'kebab dropdown toggle' })).toBeHidden();

    await row.getByRole('link', { name: 'web-01.example.test' }).click();
    await expect(
      page.getByRole('heading', { level: 1, name: 'web-01.example.test' })
    ).toBeVisible();
    await expect(page.getByRole('tab', { name: 'Facts' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Edit host' })).toBeHidden();
  });
});

test.describe('Inventory groups', () => {
  test('should create a group with variables, show its details, and delete it', async ({
    page,
    mockDb,
  }) => {
    seedInventory(mockDb);
    await page.goto(`${inventoryUrl}/groups`);

    await page.getByRole('link', { name: 'Create group' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Create group' })).toBeVisible();
    await page.getByRole('textbox', { name: 'Name' }).fill('webservers');
    await page.getByRole('textbox', { name: 'Description' }).fill('All web servers');
    await fillVariables(page, 'http_port: 80');
    const createRequest = waitForApi(page, 'POST', '/groups/');
    await page.getByRole('button', { name: 'Create group' }).click();

    expect((await createRequest).postDataJSON()).toEqual({
      name: 'webservers',
      description: 'All web servers',
      inventory: 1,
      variables: 'http_port: 80',
    });
    await expect(page.getByRole('heading', { level: 1, name: 'webservers' })).toBeVisible();
    await expect(page.getByText('All web servers')).toBeVisible();
    await expect(page.getByRole('code')).toContainText('http_port: 80');
    const [group] = mockDb.all<ControllerGroup>(controllerGroups);
    await expect(page).toHaveURL(`${inventoryUrl}/groups/${group.id}/details`);

    await page.getByRole('tab', { name: 'Back to Groups' }).click();
    await page
      .getByRole('row')
      .filter({ hasText: 'webservers' })
      .getByRole('checkbox', { name: 'Select row' })
      .check();
    await page.getByRole('button', { name: 'toolbar actions' }).click();
    await page.getByRole('menuitem', { name: 'Delete groups' }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByRole('radio', { name: 'Delete all groups and hosts' }).check();
    const deleteRequest = waitForApi(page, 'DELETE', `/groups/${group.id}/`);
    await dialog.getByRole('button', { name: 'Confirm delete' }).click();
    await deleteRequest;

    await expect(dialog).toBeHidden();
    await expect(page.getByText('No groups are assigned to this inventory.')).toBeVisible();
    expect(groupNames(mockDb)).toEqual([]);
  });

  test('should edit a group from its details page', async ({ page, mockDb }) => {
    seedInventory(mockDb, { groups: ['webservers'] });
    await page.goto(`${inventoryUrl}/groups/21/details`);

    await page.getByRole('button', { name: 'Edit group' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Edit webservers' })).toBeVisible();
    await page.getByRole('textbox', { name: 'Name' }).fill('webservers-changed');
    const patchRequest = waitForApi(page, 'PATCH', '/groups/21/');
    await page.getByRole('button', { name: 'Save group' }).click();

    expect((await patchRequest).postDataJSON()).toMatchObject({
      name: 'webservers-changed',
      inventory: 1,
    });
    await expect(page.getByRole('heading', { level: 1, name: 'webservers-changed' })).toBeVisible();
    expect(mockDb.get(controllerGroups, 21)).toMatchObject({ name: 'webservers-changed' });
  });

  test('should bulk delete groups', async ({ page, mockDb }) => {
    seedInventory(mockDb, { groups: ['web', 'db', 'cache'] });
    await page.goto(`${inventoryUrl}/groups`);

    await expect(page.getByRole('link', { name: 'cache' })).toBeVisible();
    await page.getByRole('checkbox', { name: 'Select all rows' }).check();
    await page.getByRole('button', { name: 'toolbar actions' }).click();
    await page.getByRole('menuitem', { name: 'Delete groups' }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByRole('radio', { name: 'Delete all groups and hosts' }).check();
    await dialog.getByRole('button', { name: 'Confirm delete' }).click();

    await expect(dialog).toBeHidden();
    await expect(page.getByText('No groups are assigned to this inventory.')).toBeVisible();
    expect(groupNames(mockDb)).toEqual([]);
  });

  test('should create a related group and disassociate it', async ({ page, mockDb }) => {
    seedInventory(mockDb, { groups: ['webservers'] });
    await page.goto(`${inventoryUrl}/groups/21/nested-groups`);

    await page.getByRole('button', { name: 'Create group' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Create group' })).toBeVisible();
    await page.getByRole('textbox', { name: 'Name' }).fill('web-eu');
    const createRequest = waitForApi(page, 'POST', '/groups/');
    const linkRequest = waitForApi(page, 'POST', '/groups/21/children/');
    await page.getByRole('button', { name: 'Create group' }).click();

    expect((await createRequest).postDataJSON()).toMatchObject({ name: 'web-eu', inventory: 1 });
    const [, created] = mockDb.all<ControllerGroup>(controllerGroups);
    expect((await linkRequest).postDataJSON()).toEqual({ id: created.id });
    // The list adds its paging and sort to the query string once it loads.
    await expect(page).toHaveURL(
      (url) => url.pathname === `${inventoryUrl}/groups/21/nested-groups`
    );
    await expect(page.getByRole('link', { name: 'web-eu' })).toBeVisible();

    await page
      .getByRole('row')
      .filter({ hasText: 'web-eu' })
      .getByRole('checkbox', { name: 'Select row' })
      .check();
    await page.getByRole('button', { name: 'toolbar actions' }).click();
    await page.getByRole('menuitem', { name: 'Disassociate groups' }).click();
    const disassociateRequest = waitForApi(page, 'POST', '/groups/21/children/');
    await confirmBulkDialog(page, /^Disassociate group/);

    // The UI sends the parent group id as the `disassociate` flag; the API only checks it is present.
    expect((await disassociateRequest).postDataJSON()).toEqual({
      id: created.id,
      disassociate: 21,
    });
    await expect(
      page.getByText('There are currently no groups related to this group.')
    ).toBeVisible();
    expect(mockDb.all(controllerGroupChildren)).toEqual([]);
    expect(groupNames(mockDb)).toEqual(['webservers', 'web-eu']);
  });

  test('should add an existing group as a related group and edit it', async ({ page, mockDb }) => {
    seedInventory(mockDb, { groups: ['webservers', 'web-eu', 'web-us'] });
    mockDb.seed(controllerGroupChildren, [childGroup(21, 23)]);
    await page.goto(`${inventoryUrl}/groups/21/nested-groups`);

    await expect(page.getByRole('link', { name: 'web-us' })).toBeVisible();
    // The toolbar dropdown's aria-label ("dropdown toggle") hides its visible label.
    await page
      .getByRole('button', { name: 'dropdown toggle' })
      .filter({ hasText: 'Add group' })
      .click();
    await page.getByRole('menuitem', { name: 'Add existing group' }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible();
    // Only groups that are not already related, and not the group itself, are offered.
    await expect(dialog.getByRole('row').filter({ hasText: 'web-eu' })).toBeVisible();
    await expect(dialog.getByRole('row').filter({ hasText: 'web-us' })).toBeHidden();
    await expect(dialog.getByRole('row').filter({ hasText: 'webservers' })).toBeHidden();
    await dialog.getByRole('row').filter({ hasText: 'web-eu' }).getByRole('checkbox').check();
    const linkRequest = waitForApi(page, 'POST', '/groups/21/children/');
    await dialog.getByRole('button', { name: 'Add groups' }).click();

    expect((await linkRequest).postDataJSON()).toEqual({ id: 22 });
    await expect(page.getByRole('link', { name: 'web-eu' })).toBeVisible();
    expect(mockDb.all(controllerGroupChildren)).toEqual([childGroup(21, 23), childGroup(21, 22)]);

    await page
      .getByRole('row')
      .filter({ hasText: 'web-eu' })
      .getByRole('button', { name: 'Edit group' })
      .click();
    await expect(page.getByRole('heading', { level: 1, name: 'Edit web-eu' })).toBeVisible();
    await page.getByRole('textbox', { name: 'Name' }).fill('web-eu-changed');
    await page.getByRole('button', { name: 'Save group' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'web-eu-changed' })).toBeVisible();
    expect(mockDb.get(controllerGroups, 22)).toMatchObject({ name: 'web-eu-changed' });
  });

  test('should add an existing host to a group, create a host in it, and delete it', async ({
    page,
    mockDb,
  }) => {
    seedInventory(mockDb, { hosts: ['web-01.example.test'], groups: ['webservers'] });
    await page.goto(`${inventoryUrl}/groups/21/nested-hosts`);

    await page.getByRole('button', { name: 'Add existing host' }).click();
    const dialog = page.getByRole('dialog', { name: 'Select host' });
    await dialog
      .getByRole('row')
      .filter({ hasText: 'web-01.example.test' })
      .getByRole('checkbox')
      .check();
    const addRequest = waitForApi(page, 'POST', '/groups/21/hosts/');
    await dialog.getByRole('button', { name: 'Add hosts' }).click();

    expect((await addRequest).postDataJSON()).toEqual({ id: 11 });
    await expect(page.getByRole('link', { name: 'web-01.example.test' })).toBeVisible();
    expect(mockDb.all(controllerHostGroups)).toEqual([hostInGroup(11, 21)]);

    await page
      .getByRole('button', { name: 'dropdown toggle' })
      .filter({ hasText: 'Add host' })
      .click();
    await page.getByRole('menuitem', { name: 'Create host' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Create host' })).toBeVisible();
    await page.getByRole('textbox', { name: 'Name' }).fill('web-02.example.test');
    await page.getByRole('textbox', { name: 'Description' }).fill('Second web server');
    const createRequest = waitForApi(page, 'POST', '/groups/21/hosts/');
    await page.getByRole('button', { name: 'Create host' }).click();

    expect((await createRequest).postDataJSON()).toMatchObject({
      name: 'web-02.example.test',
      description: 'Second web server',
      inventory: 1,
    });
    await expect(
      page.getByRole('heading', { level: 1, name: 'web-02.example.test' })
    ).toBeVisible();
    const created = mockDb
      .all<ControllerHost>(controllerHosts)
      .find((host) => host.name === 'web-02.example.test')!;
    expect(mockDb.all(controllerHostGroups)).toContainEqual(hostInGroup(created.id, 21));

    await page.getByRole('button', { name: 'kebab dropdown toggle' }).click();
    await page.getByRole('menuitem', { name: 'Delete host' }).click();
    await confirmBulkDialog(page, /^Delete host/);
    await expect(page).toHaveURL(new RegExp(`${inventoryUrl}/hosts\\?`));
    expect(hostNames(mockDb)).toEqual(['web-01.example.test']);
  });

  test('should edit a host from the group hosts tab', async ({ page, mockDb }) => {
    seedInventory(mockDb, { hosts: ['web-01.example.test'], groups: ['webservers'] });
    mockDb.seed(controllerHostGroups, [hostInGroup(11, 21)]);
    await page.goto(`${inventoryUrl}/groups/21/nested-hosts`);

    await page
      .getByRole('row')
      .filter({ hasText: 'web-01.example.test' })
      .getByRole('button', { name: 'Edit host' })
      .click();
    await expect(
      page.getByRole('heading', { level: 1, name: 'Edit web-01.example.test' })
    ).toBeVisible();
    await page.getByRole('textbox', { name: 'Name' }).fill('web-01-edited.example.test');
    await page.getByRole('textbox', { name: 'Description' }).fill('Edited from the group');
    const patchRequest = waitForApi(page, 'PATCH', '/hosts/11/');
    await page.getByRole('button', { name: 'Save host' }).click();

    expect((await patchRequest).postDataJSON()).toMatchObject({
      name: 'web-01-edited.example.test',
      description: 'Edited from the group',
    });
    await expect(
      page.getByRole('heading', { level: 1, name: 'web-01-edited.example.test' })
    ).toBeVisible();
    expect(mockDb.get(controllerHosts, 11)).toMatchObject({ name: 'web-01-edited.example.test' });
  });
});
