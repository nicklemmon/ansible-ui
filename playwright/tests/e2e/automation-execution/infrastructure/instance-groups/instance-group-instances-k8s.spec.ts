import { test, expect, Page } from '@playwright/test';
import { setupBefore, setupAfter } from '@ansible/playwright/commands/setup';
import { navigateTo } from '@ansible/playwright/commands/navigateTo';
import { createE2EName } from '@ansible/playwright/commands/createE2EName';
import { Instance, InstanceGroup } from '@ansible/playwright/utils';
import type { Instance as InstanceType } from '@ansible/awx-ui/interfaces/Instance';
import type { InstanceGroup as InstanceGroupType } from '@ansible/awx-ui/interfaces/InstanceGroup';
import { clickTableRow } from '@ansible/playwright/commands/clickTableRow';
import { expectRowToContain } from '@ansible/playwright/commands/expectRowToContain';

test.beforeEach(setupBefore({ path: '/' }));
test.afterEach(setupAfter);

test.describe('Instance Groups - Instances Tab (K8s)', () => {
  test.beforeEach('Check if running on K8s/OpenShift deployment', async ({ page }) => {
    // Skip test if not running on K8s/OpenShift deployment
    const isK8s = await isK8sDeployment(page);
    if (!isK8s) {
      test.skip(true, 'Test requires K8s/OpenShift deployment (IS_K8S=true)');
    }
  });

  test.describe('Health Check', () => {
    let instance: InstanceType;
    let instanceGroup: InstanceGroupType;

    test.beforeEach('Create instance and instance group', async ({ page }) => {
      // Create and associate an instance to an instance group
      instance = await Instance.api.create(
        page,
        createE2EName('', {
          noWhitespace: true,
        })
      );
      instanceGroup = await InstanceGroup.api.create(page, {
        name: createE2EName(),
      });

      // Directly associate the instance (immediate, no K8s reconciliation needed)
      await InstanceGroup.api.associateInstance(page, instanceGroup.id, instance.id);

      // Navigate to instance group Instances tab
      await navigateTo(page, 'Automation Execution', 'Infrastructure', 'Instance Groups');
      await clickTableRow({ filterLabel: 'Name', text: instanceGroup.name }, page);
      await expect(page.getByRole('heading', { name: instanceGroup.name })).toBeVisible();
      await page.getByRole('tab', { name: 'Instances', exact: true }).click();
    });

    test.afterEach('Delete instance and instance group', async ({ page }) => {
      if (instance) {
        await Instance.api.delete(page, instance.id);
      }
      if (instanceGroup) {
        await InstanceGroup.api.delete(page, instanceGroup.id);
      }
    });

    test(
      'can run health check from toolbar against an instance',
      { tag: ['@not_mock'] },
      async ({ page }) => {
        const isReady = await Instance.api.checkHealthCheckReady(page, instance.id);
        if (!isReady) {
          test.skip(
            true,
            'Instance not ready for health checks - infrastructure may be provisioning'
          );
        }

        const instanceRow = page.getByRole('row', { name: instance.hostname });
        await expect(instanceRow).toBeVisible({ timeout: 10000 });
        await instanceRow.getByRole('checkbox').check();
        await page
          .getByTestId('page-toolbar')
          .getByRole('button', { name: 'Run health check' })
          .click();

        const dialog = page.getByRole('dialog');
        await expect(dialog).toBeVisible();
        await expect(dialog.getByText('Run health checks on these instances')).toBeVisible();
        await dialog.locator('#confirm').click();
        await dialog.getByRole('button', { name: 'Run health check' }).click();
        await expect(page.getByRole('progressbar', { name: 'Processing' })).toBeVisible();
        await dialog.getByRole('button', { name: 'Close' }).click();
        await expect(dialog).not.toBeVisible();

        await expectRowToContain(instance.hostname, 'Running', page, 30000);
      }
    );

    test(
      'can run health check from row action against an instance',
      { tag: ['@not_mock'] },
      async ({ page }) => {
        const isReady = await Instance.api.checkHealthCheckReady(page, instance.id);
        if (!isReady) {
          test.skip(
            true,
            'Instance not ready for health checks - infrastructure may be provisioning'
          );
        }

        const instanceRow = page.getByRole('row', { name: instance.hostname });
        await expect(instanceRow).toBeVisible({ timeout: 10000 });
        await instanceRow.getByRole('button', { name: 'Run health check' }).click();
        await expect(
          page.getByTestId('alert-toaster').getByText('Running health check on')
        ).toBeVisible();
        await expectRowToContain(instance.hostname, 'Running', page, 30000);
      }
    );

    test(
      'can run health check from instance details page',
      { tag: ['@not_mock'] },
      async ({ page }) => {
        const isReady = await Instance.api.checkHealthCheckReady(page, instance.id);
        if (!isReady) {
          test.skip(
            true,
            'Instance not ready for health checks - infrastructure may be provisioning'
          );
        }

        const instanceRow = page.getByRole('row', { name: instance.hostname });
        await expect(instanceRow).toBeVisible({ timeout: 10000 });
        await instanceRow.getByRole('link', { name: instance.hostname }).click();

        await expect(page.getByTestId('status')).toHaveText('Installed');
        await expect(page.getByRole('button', { name: 'Run health check' })).toBeVisible();
        await page.getByRole('button', { name: 'Run health check' }).click();
        await expect(
          page.getByTestId('alert-toaster').getByText('Running health check on')
        ).toBeVisible();
        await expect(page.getByTestId('status')).toHaveText('Running', { timeout: 30000 });
      }
    );
  });
});

async function isK8sDeployment(page: Page): Promise<boolean> {
  return InstanceGroup.api.isK8sDeployment(page);
}
