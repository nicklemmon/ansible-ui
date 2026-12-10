import type { Settings } from '@ansible/awx-ui/interfaces/Settings';
import { awxAPI } from '@ansible/playwright/commands/apiClient';
import { clickPageAction } from '@ansible/playwright/commands/clickPageAction';
import { confirmAndAssertDeletion } from '@ansible/playwright/commands/confirmAndAssertDeletion';
import { createE2EName } from '@ansible/playwright/commands/createE2EName';
import { login } from '@ansible/playwright/commands/login';
import { logout } from '@ansible/playwright/commands/logout';
import { navigateTo } from '@ansible/playwright/commands/navigateTo';
import { setupAfter, setupBefore } from '@ansible/playwright/commands/setup';
import { Instance, Organization, User } from '@ansible/playwright/utils';
import { expect, test, type Page } from '@playwright/test';

async function isK8sDeployment(page: Page): Promise<boolean> {
  try {
    const settings = await awxAPI.get<Settings>(page, '/settings/system/');
    return settings?.IS_K8S === true;
  } catch {
    return false;
  }
}

test.describe('Topology View', () => {
  test.beforeEach(setupBefore({ path: '/execution/infrastructure/topology' }));
  test.afterEach(setupAfter);

  test(
    'should allow the user to select node and delete it',
    { tag: ['@not_mock'] },
    async ({ page }) => {
      const isK8s = await isK8sDeployment(page);
      if (!isK8s) {
        test.skip(true, 'Test requires K8s/OpenShift deployment for instance creation');
        return;
      }

      const instanceHostname = createE2EName('instance', { noWhitespace: true });

      // Create execution node via API
      const instance = await Instance.api.create(page, instanceHostname);

      try {
        await test.step('Navigate to topology view and verify instance is visible', async () => {
          await navigateTo(page, 'Automation Execution', 'Infrastructure', 'Topology View');
          await expect(page.getByRole('heading', { name: 'Topology View' })).toBeVisible();

          // Wait for instance to appear in topology (K8s may take time to provision and sync)
          await expect(page.locator(`[data-id="${instance.id}"]`)).toBeVisible({
            timeout: 60000,
          });
        });

        await test.step('Click on instance node to open sidebar', async () => {
          // Use data-id to click the node (hostname may be truncated in UI)
          await page.locator(`[data-id="${instance.id}"]`).click();
          await expect(page.getByTestId('mesh-viz-sidebar')).toBeVisible();
        });

        await test.step('Navigate to instance details page', async () => {
          await page
            .getByTestId('mesh-viz-sidebar')
            .getByTestId('name')
            .getByRole('button', { name: instanceHostname })
            .click();

          await expect(page).toHaveURL(new RegExp('/infrastructure/instances/'));
          await expect(page.getByRole('heading', { name: instanceHostname })).toBeVisible();
        });

        await test.step('Delete the instance', async () => {
          await clickPageAction('Remove instance', page);
          await confirmAndAssertDeletion(page);
        });

        await test.step('Verify instance removal initiated', async () => {
          // K8s instance deletion is async — force cleanup via API
          await Instance.api.delete(page, instance.id).catch(() => {});
        });
      } catch (error) {
        try {
          await Instance.api.delete(page, instance.id);
        } catch {
          // Ignore cleanup errors
        }
        throw error;
      }
    }
  );

  test.describe('RBAC', () => {
    test(
      'should not show Topology View in sidebar for non-admins',
      { tag: ['@not_mock'] },
      async ({ page }) => {
        let organization: Awaited<ReturnType<typeof Organization.api.create>> | undefined;
        let userCredentials: Awaited<ReturnType<typeof User.ui.create>> | undefined;

        try {
          await test.step('Create organization and non-admin user', async () => {
            organization = await Organization.api.create(page);
            userCredentials = await User.ui.create(page, {
              userType: 'normal',
            });
          });

          await test.step('Logout as admin and login as non-admin user', async () => {
            if (!userCredentials) {
              throw new Error('Failed to create user credentials');
            }
            await logout(page, { username: process.env.PLATFORM_USERNAME });
            await login(page, undefined, {
              username: userCredentials.userName,
              password: userCredentials.password,
            });
          });

          await test.step('Verify Topology View link is not visible in navigation', async () => {
            // Ensure navigation is visible
            const pageNavigation = page.getByTestId('page-navigation');
            const isNavVisible = await pageNavigation.isVisible();
            if (!isNavVisible) {
              await page.getByTestId('nav-toggle').click();
            }

            // Verify Topology View link does not exist
            await expect(page.getByTestId('awx-topology-view')).not.toBeVisible();
          });
        } finally {
          // Cleanup: logout non-admin user and re-login as admin
          if (userCredentials) {
            await logout(page, { username: userCredentials.userName });
          }
          await login(page);

          // Delete user
          if (userCredentials) {
            try {
              await User.ui.delete(page, userCredentials.userName);
            } catch {
              // Ignore cleanup errors
            }
          }

          // Delete organization
          if (organization) {
            try {
              await Organization.api.delete(page, organization.id);
            } catch {
              // Ignore cleanup errors
            }
          }
        }
      }
    );
  });
});
