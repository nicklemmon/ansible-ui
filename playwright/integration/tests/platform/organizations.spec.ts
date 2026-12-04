import { HttpResponse } from 'msw';
import { buildGatewayOrganization } from '../../support/factories';
import { expect, test } from '../../support/fixtures';
import { collections } from '../../support/handlers/resources';
import { gateway } from '../../support/http';

test.describe('Platform organizations list', () => {
  test('should list organizations returned by the API', async ({ page, mockDb }) => {
    mockDb.seed(collections.gatewayOrganizations, [
      buildGatewayOrganization({ id: 1, name: 'Default' }),
      buildGatewayOrganization({
        id: 2,
        name: 'Operations',
        summary_fields: {
          ...buildGatewayOrganization().summary_fields,
          related_field_counts: { users: 12, teams: 3 },
        },
      }),
    ]);

    await page.goto('/access/organizations');

    await expect(page.getByRole('heading', { level: 1, name: 'Organizations' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Default' })).toBeVisible();
    const operations = page.getByRole('row').filter({ hasText: 'Operations' });
    await expect(operations.getByRole('gridcell', { name: '12' })).toBeVisible();
    await expect(operations.getByRole('gridcell', { name: '3', exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: '1 - 2 of 2' })).toBeVisible();
  });

  test('should show an empty state when there are no organizations', async ({ page }) => {
    await page.goto('/access/organizations');

    await expect(page.getByRole('heading', { name: 'No organizations found' })).toBeVisible();
    await expect(page.getByText('There are currently no organizations added.')).toBeVisible();
  });

  test('should filter organizations by name', async ({ page, mockDb }) => {
    mockDb.seed(collections.gatewayOrganizations, [
      buildGatewayOrganization({ id: 1, name: 'Default' }),
      buildGatewayOrganization({ id: 2, name: 'Operations' }),
      buildGatewayOrganization({ id: 3, name: 'Network Ops' }),
    ]);
    await page.goto('/access/organizations');
    await expect(page.getByRole('link', { name: 'Default' })).toBeVisible();

    await page.getByRole('textbox', { name: 'Type to filter' }).fill('op');
    await page.getByRole('button', { name: 'apply filter' }).click();

    await expect(page.getByRole('link', { name: 'Default' })).toBeHidden();
    await expect(page.getByRole('link', { name: 'Operations' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Network Ops' })).toBeVisible();
  });

  test('should page through organizations', async ({ page, mockDb }) => {
    mockDb.seed(
      collections.gatewayOrganizations,
      Array.from({ length: 12 }, (_, index) =>
        buildGatewayOrganization({
          id: index + 1,
          name: `Org ${String(index + 1).padStart(2, '0')}`,
        })
      )
    );
    await page.goto('/access/organizations');
    await expect(page.getByRole('link', { name: 'Org 10' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Org 11' })).toBeHidden();

    await page.getByRole('button', { name: 'Go to next page' }).click();

    await expect(page.getByRole('link', { name: 'Org 11' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Org 01' })).toBeHidden();
  });

  test('should delete an organization from its row actions', async ({ page, mockDb }) => {
    mockDb.seed(collections.gatewayOrganizations, [
      buildGatewayOrganization({ id: 1, name: 'Default' }),
      buildGatewayOrganization({ id: 2, name: 'Obsolete' }),
    ]);
    await page.goto('/access/organizations');

    const row = page.getByRole('row').filter({ hasText: 'Obsolete' });
    await row.getByRole('button', { name: 'kebab dropdown toggle' }).click();
    await page.getByRole('menuitem', { name: 'Delete organization' }).click();

    const dialog = page.getByRole('dialog');
    await dialog.getByRole('checkbox', { name: /Yes, I confirm/ }).check();
    await dialog.getByRole('button', { name: 'Delete organizations', exact: true }).click();
    // The progress dialog closes itself after a successful delete.
    await expect(dialog).toBeHidden();

    await expect(page.getByRole('link', { name: 'Obsolete' })).toBeHidden();
    await expect(page.getByRole('link', { name: 'Default' })).toBeVisible();
    expect(mockDb.get(collections.gatewayOrganizations, 2)).toBeUndefined();
  });

  test('should show an error state when organizations fail to load', async ({ page, network }) => {
    network.use(
      gateway.get('/api/gateway/v1/organizations/', () =>
        HttpResponse.json({ detail: 'Service unavailable' }, { status: 503 })
      )
    );

    await page.goto('/access/organizations');

    await expect(page.getByRole('heading', { name: 'Error loading organizations' })).toBeVisible();
  });
});
