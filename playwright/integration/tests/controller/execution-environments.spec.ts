import type { Page } from '@playwright/test';
import type { MockDb } from '../../support/db';
import { buildControllerOrganization, buildJobTemplate } from '../../support/factories';
import {
  buildExecutionEnvironment,
  type ControllerExecutionEnvironment,
} from '../../support/factories/controller-infrastructure';
import { expect, test } from '../../support/fixtures';
import { infrastructureCollections } from '../../support/handlers/controller-infrastructure';
import { collections } from '../../support/handlers/resources';
import { waitForBulkActionToClose } from '../../support/dialogs';

const { controllerExecutionEnvironments: environments } = infrastructureCollections;
const listUrl = '/execution/infrastructure/execution-environments';
const apiPath = '/api/controller/v2/execution_environments/';

function waitForApi(page: Page, method: string, pathname: string) {
  return page.waitForRequest(
    (request) => request.method() === method && new URL(request.url()).pathname === pathname
  );
}

async function confirmDelete(page: Page) {
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('checkbox', { name: /Yes, I confirm/ }).check();
  await dialog.getByRole('button', { name: /^Delete execution environment/ }).click();
  await waitForBulkActionToClose(page);
}

const names = (mockDb: MockDb) =>
  mockDb.all<ControllerExecutionEnvironment>(environments).map((ee) => ee.name);

const organization = { id: 1, name: 'Default', description: '' };

test.beforeEach(async ({ page, mockDb }) => {
  mockDb.seed(collections.controllerOrganizations, [buildControllerOrganization({ id: 1 })]);
  // Saving navigates to the details page without revalidating the record, so
  // within SWR's 2 s deduping window the page would show the old values. The
  // live suite turns deduping off the same way (`playwright/commands/setup.ts`).
  await page.addInitScript(() => {
    (window as unknown as Record<string, unknown>).__SWR_DEDUPING_INTERVAL__ = 0;
  });
});

