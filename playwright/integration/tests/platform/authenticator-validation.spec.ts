import type { Page } from '@playwright/test';
import { HttpResponse, http } from 'msw';
import { expect, test } from '../../support/fixtures';
import {
  authenticatorCollections,
  buildGatewayAuthenticator,
  cleanTextError,
} from '../../support/handlers/platform-authenticators';

const { gatewayAuthenticators, gatewayAuthenticatorMaps } = authenticatorCollections;

const namePattern = {
  pattern: '^[A-Za-z0-9 _-]+$',
  pattern_description: 'Name can only contain letters, numbers, spaces, dashes and underscores.',
};

/** The name pattern the create form reads from `OPTIONS authenticators/`. */
const authenticatorOptions = http.options(/\/api\/gateway\/v1\/authenticators\/$/, () =>
  HttpResponse.json({
    actions: { POST: { name: { type: 'string', required: true, ...namePattern } } },
  })
);

test.describe('Platform authenticator validation', () => {
  test.use({ handlers: [authenticatorOptions] });

  test('should validate the name from OPTIONS and the Client ID from the plugin', async ({
    page,
  }) => {
    // The name rule comes from OPTIONS; fill the field once it has loaded.
    const options = page.waitForResponse(
      (response) =>
        response.request().method() === 'OPTIONS' &&
        new URL(response.url()).pathname === '/api/gateway/v1/authenticators/'
    );
    await page.goto('/access/authenticators/create');
    await expect(page.getByRole('heading', { name: 'Create authentication' })).toBeVisible();
    await options;
    const name = page.getByTestId('name');
    await name.fill('bad*name');
    await name.blur();
    await expect(page.getByText(namePattern.pattern_description)).toBeVisible();

    await page.getByRole('button', { name: 'Local' }).click();
    await page.getByRole('option', { name: 'Azure AD', exact: true }).click();
    const clientId = page.getByTestId('configuration-input-KEY');
    await clientId.fill('bad id!');
    await clientId.blur();
    await expect(
      page.getByText('Client ID can only contain letters, numbers and dashes.')
    ).toBeVisible();
  });
});

async function openCreateMapping(page: Page) {
  await page.goto('/access/authenticators/1/mappings');
  await page.getByRole('link', { name: 'Create mapping' }).click();
  await expect(page.getByRole('heading', { name: 'Create mapping' })).toBeVisible();
}

async function fillAttributeTrigger(page: Page, attribute: string, value: string) {
  await page.getByRole('textbox', { name: 'name' }).fill('attribute map');
  await page.getByRole('button', { name: 'Select rule condition' }).click();
  await page.getByRole('option', { name: 'Based on attributes' }).click();
  await page.getByRole('button', { name: 'Select condition type' }).click();
  await page.getByRole('option', { name: 'at least one' }).click();
  await page.getByRole('textbox', { name: 'Attribute' }).fill(attribute);
  await page.getByRole('textbox', { name: 'Value' }).fill(value);
}

test.describe('Platform authenticator mapping validation', () => {
  test.beforeEach(({ mockDb }) => {
    mockDb.seed(gatewayAuthenticators, [buildGatewayAuthenticator({ id: 1, name: 'Local login' })]);
  });

  test('should show the value error when the API rejects it on create', async ({
    page,
    mockDb,
  }) => {
    await openCreateMapping(page);
    await fillAttributeTrigger(page, 'test', '<script>{{malicious}}');
    await page.getByRole('button', { name: 'Create mapping' }).click();
    await expect(page.locator('#attributes-0-value-form-group')).toContainText(cleanTextError);
    expect(mockDb.all(gatewayAuthenticatorMaps)).toEqual([]);
  });

  test('should show attribute and value errors when the API rejects both', async ({ page }) => {
    await openCreateMapping(page);
    await fillAttributeTrigger(page, '{{malicious}}', '<script>{{malicious}}');
    await page.getByRole('button', { name: 'Create mapping' }).click();
    await expect(page.locator('#attributes-0-value-form-group')).toContainText(cleanTextError);
    await expect(page.locator('#attributes-0-attribute-form-group')).toContainText(cleanTextError);
  });

  test('should show the value error when the API rejects it on edit', async ({ page, mockDb }) => {
    mockDb.seed(gatewayAuthenticatorMaps, [
      {
        id: 5,
        name: 'department map',
        authenticator: 1,
        map_type: 'is_superuser',
        order: 1,
        organization: null,
        team: null,
        role: null,
        revoke: false,
        triggers: { attributes: { join_condition: 'or', department: { contains: 'ops' } } },
        url: '/api/gateway/v1/authenticator_maps/5/',
        related: {},
        summary_fields: {},
      },
    ]);
    await page.goto('/access/authenticators/1/mappings/5/edit');
    await expect(page.getByRole('heading', { name: /Edit / })).toBeVisible();
    await page.getByRole('textbox', { name: 'Value' }).first().fill('<script>{{malicious}}');
    await page.getByRole('button', { name: 'Save mapping' }).click();
    await expect(page.locator('#attributes-0-value-form-group')).toContainText(cleanTextError);
  });
});
