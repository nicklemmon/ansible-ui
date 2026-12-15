import type { Page } from '@playwright/test';
import type { MockDb } from '../../support/db';
import { buildControllerOrganization, buildGatewayUser } from '../../support/factories';
import {
  buildControllerCredential,
  buildControllerCredentialType,
  controllerCredentialTypes,
} from '../../support/factories/controller-credentials';
import { buildExecutionEnvironment } from '../../support/factories/controller-infrastructure';
import { buildInstanceGroup } from '../../support/factories/controller-inventories';
import {
  buildAccessUser,
  buildGatewayTeam,
  buildRoleDefinition,
  buildRoleUserAssignment,
  type GatewayRoleTeamAssignment,
  type GatewayRoleUserAssignment,
} from '../../support/factories/eda-access-management';
import { expect, test } from '../../support/fixtures';
import { infrastructureCollections } from '../../support/handlers/controller-infrastructure';
import { accessManagementCollections } from '../../support/handlers/eda-access-management';
import { collections } from '../../support/handlers/resources';
import { waitForBulkActionToClose } from '../../support/dialogs';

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
  contentType: string;
  role: ReturnType<typeof buildRoleDefinition>;
  seed: (mockDb: MockDb) => void;
}

const organization = { id: 1, name: 'Default', description: '' };

const resources: AccessResource[] = [
  {
    name: 'credential',
    url: '/execution/infrastructure/credentials/1',
    objectName: 'Ops login',
    contentType: 'awx.credential',
    role: buildRoleDefinition({
      id: 11,
      name: 'Credential Admin',
      description: 'Has all permissions to a single credential',
      content_type: 'awx.credential',
    }),
    seed: (mockDb) => {
      const machine = buildControllerCredentialType(controllerCredentialTypes.machine);
      mockDb.seed(collections.controllerCredentialTypes, [machine]);
      mockDb.seed(collections.controllerCredentials, [
        buildControllerCredential({ id: 1, name: 'Ops login' }, machine),
      ]);
    },
  },
  {
    name: 'execution environment',
    url: '/execution/infrastructure/execution-environments/1',
    objectName: 'Build runtime',
    contentType: 'awx.executionenvironment',
    role: buildRoleDefinition({
      id: 12,
      name: 'ExecutionEnvironment Admin',
      description: 'Has all permissions to a single execution environment',
      content_type: 'awx.executionenvironment',
    }),
    seed: (mockDb) => {
      mockDb.seed(infrastructureCollections.controllerExecutionEnvironments, [
        buildExecutionEnvironment({
          id: 1,
          name: 'Build runtime',
          organization: 1,
          summary_fields: {
            organization,
            user_capabilities: { edit: true, delete: true, copy: true },
          } as never,
        }),
      ]);
    },
  },
  {
    name: 'instance group',
    url: '/execution/infrastructure/instance-groups/1',
    objectName: 'Edge group',
    contentType: 'awx.instancegroup',
    role: buildRoleDefinition({
      id: 13,
      name: 'InstanceGroup Admin',
      content_type: 'awx.instancegroup',
    }),
    seed: (mockDb) => {
      mockDb.seed(infrastructureCollections.controllerInstanceGroups, [
        buildInstanceGroup({ id: 1, name: 'Edge group' }),
      ]);
    },
  },
];

/** A role for another content type, which the role step must not offer. */
const projectAdmin = buildRoleDefinition({
  id: 14,
  name: 'Project Admin',
  content_type: 'awx.project',
});

function seedAccess(mockDb: MockDb, resource: AccessResource) {
  mockDb.seed(collections.controllerOrganizations, [buildControllerOrganization({ id: 1 })]);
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

const isPost = (pathname: string) => (request: { method(): string; url(): string }) =>
  request.method() === 'POST' && new URL(request.url()).pathname === pathname;

// The wizards return to the access tab without revalidating its list, so a
// wizard finished within SWR's 2 s deduping window shows the cached list. The
// live suite turns deduping off the same way (`playwright/commands/setup.ts`).
test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    (window as unknown as Record<string, unknown>).__SWR_DEDUPING_INTERVAL__ = 0;
  });
});

