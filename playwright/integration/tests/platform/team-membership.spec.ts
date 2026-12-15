import type { Page } from '@playwright/test';
import type { MockDb } from '../../support/db';
import { buildGatewayOrganization, buildGatewayUser } from '../../support/factories';
import {
  buildAccessUser,
  buildGatewayTeam,
  buildRoleDefinition,
  type GatewayRoleUserAssignment,
} from '../../support/factories/eda-access-management';
import { expect, test } from '../../support/fixtures';
import { accessManagementCollections } from '../../support/handlers/eda-access-management';
import { collections } from '../../support/handlers/resources';
import { waitForBulkActionToClose } from '../../support/dialogs';

const { gatewayUsers, gatewayTeams, gatewayRoleDefinitions, gatewayRoleUserAssignments } =
  accessManagementCollections;

const teamMember = buildRoleDefinition({
  id: 31,
  name: 'Team Member',
  content_type: 'shared.team',
});
const teamAdmin = buildRoleDefinition({ id: 32, name: 'Team Admin', content_type: 'shared.team' });

function seed(mockDb: MockDb) {
  mockDb.seed(collections.gatewayOrganizations, [
    buildGatewayOrganization({ id: 1, name: 'Default' }),
  ]);
  mockDb.seed(gatewayUsers, [
    buildGatewayUser({ id: 1 }),
    buildAccessUser({ id: 2, username: 'alice' }),
    buildAccessUser({ id: 3, username: 'bob' }),
  ]);
  mockDb.seed(gatewayTeams, [buildGatewayTeam({ id: 1, name: 'Operators' })]);
  mockDb.seed(gatewayRoleDefinitions, [teamMember, teamAdmin]);
}

/** Who holds `role` on the team, by user id. */
const holders = (mockDb: MockDb, role: { id: number }) =>
  mockDb
    .all<GatewayRoleUserAssignment>(gatewayRoleUserAssignments)
    .filter((assignment) => assignment.role_definition === role.id)
    .map((assignment) => assignment.user)
    .sort();

async function pickUsers(page: Page, button: string) {
  const dialog = page.getByRole('dialog');
  for (const name of ['alice', 'bob']) {
    await dialog.getByRole('row').filter({ hasText: name }).getByRole('checkbox').check();
  }
  await dialog.getByRole('button', { name: button, exact: true }).click();
  await expect(dialog).toBeHidden();
}

async function removeAll(page: Page, action: string) {
  await page.getByRole('checkbox', { name: 'Select all rows' }).check();
  await page.getByRole('button', { name: 'toolbar actions' }).click();
  await page.getByRole('menuitem', { name: action }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('checkbox', { name: /confirm/ }).check();
  await dialog.getByRole('button', { name: action }).click();
  await waitForBulkActionToClose(page);
}

// The tabs refresh after the modals close; deduping would serve the old list.
test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    (window as unknown as Record<string, unknown>).__SWR_DEDUPING_INTERVAL__ = 0;
  });
});

test.describe('Platform team membership', () => {
  test('should assign and remove team users', async ({ page, mockDb }) => {
    seed(mockDb);
    await page.goto('/access/teams/1/users');
    await expect(page.getByText('No users assigned to this team')).toBeVisible();
    await page.getByRole('button', { name: 'Assign users', exact: true }).click();
    await pickUsers(page, 'Assign users');
    await expect(page.locator('table tbody tr')).toHaveCount(2);
    expect(holders(mockDb, teamMember)).toEqual([2, 3]);

    await removeAll(page, 'Remove users');
    await expect(page.getByText('No users assigned to this team')).toBeVisible();
    expect(holders(mockDb, teamMember)).toEqual([]);
  });

  test('should add and remove team administrators', async ({ page, mockDb }) => {
    seed(mockDb);
    await page.goto('/access/teams/1/details');
    await page.getByRole('tab', { name: 'Administrators', exact: true }).click();
    await expect(
      page.getByText('There are currently no administrators added to this team')
    ).toBeVisible();
    await page.getByText('Add administrators', { exact: true }).click();
    await pickUsers(page, 'Add administrators');
    await expect(page.locator('table tbody tr')).toHaveCount(2);
    expect(holders(mockDb, teamAdmin)).toEqual([2, 3]);

    await removeAll(page, 'Remove administrators');
    await expect(
      page.getByText('There are currently no administrators added to this team')
    ).toBeVisible();
    expect(holders(mockDb, teamAdmin)).toEqual([]);
  });

  test('should add and remove a team from a user', async ({ page, mockDb }) => {
    seed(mockDb);
    await page.goto('/access/users/2/teams');
    await page.getByRole('button', { name: 'Assign teams' }).first().click();
    const dialog = page.getByRole('dialog');
    await dialog.getByRole('row').filter({ hasText: 'Operators' }).getByRole('checkbox').check();
    await dialog
      .getByRole('button', { name: /Add|Assign/ })
      .last()
      .click();
    await expect(page.getByRole('row').filter({ hasText: 'Operators' })).toBeVisible();
    expect(holders(mockDb, teamMember)).toEqual([2]);

    await page.getByRole('row').filter({ hasText: 'Operators' }).getByRole('checkbox').check();
    await page.getByRole('button', { name: 'toolbar actions' }).click();
    await page.getByRole('menuitem', { name: 'Remove teams' }).click();
    const confirm = page.getByRole('dialog');
    await confirm.getByRole('checkbox', { name: /confirm/ }).check();
    await confirm.getByRole('button', { name: 'Remove teams' }).click();
    await waitForBulkActionToClose(page);
    await expect(page.getByRole('row').filter({ hasText: 'Operators' })).toBeHidden();
    expect(holders(mockDb, teamMember)).toEqual([]);
  });
});
