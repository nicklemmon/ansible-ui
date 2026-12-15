import type { Page } from '@playwright/test';
import { buildJobTemplate } from '../../support/factories';
import { buildProject } from '../../support/factories/controller-inventories';
import { expect, test } from '../../support/fixtures';
import { administrationCollections } from '../../support/handlers/controller-administration';
import { collections } from '../../support/handlers/resources';

const { controllerProjects: projects } = administrationCollections;
const listUrl = '/execution/projects';

const copyRequest = (page: Page, id: number) =>
  page.waitForRequest(
    (request) =>
      request.method() === 'POST' &&
      new URL(request.url()).pathname === `/api/controller/v2/projects/${id}/copy/`
  );

test.beforeEach(async ({ page, mockDb }) => {
  mockDb.seed(projects, [
    buildProject({ id: 1, name: 'Playbooks' }),
    buildProject({ id: 2, name: 'Network playbooks' }),
  ]);
  // Saving navigates to the details page without revalidating the record.
  await page.addInitScript(() => {
    (window as unknown as Record<string, unknown>).__SWR_DEDUPING_INTERVAL__ = 0;
  });
});

test.describe('Controller projects', () => {
  test('should edit a project name from its details page', async ({ page, mockDb }) => {
    await page.goto(`${listUrl}/1/details`);
    await page.getByRole('button', { name: 'Edit project' }).click();
    await expect(page.getByRole('heading', { name: 'Edit Playbooks' })).toBeVisible();

    await page.getByRole('textbox', { name: 'Name', exact: true }).fill('Playbooks - edited');
    await page.getByRole('button', { name: 'Save project', exact: true }).click();

    await expect(
      page.getByRole('heading', { level: 1, name: 'Playbooks - edited', exact: true })
    ).toBeVisible();
    expect(mockDb.get(projects, 1)).toMatchObject({ name: 'Playbooks - edited' });
  });

  test('should duplicate a project from its row and from its details page', async ({
    page,
    mockDb,
  }) => {
    await page.goto(listUrl);
    const fromRow = copyRequest(page, 1);
    await page
      .getByRole('row')
      .filter({ has: page.getByRole('link', { name: 'Playbooks', exact: true }) })
      .getByRole('button', { name: 'kebab dropdown toggle' })
      .click();
    await page.getByRole('menuitem', { name: 'Duplicate project' }).click();
    const rowName = ((await fromRow).postDataJSON() as { name: string }).name;
    expect(rowName).toMatch(/^Playbooks @ /);
    await expect(page.getByTestId('alert-toaster')).toContainText('duplicated');

    await page.goto(`${listUrl}/2/details`);
    const fromDetails = copyRequest(page, 2);
    await page.getByRole('button', { name: 'kebab dropdown toggle' }).click();
    await page.getByRole('menuitem', { name: 'Duplicate project' }).click();
    const detailsName = ((await fromDetails).postDataJSON() as { name: string }).name;
    expect(detailsName).toMatch(/^Network playbooks @ /);
    await expect(page.getByTestId('alert-toaster')).toContainText('duplicated');

    expect(
      mockDb.all<{ id: number; name: string }>(projects).map((project) => project.name)
    ).toEqual(['Playbooks', 'Network playbooks', rowName, detailsName]);
  });

  test('should list the job templates that use a project', async ({ page, mockDb }) => {
    mockDb.seed(collections.controllerJobTemplates, [
      buildJobTemplate({ id: 1, name: 'Deploy routers', project: 2 }),
      buildJobTemplate({ id: 2, name: 'Patch servers', project: 1 }),
    ]);

    await page.goto(`${listUrl}/2/job-templates`);

    await expect(page.getByRole('link', { name: 'Deploy routers' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Patch servers' })).toBeHidden();
  });
});