for (const resource of resources) {
  test.describe(`Controller ${resource.name} access`, () => {
    test('should assign a role to a user from the User Access tab', async ({ page, mockDb }) => {
      seedAccess(mockDb, resource);
      await openTab(page, resource, 'User Access');
      await expect(page.getByRole('row').filter({ hasText: 'alice' })).toBeHidden();
      await page.getByRole('link', { name: 'Assign users' }).first().click();

      await expect(page.getByRole('heading', { name: 'Select user(s)' })).toBeVisible();
      await selectRow(page, 'alice');
      await page.getByRole('button', { name: 'Next', exact: true }).click();

      await expect(page.getByRole('heading', { name: 'Select roles to apply' })).toBeVisible();
      await expect(page.getByRole('row').filter({ hasText: projectAdmin.name })).toBeHidden();
      await selectRow(page, resource.role.name);
      await page.getByRole('button', { name: 'Next', exact: true }).click();

      await expect(page.getByRole('heading', { name: 'Review' })).toBeVisible();
      await expect(
        page
          .getByTestId('expandable-section-platformRoles')
          .getByRole('row')
          .filter({ hasText: resource.role.name })
      ).toBeVisible();
      const assignRequest = page.waitForRequest(isPost('/api/gateway/v1/role_user_assignments/'));
      await page.getByRole('button', { name: 'Finish', exact: true }).click();
      expect((await assignRequest).postDataJSON()).toMatchObject({
        user: 2,
        role_definition: resource.role.id,
        object_id: 1,
      });

      const row = page.getByRole('row').filter({ hasText: 'alice' });
      await expect(row.getByRole('link', { name: resource.role.name })).toBeVisible();
      expect(mockDb.all<GatewayRoleUserAssignment>(gatewayRoleUserAssignments)).toEqual([
        expect.objectContaining({ user: 2, role_definition: resource.role.id }),
      ]);
    });

    test('should assign and remove a team role from the Team Access tab', async ({
      page,
      mockDb,
    }) => {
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
      const assignRequest = page.waitForRequest(isPost('/api/gateway/v1/role_team_assignments/'));
      await page.getByRole('button', { name: 'Finish', exact: true }).click();
      expect((await assignRequest).postDataJSON()).toMatchObject({
        team: 1,
        role_definition: resource.role.id,
        object_id: 1,
      });

      const row = page.getByRole('row').filter({ hasText: 'Operators' });
      await expect(row.getByRole('link', { name: resource.role.name })).toBeVisible();
      expect(mockDb.all<GatewayRoleTeamAssignment>(gatewayRoleTeamAssignments)).toEqual([
        expect.objectContaining({ team: 1, role_definition: resource.role.id }),
      ]);

      await page.getByRole('checkbox', { name: 'Select all rows' }).check();
      await page.getByRole('button', { name: 'toolbar actions' }).click();
      await page.getByRole('menuitem', { name: 'Remove roles' }).click();
      const dialog = page.getByRole('dialog');
      await dialog.getByRole('checkbox', { name: /Yes, I confirm/ }).check();
      await dialog.getByRole('button', { name: 'Remove role' }).click();
      await waitForBulkActionToClose(page);
      await expect(page.getByText(/No teams are assigned to this/)).toBeVisible();
      expect(mockDb.all(gatewayRoleTeamAssignments)).toEqual([]);
    });
  });
}

test.describe('Controller credential user roles', () => {
  test('should remove a user role from the manage roles page', async ({ page, mockDb }) => {
    const [credential] = resources;
    seedAccess(mockDb, credential);
    const alice = buildAccessUser({ id: 2, username: 'alice' });
    mockDb.seed(gatewayRoleUserAssignments, [
      buildRoleUserAssignment(21, alice, {
        role: credential.role,
        objectId: 1,
        objectName: credential.objectName,
      }),
    ]);
    await openTab(page, credential, 'User Access');

    const row = page.getByRole('row').filter({ hasText: 'alice' });
    await row.getByRole('button', { name: 'Manage roles' }).click();
    await expect(
      page.getByRole('heading', { name: /Manage roles directly assigned to alice/ })
    ).toBeVisible();
    const roleRow = page.getByRole('row').filter({ hasText: credential.role.name });
    await expect(roleRow).toContainText('Has all permissions to a single credential');
    await expect(roleRow.getByRole('checkbox')).toBeChecked();
    await roleRow.getByRole('checkbox').uncheck();

    const deleteRequest = page.waitForRequest(
      (request) =>
        request.method() === 'DELETE' &&
        new URL(request.url()).pathname === '/api/gateway/v1/role_user_assignments/21/'
    );
    await page.getByRole('button', { name: 'Save roles' }).click();
    await deleteRequest;
    await expect(page.getByRole('tab', { name: 'User Access' })).toBeVisible();
    expect(mockDb.all(gatewayRoleUserAssignments)).toEqual([]);
  });
});
