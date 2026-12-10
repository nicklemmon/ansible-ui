import { InstanceGroup as InstanceGroupType } from '@ansible/awx-ui/interfaces/InstanceGroup';
import { awxAPI } from '@ansible/playwright/commands/apiClient';
import { clickTableRow } from '@ansible/playwright/commands/clickTableRow';
import { createE2EName } from '@ansible/playwright/commands/createE2EName';
import { expectJobOutputSuccess } from '@ansible/playwright/commands/jobOutputStatus';
import { filterTable } from '@ansible/playwright/commands/filterTable';
import { navigateTo } from '@ansible/playwright/commands/navigateTo';
import { setupAfter, setupBefore } from '@ansible/playwright/commands/setup';
import { Inventory, Organization, Project } from '@ansible/playwright/utils';
import { expect, test } from '@playwright/test';

test.beforeEach(setupBefore({ path: '/execution/infrastructure/instance-groups' }));
test.afterEach(setupAfter);

// Parameterized tests for instance groups and container groups

// Non-parameterized test for Jobs tab (UAT)
test.describe('Instance Groups: Jobs Tab', () => {
  // Increase timeout for this complex UAT test that creates multiple resources and runs a job
  test.setTimeout(180000); // 3 minutes

  test(
    'should launch job, view in instance group jobs tab, and delete',
    { tag: ['@not_mock'] },
    async ({ page }) => {
      const organizationName = await Organization.ui.create(page);
      const projectName = await Project.ui.create(page, { organizationName });
      const inventoryName = await Inventory.ui.create(page, { organizationName });

      // Get the default instance group
      const defaultInstanceGroups = await awxAPI.get<{ results: InstanceGroupType[] }>(
        page,
        '/instance_groups/?name=default'
      );

      if (!defaultInstanceGroups || defaultInstanceGroups.results.length === 0) {
        throw new Error('Default instance group not found');
      }

      const defaultInstanceGroup = defaultInstanceGroups.results[0];

      // Create job template
      const jobTemplateName = createE2EName('job-template');
      await navigateTo(page, 'Automation Execution', 'Templates');
      await page.getByText('Create template', { exact: true }).click();
      await page.getByRole('menuitem', { name: 'Create job template' }).click();

      await page.getByPlaceholder('Enter job template name').fill(jobTemplateName);

      await page.getByRole('button', { name: 'Inventory' }).click();
      await page.getByRole('textbox', { name: 'Search input' }).fill(inventoryName);
      await page.getByRole('option', { name: inventoryName, exact: true }).click();

      await page.locator('#project-select').click();
      await page.getByRole('option', { name: projectName }).click();
      await page.getByPlaceholder('Add a project, then select a').click();
      await page.getByPlaceholder('Add a project, then select a').fill('hello');
      await page.getByRole('option', { name: 'hello_world.yml' }).click();

      await page.getByRole('button', { name: 'Create job template' }).click();
      await expect(page.getByRole('heading', { name: jobTemplateName })).toBeVisible();

      // Launch the job
      await navigateTo(page, 'Automation Execution', 'Templates');
      await filterTable({ filterLabel: 'Name', filterValue: jobTemplateName }, page);

      const row = page.getByRole('row').filter({ hasText: jobTemplateName });
      await row.getByLabel('Launch template').click();

      await expect(page.getByRole('tab', { name: 'Output' })).toBeVisible({ timeout: 30000 });
      await expectJobOutputSuccess(page);

      try {
        // Navigate to instance group jobs tab
        await navigateTo(page, 'Automation Execution', 'Infrastructure', 'Instance Groups');
        await clickTableRow({ filterLabel: 'Name', text: defaultInstanceGroup.name }, page);

        await expect(page.getByRole('heading', { name: defaultInstanceGroup.name })).toBeVisible();

        await page.getByRole('tab', { name: 'Jobs' }).click();

        // Verify job appears in the instance group's jobs list
        await filterTable({ filterLabel: 'Name', filterValue: jobTemplateName }, page);
        await expect(page.getByRole('link', { name: jobTemplateName })).toBeVisible({
          timeout: 30_000,
        });

        // Delete the job - find the row and click the kebab action
        const jobRow = page.getByRole('row').filter({ hasText: jobTemplateName });
        await jobRow.locator('button').last().click(); // Click kebab/action button
        await page.getByRole('menuitem', { name: 'Delete job' }).click();

        await page.locator('#confirm').click();
        await page.getByRole('dialog').getByRole('button', { name: 'Delete job' }).click();

        // Wait for dialog to close
        await expect(page.getByRole('dialog')).toBeHidden({ timeout: 10000 });
        await expect(page.getByRole('heading', { name: defaultInstanceGroup.name })).toBeVisible();
      } finally {
        // Cleanup using UI delete methods which handle their own error recovery
        // Delete job template via UI (faster than searching via API)
        await navigateTo(page, 'Automation Execution', 'Templates');
        await filterTable({ filterLabel: 'Name', filterValue: jobTemplateName }, page);
        const templateRow = page.getByRole('row').filter({ hasText: jobTemplateName });
        if (await templateRow.isVisible({ timeout: 5000 }).catch(() => false)) {
          await templateRow.locator('button').last().click();
          await page.getByRole('menuitem', { name: 'Delete template' }).click();
          await page.locator('#confirm').click();
          await page.getByRole('dialog').getByRole('button', { name: 'Delete template' }).click();
          await expect(
            page.getByRole('dialog', { name: 'Permanently delete job template' })
          ).toBeHidden({ timeout: 30_000 });
        }

        await Inventory.ui.delete(page, inventoryName);
        await Project.ui.delete(page, projectName);
        await Organization.ui.delete(page, organizationName);
      }
    }
  );
});
