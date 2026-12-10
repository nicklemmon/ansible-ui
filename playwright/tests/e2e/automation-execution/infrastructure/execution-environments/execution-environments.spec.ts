import { clickPageAction } from '@ansible/playwright/commands/clickPageAction';
import { clickTableRow } from '@ansible/playwright/commands/clickTableRow';
import { confirmAndAssertDeletion } from '@ansible/playwright/commands/confirmAndAssertDeletion';
import { createE2EName } from '@ansible/playwright/commands/createE2EName';
import { filterTable } from '@ansible/playwright/commands/filterTable';
import { login, platformUI } from '@ansible/playwright/commands/login';
import { logout } from '@ansible/playwright/commands/logout';
import { navigateTo } from '@ansible/playwright/commands/navigateTo';
import { setupAfter, setupBefore } from '@ansible/playwright/commands/setup';
import { singleSelectByLabel } from '@ansible/playwright/commands/singleSelectByLabel';
import { PlatformOrganization } from '@ansible/platform-ui/interfaces/PlatformOrganization';
import { expect, test } from '@playwright/test';
import { Organization, User } from '@ansible/playwright/utils';

test.beforeEach(setupBefore({ path: '/execution/infrastructure/execution-environments' }));
test.afterEach(setupAfter);

test.describe('Execution Environments', () => {
  test.describe('Execution Environments: Create', () => {
    let organization: PlatformOrganization;

    test.beforeEach(async ({ page }) => {
      organization = await Organization.api.create(page);
    });

    test.afterEach(async ({ page }) => {
      await Organization.api.deleteByName(page, organization.name).catch(() => {});
    });

    test(
      'can create a new EE associated to a particular org, then visit the EE tab inside the org to view the EE and assert info',
      { tag: ['@not_mock'] },
      async ({ page }) => {
        const execEnvName = createE2EName('exec-env');
        const image = 'quay.io/ansible/awx-ee:latest';

        await navigateTo(page, 'Automation Execution', 'Infrastructure', 'Execution Environments');
        await page.getByText('Create execution environment', { exact: true }).click();

        await page.getByPlaceholder('Enter execution environment').fill(execEnvName);
        await page.getByPlaceholder('Enter image').fill(image);
        await singleSelectByLabel('Organization', organization.name, page);

        await page.getByRole('button', { name: 'Create execution environment' }).click();

        await expect(page.getByRole('heading', { name: execEnvName, exact: true })).toBeVisible();
        await expect(page.getByTestId('name')).toContainText(execEnvName);
        await expect(page.getByTestId('image')).toContainText(image);
        await expect(page.locator('#organization')).toContainText(organization.name);

        await page.locator('#organization').getByRole('link', { name: organization.name }).click();
        await expect(page.getByRole('heading', { name: organization.name })).toBeVisible();

        await page.getByRole('tab', { name: 'Execution Environments' }).click();

        await filterTable({ filterLabel: 'Name', filterValue: execEnvName }, page);
        await expect(page.locator('tbody')).toContainText(execEnvName);

        await page.locator('tbody tr').first().locator('button.toggle-kebab').first().click();
        await page.getByRole('menuitem', { name: 'Delete execution environment' }).click();
        await confirmAndAssertDeletion(page);
      }
    );

    test(
      'can create a new EE associated to a particular org, assign access to a user in that org, and login as that user to assert access to the EE',
      { tag: ['@not_mock'] },
      async ({ page }) => {
        const user = await User.api.create(page, { password: 'testPassword123!' });
        const execEnvName = createE2EName('exec-env');
        const image = 'quay.io/ansible/awx-ee:latest';

        await Organization.ui.addUser(page, organization.name, user.username, {
          roles: ['Organization Member'],
        });

        await navigateTo(page, 'Automation Execution', 'Infrastructure', 'Execution Environments');
        await page.getByText('Create execution environment', { exact: true }).click();

        await page.getByPlaceholder('Enter execution environment').fill(execEnvName);
        await page.getByPlaceholder('Enter image').fill(image);
        await singleSelectByLabel('Organization', organization.name, page);

        await page.getByRole('button', { name: 'Create execution environment' }).click();

        await expect(page.getByRole('heading', { name: execEnvName, exact: true })).toBeVisible();
        await expect(page.getByTestId('name')).toContainText(execEnvName);
        await expect(page.getByTestId('image')).toContainText(image);
        await expect(page.locator('#organization')).toContainText(organization.name);

        await logout(page);
        await login(page, platformUI, { username: user.username, password: 'testPassword123!' });

        await navigateTo(page, 'Automation Execution', 'Infrastructure', 'Execution Environments');
        await clickTableRow({ filterLabel: 'Name', text: execEnvName }, page);

        await expect(page.getByTestId('name')).toContainText(execEnvName);
        await expect(page.getByTestId('image')).toContainText(image);
        await expect(page.locator('#organization')).toContainText(organization.name);

        await page.getByLabel('kebab dropdown toggle').click();
        await expect(
          page.getByRole('menuitem', { name: 'Delete execution environment' })
        ).toHaveAttribute('aria-disabled', 'true');

        await logout(page, { username: user.username });
        await login(page);

        await navigateTo(page, 'Automation Execution', 'Infrastructure', 'Execution Environments');
        await clickTableRow({ filterLabel: 'Name', text: execEnvName }, page);
        await clickPageAction('Delete execution environment', page);
        await confirmAndAssertDeletion(page);

        await User.api.delete(page, user.id).catch(() => {});
      }
    );
  });
});