test.describe('Controller execution environments', () => {
  test('should create an execution environment and show its details', async ({ page, mockDb }) => {
    await page.goto(`${listUrl}/add`);

    await page.getByPlaceholder('Enter execution environment').fill('Network EE');
    await page.getByPlaceholder('Enter image').fill('quay.io/ansible/network-ee:latest');
    await page.getByRole('button', { name: 'Organization' }).click();
    await page.getByRole('option', { name: 'Default' }).click();
    const createRequest = waitForApi(page, 'POST', apiPath);
    await page.getByRole('button', { name: 'Create execution environment' }).click();

    expect((await createRequest).postDataJSON()).toMatchObject({
      name: 'Network EE',
      image: 'quay.io/ansible/network-ee:latest',
      organization: 1,
    });
    await expect(
      page.getByRole('heading', { level: 1, name: 'Network EE', exact: true })
    ).toBeVisible();
    await expect(page.getByTestId('image')).toHaveText('quay.io/ansible/network-ee:latest');
    await expect(page.getByRole('link', { name: 'Default' })).toBeVisible();
    expect(names(mockDb)).toEqual(['Network EE']);
  });

  test.describe('existing environments', () => {
    test.beforeEach(({ mockDb }) => {
      mockDb.seed(environments, [
        buildExecutionEnvironment({
          id: 1,
          name: 'Network EE',
          organization: 1,
          summary_fields: {
            organization,
            user_capabilities: { edit: true, delete: true, copy: true },
          },
        }),
        buildExecutionEnvironment({ id: 2, name: 'Cloud EE', image: 'quay.io/cloud-ee' }),
        buildExecutionEnvironment({ id: 3, name: 'Legacy EE', image: 'quay.io/legacy-ee' }),
      ]);
    });

    test('should edit an execution environment from its details page', async ({ page, mockDb }) => {
      await page.goto(`${listUrl}/1/details`);
      await page.getByRole('button', { name: 'Edit execution environment' }).click();
      await expect(page.getByRole('heading', { name: 'Edit Network EE' })).toBeVisible();

      await page.getByPlaceholder('Enter execution environment').fill('Network EE edited');
      const patchRequest = waitForApi(page, 'PATCH', `${apiPath}1/`);
      await page.getByRole('button', { name: 'Save execution environment' }).click();

      expect((await patchRequest).postDataJSON()).toMatchObject({
        name: 'Network EE edited',
        image: 'quay.io/ansible/awx-ee:latest',
        organization: 1,
      });
      await expect(
        page.getByRole('heading', { level: 1, name: 'Network EE edited', exact: true })
      ).toBeVisible();
      expect(mockDb.get(environments, 1)).toMatchObject({ name: 'Network EE edited' });
    });

    test('should edit an execution environment from its row action', async ({ page, mockDb }) => {
      await page.goto(listUrl);
      await page
        .getByRole('row')
        .filter({ has: page.getByRole('link', { name: 'Cloud EE', exact: true }) })
        .getByRole('button', { name: 'Edit execution environment' })
        .click();
      await expect(page.getByRole('heading', { name: 'Edit Cloud EE' })).toBeVisible();

      await page.getByPlaceholder('Enter image').fill('quay.io/cloud-ee:2');
      const patchRequest = waitForApi(page, 'PATCH', `${apiPath}2/`);
      await page.getByRole('button', { name: 'Save execution environment' }).click();

      expect((await patchRequest).postDataJSON()).toMatchObject({
        name: 'Cloud EE',
        image: 'quay.io/cloud-ee:2',
      });
      await expect(page.getByTestId('image')).toHaveText('quay.io/cloud-ee:2');
      expect(mockDb.get(environments, 2)).toMatchObject({ image: 'quay.io/cloud-ee:2' });
    });

    test('should delete an execution environment from its details page', async ({
      page,
      mockDb,
    }) => {
      await page.goto(`${listUrl}/2/details`);
      await expect(
        page.getByRole('heading', { level: 1, name: 'Cloud EE', exact: true })
      ).toBeVisible();

      await page.getByRole('button', { name: 'kebab dropdown toggle' }).click();
      await page.getByRole('menuitem', { name: 'Delete execution environment' }).click();
      const deleteRequest = waitForApi(page, 'DELETE', `${apiPath}2/`);
      await confirmDelete(page);
      await deleteRequest;

      await expect(page.getByRole('link', { name: 'Network EE' })).toBeVisible();
      await expect(page.getByRole('link', { name: 'Cloud EE' })).toBeHidden();
      expect(names(mockDb)).toEqual(['Network EE', 'Legacy EE']);
    });

    test('should bulk delete execution environments from the toolbar', async ({ page, mockDb }) => {
      await page.goto(listUrl);

      for (const name of ['Cloud EE', 'Legacy EE']) {
        await page
          .getByRole('row')
          .filter({ has: page.getByRole('link', { name, exact: true }) })
          .getByRole('checkbox', { name: 'Select row' })
          .check();
      }
      await page.getByRole('button', { name: 'toolbar actions' }).click();
      await page.getByRole('menuitem', { name: 'Delete execution environments' }).click();
      await confirmDelete(page);

      await expect(page.getByRole('link', { name: 'Network EE' })).toBeVisible();
      await expect(page.getByRole('link', { name: 'Cloud EE' })).toBeHidden();
      await expect(page.getByRole('link', { name: 'Legacy EE' })).toBeHidden();
      expect(names(mockDb)).toEqual(['Network EE']);
    });

    test('should list the templates that use an execution environment', async ({
      page,
      mockDb,
    }) => {
      mockDb.seed(collections.controllerJobTemplates, [
        buildJobTemplate({ id: 1, name: 'Configure routers', execution_environment: 1 }),
        buildJobTemplate({ id: 2, name: 'Provision VMs', execution_environment: 2 }),
      ]);

      const templatesRequest = page.waitForRequest(
        (request) =>
          new URL(request.url()).pathname === '/api/controller/v2/unified_job_templates/' &&
          new URL(request.url()).searchParams.get('execution_environment__id') === '1'
      );
      await page.goto(`${listUrl}/1/templates`);

      await templatesRequest;
      await expect(page.getByRole('link', { name: 'Configure routers' })).toBeVisible();
      await expect(page.getByRole('link', { name: 'Provision VMs' })).toBeHidden();
    });
  });
});
