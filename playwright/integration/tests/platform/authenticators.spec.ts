import type { Page } from '@playwright/test';
import { fillMonacoEditor } from '../../../commands/fillMonacoEditor';
import type { MockDb } from '../../support/db';
import { expect, test } from '../../support/fixtures';
import {
  authenticatorCollections,
  type GatewayAuthenticator,
} from '../../support/handlers/platform-authenticators';
import { waitForBulkActionToClose } from '../../support/dialogs';

const { gatewayAuthenticators } = authenticatorCollections;

/** Fills the create form's common fields and picks the authentication type. */
async function startCreate(page: Page, name: string, type: string) {
  await page.goto('/access/authenticators');
  await page.getByRole('link', { name: 'Create authentication' }).click();
  await page.getByRole('textbox', { name: 'Name' }).fill(name);
  await page.getByRole('button', { name: 'Local' }).click();
  await page.getByRole('option', { name: type, exact: true }).click();
}

async function finishCreate(page: Page, name: string, type: string) {
  await page.getByRole('button', { name: 'Create Authentication Method' }).click();
  await expect(page.getByRole('heading')).toContainText(name);
  await expect(page.locator('#name')).toContainText(name);
  await expect(page.locator('#type')).toContainText(type);
}

async function rowAction(page: Page, name: string, action: string) {
  await page.goto('/access/authenticators');
  const row = page.getByRole('row').filter({ hasText: name });
  await row.getByTestId('actions-dropdown').click();
  await page.getByRole('menuitem', { name: action }).click();
}

async function confirmDelete(page: Page) {
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('checkbox', { name: /Yes, I confirm/ }).check();
  await dialog.getByRole('button', { name: /Delete/ }).click();
  await waitForBulkActionToClose(page);
}

async function editName(page: Page, name: string, next: string) {
  await page.goto('/access/authenticators');
  await page
    .getByRole('row')
    .filter({ hasText: name })
    .getByRole('button', { name: 'Edit authentication' })
    .click();
  await page.getByRole('textbox', { name: 'Name', exact: true }).fill(next);
  await page.getByRole('button', { name: 'Save Authentication Method' }).click();
  await expect(page.getByTestId('page-title')).toContainText(next);
}

const stored = (mockDb: MockDb) => mockDb.all<GatewayAuthenticator>(gatewayAuthenticators);

// Lists refresh after saves; deduping would serve the old list.
test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    (window as unknown as Record<string, unknown>).__SWR_DEDUPING_INTERVAL__ = 0;
  });
});

test.describe('Platform authentication methods', () => {
  test('should create a local authenticator, enable it and delete it', async ({ page, mockDb }) => {
    await startCreate(page, 'Local login', 'Local');
    await finishCreate(page, 'Local login', 'Local');

    await page.getByRole('tab', { name: 'Back to Authentication Methods' }).click();
    await page
      .getByRole('row')
      .filter({ hasText: 'Local login' })
      .getByRole('gridcell', { name: 'Click to enable' })
      .locator('span')
      .first()
      .click();
    await expect.poll(() => stored(mockDb)[0]?.enabled).toBe(true);

    await rowAction(page, 'Local login', 'Delete authentication');
    await confirmDelete(page);
    expect(stored(mockDb)).toEqual([]);
  });

  test('should create, edit and delete an LDAP authenticator', async ({ page, mockDb }) => {
    await startCreate(page, 'Directory', 'LDAP');
    await page
      .getByRole('textbox', { name: 'LDAP Server URI' })
      .fill('ldap://ldap.example.com:389');
    await page.getByRole('button', { name: 'Select a value' }).click();
    await page.getByRole('option', { name: 'MemberDNGroupType', exact: true }).click();
    await fillMonacoEditor(
      page,
      '{name_attr: "cn", member_attr: "member"}',
      page.locator('#configuration-editor-GROUP_TYPE_PARAMS').getByRole('textbox')
    );
    await fillMonacoEditor(
      page,
      'email: "mail"',
      page.locator('#configuration-editor-USER_ATTR_MAP').getByRole('textbox')
    );
    await finishCreate(page, 'Directory', 'LDAP');
    expect(stored(mockDb)[0]).toEqual(
      expect.objectContaining({
        type: 'ansible_base.authentication.authenticator_plugins.ldap',
        configuration: expect.objectContaining({
          SERVER_URI: ['ldap://ldap.example.com:389'],
          GROUP_TYPE: 'MemberDNGroupType',
          GROUP_TYPE_PARAMS: { name_attr: 'cn', member_attr: 'member' },
          USER_ATTR_MAP: { email: 'mail' },
        }),
      })
    );

    await editName(page, 'Directory', 'Directory edited');
    await rowAction(page, 'Directory edited', 'Delete authentication');
    await confirmDelete(page);
    expect(stored(mockDb)).toEqual([]);
  });

  for (const method of [
    {
      type: 'GitHub',
      fill: async (page: Page) => {
        await page.getByRole('textbox', { name: 'GitHub OAuth2 Key' }).fill('GithubKey');
        await page.getByRole('textbox', { name: 'GitHub OAuth2 Secret' }).fill('GithubSecret');
      },
      key: '#github-oauth2-key',
      secret: '#github-oauth2-secret',
      keyValue: 'GithubKey',
    },
    {
      type: 'Google OAuth',
      fill: async (page: Page) => {
        await page.getByRole('textbox', { name: 'Google OAuth2 Key' }).fill('GoogleKey');
        await page.getByRole('textbox', { name: 'Google OAuth2 Secret' }).fill('GoogleSecret');
      },
      key: '#google-oauth2-key',
      secret: '#google-oauth2-secret',
      keyValue: 'GoogleKey',
    },
    {
      type: 'Azure AD',
      fill: async (page: Page) => {
        await page.getByTestId('configuration-input-KEY').fill('1234abc');
        await page.getByTestId('configuration-input-SECRET').fill('Azure Secret');
      },
      key: '[data-cy="client-id"]',
      secret: '[data-cy="client-secret"]',
      keyValue: '1234abc',
    },
    {
      type: 'TACACS+',
      fill: async (page: Page) => {
        await page
          .getByRole('textbox', { name: 'Hostname of TACACS+ Server' })
          .fill('tacacs.example.com');
        await page
          .getByRole('textbox', { name: 'Shared secret for authenticating to TACACS+ server.' })
          .fill('TACACSSecret');
      },
      key: '#hostname-of-tacacs\\+\\-server',
      secret: '#shared-secret-for-authenticating-to-tacacs\\+\\-server-',
      keyValue: 'tacacs.example.com',
    },
  ]) {
    test(`should create, edit and delete a ${method.type} authenticator`, async ({
      page,
      mockDb,
    }) => {
      const name = `${method.type} login`;
      await startCreate(page, name, method.type);
      await method.fill(page);
      await finishCreate(page, name, method.type);
      await expect(page.locator(method.key)).toContainText(method.keyValue);
      await expect(page.locator(method.secret)).toContainText('$encrypted$');

      await page.getByRole('tab', { name: 'Back to Authentication Methods' }).click();
      await page
        .getByRole('row')
        .filter({ hasText: name })
        .getByRole('gridcell', { name: 'Click to enable' })
        .locator('span')
        .first()
        .click();
      await expect.poll(() => stored(mockDb)[0]?.enabled).toBe(true);

      await editName(page, name, `${name} edited`);
      await rowAction(page, `${name} edited`, 'Delete authentication');
      await confirmDelete(page);
      expect(stored(mockDb)).toEqual([]);
    });
  }
});
