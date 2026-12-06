import type { PlatformOrganization } from '@ansible/platform-ui/interfaces/PlatformOrganization';
import { clickTableRowAction } from '@ansible/playwright/commands/clickTableRowAction';
import { getTableRow } from '@ansible/playwright/commands/getTableRow';
import { navigateTo } from '@ansible/playwright/commands/navigateTo';
import { setupAfter, setupBefore } from '@ansible/playwright/commands/setup';
import { EdaProject, Organization } from '@ansible/playwright/utils';
import { expect, test } from '@playwright/test';

test.beforeEach(setupBefore({ path: '/decisions/projects' }));
test.afterEach(setupAfter);

// UI behavior of the projects list, details, and form (editing, deleting, syncing,
// sync warnings, and update-on-launch options) is covered by the MSW integration
// spec playwright/integration/tests/eda/projects.spec.ts. This spec keeps the flow
// that needs a real backend: importing a project from source control.
test.describe('EDA Projects List', () => {
  let organization: PlatformOrganization;

  test.beforeEach(async ({ page }) => {
    organization = await Organization.api.create(page);
  });

  test.afterEach(async ({ page }) => {
    await Organization.api.delete(page, organization.id);
  });

  test(
    'should create project, verify sync status, and delete project',
    { tag: ['@not_mock'] },
    async ({ page }) => {
      const edaProjectName = await EdaProject.ui.create(page, {
        organizationName: organization.name,
      });

      await expect(page.getByTestId('page-title')).toHaveText(edaProjectName);
      await expect(page.getByTestId('name')).toHaveText(edaProjectName);
      await expect(page.getByRole('link', { name: organization.name })).toBeVisible();
      await expect(page.getByText('Completed')).toBeVisible({ timeout: 60 * 1000 });

      await navigateTo(page, 'Automation Decisions', 'Projects');

      // Verify project sync is completed and sync button is visible
      const projectRow = await getTableRow(page, edaProjectName);
      await expect(projectRow.getByText('Completed')).toBeVisible({ timeout: 60 * 1000 });
      await expect(projectRow.getByRole('button', { name: 'Sync project' })).toBeVisible();

      await clickTableRowAction(
        {
          text: edaProjectName,
          action: 'Delete project',
          clearFilters: true,
        },
        page
      );
    }
  );
});
