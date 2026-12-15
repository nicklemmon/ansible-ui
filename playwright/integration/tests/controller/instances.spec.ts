import type { Page } from '@playwright/test';
import type { MockDb } from '../../support/db';
import {
  buildInstance,
  buildReceptorAddress,
  type ControllerInstance,
} from '../../support/factories/controller-infrastructure';
import { buildInstanceGroup } from '../../support/factories/controller-inventories';
import { expect, test } from '../../support/fixtures';
import {
  infrastructureCollections,
  k8sSettingsHandler,
} from '../../support/handlers/controller-infrastructure';
import { setSwitch } from '../../support/switches';

const {
  controllerInstances: instances,
  controllerReceptorAddresses: receptorAddresses,
  controllerInstanceGroups: groups,
  controllerInstanceGroupInstances: memberships,
} = infrastructureCollections;
const listUrl = '/execution/infrastructure/instances';
const apiPath = '/api/controller/v2/instances/';

function waitForApi(page: Page, method: string, pathname: string) {
  return page.waitForRequest(
    (request) => request.method() === method && new URL(request.url()).pathname === pathname
  );
}

async function confirmDialog(page: Page, action: RegExp) {
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('checkbox', { name: /Yes, I confirm/ }).check();
  await dialog.getByRole('button', { name: action }).click();
}

const row = (page: Page, name: string) =>
  page.getByRole('row').filter({ has: page.getByRole('link', { name, exact: true }) });

const nodeStates = (mockDb: MockDb) =>
  Object.fromEntries(
    mockDb.all<ControllerInstance>(instances).map((node) => [node.hostname ?? '', node.node_state])
  );

const execution1 = buildInstance({ id: 1, hostname: 'exec-1.example.com' });
const execution2 = buildInstance({ id: 2, hostname: 'exec-2.example.com', listener_port: 27200 });
const execution3 = buildInstance({ id: 3, hostname: 'exec-3.example.com' });

// Instances can only be added, edited, and removed on Kubernetes deployments.
test.use({ handlers: [k8sSettingsHandler] });

test.beforeEach(async ({ page, mockDb }) => {
  mockDb.seed(instances, [execution1, execution2, execution3]);
  mockDb.seed(
    receptorAddresses,
    [execution1, execution2, execution3].map((node) => buildReceptorAddress(node))
  );
  // Saving navigates to the details page without revalidating the record, so
  // within SWR's 2 s deduping window the page would show the old values.
  await page.addInitScript(() => {
    (window as unknown as Record<string, unknown>).__SWR_DEDUPING_INTERVAL__ = 0;
  });
});

