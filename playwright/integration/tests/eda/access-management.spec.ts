import type { Page } from '@playwright/test';
import type { MockDb } from '../../support/db';
import {
  buildEdaCredential,
  buildEdaCredentialType,
  buildEdaOrganization,
  buildGatewayUser,
  edaCredentialTypes,
} from '../../support/factories';
import {
  buildAccessUser,
  buildGatewayTeam,
  buildRoleDefinition,
  buildRoleTeamAssignment,
  type GatewayRoleTeamAssignment,
  type GatewayRoleUserAssignment,
} from '../../support/factories/eda-access-management';
import { buildEdaDecisionEnvironment } from '../../support/factories/eda-decision-environments';
import { expect, test } from '../../support/fixtures';
import { accessManagementCollections } from '../../support/handlers/eda-access-management';
import { decisionEnvironmentCollections } from '../../support/handlers/eda-decision-environments';
import { collections } from '../../support/handlers/resources';

const {
  gatewayUsers,
  gatewayTeams,
  gatewayRoleDefinitions,
  gatewayRoleUserAssignments,
  gatewayRoleTeamAssignments,
} = accessManagementCollections;

interface AccessResource {
  name: string;
  /** The resource's details page. */
  url: string;
  objectName: string;
  /** The content type the role list is filtered by. */
  contentType: string;
  /** The `content_type` the wizards send. The API ignores it (read-only) and uses the role's. */
  sentContentType: string;
  role: ReturnType<typeof buildRoleDefinition>;
  seed: (mockDb: MockDb) => void;
}

const resources: AccessResource[] = [
  {
    name: 'credential',
    url: '/decisions/infrastructure/credentials/1',
    objectName: 'Registry login',
    contentType: 'eda.edacredential',
    sentContentType: 'eda.edacredential',
    role: buildRoleDefinition({
      id: 11,
      name: 'Eda Credential Admin',
      content_type: 'eda.edacredential',
    }),
    seed: (mockDb) => {
      mockDb.seed(collections.edaOrganizations, [buildEdaOrganization({ id: 1 })]);
      mockDb.seed(collections.edaCredentialTypes, [
        buildEdaCredentialType(edaCredentialTypes.sourceControl),
      ]);
      mockDb.seed(collections.edaCredentials, [
        buildEdaCredential({ id: 1, name: 'Registry login' }),
      ]);
    },
  },
  {
    name: 'decision environment',
    url: '/decisions/decision-environments/1',
    objectName: 'Rulebook runtime',
    contentType: 'eda.decisionenvironment',
    sentContentType: 'eda.decision-environment',
    role: buildRoleDefinition({
      id: 12,
      name: 'Decision Environment Admin',
      content_type: 'eda.decisionenvironment',
    }),
    seed: (mockDb) => {
      mockDb.seed(collections.edaOrganizations, [buildEdaOrganization({ id: 1 })]);
      mockDb.seed(decisionEnvironmentCollections.edaDecisionEnvironments, [
        buildEdaDecisionEnvironment({ id: 1, name: 'Rulebook runtime' }),
      ]);
    },
  },
];

/** A role for another content type, which the role step must not offer. */
const projectAdmin = buildRoleDefinition({
  id: 13,
  name: 'Project Admin',
  content_type: 'eda.project',
});

function seedAccess(mockDb: MockDb, resource: AccessResource) {
  resource.seed(mockDb);
  mockDb.seed(gatewayRoleDefinitions, [resource.role, projectAdmin]);
  mockDb.seed(gatewayUsers, [
    buildGatewayUser({ id: 1 }),
    buildAccessUser({ id: 2, username: 'alice' }),
    buildAccessUser({ id: 3, username: 'bob' }),
  ]);
  mockDb.seed(gatewayTeams, [
    buildGatewayTeam({ id: 1, name: 'Operators' }),
    buildGatewayTeam({ id: 2, name: 'Auditors' }),
    buildGatewayTeam({ id: 3, name: 'Developers' }),
  ]);
}

async function openTab(page: Page, resource: AccessResource, tab: 'User Access' | 'Team Access') {
  await page.goto(`${resource.url}/details`);
  await expect(page.getByRole('heading', { name: resource.objectName })).toBeVisible();
  await page.getByRole('tab', { name: tab }).click();
}

/** Ticks the row of a wizard or access table that shows `text`. */
async function selectRow(page: Page, text: string) {
  await page.getByRole('row').filter({ hasText: text }).getByRole('checkbox').check();
}

