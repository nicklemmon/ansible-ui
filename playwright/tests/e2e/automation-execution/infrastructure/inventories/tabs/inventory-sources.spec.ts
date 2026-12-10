import { expect, test } from '@playwright/test';
import { setupAfter, setupBefore } from '../../../../../../commands/setup';
import { Organization, Project, Inventory } from '@ansible/playwright/utils';

test.beforeEach(setupBefore({ path: '/execution/infrastructure/inventories' }));
test.afterEach(setupAfter);

// Source forms, schedules, and notifications are covered by
// playwright/integration/tests/controller/inventory-sources.spec.ts. Creating a
// source from a project stays live: it needs a synced project's inventory files.
test.describe('Inventory Source List', () => {
  test(
    'should create an inventory source from a project with all fields',
    { tag: ['@not_mock'] },
    async ({ page }) => {
      const organizationName = await Organization.ui.create(page);
      const projectName = await Project.ui.create(page, { organizationName });
      const { inventorySourceName, inventoryName } = await Inventory.ui.createSource(page, {
        organizationName,
        projectName,
      });

      await expect(page.getByTestId('name')).toContainText(inventorySourceName);
      await expect(page.getByTestId('source')).toContainText('Sourced from a Project');
      await expect(page.getByTestId('organization')).toContainText(organizationName);
      await expect(page.getByTestId('project')).toContainText(projectName);

      await Inventory.ui.delete(page, inventoryName);
      await Project.ui.delete(page, projectName);
      await Organization.ui.delete(page, organizationName);
    }
  );
});
