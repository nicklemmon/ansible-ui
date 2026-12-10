import { expect, test } from '../../support/fixtures';
import {
  administrationCollections,
  settingsOptionsHandler,
} from '../../support/handlers/controller-administration';

const policyUrl = '/settings/automation-execution/policy-settings';

test.use({ handlers: [settingsOptionsHandler] });

test.describe('Controller policy settings', () => {
  test('should show the policy settings', async ({ page }) => {
    await page.goto(policyUrl);

    await expect(page.locator('#opa-server-hostname')).toContainText('opa.example.com');
    await expect(page.locator('#opa-server-port')).toContainText('8181');
    await expect(page.locator('#use-ssl-for-opa-connection')).toContainText('Disabled');
    await expect(page.locator('#opa-request-timeout')).toContainText('1.5');
    await expect(page.locator('#opa-request-retry-count')).toContainText('2');
  });

  test('should fill the edit form with the saved settings', async ({ page }) => {
    await page.goto(policyUrl);
    await page.getByRole('button', { name: 'Edit' }).click();

    await expect(page.getByRole('heading', { name: 'Policy Settings' })).toBeVisible();
    await expect(page.getByRole('textbox', { name: 'OPA Server Hostname' })).toHaveValue(
      'opa.example.com'
    );
    await expect(page.locator('#opa-request-timeout')).toHaveValue('1.5');
    await expect(page.getByRole('spinbutton', { name: 'OPA Request Retry Count' })).toHaveValue(
      '2'
    );
  });

  test('should save edited settings and keep the token secret', async ({ page, mockDb }) => {
    await page.goto(`${policyUrl}/edit`);
    await expect(page.getByRole('textbox', { name: 'OPA Server Hostname' })).toHaveValue(
      'opa.example.com'
    );

    await page.locator('#opa-auth-type-form-group-toggle').click();
    await page.getByRole('option', { name: 'Token' }).click();
    await page.getByRole('spinbutton', { name: 'OPA Request Timeout' }).fill('2.0');
    await page.getByRole('spinbutton', { name: 'OPA Request Retry Count' }).fill('3');
    await page.getByRole('textbox', { name: 'OPA authentication token' }).fill('abc123');
    const saveRequest = page.waitForRequest(
      (request) =>
        request.method() === 'PATCH' &&
        new URL(request.url()).pathname === '/api/controller/v2/settings/policyascode/'
    );
    await page.getByRole('button', { name: 'Save' }).click();

    expect((await saveRequest).postDataJSON()).toMatchObject({
      OPA_AUTH_TYPE: 'Token',
      OPA_AUTH_TOKEN: 'abc123',
      OPA_REQUEST_RETRIES: 3,
    });
    await expect(page.locator('#opa-request-timeout')).toContainText('2');
    await expect(page.locator('#opa-request-retry-count')).toContainText('3');
    await expect(page.locator('#opa-authentication-token')).toContainText('$encrypted$');
    expect(mockDb.get(administrationCollections.controllerSettings, 'policyascode')).toMatchObject({
      OPA_AUTH_TYPE: 'Token',
      OPA_AUTH_TOKEN: '$encrypted$',
    });
  });
});

test('should navigate to each Automation Execution settings page', async ({ page }) => {
  await page.goto('/execution/templates');
  const settings = page
    .getByRole('navigation', { name: 'Global' })
    .getByRole('listitem')
    .filter({ has: page.getByRole('button', { name: 'Settings', exact: true }) });
  await settings.getByRole('button', { name: 'Settings', exact: true }).click();
  await settings.getByRole('button', { name: 'Automation Execution' }).click();

  for (const name of ['System', 'Job', 'Logging', 'Troubleshooting', 'Policy']) {
    await settings.getByRole('link', { name, exact: true }).click();
    await expect(page.getByRole('heading', { level: 1, name }).first()).toBeVisible();
  }
});
