import type { MockDb } from '../../support/db';
import { buildJob } from '../../support/factories/controller-administration';
import { expect, test } from '../../support/fixtures';
import { administrationCollections } from '../../support/handlers/controller-administration';
import { waitForBulkActionToClose } from '../../support/dialogs';

const { controllerJobs: jobs } = administrationCollections;

const jobNames = (mockDb: MockDb) =>
  mockDb.all<{ id: number; name: string }>(jobs).map((job) => job.name);

async function confirmDelete(page: import('@playwright/test').Page) {
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('checkbox', { name: /Yes, I confirm/ }).check();
  await dialog.getByRole('button', { name: /^Delete job/ }).click();
  await waitForBulkActionToClose(page);
}

test.describe('Controller jobs list', () => {
  test.beforeEach(({ mockDb }) => {
    mockDb.seed(jobs, [
      buildJob({ id: 11, name: 'Deploy routers' }),
      buildJob({ id: 12, name: 'Patch servers' }),
      buildJob({ id: 13, name: 'Backup switches' }),
    ]);
  });

  test('should delete a job from its row actions', async ({ page, mockDb }) => {
    await page.goto('/execution/jobs');
    await page
      .getByRole('row')
      .filter({ has: page.getByRole('link', { name: 'Patch servers' }) })
      .getByRole('button', { name: 'kebab dropdown toggle' })
      .click();
    await page.getByRole('menuitem', { name: 'Delete job' }).click();
    await confirmDelete(page);

    await expect(page.getByRole('link', { name: 'Patch servers' })).toBeHidden();
    expect(jobNames(mockDb)).toEqual(['Deploy routers', 'Backup switches']);
  });

  test('should bulk delete jobs from the toolbar', async ({ page, mockDb }) => {
    await page.goto('/execution/jobs');
    for (const name of ['Deploy routers', 'Backup switches']) {
      await page
        .getByRole('row')
        .filter({ has: page.getByRole('link', { name }) })
        .getByRole('checkbox', { name: 'Select row' })
        .check();
    }
    await page.getByRole('button', { name: 'toolbar actions' }).click();
    await page.getByRole('menuitem', { name: 'Delete jobs' }).click();
    await confirmDelete(page);

    await expect(page.getByRole('link', { name: 'Deploy routers' })).toBeHidden();
    expect(jobNames(mockDb)).toEqual(['Patch servers']);
  });
});
