import type { Page } from '@playwright/test';
import type { MockDb } from '../../support/db';
import { buildGatewayOrganization, buildGatewayUser } from '../../support/factories';
import {
  buildControllerCredential,
  buildControllerCredentialType,
  controllerCredentialTypes,
} from '../../support/factories/controller-credentials';
import {
  buildAccessUser,
  buildGatewayTeam,
  buildRoleDefinition,
} from '../../support/factories/eda-access-management';
import { expect, test } from '../../support/fixtures';
import { accessManagementCollections } from '../../support/handlers/eda-access-management';
import { collections } from '../../support/handlers/resources';

const {
  gatewayUsers,
  gatewayTeams,
  gatewayRoleDefinitions,
  gatewayRoleUserAssignments,
  gatewayRoleTeamAssignments,
} = accessManagementCollections;

const credentialAdmin = buildRoleDefinition({
  id: 11,
  name: 'Credential Admin',
  content_type: 'awx.credential',
});
const systemAuditor = buildRoleDefinition({
  id: 12,
  name: 'System reader',
  description: 'Reads everything',
  content_type: null,
  managed: false,
});

function seed(mockDb: MockDb) {
  mockDb.seed(collections.gatewayOrganizations, [
    buildGatewayOrganization({ id: 1, name: 'Default' }),
  ]);
  mockDb.seed(gatewayUsers, [
    buildGatewayUser({ id: 1 }),
    buildAccessUser({ id: 2, username: 'alice' }),
  ]);
  mockDb.seed(gatewayTeams, [buildGatewayTeam({ id: 1, name: 'Operators' })]);
  const machine = buildControllerCredentialType(controllerCredentialTypes.machine);
  mockDb.seed(collections.controllerCredentialTypes, [machine]);
  mockDb.seed(collections.controllerCredentials, [
    buildControllerCredential({ id: 1, name: 'Ops login' }, machine),
  ]);
  mockDb.seed(gatewayRoleDefinitions, [credentialAdmin, systemAuditor]);
}

/** Runs the Assign roles wizard for a credential role. */
async function assignCredentialRole(page: Page) {
  await page.getByRole('button', { name: 'Assign roles' }).first().click();
  await expect(page.getByRole('heading', { name: 'Assign roles' })).toBeVisible();
  await page.getByRole('textbox', { name: 'Type to filter' }).fill('Credential');
  await page.locator('[id="select-create-typeahead-awx.credential"]').click();
  await page.getByRole('button', { name: 'Next', exact: true }).click();
  await page.getByRole('row').filter({ hasText: 'Ops login' }).getByRole('checkbox').check();
  await page.getByRole('button', { name: 'Next', exact: true }).click();
  await page.getByRole('row').filter({ hasText: 'Credential Admin' }).getByRole('checkbox').check();
  await page.getByRole('button', { name: 'Next', exact: true }).click();
  await expect(page.getByRole('region', { name: 'Resources' })).toContainText('Ops login');
  await expect(page.getByRole('region', { name: 'Platform roles' })).toContainText(
    'Credential Admin'
  );
  await page.getByRole('button', { name: 'Finish' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Close' }).click();
}

/** Runs the Assign roles wizard for a system role, which has no resource step. */
async function assignSystemRole(page: Page) {
  await page.getByRole('button', { name: 'Assign roles' }).first().click();
  await page.getByRole('textbox', { name: 'Type to filter' }).fill('System');
  await page.getByRole('option', { name: 'System' }).click();
  await page.getByRole('button', { name: 'Next', exact: true }).click();
  await expect(page.getByText('Select system-level roles to apply.')).toBeVisible();
  await page.getByRole('row').filter({ hasText: 'System reader' }).getByRole('checkbox').check();
  await page.getByRole('button', { name: 'Next', exact: true }).click();
  await page.getByRole('button', { name: 'Finish' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Close' }).click();
}

// The roles tabs refresh after the wizard; deduping would serve the old list.
test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    (window as unknown as Record<string, unknown>).__SWR_DEDUPING_INTERVAL__ = 0;
  });
});

test.describe('Platform role assignment', () => {
  test.describe.configure({ timeout: 60_000 });

  test('should assign a credential role to a team and remove it', async ({ page, mockDb }) => {
    seed(mockDb);
    await page.goto('/access/teams/1/details');
    await page.getByRole('tab', { name: 'Roles' }).click();
    await assignCredentialRole(page);

    await expect(page.getByRole('link', { name: 'Ops login' }).first()).toBeVisible();
    expect(mockDb.all(gatewayRoleTeamAssignments)).toEqual([
      expect.objectContaining({ team: 1, role_definition: 11, object_id: '1' }),
    ]);

    await page.getByRole('button', { name: 'Remove role' }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByRole('checkbox', { name: /Yes, I confirm/ }).check();
    await dialog.getByRole('button', { name: 'Remove role' }).click();
    await expect(page.getByText('No roles assigned to this team')).toBeVisible();
    expect(mockDb.all(gatewayRoleTeamAssignments)).toEqual([]);
  });

  test('should assign a credential role to a user', async ({ page, mockDb }) => {
    seed(mockDb);
    await page.goto('/access/users/2/details');
    await page.getByRole('tab', { name: 'Roles' }).click();
    await assignCredentialRole(page);

    await expect(page.getByRole('link', { name: 'Ops login' }).first()).toBeVisible();
    expect(mockDb.all(gatewayRoleUserAssignments)).toEqual([
      expect.objectContaining({ user: 2, role_definition: 11, object_id: '1' }),
    ]);
  });

  test('should assign a system role to a team without a resource step', async ({
    page,
    mockDb,
  }) => {
    seed(mockDb);
    await page.goto('/access/teams/1/details');
    await page.getByRole('tab', { name: 'Roles' }).click();
    await assignSystemRole(page);
    expect(mockDb.all(gatewayRoleTeamAssignments)).toEqual([
      expect.objectContaining({ team: 1, role_definition: 12, object_id: null }),
    ]);
  });

  test('should assign a system role to a user without a resource step', async ({
    page,
    mockDb,
  }) => {
    seed(mockDb);
    await page.goto('/access/users/2/details');
    await page.getByRole('tab', { name: 'Roles' }).click();
    await assignSystemRole(page);
    expect(mockDb.all(gatewayRoleUserAssignments)).toEqual([
      expect.objectContaining({ user: 2, role_definition: 12, object_id: null }),
    ]);
  });
});
