import { test, expect, type Page } from '@playwright/test';
import type { Instance as InstanceType } from '@ansible/awx-ui/interfaces/Instance';
import { setupBefore, setupAfter } from '@ansible/playwright/commands/setup';
import { navigateTo } from '@ansible/playwright/commands/navigateTo';
import { clickTableRow } from '@ansible/playwright/commands/clickTableRow';
import { clickTableRowAction } from '@ansible/playwright/commands/clickTableRowAction';
import { expectRowToContain } from '@ansible/playwright/commands/expectRowToContain';
import { selectTableRow } from '@ansible/playwright/commands/selectTableRow';
import { awxAPI } from '@ansible/playwright/commands/apiClient';
import { createE2EName } from '@ansible/playwright/commands/createE2EName';
import { Instance } from '@ansible/playwright/utils';

async function isK8sDeployment(page: Page): Promise<boolean> {
  try {
    const settings = await awxAPI.get<{ IS_K8S?: boolean }>(page, '/settings/system/');
    return settings?.IS_K8S === true;
  } catch {
    return false;
  }
}

test.describe('Instances (K8s)', () => {
  test.beforeEach(setupBefore({ path: '/' }));
  test.afterEach(setupAfter);

  test.beforeEach('Check if running on K8s/OpenShift deployment', async ({ page }) => {
    await page.waitForResponse(
      (response) => response.url().includes('/controller/v2/me') && response.status() === 200,
      { timeout: 10000 }
    );
    const isK8s = await isK8sDeployment(page);
    if (!isK8s) {
      test.skip(true, 'Test requires K8s/OpenShift deployment (IS_K8S=true)');
    }
  });

  test.describe('Create', () => {});

  test.describe('Edit and View', () => {
    let instance: InstanceType;

    test.beforeEach('Create instance', async ({ page }) => {
      const hostname = createE2EName('instance', { noWhitespace: true });
      instance = await Instance.api.create(page, hostname);
    });

    test.afterEach('Delete instance', async ({ page }) => {
      if (instance) {
        await Instance.api.delete(page, instance.id);
      }
    });

    test(
      'can verify download bundle link on details page',
      { tag: ['@not_mock'] },
      async ({ page }) => {
        await navigateTo(page, 'Automation Execution', 'Infrastructure', 'Instances');
        await clickTableRow({ filterLabel: 'Hostname', text: instance.hostname }, page);

        await expect(page.getByRole('heading', { name: instance.hostname })).toBeVisible();
        await expect(page.getByRole('tab', { name: 'Details' })).toHaveAttribute(
          'aria-selected',
          'true'
        );

        // Verify download bundle link exists and has correct attributes
        const downloadLink = page.getByTestId('download-bundle').getByRole('link');
        await expect(downloadLink).toBeVisible();
        await expect(downloadLink).toHaveAttribute('download');
        await expect(downloadLink).toHaveAttribute('href', instance.related?.install_bundle || '');
      }
    );
  });

  test.describe('Remove', () => {});

  test.describe('Health Checks', () => {
    let instance: InstanceType;

    test.beforeEach('Create instance', async ({ page }) => {
      const hostname = createE2EName('instance-health', { noWhitespace: true });
      instance = await Instance.api.create(page, hostname);
      await navigateTo(page, 'Automation Execution', 'Infrastructure', 'Instances');
    });

    test.afterEach('Delete instance', async ({ page }) => {
      if (instance) {
        await Instance.api.delete(page, instance.id);
      }
    });

    test('can run health check from list toolbar', { tag: ['@not_mock'] }, async ({ page }) => {
      await selectTableRow({ filterLabel: 'Hostname', filterValue: instance.hostname }, page);
      await page.getByRole('button', { name: 'Actions' }).click();
      await expect(page.getByRole('menuitem', { name: 'Run health check' })).toBeVisible();
      await page.getByRole('menuitem', { name: 'Run health check' }).click();

      const dialog = page.getByRole('dialog');
      await expect(dialog).toBeVisible();
      await expect(dialog.getByText('Run health checks on these instances')).toBeVisible();
      await expect(
        dialog.getByRole('gridcell', { name: instance.hostname, exact: true })
      ).toBeVisible();

      await dialog.locator('#confirm').click();
      await dialog.getByRole('button', { name: 'Run health check' }).click();

      await expect(page.getByRole('progressbar', { name: 'Processing' })).toBeVisible();
      await dialog.getByRole('button', { name: 'Close' }).click();
      await expect(dialog).not.toBeVisible();

      await expectRowToContain(instance.hostname, 'Running', page, 30000);
    });

    test('can run health check from details page', { tag: ['@not_mock'] }, async ({ page }) => {
      await clickTableRow({ filterLabel: 'Hostname', text: instance.hostname }, page);
      await expect(page.getByRole('heading', { name: instance.hostname })).toBeVisible();

      await expect(page.getByRole('button', { name: 'Run health check' })).toBeVisible();
      await page.getByRole('button', { name: 'Run health check' }).click();

      await expect(
        page.getByTestId('alert-toaster').getByText('Running health check on')
      ).toBeVisible();
      await expect(page.getByTestId('status')).toContainText('Running');
    });

    test('can run health check from list row action', { tag: ['@not_mock'] }, async ({ page }) => {
      await clickTableRowAction(
        {
          filterLabel: 'Hostname',
          text: instance.hostname,
          action: 'Run health check',
          inKebab: false,
        },
        page
      );

      await expect(
        page.getByTestId('alert-toaster').getByText('Running health check on')
      ).toBeVisible();
      await expectRowToContain(instance.hostname, 'Running', page, 30000);
    });
  });

  test.describe('Peers Tab', () => {
    let instance: InstanceType;
    let instanceToAssociate: InstanceType;

    test.beforeEach('Create instances', async ({ page }) => {
      const hostname1 = createE2EName('instance-peers', { noWhitespace: true });
      const hostname2 = createE2EName('instance-to-associate', { noWhitespace: true });
      instance = await Instance.api.create(page, hostname1, 8888);
      instanceToAssociate = await Instance.api.create(page, hostname2, 9999);
      await navigateTo(page, 'Automation Execution', 'Infrastructure', 'Instances');
    });

    test.afterEach('Delete instances', async ({ page }) => {
      if (instance) {
        await Instance.api.delete(page, instance.id);
      }
      if (instanceToAssociate) {
        await Instance.api.delete(page, instanceToAssociate.id);
      }
    });
  });

  test.describe('Listener Addresses Tab', () => {
    let instance: InstanceType;

    test.beforeEach('Create instance', async ({ page }) => {
      const hostname = createE2EName('instance-listener', { noWhitespace: true });
      instance = await Instance.api.create(page, hostname, 8888);
    });

    test.afterEach('Delete instance', async ({ page }) => {
      if (instance) {
        await Instance.api.delete(page, instance.id);
      }
    });
  });
});
