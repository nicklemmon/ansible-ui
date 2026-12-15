import type { Page } from '@playwright/test';
import type { PlatformRbacRole } from '../../../../platform/interfaces/PlatformRbacRole';
import type { MockDb } from '../../support/db';
import { buildRoleDefinition } from '../../support/factories/eda-access-management';
import { expect, test } from '../../support/fixtures';
import { accessManagementCollections } from '../../support/handlers/eda-access-management';

const { gatewayRoleDefinitions } = accessManagementCollections;
const listUrl = '/access/roles';

const customRole = (id: number, name: string) =>
  buildRoleDefinition({
    id,
    name,
    description: 'Original description',
    content_type: 'galaxy.namespace',
    permissions: ['galaxy.view_namespace'],
    managed: false,
  });

/** A managed role, so the list shows its toolbar; the empty state has no create button. */
const platformAuditor = buildRoleDefinition({ id: 1, name: 'Platform Auditor', managed: true });

function seedRoles(mockDb: MockDb, roles: PlatformRbacRole[] = []) {
  mockDb.seed(gatewayRoleDefinitions, [platformAuditor, ...roles]);
}

const customRoles = (mockDb: MockDb) =>
  mockDb.all<PlatformRbacRole>(gatewayRoleDefinitions).filter((role) => !role.managed);

const roleNames = (mockDb: MockDb) => customRoles(mockDb).map((role) => role.name);

async function fillCreateForm(
  page: Page,
  options: { name: string; description: string; resourceType: string; permission?: string }
) {
  await page.goto(listUrl);
  await page.getByText('Create role', { exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Create role' })).toBeVisible();
  await page.getByRole('textbox', { name: 'Name' }).fill(options.name);
  await page.getByRole('textbox', { name: 'Description' }).fill(options.description);
  await page.getByTestId('content-type').click();
  await page
    .getByRole('option')
    .filter({ hasText: new RegExp(options.resourceType, 'i') })
    .first()
    .click();
  if (options.permission) {
    await page.locator('#permissions').click();
    await page
      .locator('label')
      .filter({ hasText: options.permission })
      .first()
      .locator('input[type="checkbox"]')
      .check();
    await page.locator('body').click();
  }
}

async function deleteConfirmed(page: Page, button: string) {
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('checkbox', { name: /Yes, I confirm/ }).check();
  await dialog.getByRole('button', { name: button }).click();
}

// Forms return to pages without revalidating them; see
// `tests/controller/access-management.spec.ts`.
test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    (window as unknown as Record<string, unknown>).__SWR_DEDUPING_INTERVAL__ = 0;
  });
});

test.describe('Platform role creation', () => {
  for (const config of [
    {
      resourceType: 'Namespace',
      contentType: 'galaxy.namespace',
      permission: 'Can view namespace',
      codename: 'galaxy.view_namespace',
      component: 'Automation Content',
    },
    {
      resourceType: 'Inventory',
      contentType: 'awx.inventory',
      permission: 'Can view inventory',
      codename: 'awx.view_inventory',
      component: 'Automation Execution',
    },
  ]) {
    test(`should create a ${config.contentType} role`, async ({ page, mockDb }) => {
      seedRoles(mockDb);
      await fillCreateForm(page, {
        name: 'Viewer',
        description: 'Read-only access',
        resourceType: config.resourceType,
        permission: config.permission,
      });
      await page.getByRole('button', { name: 'Create role', exact: true }).click();

      await expect(page.getByRole('heading', { name: 'Viewer', exact: true })).toBeVisible();
      await expect(page.locator('#description')).toHaveText('Read-only access');
      await expect(page.locator('#components')).toHaveText(config.component);
      await expect(page.locator('#resource-type')).toHaveText(new RegExp(config.resourceType, 'i'));
      await expect(page.locator('#permissions')).toContainText(config.permission);
      expect(customRoles(mockDb)).toEqual([
        expect.objectContaining({
          name: 'Viewer',
          content_type: config.contentType,
          permissions: [config.codename],
        }),
      ]);
    });
  }

  test('should require a name, description, and resource type', async ({ page, mockDb }) => {
    seedRoles(mockDb);
    await page.goto(listUrl);
    await page.getByText('Create role', { exact: true }).click();
    await page.getByRole('button', { name: 'Create role', exact: true }).click();
    await expect(page.getByText(/Name is required/)).toBeVisible();
    await expect(page.getByText(/Description is required/)).toBeVisible();
    await expect(page.getByText(/Resource type is required/)).toBeVisible();
    expect(customRoles(mockDb)).toEqual([]);
  });

  test('should require permissions', async ({ page, mockDb }) => {
    seedRoles(mockDb);
    await fillCreateForm(page, {
      name: 'Viewer',
      description: 'Read-only',
      resourceType: 'Namespace',
    });
    await page.getByRole('button', { name: 'Create role', exact: true }).click();
    await expect(page.getByText(/Permissions is required/)).toBeVisible();
    expect(customRoles(mockDb)).toEqual([]);
  });

  test('should reject a duplicate role name', async ({ page, mockDb }) => {
    seedRoles(mockDb, [customRole(21, 'Viewer')]);
    await fillCreateForm(page, {
      name: 'Viewer',
      description: 'Read-only',
      resourceType: 'Namespace',
      permission: 'Can view namespace',
    });
    await page.getByRole('button', { name: 'Create role', exact: true }).click();
    await expect(page.getByText('Role definition with this name already exists.')).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Create role' })).toBeVisible();
    expect(roleNames(mockDb)).toEqual(['Viewer']);
  });
});

