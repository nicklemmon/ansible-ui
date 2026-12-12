import type { Page } from '@playwright/test';
import type { MockDb } from '../../support/db';
import {
  buildGatewayOrganization,
  buildGatewayUser,
  buildInventory,
} from '../../support/factories';
import { buildProject } from '../../support/factories/controller-inventories';
import {
  buildAccessUser,
  buildGatewayTeam,
  buildRoleDefinition,
  buildRoleTeamAssignment,
} from '../../support/factories/eda-access-management';
import { expect, test } from '../../support/fixtures';
import { inventoryCollections } from '../../support/handlers/controller-inventories';
import { accessManagementCollections } from '../../support/handlers/eda-access-management';
import { collections } from '../../support/handlers/resources';

const { gatewayUsers, gatewayTeams, gatewayRoleDefinitions, gatewayRoleTeamAssignments } =
  accessManagementCollections;

const teamMember = buildRoleDefinition({
  id: 31,
  name: 'Team Member',
  content_type: 'shared.team',
});
const inventoryAdmin = buildRoleDefinition({
  id: 21,
  name: 'Inventory Admin',
  content_type: 'awx.inventory',
});
const projectAdmin = buildRoleDefinition({
  id: 22,
  name: 'Project Admin',
  content_type: 'awx.project',
});
const team = buildGatewayTeam({ id: 1, name: 'Operators' });

/** The team holds admin roles on an inventory and a project; alice is not a member yet. */
function seed(mockDb: MockDb) {
  mockDb.seed(collections.gatewayOrganizations, [
    buildGatewayOrganization({ id: 1, name: 'Default' }),
  ]);
  mockDb.seed(gatewayUsers, [
    buildGatewayUser({ id: 1 }),
    buildAccessUser({ id: 2, username: 'alice' }),
  ]);
  mockDb.seed(gatewayTeams, [team]);
  mockDb.seed(gatewayRoleDefinitions, [teamMember, inventoryAdmin, projectAdmin]);
  mockDb.seed(collections.controllerInventories, [
    buildInventory({ id: 1, name: 'Web inventory' }),
  ]);
  mockDb.seed(inventoryCollections.controllerProjects, [
    buildProject({ id: 1, name: 'Web project' }),
  ]);
  mockDb.seed(gatewayRoleTeamAssignments, [
    buildRoleTeamAssignment(101, team, {
      role: inventoryAdmin,
      objectId: 1,
      objectName: 'Web inventory',
    }),
    buildRoleTeamAssignment(102, team, {
      role: projectAdmin,
      objectId: 1,
      objectName: 'Web project',
    }),
  ]);
}

async function checkAccess(page: Page, url: string, name: string, role: string) {
  await page.goto(url);
  await expect(page.getByRole('heading', { name })).toBeVisible();
  await page.getByRole('tab', { name: 'Team Access' }).click();
  await expect(page.locator('table tr', { hasText: 'Operators' })).toContainText(role);
  await page.getByRole('tab', { name: 'User Access' }).click();
  await expect(page.locator('table tr', { hasText: 'alice' })).toContainText('Team Member');
}

// The tabs refresh after the modal closes; deduping would serve the old list.
test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    (window as unknown as Record<string, unknown>).__SWR_DEDUPING_INTERVAL__ = 0;
  });
});

test.describe('Platform team role inheritance', () => {
  test('should give a new team member the team roles on its resources', async ({
    page,
    mockDb,
  }) => {
    seed(mockDb);
    await page.goto('/access/teams/1/users');
    await page.getByRole('button', { name: 'Assign users', exact: true }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByRole('row').filter({ hasText: 'alice' }).getByRole('checkbox').check();
    await dialog.getByRole('button', { name: 'Assign users', exact: true }).click();
    await expect(dialog).toBeHidden();

    await page.goto('/access/users/2/roles');
    await expect(page.locator('table tr', { hasText: 'Operators' })).toContainText('Team Member');

    await checkAccess(
      page,
      '/execution/infrastructure/inventories/inventory/1/details',
      'Web inventory',
      'Inventory Admin'
    );
    await checkAccess(page, '/execution/projects/1/details', 'Web project', 'Project Admin');
  });

  test('should link to the organization from the inherited access dialog', async ({
    page,
    mockDb,
  }) => {
    seed(mockDb);
    await page.goto('/access/teams/1/users');
    await page.getByRole('button', { name: 'Assign users', exact: true }).click();
    const picker = page.getByRole('dialog');
    await picker.getByRole('row').filter({ hasText: 'alice' }).getByRole('checkbox').check();
    await picker.getByRole('button', { name: 'Assign users', exact: true }).click();
    await expect(picker).toBeHidden();

    await page.goto('/execution/projects/1/details');
    await page.getByRole('tab', { name: 'User Access' }).click();
    await page
      .getByRole('row', { name: /alice/ })
      .getByRole('button', { name: 'Manage roles' })
      .click();
    await expect(page.getByRole('heading', { name: 'Manage roles directly' })).toContainText(
      'Manage roles directly assigned to alice for Web project'
    );
    await page.getByRole('button', { name: 'View indirectly assigned roles' }).click();
    const modal = page.getByRole('dialog');
    await expect(modal.getByRole('row', { name: /Project Admin/ })).toContainText('Operators');
    await modal.getByRole('button', { name: 'Close' }).first().click();
    await page.getByRole('link', { name: 'Default' }).click();
    await expect(page.getByRole('heading', { name: 'Default' })).toBeVisible();
  });
});