test.describe('Controller instances', () => {
  test('should add an instance and show its details', async ({ page, mockDb }) => {
    await page.goto(listUrl);
    await page.getByRole('button', { name: 'Create instance' }).click();
    await expect(page.getByRole('heading', { name: 'Create instance' })).toBeVisible();

    await page.getByTestId('hostname').fill('exec-new.example.com');
    await page.getByTestId('listener-port').fill('9999');
    await page.getByTestId('peers_from_control_nodes').click();
    const createRequest = waitForApi(page, 'POST', apiPath);
    await page.getByRole('button', { name: 'Create instance' }).click();

    expect((await createRequest).postDataJSON()).toMatchObject({
      hostname: 'exec-new.example.com',
      listener_port: 9999,
      peers_from_control_nodes: true,
    });
    await expect(
      page.getByRole('heading', { level: 1, name: 'exec-new.example.com', exact: true })
    ).toBeVisible();
    await expect(page.getByTestId('node-type')).toContainText('Execution');
    await expect(page.getByTestId('status')).toContainText('Installed');
    await expect(page.getByTestId('listener-port')).toContainText('9999');
    expect(nodeStates(mockDb)).toHaveProperty(['exec-new.example.com'], 'installed');
  });

  test('should require a listener port when control nodes peer to the instance', async ({
    page,
  }) => {
    await page.goto(listUrl);
    await row(page, 'exec-1.example.com').getByRole('button', { name: 'Edit instance' }).click();
    await expect(page.getByRole('heading', { name: 'Edit exec-1.example.com' })).toBeVisible();
    await expect(page.getByTestId('enabled')).toBeChecked();
    await expect(page.getByTestId('peers_from_control_nodes')).not.toBeChecked();

    await page.getByTestId('listener-port').clear();
    await page.getByTestId('peers_from_control_nodes').click();
    await page.getByRole('button', { name: 'Save instance' }).click();
    await expect(page.getByText('Listener port is required')).toBeVisible();

    await page.getByTestId('listener-port').fill('9999');
    const patchRequest = waitForApi(page, 'PATCH', `${apiPath}1/`);
    await page.getByRole('button', { name: 'Save instance' }).click();

    expect((await patchRequest).postDataJSON()).toMatchObject({
      listener_port: 9999,
      peers_from_control_nodes: true,
    });
    await expect(page.getByTestId('listener-port')).toContainText('9999');
  });

  test('should disable an instance from its edit form', async ({ page, mockDb }) => {
    await page.goto(`${listUrl}/1/details`);
    await expect(page.getByRole('switch', { name: 'Enabled' })).toBeVisible();
    await page.getByRole('button', { name: 'kebab dropdown toggle' }).click();
    await page.getByRole('menuitem', { name: 'Edit instance' }).click();

    // Wait for the form to load the instance before toggling. A test id would
    // also match the details page's `enabled` switch while the page changes.
    const enabled = page.getByRole('checkbox', { name: 'Enable instance' });
    await expect(enabled).toBeChecked();
    await enabled.click();
    await expect(enabled).not.toBeChecked();
    await page.getByRole('button', { name: 'Save instance' }).click();

    await expect(page.getByRole('switch', { name: 'Disabled' })).toBeVisible();
    expect(mockDb.get(instances, 1)).toMatchObject({ enabled: false });
  });

  test('should remove an instance from its details page', async ({ page, mockDb }) => {
    await page.goto(`${listUrl}/2/details`);
    await expect(
      page.getByRole('heading', { level: 1, name: 'exec-2.example.com', exact: true })
    ).toBeVisible();

    await page.getByRole('button', { name: 'kebab dropdown toggle' }).click();
    await page.getByRole('menuitem', { name: 'Remove instance' }).click();
    const patchRequest = waitForApi(page, 'PATCH', `${apiPath}2/`);
    await confirmDialog(page, /^Remove instance/);

    // Removal deprovisions the node; the API deletes it once that completes.
    expect((await patchRequest).postDataJSON()).toEqual({ node_state: 'deprovisioning' });
    await expect(page.getByRole('dialog')).toBeHidden();
    expect(nodeStates(mockDb)).toMatchObject({ 'exec-2.example.com': 'deprovisioning' });
  });

  test('should bulk remove instances from the toolbar', async ({ page, mockDb }) => {
    await page.goto(listUrl);
    for (const name of ['exec-2.example.com', 'exec-3.example.com']) {
      await row(page, name).getByRole('checkbox', { name: 'Select row' }).check();
    }
    await page.getByRole('button', { name: 'toolbar actions' }).click();
    await page.getByRole('menuitem', { name: /^Remove instance/ }).click();
    await confirmDialog(page, /^Remove instance/);
    await expect(page.getByRole('dialog')).toBeHidden();

    await expect
      .poll(() => nodeStates(mockDb))
      .toEqual({
        'exec-1.example.com': 'installed',
        'exec-2.example.com': 'deprovisioning',
        'exec-3.example.com': 'deprovisioning',
      });
  });

  test('should associate and disassociate peers', async ({ page, mockDb }) => {
    // exec-3 already peers to exec-1, so exec-1 cannot peer back to it.
    mockDb.update<ControllerInstance>(instances, 3, { peers: [1] });
    await page.goto(`${listUrl}/1/peers`);
    await expect(page.getByRole('heading', { name: 'No peers found' })).toBeVisible();

    await page.getByRole('button', { name: 'Associate peers' }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog.getByText('Select peer addresses')).toBeVisible();
    await expect(dialog.getByRole('row').filter({ hasText: 'exec-2.example.com' })).toBeVisible();
    await expect(dialog.getByRole('row').filter({ hasText: 'exec-3.example.com' })).toHaveCount(0);
    await dialog
      .getByRole('row')
      .filter({ hasText: 'exec-2.example.com' })
      .getByRole('checkbox')
      .check();
    await dialog.getByRole('button', { name: 'Associate peers' }).click();
    await expect(page.getByText('Success').first()).toBeVisible();
    await page.getByRole('dialog').getByRole('button', { name: 'Close' }).click();

    await expect(page.getByRole('link', { name: 'exec-2.example.com' })).toBeVisible();
    expect(mockDb.get(instances, 1)).toMatchObject({ peers: [2] });

    await page
      .getByRole('row')
      .filter({ hasText: 'exec-2.example.com' })
      .getByRole('checkbox', { name: 'Select row' })
      .check();
    await page.getByRole('button', { name: 'Actions' }).click();
    await page.getByRole('menuitem', { name: 'Disassociate peers' }).click();
    await confirmDialog(page, /^Disassociate peers/);

    await expect(page.getByRole('heading', { name: 'No peers found' })).toBeVisible();
    expect(mockDb.get(instances, 1)).toMatchObject({ peers: [] });
  });

  test('should list the listener address of an instance', async ({ page }) => {
    await page.goto(`${listUrl}/2/listener-addresses`);

    await expect(
      page.getByRole('gridcell', { name: 'exec-2.example.com', exact: true })
    ).toBeVisible();
    await expect(page.getByRole('gridcell', { name: '27200', exact: true })).toBeVisible();
  });
});

