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

const {
  gatewayUsers,
  gatewayTeams,
  gatewayRoleDefinitions,
  gatewayRoleUserAssignments,
  gatewayRoleTeamAssignments,
} = accessManagementCollections;

const orgRoles = [
  buildRoleDefinition({ id: 41, name: 'Organization Member', content_type: 'shared.organization' }),
  buildRoleDefinition({ id: 42, name: 'Organization Admin', content_type: 'shared.organization' }),
  buildRoleDefinition({
    id: 43,
    name: 'Organization Credential Admin',
    content_type: 'shared.organization',
  }),
  buildRoleDefinition({
    id: 44,
    name: 'Organization Approval',
    content_type: 'shared.organization',
  }),
];

function seed(mockDb: MockDb) {
  mockDb.seed(collections.gatewayOrganizations, [
    buildGatewayOrganization({ id: 1, name: 'Default' }),
    buildGatewayOrganization({ id: 2, name: 'Acme' }),
  ]);
  mockDb.seed(gatewayUsers, [
    buildGatewayUser({ id: 1 }),
    buildAccessUser({ id: 2, username: 'alice' }),
    buildAccessUser({ id: 3, username: 'bob' }),
  ]);
  mockDb.seed(gatewayTeams, [buildGatewayTeam({ id: 1, name: 'Operators', organization: 2 })]);
  mockDb.seed(gatewayRoleDefinitions, orgRoles);
}

/** The organization role names held by a user, by role definition id. */
const userRoles = (mockDb: MockDb, user: number) =>
  mockDb
    .all<GatewayRoleUserAssignment>(gatewayRoleUserAssignments)
    .filter((assignment) => assignment.user === user && assignment.object_id === '2')
    .map((assignment) => assignment.role_definition)
    .sort();

async function openTab(page: Page, tab: string) {
  await page.goto('/access/organizations/2/details');
  await page.getByRole('tab', { name: tab, exact: true }).click();
}

/** Runs the organization Users tab wizard. */
async function assignUsers(page: Page, users: string[], roles: string[]) {
  await openTab(page, 'Users');
  await page.getByRole('button', { name: 'Assign users' }).first().click();
  await expect(page.getByRole('heading', { name: 'Select user(s)' })).toBeVisible();
  for (const user of users) {
    await page.getByRole('row').filter({ hasText: user }).getByRole('checkbox').check();
  }
  await page.getByRole('button', { name: 'Next', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Select organization roles' })).toBeVisible();
  for (const role of roles) {
    await page
      .getByRole('row')
      .filter({ has: page.getByText(role, { exact: true }) })
      .getByRole('checkbox')
      .check();
  }
  await page.getByRole('button', { name: 'Next', exact: true }).click();
  await page.getByRole('button', { name: 'Finish' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Close' }).click();
}

// The tabs refresh after their wizards and modals; deduping would serve the old list.
test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    (window as unknown as Record<string, unknown>).__SWR_DEDUPING_INTERVAL__ = 0;
  });
});