test.describe('Platform role editing', () => {
  test('should edit the name and description from the details page', async ({ page, mockDb }) => {
    seedRoles(mockDb, [customRole(21, 'Viewer')]);
    await page.goto(`${listUrl}/21`);
    await page.getByRole('link', { name: 'Edit role' }).click();
    await page.getByRole('textbox', { name: 'Name' }).fill('Auditor');
    await page.getByRole('textbox', { name: 'Description' }).fill('New description');
    await page.getByRole('button', { name: 'Save role' }).click();
    await expect(page.getByRole('heading', { name: 'Auditor' })).toBeVisible();
    await expect(page.locator('#description')).toHaveText('New description');
    expect(mockDb.get(gatewayRoleDefinitions, 21)).toMatchObject({
      name: 'Auditor',
      description: 'New description',
    });
  });

  test('should require a name when editing', async ({ page, mockDb }) => {
    seedRoles(mockDb, [customRole(21, 'Viewer')]);
    await page.goto(`${listUrl}/21/edit`);
    await page.getByRole('textbox', { name: 'Name' }).fill('');
    await page.getByRole('button', { name: 'Save role' }).click();
    await expect(page.getByText(/Name is required/)).toBeVisible();
    expect(roleNames(mockDb)).toEqual(['Viewer']);
  });

  test('should reject a duplicate name when editing', async ({ page, mockDb }) => {
    seedRoles(mockDb, [customRole(21, 'Viewer'), customRole(22, 'Auditor')]);
    await page.goto(`${listUrl}/21/edit`);
    await page.getByRole('textbox', { name: 'Name' }).fill('Auditor');
    await page.getByRole('button', { name: 'Save role' }).click();
    await expect(page.getByText('Role definition with this name already exists.')).toBeVisible();
    expect(roleNames(mockDb)).toEqual(['Viewer', 'Auditor']);
  });

  test('should open the edit form from a list row and show the change', async ({
    page,
    mockDb,
  }) => {
    seedRoles(mockDb, [customRole(21, 'Viewer')]);
    await page.goto(listUrl);
    await page
      .getByRole('row')
      .filter({ hasText: 'Viewer' })
      .getByRole('link', { name: 'Edit role' })
      .click();
    await expect(page).toHaveURL(/\/access\/roles\/21\/edit/);
    await page.getByRole('textbox', { name: 'Description' }).fill('New description');
    await page.getByRole('button', { name: 'Save role' }).click();
    await page.goto(listUrl);
    await expect(page.getByRole('row').filter({ hasText: 'Viewer' })).toContainText(
      'New description'
    );
  });
});

test.describe('Platform role deletion', () => {
  test('should delete a role from its details page', async ({ page, mockDb }) => {
    seedRoles(mockDb, [customRole(21, 'Viewer')]);
    await page.goto(`${listUrl}/21`);
    await page.getByTestId('actions-dropdown').click();
    await page.getByRole('menuitem', { name: 'Delete role' }).click();
    await deleteConfirmed(page, 'Delete role');
    await expect(page.getByRole('heading', { name: 'Roles' })).toBeVisible();
    expect(roleNames(mockDb)).toEqual([]);
  });

  test('should delete a role from a list row', async ({ page, mockDb }) => {
    seedRoles(mockDb, [customRole(21, 'Viewer'), customRole(22, 'Auditor')]);
    await page.goto(listUrl);
    const row = page.getByRole('row').filter({ hasText: 'Viewer' });
    await row.getByTestId('actions-dropdown').click();
    await page.getByRole('menuitem', { name: 'Delete role' }).click();
    await deleteConfirmed(page, 'Delete role');
    await page.getByRole('dialog').getByRole('button', { name: 'Close' }).click();
    await expect(row).toBeHidden();
    expect(roleNames(mockDb)).toEqual(['Auditor']);
  });

  test('should bulk delete roles', async ({ page, mockDb }) => {
    seedRoles(mockDb, [
      customRole(21, 'Viewer'),
      customRole(22, 'Auditor'),
      customRole(23, 'Operator'),
    ]);
    await page.goto(listUrl);
    for (const id of [21, 22]) {
      await page.getByTestId(`row-id-${id}`).getByRole('checkbox').check();
    }
    await page.getByRole('button', { name: 'toolbar actions' }).click();
    await page.getByRole('menuitem', { name: 'Delete selected roles' }).click();
    await deleteConfirmed(page, 'Delete roles');
    await page.getByRole('dialog').getByRole('button', { name: 'Close' }).click();
    expect(roleNames(mockDb)).toEqual(['Operator']);
  });
});