// The wizards return to the access tab without revalidating its list, so a
// wizard finished within SWR's 2 s deduping window shows the cached list. The
// live suite turns deduping off the same way (`playwright/commands/setup.ts`).
test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    (window as unknown as Record<string, unknown>).__SWR_DEDUPING_INTERVAL__ = 0;
  });
});

for (const resource of resources) {
  test.describe(`EDA ${resource.name} access`, () => {
    test('should assign a role to a user from the User Access tab', async ({ page, mockDb }) => {
      seedAccess(mockDb, resource);
      await openTab(page, resource, 'User Access');
      // Superusers are always listed, with no direct roles.
      await expect(
        page.getByRole('row').filter({ hasText: 'admin' }).getByText('AAP Administrator')
      ).toBeVisible();
      await expect(page.getByRole('row').filter({ hasText: 'alice' })).toBeHidden();
      await page.getByRole('link', { name: 'Assign users' }).first().click();

      await expect(page.getByRole('heading', { name: 'Assign users' })).toBeVisible();
      await expect(page.getByRole('heading', { name: 'Select user(s)' })).toBeVisible();
      await selectRow(page, 'alice');
      await page.getByRole('button', { name: 'Next', exact: true }).click();

      await expect(page.getByRole('heading', { name: 'Select roles to apply' })).toBeVisible();
      await expect(page.getByRole('row').filter({ hasText: resource.role.name })).toBeVisible();
      // Only roles for this resource's content type are offered.
      await expect(page.getByRole('row').filter({ hasText: projectAdmin.name })).toBeHidden();
      await selectRow(page, resource.role.name);
      await page.getByRole('button', { name: 'Next', exact: true }).click();

      await expect(page.getByRole('heading', { name: 'Review' })).toBeVisible();
      await expect(
        page.getByTestId('expandable-section-users').getByRole('row').filter({ hasText: 'alice' })
      ).toBeVisible();
      await expect(
        page
          .getByTestId('expandable-section-platformRoles')
          .getByRole('row')
          .filter({ hasText: resource.role.name })
      ).toBeVisible();
      const assignRequest = page.waitForRequest(
        (request) =>
          request.method() === 'POST' &&
          new URL(request.url()).pathname === '/api/gateway/v1/role_user_assignments/'
      );
      await page.getByRole('button', { name: 'Finish', exact: true }).click();
      // `sentContentType` pins the decision environment wizards' wrong value; see
      // "Known gaps" in MIGRATION.md and update it when the wizards are fixed.
      expect((await assignRequest).postDataJSON()).toEqual({
        user: 2,
        role_definition: resource.role.id,
        content_type: resource.sentContentType,
        object_id: 1,
      });

      // The wizard returns to the User Access tab, which lists the new role.
      const row = page.getByRole('row').filter({ hasText: 'alice' });
      await expect(row.getByRole('link', { name: resource.role.name })).toBeVisible();
      await expect(page.getByRole('row').filter({ hasText: 'bob' })).toBeHidden();
      expect(mockDb.all<GatewayRoleUserAssignment>(gatewayRoleUserAssignments)).toEqual([
        expect.objectContaining({ user: 2, role_definition: resource.role.id }),
      ]);
    });

    test('should assign a role to a team from the Team Access tab', async ({ page, mockDb }) => {
      seedAccess(mockDb, resource);
      await openTab(page, resource, 'Team Access');
      await expect(page.getByText(/No teams are assigned to this/)).toBeVisible();
      await page.getByRole('link', { name: 'Assign teams' }).first().click();

      await expect(page.getByRole('heading', { name: 'Select team(s)' })).toBeVisible();
      await selectRow(page, 'Operators');
      await page.getByRole('button', { name: 'Next', exact: true }).click();

      await expect(page.getByRole('heading', { name: 'Select roles to apply' })).toBeVisible();
      await selectRow(page, resource.role.name);
      await page.getByRole('button', { name: 'Next', exact: true }).click();

      await expect(page.getByRole('heading', { name: 'Review' })).toBeVisible();
      await expect(
        page
          .getByTestId('expandable-section-teams')
          .getByRole('row')
          .filter({ hasText: 'Operators' })
      ).toBeVisible();
      const assignRequest = page.waitForRequest(
        (request) =>
          request.method() === 'POST' &&
          new URL(request.url()).pathname === '/api/gateway/v1/role_team_assignments/'
      );
      await page.getByRole('button', { name: 'Finish', exact: true }).click();
      // `sentContentType` pins a known gap; see the user assignment test above.
      expect((await assignRequest).postDataJSON()).toEqual({
        team: 1,
        role_definition: resource.role.id,
        content_type: resource.sentContentType,
        object_id: 1,
      });

      const row = page.getByRole('row').filter({ hasText: 'Operators' });
      await expect(row.getByRole('link', { name: 'Operators' })).toBeVisible();
      await expect(row.getByRole('link', { name: resource.role.name })).toBeVisible();
      await expect(page.getByRole('row').filter({ hasText: 'Auditors' })).toBeHidden();
      expect(mockDb.all<GatewayRoleTeamAssignment>(gatewayRoleTeamAssignments)).toEqual([
        expect.objectContaining({ team: 1, role_definition: resource.role.id }),
      ]);
    });

    test('should remove roles from selected teams', async ({ page, mockDb }) => {
      seedAccess(mockDb, resource);
      const target = { role: resource.role, objectId: 1, objectName: resource.objectName };
      const viewers = buildGatewayTeam({ id: 4, name: 'Viewers' });
      mockDb.seed(gatewayTeams, [...mockDb.all(gatewayTeams), viewers]);
      mockDb.seed(gatewayRoleTeamAssignments, [
        buildRoleTeamAssignment(21, buildGatewayTeam({ id: 1, name: 'Operators' }), target),
        buildRoleTeamAssignment(22, buildGatewayTeam({ id: 2, name: 'Auditors' }), target),
        buildRoleTeamAssignment(23, buildGatewayTeam({ id: 3, name: 'Developers' }), target),
        // The same role on another object, which this object's list must leave out.
        buildRoleTeamAssignment(24, viewers, { ...target, objectId: 2 }),
      ]);
      await openTab(page, resource, 'Team Access');

      await expect(page.getByRole('link', { name: 'Operators' })).toBeVisible();
      await expect(page.getByRole('link', { name: 'Viewers' })).toBeHidden();
      await selectRow(page, 'Auditors');
      await selectRow(page, 'Developers');
      await page.getByRole('button', { name: 'toolbar actions' }).click();
      await page.getByRole('menuitem', { name: 'Remove roles' }).click();

      const dialog = page.getByRole('dialog');
      await expect(dialog.getByRole('heading', { name: 'Remove role' })).toBeVisible();
      await dialog.getByRole('checkbox', { name: /Yes, I confirm/ }).check();
      const deleteRequests = [22, 23].map((id) =>
        page.waitForRequest(
          (request) =>
            request.method() === 'DELETE' &&
            new URL(request.url()).pathname === `/api/gateway/v1/role_team_assignments/${id}/`
        )
      );
      await dialog.getByRole('button', { name: 'Remove role' }).click();
      await Promise.all(deleteRequests);
      await expect(dialog).toBeHidden();

      await expect(page.getByRole('link', { name: 'Auditors' })).toBeHidden();
      await expect(page.getByRole('link', { name: 'Developers' })).toBeHidden();
      await expect(page.getByRole('link', { name: 'Operators' })).toBeVisible();
      expect(
        mockDb.all<GatewayRoleTeamAssignment>(gatewayRoleTeamAssignments).map(({ id }) => id)
      ).toEqual([21, 24]);
    });
  });
}

test.describe('EDA access assignment wizard', () => {
  test('should require a user and a role before moving on', async ({ page, mockDb }) => {
    const [credential] = resources;
    seedAccess(mockDb, credential);
    const assignmentPosts: string[] = [];
    page.on('request', (request) => {
      if (request.method() === 'POST' && request.url().includes('/role_user_assignments/')) {
        assignmentPosts.push(request.url());
      }
    });
    await page.goto(`${credential.url}/user-access/assign`);

    await expect(page.getByRole('heading', { name: 'Select user(s)' })).toBeVisible();
    await expect(page.getByRole('row').filter({ hasText: 'alice' })).toBeVisible();
    await page.getByRole('button', { name: 'Next', exact: true }).click();
    await expect(page.getByText('Select at least one user.')).toBeVisible();

    await selectRow(page, 'alice');
    await page.getByRole('button', { name: 'Next', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Select roles to apply' })).toBeVisible();
    await page.getByRole('button', { name: 'Next', exact: true }).click();
    await expect(page.getByText('Select at least one role.')).toBeVisible();
    expect(assignmentPosts).toEqual([]);
  });
});
