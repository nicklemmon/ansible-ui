import type { Page } from '@playwright/test';
import type { MockDb } from '../../support/db';
import { buildGatewayUser } from '../../support/factories';
import {
  buildAccessUser,
  buildGatewayTeam,
  buildRoleDefinition,
  type GatewayRoleTeamAssignment,
  type GatewayRoleUserAssignment,
} from '../../support/factories/eda-access-management';
import { buildHubExecutionEnvironment } from '../../support/factories/hub-execution-environments';
import { buildHubNamespace } from '../../support/factories/hub-namespaces';
import { buildHubRemote } from '../../support/factories/hub-remotes';
import { buildHubRemoteRegistry } from '../../support/factories/hub-remote-registries';
import { buildHubRepository } from '../../support/factories/hub-repositories';
import { expect, test } from '../../support/fixtures';
import { accessManagementCollections } from '../../support/handlers/eda-access-management';
import { hubExecutionEnvironmentCollections } from '../../support/handlers/hub-execution-environments';
import { hubNamespaceCollections } from '../../support/handlers/hub-namespaces';
import { hubRemoteCollections } from '../../support/handlers/hub-remotes';
import { hubRemoteRegistryCollections } from '../../support/handlers/hub-remote-registries';
import { hubRepositoryCollections } from '../../support/handlers/hub-repositories';
import { waitForBulkActionToClose } from '../../support/dialogs';

const {
  gatewayUsers,
  gatewayTeams,
  gatewayRoleDefinitions,
  gatewayRoleUserAssignments,
  gatewayRoleTeamAssignments,
} = accessManagementCollections;

const quay = buildHubRemoteRegistry({ name: 'quay' });
const awxEe = buildHubExecutionEnvironment({ name: 'awx-ee', registry: quay.id });
const mirror = buildHubRepository({ name: 'mirror', index: 5 });
const upstream = buildHubRemote({ name: 'upstream' });

interface AccessResource {
  name: string;
  /** The resource's page; the access tabs are its children. */
  url: string;
  heading: string;
  objectId: number | string;
  role: ReturnType<typeof buildRoleDefinition>;
  seed: (mockDb: MockDb) => void;
}

const resources: AccessResource[] = [
  {
    name: 'namespace',
    url: '/content/namespaces/acme',
    heading: 'acme',
    objectId: 1,
    role: buildRoleDefinition({
      id: 11,
      name: 'Namespace Owner',
      content_type: 'galaxy.namespace',
    }),
    seed: (mockDb) =>
      mockDb.seed(hubNamespaceCollections.hubNamespaces, [
        buildHubNamespace({ id: 1, name: 'acme' }),
      ]),
  },
  {
    name: 'execution environment',
    url: '/content/execution-environments/awx-ee',
    heading: 'awx-ee',
    objectId: awxEe.namespace.id,
    role: buildRoleDefinition({
      id: 12,
      name: 'Container Namespace Viewer',
      content_type: 'galaxy.containernamespace',
    }),
    seed: (mockDb) => {
      mockDb.seed(hubRemoteRegistryCollections.hubRemoteRegistries, [quay]);
      mockDb.seed(hubExecutionEnvironmentCollections.hubExecutionEnvironments, [awxEe]);
    },
  },
  {
    name: 'repository',
    url: '/content/administration/repositories/mirror',
    heading: 'mirror',
    objectId: mirror.id,
    role: buildRoleDefinition({
      id: 13,
      name: 'Repository Owner',
      content_type: 'galaxy.ansiblerepository',
    }),
    seed: (mockDb) => mockDb.seed(hubRepositoryCollections.hubRepositories, [mirror]),
  },
  {
    name: 'remote',
    url: '/content/administration/remotes/upstream',
    heading: 'upstream',
    objectId: upstream.id,
    role: buildRoleDefinition({
      id: 14,
      name: 'Collection Remote Owner',
      content_type: 'galaxy.collectionremote',
    }),
    seed: (mockDb) => mockDb.seed(hubRemoteCollections.hubRemotes, [upstream]),
  },
];

