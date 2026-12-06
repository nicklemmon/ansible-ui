import { buildEdaOrganization } from '../../support/factories';
import { expect, test } from '../../support/fixtures';
import { collections } from '../../support/handlers/resources';

test.describe('EDA projects', () => {
  test('should create a project and show its details', async ({ page, mockDb }) => {
    mockDb.seed(collections.edaOrganizations, [buildEdaOrganization({ id: 1 })]);

    await page.goto('/decisions/projects/create');

    await page.getByRole('textbox', { name: 'Name' }).fill('Event rules');
    await page.getByRole('button', { name: 'Organization' }).click();
    await page.getByRole('option', { name: 'Default' }).click();
    await page
      .getByRole('textbox', { name: 'Source control URL' })
      .fill('https://github.com/example/rules');
    await page.getByRole('button', { name: 'Create project' }).click();

    await expect(page.getByRole('heading', { level: 1, name: 'Event rules' })).toBeVisible();
    expect(mockDb.all(collections.edaProjects)).toEqual([
      expect.objectContaining({ name: 'Event rules', url: 'https://github.com/example/rules' }),
    ]);
  });
});