test.describe('Controller instance group instances', () => {
  test.beforeEach(({ mockDb }) => {
    mockDb.seed(groups, [buildInstanceGroup({ id: 7, name: 'Edge workers' })]);
  });

  test('should associate an instance with an instance group and disable it', async ({
    page,
    mockDb,
  }) => {
    await page.goto('/execution/infrastructure/instance-groups/7/instances');
    await expect(page.getByText('There are currently no instances added')).toBeVisible();

    await page.getByRole('button', { name: 'Associate' }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog.getByText('Select instances')).toBeVisible();
    await dialog
      .getByRole('row')
      .filter({ hasText: 'exec-1.example.com' })
      .getByRole('checkbox')
      .check();
    await dialog.getByRole('button', { name: 'Confirm' }).click();
    await expect(page.getByText('Success', { exact: true }).first()).toBeVisible();
    await page.getByRole('dialog').getByRole('button', { name: 'Close' }).click();

    expect(mockDb.all(memberships)).toEqual([
      expect.objectContaining({ instance_group: 7, instance: 1 }),
    ]);
    const instanceRow = page.getByRole('row').filter({ hasText: 'exec-1.example.com' });
    const toggle = instanceRow.getByRole('switch', { name: /Click to (enable|disable) instance/ });
    await setSwitch(page, toggle, false);

    await expect.poll(() => mockDb.get<ControllerInstance>(instances, 1)?.enabled).toBe(false);
    await expect(
      instanceRow.getByRole('switch', { name: 'Click to enable instance' })
    ).not.toBeChecked();
  });

  test('should bulk disassociate instances from an instance group', async ({ page, mockDb }) => {
    mockDb.seed(
      memberships,
      [1, 2, 3].map((instance) => ({ id: 100 + instance, instance_group: 7, instance }))
    );
    await page.goto('/execution/infrastructure/instance-groups/7/instances');
    await expect(page.getByRole('link', { name: 'exec-3.example.com' })).toBeVisible();

    await page.getByTestId('selections-column-header').getByRole('checkbox').check();
    await page.getByRole('button', { name: 'Disassociate' }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog.getByText('Disassociate instance from instance group')).toBeVisible();
    await confirmDialog(page, /^Disassociate instances/);

    await expect(page.getByText('There are currently no instances added')).toBeVisible();
    expect(mockDb.all(memberships)).toEqual([]);
  });
});