/** A role for a Controller content type, which the Hub role step must not offer. */
const projectAdmin = buildRoleDefinition({
  id: 15,
  name: 'Project Admin',
  content_type: 'awx.project',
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
  ]);
}

async function openTab(page: Page, resource: AccessResource, tab: 'User Access' | 'Team Access') {
  await page.goto(resource.url);
  await expect(page.getByRole('heading', { name: resource.heading, exact: true })).toBeVisible();
  await page.getByRole('tab', { name: tab, exact: true }).click();
}

async function selectRow(page: Page, text: string) {
  await page.getByRole('row').filter({ hasText: text }).getByRole('checkbox').check();
}

const isPost = (pathname: string) => (request: { method(): string; url(): string }) =>
  request.method() === 'POST' && new URL(request.url()).pathname === pathname;

// The wizards return to the access tab without revalidating its list (see
// `tests/controller/access-management.spec.ts`).
test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    (window as unknown as Record<string, unknown>).__SWR_DEDUPING_INTERVAL__ = 0;
  });
});

for (const resource of resources) {
  test.describe(`Hub ${resource.name} access`, () => {
    test('should assign a role to a user from the User Access tab', async ({ page, mockDb }) => {
      seedAccess(mockDb, resource);
      await openTab(page, resource, 'User Access');
      await page.getByText('Assign users', { exact: true }).first().click();

      await expect(page.getByRole('heading', { name: 'Select user(s)' })).toBeVisible();
      await selectRow(page, 'alice');
      await page.getByRole('button', { name: 'Next', exact: true }).click();
      await expect(page.getByRole('heading', { name: 'Select roles to apply' })).toBeVisible();
      await expect(page.getByRole('row').filter({ hasText: projectAdmin.name })).toBeHidden();
      await selectRow(page, resource.role.name);
      await page.getByRole('button', { name: 'Next', exact: true }).click();
      await expect(page.getByRole('heading', { name: 'Review' })).toBeVisible();
      const assignRequest = page.waitForRequest(isPost('/api/gateway/v1/role_user_assignments/'));
      await page.getByRole('button', { name: 'Finish', exact: true }).click();
      expect((await assignRequest).postDataJSON()).toMatchObject({
        user: 2,
        role_definition: resource.role.id,
        object_id: resource.objectId,
      });

      const row = page.getByRole('row').filter({ hasText: 'alice' });
      await expect(row.getByRole('link', { name: resource.role.name })).toBeVisible();
      expect(mockDb.all<GatewayRoleUserAssignment>(gatewayRoleUserAssignments)).toEqual([
        expect.objectContaining({ user: 2, object_id: String(resource.objectId) }),
      ]);
    });

    test('should assign and remove a team role from the Team Access tab', async ({
      page,
      mockDb,
    }) => {
      seedAccess(mockDb, resource);
      await openTab(page, resource, 'Team Access');
      await page.getByText('Assign teams', { exact: true }).first().click();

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
        object_id: resource.objectId,
      });

      const row = page.getByRole('row').filter({ hasText: 'Operators' });
      await expect(row.getByRole('link', { name: resource.role.name })).toBeVisible();
      expect(mockDb.all<GatewayRoleTeamAssignment>(gatewayRoleTeamAssignments)).toEqual([
        expect.objectContaining({ team: 1, object_id: String(resource.objectId) }),
      ]);

      await page.getByRole('checkbox', { name: 'Select all rows' }).check();
      await page.getByRole('button', { name: 'toolbar actions' }).click();
      await page.getByRole('menuitem', { name: 'Remove roles' }).click();
      const dialog = page.getByRole('dialog');
      await dialog.getByRole('checkbox', { name: /Yes, I confirm/ }).check();
      await dialog.getByRole('button', { name: 'Remove role' }).click();
      await waitForBulkActionToClose(page);
      await expect(row).toBeHidden();
      expect(mockDb.all(gatewayRoleTeamAssignments)).toEqual([]);
    });
  });
}