test.describe('Platform organization members', () => {
  test('should add a user with the Organization Member role', async ({ page, mockDb }) => {
    seed(mockDb);
    await assignUsers(page, ['alice'], ['Organization Member']);
    expect(userRoles(mockDb, 2)).toEqual([41]);

    await openTab(page, 'Users');
    await expect(page.locator('tbody')).toContainText('alice');
    await page.goto('/access/users/2/roles');
    await expect(
      page.getByRole('row').filter({ hasText: 'Acme' }).filter({ hasText: 'Organization Member' })
    ).toBeVisible();
  });

  test('should add a user with several organization roles', async ({ page, mockDb }) => {
    seed(mockDb);
    await assignUsers(page, ['alice'], ['Organization Member', 'Organization Admin']);
    expect(userRoles(mockDb, 2)).toEqual([41, 42]);

    await page.goto('/access/users/2/roles');
    for (const role of ['Organization Member', 'Organization Admin']) {
      await expect(
        page.getByRole('row').filter({ hasText: 'Acme' }).filter({ hasText: role })
      ).toBeVisible();
    }
  });

  test('should assign roles to two users and bulk remove them', async ({ page, mockDb }) => {
    seed(mockDb);
    await assignUsers(page, ['alice', 'bob'], ['Organization Credential Admin']);
    // The wizard also grants Organization Member to every user it adds.
    expect([...userRoles(mockDb, 2), ...userRoles(mockDb, 3)]).toEqual([41, 43, 41, 43]);

    await openTab(page, 'Users');
    for (const user of ['alice', 'bob']) {
      await page.locator('tbody tr').filter({ hasText: user }).getByRole('checkbox').check();
    }
    await page.getByRole('button', { name: 'Actions' }).click();
    await page.getByRole('menuitem', { name: 'Remove users' }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByRole('checkbox', { name: /Yes, I confirm/ }).check();
    await dialog.getByRole('button', { name: 'Remove users', exact: true }).click();
    await dialog.getByRole('button', { name: 'Close' }).click();
    await expect(page.locator('tbody')).not.toContainText('alice');
    expect(mockDb.all(gatewayRoleUserAssignments)).toEqual([]);
  });

  test('should warn before removing a user and remove their roles', async ({ page, mockDb }) => {
    seed(mockDb);
    await assignUsers(page, ['alice'], ['Organization Member', 'Organization Admin']);
    await openTab(page, 'Users');
    await page
      .locator('tbody tr')
      .filter({ hasText: 'alice' })
      .locator('button.toggle-kebab')
      .click();
    await page.getByRole('menuitem', { name: 'Remove user' }).click();

    const dialog = page.getByRole('dialog');
    await expect(
      dialog.getByRole('heading', { name: 'Remove users from organization' })
    ).toBeVisible();
    for (const text of [
      'Are you sure you want to remove the user below?',
      'This will remove all directly assigned organization roles for this user',
      'If the user has indirectly assigned roles through a team assignment',
      'Yes, I confirm that I want to remove these 1 users from the organization.',
      'alice',
    ]) {
      await expect(dialog).toContainText(text);
    }
    await dialog.getByRole('checkbox', { name: /Yes, I confirm/ }).check();
    await dialog.getByRole('button', { name: 'Remove users', exact: true }).click();
    await expect(dialog).toBeHidden();
    expect(userRoles(mockDb, 2)).toEqual([]);

    await page.goto('/access/users/2/roles');
    await expect(page.getByRole('row').filter({ hasText: 'Acme' })).toHaveCount(0);
  });

  test('should keep the user when removal is cancelled', async ({ page, mockDb }) => {
    seed(mockDb);
    await assignUsers(page, ['alice'], ['Organization Member']);
    await openTab(page, 'Users');
    await page
      .locator('tbody tr')
      .filter({ hasText: 'alice' })
      .locator('button.toggle-kebab')
      .click();
    await page.getByRole('menuitem', { name: 'Remove user' }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByRole('button', { name: 'Cancel', exact: true }).click();
    await expect(dialog).toBeHidden();
    await expect(page.locator('tbody')).toContainText('alice');
    expect(userRoles(mockDb, 2)).toEqual([41]);
  });

  test('should add and remove an organization administrator', async ({ page, mockDb }) => {
    seed(mockDb);
    await openTab(page, 'Administrators');
    await page.getByRole('button', { name: 'Add administrators', exact: true }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByRole('row').filter({ hasText: 'alice' }).getByRole('checkbox').check();
    await dialog.getByRole('button', { name: 'Add administrators', exact: true }).click();
    await expect(page.locator('tbody')).toContainText('alice');
    expect(userRoles(mockDb, 2)).toEqual([42]);

    await page
      .locator('tbody tr')
      .filter({ hasText: 'alice' })
      .getByRole('button', { name: 'Remove administrator', exact: true })
      .click();
    const confirm = page.getByRole('dialog');
    await confirm.getByRole('checkbox', { name: /Yes, I confirm/ }).check();
    await confirm.getByRole('button', { name: /Remove/ }).click();
    await confirm.getByRole('button', { name: 'Close' }).click();
    expect(userRoles(mockDb, 2)).toEqual([]);
  });

  test('should assign and remove organization roles for a team', async ({ page, mockDb }) => {
    seed(mockDb);
    await openTab(page, 'Teams');
    await page.getByRole('button', { name: 'Assign organization roles', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Select team(s)' })).toBeVisible();
    await page.getByRole('row').filter({ hasText: 'Operators' }).getByRole('checkbox').check();
    await page.getByRole('button', { name: 'Next', exact: true }).click();
    await page
      .getByRole('row')
      .filter({ has: page.getByText('Organization Credential Admin', { exact: true }) })
      .getByRole('checkbox')
      .check();
    await page.getByRole('button', { name: 'Next', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Review' })).toBeVisible();
    await page.getByRole('button', { name: 'Finish' }).click();
    await expect.poll(() => mockDb.all(gatewayRoleTeamAssignments).length).toBe(1);
    await page.getByRole('dialog').getByRole('button', { name: 'Close' }).last().click();
    expect(mockDb.all(gatewayRoleTeamAssignments)).toEqual([
      expect.objectContaining({ team: 1, role_definition: 43, object_id: '2' }),
    ]);

    await openTab(page, 'Teams');
    await page
      .locator('tbody tr')
      .filter({ hasText: 'Operators' })
      .getByRole('link', { name: 'Manage organization roles' })
      .click();
    await expect(
      page.getByRole('heading', { name: 'Manage organization roles for Operators' })
    ).toBeVisible();
    await page
      .getByRole('row')
      .filter({ has: page.getByText('Organization Credential Admin', { exact: true }) })
      .getByRole('checkbox')
      .uncheck();
    await page.getByRole('button', { name: 'Save roles', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Acme' })).toBeVisible();
    expect(mockDb.all(gatewayRoleTeamAssignments)).toEqual([]);
  });

  test('should finish the team wizard without organization roles', async ({ page, mockDb }) => {
    seed(mockDb);
    await openTab(page, 'Teams');
    await page.getByRole('button', { name: 'Assign organization roles', exact: true }).click();
    await page.getByRole('row').filter({ hasText: 'Operators' }).getByRole('checkbox').check();
    await page.getByRole('button', { name: 'Next', exact: true }).click();
    await page.getByRole('button', { name: 'Next', exact: true }).click();
    await page.getByRole('button', { name: 'Finish' }).click();
    expect(mockDb.all(gatewayRoleTeamAssignments)).toEqual([]);
  });

  test('should create a team from the teams tab and delete it', async ({ page, mockDb }) => {
    seed(mockDb);
    // The create link is on the empty Teams tab.
    mockDb.seed(gatewayTeams, []);
    await openTab(page, 'Teams');
    await page.getByRole('link', { name: 'Go to Teams section and create team' }).click();
    await expect(page.getByRole('heading', { name: 'Create team' })).toBeVisible();
    await page.getByLabel('Name').fill('Builders');
    await page.getByLabel('Organization').click();
    const menu = page.locator('.pf-v6-c-menu__content');
    await menu.getByLabel('Search input').fill('Acme');
    await menu.getByRole('option', { name: 'Acme' }).click();
    await page.getByRole('button', { name: 'Create team' }).click();
    await expect(page.getByRole('heading', { name: 'Builders' })).toBeVisible();
    await expect(page.locator('dl')).toContainText('Acme');

    await page.getByTestId('actions-dropdown').click();
    await page.getByRole('menuitem', { name: 'Delete team' }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByRole('checkbox', { name: /Yes, I confirm/ }).check();
    await dialog.getByRole('button', { name: 'Delete team' }).click();
    await expect(page.getByTestId('page-title')).toContainText('Teams');
    expect(mockDb.all<{ id: number; name: string }>(gatewayTeams).map((team) => team.name)).toEqual(
      []
    );
  });

  test("should change a user's organization roles from the users tab", async ({ page, mockDb }) => {
    seed(mockDb);
    await assignUsers(page, ['alice'], ['Organization Member', 'Organization Approval']);
    expect(userRoles(mockDb, 2)).toEqual([41, 44]);

    await openTab(page, 'Users');
    await page
      .locator('tbody tr')
      .filter({ hasText: 'alice' })
      .getByRole('link', { name: 'Manage organization roles' })
      .click();
    await expect(
      page.getByRole('heading', { name: 'Manage organization roles directly assigned to alice' })
    ).toBeVisible();
    const roleRow = (role: string) =>
      page.getByRole('row').filter({ has: page.getByText(role, { exact: true }) });
    await roleRow('Organization Approval').getByRole('checkbox').uncheck();
    await roleRow('Organization Admin').getByRole('checkbox').check();
    await page.getByRole('button', { name: 'Save roles' }).click();
    await expect.poll(() => userRoles(mockDb, 2)).toEqual([41, 42]);

    await page.goto('/access/users/2/roles');
    await expect(page.locator('table tbody tr')).toHaveCount(2);
    await expect(page.getByRole('gridcell', { name: 'Organization Member' })).toBeVisible();
    await expect(page.getByRole('gridcell', { name: 'Organization Admin' })).toBeVisible();
  });
});
