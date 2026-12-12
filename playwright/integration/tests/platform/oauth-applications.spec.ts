import { buildGatewayOrganization } from '../../support/factories';
import { expect, test } from '../../support/fixtures';
import {
  applicationOptionsHandler,
  buildGatewayApplication,
  type GatewayApplication,
  oauthApplicationCollections,
} from '../../support/handlers/platform-oauth-applications';
import { collections } from '../../support/handlers/resources';
import type { MockDb } from '../../support/db';

const { gatewayApplications } = oauthApplicationCollections;

function seed(mockDb: MockDb, applications: GatewayApplication[] = []) {
  mockDb.seed(collections.gatewayOrganizations, [
    buildGatewayOrganization({ id: 1, name: 'Default' }),
    buildGatewayOrganization({ id: 2, name: 'OAuth Org' }),
  ]);
  mockDb.seed(gatewayApplications, applications);
}

test.use({ handlers: [applicationOptionsHandler] });

// Details pages refresh after a save; deduping would serve the old application.
test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    (window as unknown as Record<string, unknown>).__SWR_DEDUPING_INTERVAL__ = 0;
  });
});

test.describe('Platform OAuth applications', () => {
  test('should create an OAuth application with all fields', async ({ page, mockDb }) => {
    seed(mockDb);
    await page.goto('/access/applications/create');
    await expect(page.getByRole('heading', { name: 'Create OAuth application' })).toBeVisible();
    await page.getByPlaceholder('Enter OAuth application name').fill('Portal');
    await page.getByPlaceholder('Enter description').fill('Customer portal');
    await page.getByPlaceholder('Enter redirect URIs').fill('https://example.com/callback');
    await page
      .getByPlaceholder('Enter post logout redirect URIs')
      .fill('https://example.com/logout');
    await page.getByRole('button', { name: 'Organization' }).click();
    await page.getByText('OAuth Org').click();
    await page.getByText('No OIDC support').click();
    await expect(page.getByText('HMAC with SHA-2 256')).toBeVisible();
    await page.getByText('RSA with SHA-2 256').click();
    await expect(page.getByText('Skip Authorization')).toBeVisible();
    await page.getByRole('button', { name: /create oauth application/i }).click();

    await expect(page.getByText('OAuth Application Secrets')).toBeVisible();
    await page.getByRole('button', { name: 'Close' }).click();
    await expect(page.getByTestId('page-title')).toHaveText('Portal');
    await expect(page.getByText('RSA with SHA-2 256')).toBeVisible();
    await expect(page.getByText('https://example.com/logout')).toBeVisible();
    expect(mockDb.all(gatewayApplications)).toEqual([
      expect.objectContaining({
        name: 'Portal',
        organization: 2,
        algorithm: 'RS256',
        post_logout_redirect_uris: 'https://example.com/logout',
      }),
    ]);
  });

  test('should show algorithm and skip authorization on details', async ({ page, mockDb }) => {
    seed(mockDb, [
      buildGatewayApplication({
        id: 1,
        name: 'Portal',
        algorithm: 'RS256',
        skip_authorization: true,
        post_logout_redirect_uris: 'https://example.com/logout',
      }),
    ]);
    await page.goto('/access/applications');
    await page.getByRole('link', { name: 'Portal' }).click();
    await expect(page.getByTestId('page-title')).toHaveText('Portal');
    await expect(page.getByText('RSA with SHA-2 256')).toBeVisible();
    await expect(page.getByTestId('skip-authorization')).toContainText('Yes');
    await expect(page.getByText('https://example.com/logout')).toBeVisible();
  });

  test('should edit the algorithm', async ({ page, mockDb }) => {
    seed(mockDb, [
      buildGatewayApplication({ id: 1, name: 'Portal', authorization_grant_type: 'password' }),
    ]);
    await page.goto('/access/applications/1/details');
    await page.getByRole('button', { name: 'Edit OAuth application', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Edit Portal' })).toBeVisible();
    // Open the menu only after the form has loaded the application; a reset closes it.
    await expect(page.getByPlaceholder('Enter OAuth application name')).toHaveValue('Portal');
    await page.getByText('No OIDC support').click();
    await page.getByRole('option', { name: 'HMAC with SHA-2 256' }).click();
    await page.getByRole('button', { name: /save oauth application/i }).click();
    await expect
      .poll(() => mockDb.get<GatewayApplication>(gatewayApplications, 1)?.algorithm)
      .toBe('HS256');
    await expect(page.getByText('HMAC with SHA-2 256')).toBeVisible();
  });

  test('should delete an OAuth application from details', async ({ page, mockDb }) => {
    seed(mockDb, [buildGatewayApplication({ id: 1, name: 'Portal' })]);
    await page.goto('/access/applications/1/details');
    await page.getByLabel('kebab dropdown toggle').click();
    await page.getByText('Delete OAuth application').click();
    await page.getByRole('dialog').getByRole('checkbox').check();
    await page.getByRole('button', { name: 'Delete OAuth application', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'OAuth Applications' }).first()).toBeVisible();
    expect(mockDb.all(gatewayApplications)).toEqual([]);
  });
});
