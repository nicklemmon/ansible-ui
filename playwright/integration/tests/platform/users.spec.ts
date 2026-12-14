import type { Page } from '@playwright/test';
import type { PlatformUser } from '../../../../platform/interfaces/PlatformUser';
import type { MockDb } from '../../support/db';
import { buildGatewayUser } from '../../support/factories';
import {
  buildAccessUser,
  buildRoleDefinition,
} from '../../support/factories/eda-access-management';
import { expect, test } from '../../support/fixtures';
import { accessManagementCollections } from '../../support/handlers/eda-access-management';
import { waitForBulkActionToClose } from '../../support/dialogs';

const { gatewayUsers, gatewayRoleDefinitions } = accessManagementCollections;
const listUrl = '/access/users';

function seed(mockDb: MockDb, users: PlatformUser[] = []) {
  mockDb.seed(gatewayUsers, [buildGatewayUser({ id: 1 }), ...users]);
  // The user form makes a user an auditor by assigning this system role.
  mockDb.seed(gatewayRoleDefinitions, [buildRoleDefinition({ id: 1, name: 'Platform Auditor' })]);
}

const usernames = (mockDb: MockDb) =>
  mockDb.all<PlatformUser>(gatewayUsers).map((user) => user.username);

const stored = (mockDb: MockDb, username: string) =>
  mockDb.all<PlatformUser>(gatewayUsers).find((user) => user.username === username);

async function createUser(page: Page, username: string, userType?: string) {
  await page.goto(listUrl);
  await page.getByRole('link', { name: 'Create user', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Create user', exact: true })).toBeVisible();
  await page.getByRole('textbox', { name: 'Username', exact: true }).fill(username);
  await page.getByRole('textbox', { name: 'Password', exact: true }).fill('password');
  await page.getByRole('textbox', { name: 'Confirm password', exact: true }).fill('password');
  if (userType) {
    await page.getByRole('button', { name: 'Normal user' }).click();
    await page.getByRole('option', { name: userType }).click();
  }
  await page.getByRole('textbox', { name: 'First name', exact: true }).fill('Dana');
  await page.getByRole('textbox', { name: 'Last name', exact: true }).fill('Scully');
  await page.getByRole('textbox', { name: 'Email', exact: true }).fill('dana@example.test');
  await page.getByRole('button', { name: 'Create user', exact: true }).click();
  await expect(page.getByRole('heading', { name: username, exact: true })).toBeVisible();
}

async function deleteFromList(page: Page, username: string) {
  await page.goto(listUrl);
  await page.getByRole('row').filter({ hasText: username }).getByTestId('actions-dropdown').click();
  await page.getByRole('menuitem', { name: 'Delete user' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('checkbox', { name: /Yes, I confirm/ }).check();
  await dialog.getByRole('button', { name: 'Delete user' }).click();
  await waitForBulkActionToClose(page);
  await expect(page.getByRole('link', { name: username, exact: true })).toBeHidden();
}

async function rename(page: Page, from: string, to: string) {
  await expect(page.getByRole('heading', { name: `Edit ${from}`, exact: true })).toBeVisible();
  await page.getByRole('textbox', { name: 'Username', exact: true }).fill(to);
  await page.getByRole('button', { name: 'Save user', exact: true }).click();
  await expect(page.getByRole('heading', { name: to, exact: true })).toBeVisible();
}

// Forms return to pages without revalidating them; see
// `tests/controller/access-management.spec.ts`.
test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    (window as unknown as Record<string, unknown>).__SWR_DEDUPING_INTERVAL__ = 0;
  });
});

test.describe('Platform users', () => {
  test('should create a normal user and delete it from the list', async ({ page, mockDb }) => {
    seed(mockDb);
    await createUser(page, 'dscully');
    const created = stored(mockDb, 'dscully');
    expect(created).toMatchObject({
      first_name: 'Dana',
      last_name: 'Scully',
      email: 'dana@example.test',
    });
    expect(created).not.toHaveProperty('password');

    await deleteFromList(page, 'dscully');
    expect(usernames(mockDb)).toEqual(['admin']);
  });

  test('should create a system administrator', async ({ page, mockDb }) => {
    seed(mockDb);
    await createUser(page, 'root2', 'Ansible Automation Platform administrator');
    expect(stored(mockDb, 'root2')).toMatchObject({ is_superuser: true });
  });

  test('should create a platform auditor', async ({ page, mockDb }) => {
    seed(mockDb);
    await createUser(page, 'auditor', 'Ansible Automation Platform auditor');
    await expect(page.getByText('Platform auditor')).toBeVisible();
    expect(stored(mockDb, 'auditor')).toMatchObject({ is_platform_auditor: true });
  });

  test('should edit a user from the list', async ({ page, mockDb }) => {
    seed(mockDb, [buildAccessUser({ id: 2, username: 'alice' })]);
    await page.goto(listUrl);
    await page
      .getByRole('row')
      .filter({ hasText: 'alice' })
      .getByRole('button', { name: 'Edit user' })
      .click();
    await rename(page, 'alice', 'alice2');
    expect(usernames(mockDb)).toEqual(['admin', 'alice2']);
  });

  test('should edit and delete a user from its details page', async ({ page, mockDb }) => {
    seed(mockDb, [buildAccessUser({ id: 2, username: 'alice' })]);
    await page.goto(`${listUrl}/2/details`);
    await page.getByRole('button', { name: 'Edit user', exact: true }).click();
    await rename(page, 'alice', 'alice2');

    await page.getByTestId('actions-dropdown').click();
    await page.getByRole('menuitem', { name: 'Delete user' }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByRole('checkbox', { name: /Yes, I confirm/ }).check();
    await dialog.getByRole('button', { name: 'Delete user' }).click();
    await expect(page).toHaveURL(/\/access\/users/);
    expect(usernames(mockDb)).toEqual(['admin']);
  });

  test('should bulk delete users from the toolbar', async ({ page, mockDb }) => {
    seed(mockDb, [
      buildAccessUser({ id: 2, username: 'alice' }),
      buildAccessUser({ id: 3, username: 'bob' }),
      buildAccessUser({ id: 4, username: 'carol' }),
    ]);
    await page.goto(listUrl);
    for (const name of ['alice', 'bob']) {
      await page.getByRole('row').filter({ hasText: name }).getByRole('checkbox').check();
    }
    await page.getByRole('button', { name: 'toolbar actions' }).click();
    await page.getByRole('menuitem', { name: 'Delete users' }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByRole('checkbox', { name: /Yes, I confirm/ }).check();
    await dialog.getByRole('button', { name: 'Delete users' }).click();
    await waitForBulkActionToClose(page);
    expect(usernames(mockDb)).toEqual(['admin', 'carol']);
  });
});
