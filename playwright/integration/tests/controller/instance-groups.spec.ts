import type { Page } from '@playwright/test';
import type { MockDb } from '../../support/db';
import {
  buildInstanceGroup,
  type ControllerInstanceGroup,
} from '../../support/factories/controller-inventories';
import { expect, test } from '../../support/fixtures';
import {
  infrastructureCollections,
  instanceGroupOptionsHandler,
} from '../../support/handlers/controller-infrastructure';
import { waitForBulkActionToClose } from '../../support/dialogs';

const { controllerInstanceGroups: groups } = infrastructureCollections;
const listUrl = '/execution/infrastructure/instance-groups';
const apiPath = '/api/controller/v2/instance_groups/';

function waitForApi(page: Page, method: string, pathname: string) {
  return page.waitForRequest(
    (request) => request.method() === method && new URL(request.url()).pathname === pathname
  );
}

async function confirmDelete(page: Page) {
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('checkbox', { name: /Yes, I confirm/ }).check();
  await dialog.getByRole('button', { name: /^Delete/ }).click();
  await waitForBulkActionToClose(page);
}

const names = (mockDb: MockDb) =>
  mockDb.all<ControllerInstanceGroup>(groups).map((group) => group.name);

/** The capacity fields both forms share; instance groups add the policy fields. */
async function fillCapacity(page: Page, isContainer: boolean) {
  if (!isContainer) {
    await page.getByRole('spinbutton', { name: 'Policy instance minimum' }).fill('1');
    await page.getByRole('spinbutton', { name: 'Policy instance percentage' }).fill('2');
  }
  await page.getByRole('spinbutton', { name: 'Max concurrent jobs' }).fill('3');
  await page.getByRole('spinbutton', { name: 'Max forks' }).fill('4');
}

async function expectCapacityDetails(page: Page, isContainer: boolean) {
  if (!isContainer) {
    await expect(page.getByTestId('policy-instance-minimum')).toContainText('1');
    await expect(page.getByTestId('policy-instance-percentage')).toContainText('2%');
  }
  await expect(page.getByTestId('max-concurrent-jobs')).toContainText('3');
  await expect(page.getByTestId('max-forks')).toContainText('4');
}

const capacity = (isContainer: boolean) => ({
  ...(isContainer ? {} : { policy_instance_minimum: 1, policy_instance_percentage: 2 }),
  max_concurrent_jobs: 3,
  max_forks: 4,
});

test.use({ handlers: [instanceGroupOptionsHandler] });

test.beforeEach(async ({ page }) => {
  // Saving navigates to the details page without revalidating the record, so
  // within SWR's 2 s deduping window the page would show the old values.
  await page.addInitScript(() => {
    (window as unknown as Record<string, unknown>).__SWR_DEDUPING_INTERVAL__ = 0;
  });
});

for (const { type, isContainer } of [
  { type: 'instance group', isContainer: false },
  { type: 'container group', isContainer: true },
]) {
  test.describe(`Controller ${type}s`, () => {
    test(`should create a ${type}, show its details, and delete it`, async ({ page, mockDb }) => {
      await page.goto(listUrl);
      await page.getByRole('button', { name: 'dropdown toggle', exact: true }).click();
      await page.getByRole('menuitem', { name: `Create ${type}` }).click();

      await page.getByPlaceholder(`Enter ${type} name`).fill('Edge workers');
      await fillCapacity(page, isContainer);
      const createRequest = waitForApi(page, 'POST', apiPath);
      await page.getByRole('button', { name: `Create ${type}` }).click();

      expect((await createRequest).postDataJSON()).toMatchObject({
        name: 'Edge workers',
        ...capacity(isContainer),
      });
      await expect(
        page.getByRole('heading', { level: 1, name: 'Edge workers', exact: true })
      ).toBeVisible();
      await expectCapacityDetails(page, isContainer);
      expect(mockDb.all(groups)).toEqual([
        expect.objectContaining({ name: 'Edge workers', is_container_group: isContainer }),
      ]);

      await page.getByRole('button', { name: 'kebab dropdown toggle' }).click();
      await page.getByRole('menuitem', { name: `Delete ${type}` }).click();
      await confirmDelete(page);

      await expect(
        page.getByRole('heading', { level: 1, name: 'Instance Groups', exact: true })
      ).toBeVisible();
      expect(names(mockDb)).toEqual([]);
    });

    test.describe('existing groups', () => {
      test.beforeEach(({ mockDb }) => {
        mockDb.seed(
          groups,
          ['Edge workers', 'Cloud workers', 'Lab workers'].map((name, index) =>
            buildInstanceGroup({
              id: index + 1,
              name,
              is_container_group: isContainer,
              // The generated schema omits the capacity limits the API returns.
              ...({ max_concurrent_jobs: 0, max_forks: 0 } as Partial<ControllerInstanceGroup>),
            })
          )
        );
      });

      test(`should edit a ${type} from its row action`, async ({ page, mockDb }) => {
        await page.goto(listUrl);
        await page
          .getByRole('row')
          .filter({ has: page.getByRole('link', { name: 'Cloud workers', exact: true }) })
          .getByRole('button', { name: `Edit ${type}` })
          .click();
        await expect(page.getByRole('heading', { name: 'Edit Cloud workers' })).toBeVisible();

        await page.getByRole('textbox', { name: 'Name' }).fill('Cloud workers edited');
        await fillCapacity(page, isContainer);
        const patchRequest = waitForApi(page, 'PATCH', `${apiPath}2/`);
        await page.getByRole('button', { name: `Save ${type}` }).click();

        expect((await patchRequest).postDataJSON()).toMatchObject({
          name: 'Cloud workers edited',
          ...capacity(isContainer),
        });
        await expect(
          page.getByRole('heading', { level: 1, name: 'Cloud workers edited', exact: true })
        ).toBeVisible();
        await expectCapacityDetails(page, isContainer);
        expect(mockDb.get(groups, 2)).toMatchObject(capacity(isContainer));
      });

      test(`should edit a ${type} from its details page`, async ({ page, mockDb }) => {
        await page.goto(`${listUrl}/1/details`);
        await page.getByRole('button', { name: `Edit ${type}` }).click();
        await expect(page.getByRole('heading', { name: 'Edit Edge workers' })).toBeVisible();

        await page.getByRole('textbox', { name: 'Name' }).fill('Edge workers edited');
        await fillCapacity(page, isContainer);
        await page.getByRole('button', { name: `Save ${type}` }).click();

        await expect(
          page.getByRole('heading', { level: 1, name: 'Edge workers edited', exact: true })
        ).toBeVisible();
        await expectCapacityDetails(page, isContainer);
        expect(mockDb.get(groups, 1)).toMatchObject({
          name: 'Edge workers edited',
          ...capacity(isContainer),
        });
      });

      test(`should bulk delete ${type}s from the toolbar`, async ({ page, mockDb }) => {
        await page.goto(listUrl);

        for (const name of ['Cloud workers', 'Lab workers']) {
          await page
            .getByRole('row')
            .filter({ has: page.getByRole('link', { name, exact: true }) })
            .getByRole('checkbox', { name: 'Select row' })
            .check();
        }
        await page.getByRole('button', { name: 'toolbar actions' }).click();
        // The toolbar action has one name for both group types.
        await page.getByRole('menuitem', { name: 'Delete instance groups' }).click();
        await confirmDelete(page);

        await expect(page.getByRole('link', { name: 'Edge workers' })).toBeVisible();
        await expect(page.getByRole('link', { name: 'Cloud workers' })).toBeHidden();
        expect(names(mockDb)).toEqual(['Edge workers']);
      });
    });
  });
}
