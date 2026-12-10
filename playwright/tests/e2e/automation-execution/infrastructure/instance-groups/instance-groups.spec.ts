import { InstanceGroup as InstanceGroupType } from '@ansible/awx-ui/interfaces/InstanceGroup';
import { awxAPI } from '@ansible/playwright/commands/apiClient';
import { clickTableRow } from '@ansible/playwright/commands/clickTableRow';
import { createE2EName } from '@ansible/playwright/commands/createE2EName';
import { expectJobOutputSuccess } from '@ansible/playwright/commands/jobOutputStatus';
import { filterTable } from '@ansible/playwright/commands/filterTable';
import { navigateTo } from '@ansible/playwright/commands/navigateTo';
import { setupAfter, setupBefore } from '@ansible/playwright/commands/setup';
import {
  InstanceGroup,
  Inventory,
  Organization,
  Project,
  Team,
  User,
} from '@ansible/playwright/utils';
import { expect, test } from '@playwright/test';

test.beforeEach(setupBefore({ path: '/execution/infrastructure/instance-groups' }));
test.afterEach(setupAfter);

// Parameterized tests for instance groups and container groups
[
  { type: 'instance group', isContainer: false },
  { type: 'container group', isContainer: true },
].forEach(({ type, isContainer }) => {
  test.describe(`${type} tests`, () => {
    test.describe(`${type}: Team access tab`, () => {
      test(
        `should assign and remove team access to ${type}`,
        { tag: ['@not_mock'] },
        async ({ page }) => {
          const organizationName = await Organization.ui.create(page);
          const teamName = await Team.ui.create(page, { organizationName });
          const groupName = createE2EName(isContainer ? 'container-group' : 'instance-group');

          const group = await InstanceGroup.api.create(page, {
            name: groupName,
            is_container_group: isContainer,
            max_concurrent_jobs: 0,
            max_forks: 0,
            ...(isContainer
              ? { pod_spec_override: '', credential: null }
              : { policy_instance_minimum: 0, policy_instance_percentage: 0 }),
          });

          try {
            await navigateTo(page, 'Automation Execution', 'Infrastructure', 'Instance Groups');
            await clickTableRow({ filterLabel: 'Name', text: groupName }, page);

            await expect(page.getByRole('heading', { name: groupName })).toBeVisible();

            await page.getByRole('tab', { name: 'Team Access' }).click();

            // Verify empty state
            await expect(
              page.getByText(/No teams are assigned to this instance group./)
            ).toBeVisible();

            await page.getByRole('link', { name: 'Assign teams' }).click();

            // Step 1: Select team
            await expect(page.getByRole('heading', { name: 'Select team(s)' })).toBeVisible();
            await filterTable({ filterLabel: 'Name', filterValue: teamName }, page);
            const teamRow = page.getByRole('row').filter({ hasText: teamName });
            await teamRow.getByRole('checkbox').check();
            await page.getByTestId('Submit').click();

            // Step 2: Select roles
            await expect(
              page.getByRole('heading', { name: 'Select roles to apply' })
            ).toBeVisible();
            const adminRow = page.getByRole('row').filter({ hasText: 'InstanceGroup Admin' });
            await adminRow.getByRole('checkbox').check();
            await page.getByTestId('Submit').click();

            // Step 3: Review - confirm the assignment
            await expect(page.getByRole('heading', { name: 'Review' })).toBeVisible({
              timeout: 10000,
            });
            await page.getByTestId('Submit').click();

            // Wait for wizard to complete - should see success or redirect
            await expect(page.getByRole('heading', { name: 'Assign teams' })).toBeHidden({
              timeout: 10000,
            });

            // Navigate back to instance group Team Access tab
            await navigateTo(page, 'Automation Execution', 'Infrastructure', 'Instance Groups');
            await clickTableRow({ filterLabel: 'Name', text: groupName }, page);
            await page.getByRole('tab', { name: 'Team Access' }).click();

            // Verify team appears in list (should be only one)
            await expect(page.getByRole('link', { name: teamName })).toBeVisible({
              timeout: 15000,
            });

            // Remove team access - the button is in the Actions column (last cell in row)
            const teamAccessRow = page.getByRole('row').filter({ hasText: teamName });
            await teamAccessRow.locator('button').last().click();

            // Confirm deletion in modal
            await expect(page.getByRole('dialog')).toBeVisible({ timeout: 5000 });
            await page.locator('#confirm').click();
            await page.getByRole('dialog').getByRole('button', { name: 'Remove role' }).click();

            // Wait for removal and verify empty state
            await expect(page.getByRole('dialog')).toBeHidden({ timeout: 10000 });
            await expect(
              page.getByText(/No teams are assigned to this instance group./)
            ).toBeVisible({
              timeout: 10000,
            });
          } finally {
            await InstanceGroup.api.delete(page, group.id);
            await Team.ui.delete(page, teamName);
            await Organization.ui.delete(page, organizationName);
          }
        }
      );
    });

    test.describe(`${type}: User access tab`, () => {
      test(`should assign user access to ${type}`, { tag: ['@not_mock'] }, async ({ page }) => {
        const userInfo = await User.ui.create(page);
        const groupName = createE2EName(isContainer ? 'container-group' : 'instance-group');

        const group = await InstanceGroup.api.create(page, {
          name: groupName,
          is_container_group: isContainer,
          max_concurrent_jobs: 0,
          max_forks: 0,
          ...(isContainer ? { pod_spec_override: '' } : { policy_instance_minimum: 0 }),
        });

        try {
          await navigateTo(page, 'Automation Execution', 'Infrastructure', 'Instance Groups');
          await clickTableRow({ filterLabel: 'Name', text: groupName }, page);

          await expect(page.getByRole('heading', { name: groupName })).toBeVisible();

          await page.getByRole('tab', { name: 'User Access' }).click();

          await page.getByRole('link', { name: 'Assign users' }).click();

          // Step 1: Select user
          await expect(page.getByRole('heading', { name: 'Select user(s)' })).toBeVisible();
          await filterTable({ filterLabel: 'Username', filterValue: userInfo.userName }, page);
          const userRow = page.getByRole('row').filter({ hasText: userInfo.userName });
          await userRow.getByRole('checkbox').check();
          await page.getByTestId('Submit').click();

          // Step 2: Select roles
          await expect(page.getByRole('heading', { name: 'Select roles to apply' })).toBeVisible();
          const adminRow = page.getByRole('row').filter({ hasText: 'InstanceGroup Admin' });
          await adminRow.getByRole('checkbox').check();
          await page.getByTestId('Submit').click();

          // Step 3: Review - confirm the assignment
          await expect(page.getByRole('heading', { name: 'Review' })).toBeVisible({
            timeout: 10000,
          });
          await page.getByTestId('Submit').click();

          // Wait for wizard to complete
          await expect(page.getByRole('heading', { name: 'Assign users' })).toBeHidden({
            timeout: 10000,
          });

          // Navigate back to instance group User Access tab
          await navigateTo(page, 'Automation Execution', 'Infrastructure', 'Instance Groups');
          await clickTableRow({ filterLabel: 'Name', text: groupName }, page);
          await page.getByRole('tab', { name: 'User Access' }).click();

          // Verify user appears in list (should be only one)
          await expect(page.getByRole('link', { name: userInfo.userName })).toBeVisible({
            timeout: 15000,
          });
        } finally {
          await InstanceGroup.api.delete(page, group.id);
          await User.ui.delete(page, userInfo.userName);
        }
      });
    });
  });
});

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
