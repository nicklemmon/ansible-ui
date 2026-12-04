import { HttpResponse } from 'msw';
import { buildJobTemplate, buildWorkflowJobTemplate } from '../../support/factories';
import { expect, test } from '../../support/fixtures';
import { collections } from '../../support/handlers/resources';
import { controller } from '../../support/http';

test.describe('Automation templates list', () => {
  test('should list job and workflow templates', async ({ page, mockDb }) => {
    mockDb.seed(collections.controllerJobTemplates, [
      buildJobTemplate({ id: 1, name: 'Patch Linux Hosts' }),
    ]);
    mockDb.seed(collections.controllerWorkflowJobTemplates, [
      buildWorkflowJobTemplate({ id: 2, name: 'Provision Cloud Infrastructure' }),
    ]);

    await page.goto('/execution/templates');

    await expect(
      page.getByRole('heading', { level: 1, name: 'Automation Templates' })
    ).toBeVisible();
    await expect(page.getByRole('link', { name: 'Patch Linux Hosts' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Provision Cloud Infrastructure' })).toBeVisible();
    await expect(
      page
        .getByRole('row')
        .filter({ hasText: 'Patch Linux Hosts' })
        .getByText('Job template', { exact: true })
    ).toBeVisible();
    await expect(
      page
        .getByRole('row')
        .filter({ hasText: 'Provision Cloud Infrastructure' })
        .getByText('Workflow job template', { exact: true })
    ).toBeVisible();
  });

  test('should show an empty state when there are no templates', async ({ page }) => {
    await page.goto('/execution/templates');

    await expect(page.getByRole('heading', { name: 'No templates yet' })).toBeVisible();
    await expect(page.getByText('Create a template to populate this list.')).toBeVisible();
  });

  test('should delete a job template from its row actions', async ({ page, mockDb }) => {
    mockDb.seed(collections.controllerJobTemplates, [
      buildJobTemplate({ id: 1, name: 'Keep me' }),
      buildJobTemplate({ id: 2, name: 'Remove me' }),
    ]);
    await page.goto('/execution/templates');

    const row = page.getByRole('row').filter({ hasText: 'Remove me' });
    await row.getByRole('button', { name: 'kebab dropdown toggle' }).click();
    await page.getByRole('menuitem', { name: 'Delete template' }).click();

    const dialog = page.getByRole('dialog');
    await dialog.getByRole('checkbox', { name: /Yes, I confirm/ }).check();
    await dialog.getByRole('button', { name: 'Delete template', exact: true }).click();
    // The progress dialog closes itself after a successful delete.
    await expect(dialog).toBeHidden();

    await expect(page.getByRole('link', { name: 'Remove me' })).toBeHidden();
    await expect(page.getByRole('link', { name: 'Keep me' })).toBeVisible();
    expect(mockDb.get(collections.controllerJobTemplates, 2)).toBeUndefined();
  });

  test('should show an error state when templates fail to load', async ({ page, network }) => {
    network.use(
      controller.get('/api/controller/v2/unified_job_templates/', ({ response }) =>
        response.untyped(HttpResponse.json({ detail: 'Internal server error' }, { status: 500 }))
      )
    );

    await page.goto('/execution/templates');

    await expect(page.getByRole('heading', { name: 'Error loading templates' })).toBeVisible();
  });
});
