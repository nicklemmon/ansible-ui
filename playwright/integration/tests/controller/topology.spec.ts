import { buildInstance } from '../../support/factories/controller-infrastructure';
import { buildInstanceGroup } from '../../support/factories/controller-inventories';
import { expect, test } from '../../support/fixtures';
import { infrastructureCollections } from '../../support/handlers/controller-infrastructure';

const {
  controllerInstances: instances,
  controllerInstanceGroups: groups,
  controllerInstanceGroupInstances: memberships,
} = infrastructureCollections;
const topologyUrl = '/execution/infrastructure/topology';

test.describe('Controller topology view', () => {
  test.beforeEach(({ mockDb }) => {
    mockDb.seed(instances, [
      buildInstance({
        id: 1,
        hostname: 'control-1.example.com',
        node_type: 'control',
        node_state: 'ready',
      }),
      buildInstance({ id: 2, hostname: 'exec-2.example.com' }),
      buildInstance({ id: 3, hostname: 'hop-3.example.com', node_type: 'hop' }),
    ]);
  });

  test('should render a node for each instance', async ({ page }) => {
    await page.goto(topologyUrl);

    await expect(page.getByRole('heading', { name: 'Topology View' })).toBeVisible();
    for (const id of [1, 2, 3]) {
      await expect(page.locator(`[data-id="${id}"]`)).toBeVisible();
    }
  });

  test('should open an instance from the node sidebar', async ({ page }) => {
    await page.goto(topologyUrl);

    await page.locator('[data-id="2"]').click();
    const sidebar = page.getByTestId('mesh-viz-sidebar');
    await expect(sidebar).toBeVisible();
    await sidebar.getByTestId('name').getByRole('button', { name: 'exec-2.example.com' }).click();

    await expect(page).toHaveURL(/\/infrastructure\/instances\/2\//);
    await expect(
      page.getByRole('heading', { level: 1, name: 'exec-2.example.com', exact: true })
    ).toBeVisible();
  });

  test('should open an instance group from the node sidebar', async ({ page, mockDb }) => {
    mockDb.seed(groups, [buildInstanceGroup({ id: 7, name: 'Edge workers' })]);
    mockDb.seed(memberships, [{ id: 1, instance_group: 7, instance: 2 }]);
    await page.goto(topologyUrl);

    await page.locator('[data-id="2"]').click();
    await page.getByTestId('mesh-viz-sidebar').getByRole('link', { name: 'Edge workers' }).click();

    await expect(page).toHaveURL(/\/instance-groups\/7\//);
    await expect(
      page.getByRole('heading', { level: 1, name: 'Edge workers', exact: true })
    ).toBeVisible();
  });

  test('should render a large mesh', async ({ page, mockDb }) => {
    mockDb.seed(
      instances,
      Array.from({ length: 50 }, (_, index) =>
        buildInstance({
          id: index + 1,
          hostname: `E2EInstance${index + 1}`,
          node_type: index === 0 ? 'control' : 'execution',
          node_state: index % 3 === 0 ? 'ready' : 'installed',
          enabled: index % 4 !== 0,
        })
      )
    );
    await page.goto(topologyUrl);

    for (const name of ['E2EInstance1', 'E2EInstance25', 'E2EInstance50']) {
      await expect(page.getByText(name, { exact: true })).toBeVisible();
    }
  });
});
