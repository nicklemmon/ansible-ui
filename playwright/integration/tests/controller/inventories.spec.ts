import { buildControllerOrganization, buildInventory } from '../../support/factories';
import { expect, test } from '../../support/fixtures';
import { collections } from '../../support/handlers/resources';

test.describe('Inventories', () => {
  test('should list inventories', async ({ page, mockDb }) => {
    mockDb.seed(collections.controllerInventories, [
      buildInventory({ id: 1, name: 'Production' }),
      buildInventory({ id: 2, name: 'Staging' }),
    ]);

    await page.goto('/execution/infrastructure/inventories');

    await expect(page.getByRole('heading', { level: 1, name: 'Inventories' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Production' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Staging' })).toBeVisible();
  });

  test('should show inventory details', async ({ page, mockDb }) => {
    mockDb.seed(collections.controllerInventories, [
      buildInventory({ id: 3, name: 'Edge sites', description: 'Retail stores' }),
    ]);

    await page.goto('/execution/infrastructure/inventories/inventory/3/details');

    await expect(page.getByRole('heading', { level: 1, name: 'Edge sites' })).toBeVisible();
    await expect(page.getByText('Retail stores')).toBeVisible();
  });

  test('should create an inventory and show its details', async ({ page, mockDb }) => {
    mockDb.seed(collections.controllerOrganizations, [buildControllerOrganization({ id: 1 })]);

    await page.goto('/execution/infrastructure/inventories/inventory/create');

    await page.getByRole('textbox', { name: 'Name' }).fill('Lab hosts');
    await page.getByRole('button', { name: 'Organization' }).click();
    await page.getByRole('option', { name: 'Default' }).click();
    await page.getByRole('button', { name: 'Create inventory' }).click();

    await expect(page.getByRole('heading', { level: 1, name: 'Lab hosts' })).toBeVisible();
    expect(mockDb.all(collections.controllerInventories)).toEqual([
      expect.objectContaining({ name: 'Lab hosts', organization: 1 }),
    ]);
  });
});
