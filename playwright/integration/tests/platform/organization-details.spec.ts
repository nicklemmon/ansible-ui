import { buildGatewayOrganization } from '../../support/factories';
import { expect, test } from '../../support/fixtures';
import { collections } from '../../support/handlers/resources';

test.describe('Platform organization details and form', () => {
  test('should show organization details', async ({ page, mockDb }) => {
    mockDb.seed(collections.gatewayOrganizations, [
      buildGatewayOrganization({ id: 7, name: 'Operations', description: 'Ops team' }),
    ]);

    await page.goto('/access/organizations/7/details');

    await expect(page.getByRole('heading', { level: 1, name: 'Operations' })).toBeVisible();
    await expect(page.getByText('Ops team')).toBeVisible();
  });

  test('should create an organization and show its details', async ({ page, mockDb }) => {
    await page.goto('/access/organizations/create');

    await page.getByRole('textbox', { name: 'Name' }).fill('Research');
    await page.getByRole('textbox', { name: 'Description' }).fill('Lab automation');
    // Without controller instance groups or galaxy credentials, the wizard goes straight to review.
    await page.getByRole('button', { name: 'Next' }).click();
    await expect(page.getByRole('heading', { level: 2, name: 'Review' })).toBeVisible();
    await page.getByRole('button', { name: 'Finish' }).click();

    await expect(page.getByRole('heading', { level: 1, name: 'Research' })).toBeVisible();
    expect(mockDb.all(collections.gatewayOrganizations)).toEqual([
      expect.objectContaining({ name: 'Research', description: 'Lab automation' }),
    ]);
  });
});
