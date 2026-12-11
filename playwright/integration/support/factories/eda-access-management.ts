import type { PlatformRbacRole } from '../../../../platform/interfaces/PlatformRbacRole';
import type { PlatformTeam } from '../../../../platform/interfaces/PlatformTeam';
import type { PlatformUser } from '../../../../platform/interfaces/PlatformUser';
import type { components as EdaComponents } from '../openapi/generated/eda';
import { buildGatewayUser, mockDates } from './index';

type EdaSchema<T extends keyof EdaComponents['schemas']> = EdaComponents['schemas'][T];

/**
 * Gateway records for EDA role assignment. Gateway serves the same
 * django-ansible-base RBAC serializers as EDA, so assignments are typed from the
 * EDA schemas; users, teams, and role definitions use `platform/interfaces`.
 */
export type GatewayRoleUserAssignment = EdaSchema<'RoleUserAssignment'>;
export type GatewayRoleTeamAssignment = EdaSchema<'RoleTeamAssignment'>;
export type EdaRoleUserAccess = EdaSchema<'RoleUserAccess'>;

const adminSummary = { id: 1, username: 'admin', first_name: 'Admin', last_name: 'User' };

/** A regular (non-superuser) gateway user, as listed by the Select user(s) step. */
export function buildAccessUser(overrides: Partial<PlatformUser> = {}): PlatformUser {
  const id = overrides.id ?? 2;
  return buildGatewayUser({
    id,
    username: `user${id}`,
    email: `user${id}@example.test`,
    first_name: 'Test',
    last_name: `User ${id}`,
    is_superuser: false,
    ...overrides,
  });
}

export function buildGatewayTeam(overrides: Partial<PlatformTeam> = {}): PlatformTeam {
  const id = overrides.id ?? 1;
  return {
    id,
    name: `Team ${id}`,
    description: '',
    url: `/api/gateway/v1/teams/${id}/`,
    created: mockDates.created,
    created_by: '1',
    modified: mockDates.modified,
    modified_by: '1',
    related: {
      created_by: '/api/gateway/v1/users/1/',
      modified_by: '/api/gateway/v1/users/1/',
      organization: '/api/gateway/v1/organizations/1/',
    },
    summary_fields: {
      created_by: adminSummary,
      modified_by: adminSummary,
      organization: { id: 1, name: 'Default' },
      resource: { ansible_id: `team-${id}`, resource_type: 'shared.team' },
    },
    organization: 1,
    users: [],
    ...overrides,
  };
}

/** A managed role definition for one EDA content type (`eda.edacredential`). */
export function buildRoleDefinition(
  overrides: Partial<PlatformRbacRole> & Pick<PlatformRbacRole, 'id' | 'name'>
): PlatformRbacRole {
  const { id } = overrides;
  return {
    url: `/api/gateway/v1/role_definitions/${id}/`,
    related: {
      team_assignments: `/api/gateway/v1/role_definitions/${id}/team_assignments/`,
      user_assignments: `/api/gateway/v1/role_definitions/${id}/user_assignments/`,
    },
    summary_fields: {},
    permissions: [],
    content_type: null,
    created: mockDates.created,
    modified: mockDates.modified,
    description: '',
    managed: true,
    created_by: null,
    modified_by: null,
    ...overrides,
  };
}

interface AssignmentTarget {
  role: PlatformRbacRole;
  /** A number, a uuid for Hub objects, or null for a system role. */
  objectId: number | string | null;
  objectName: string;
}

/** Summary fields the access tables read from an assignment. */
function assignmentSummary({ role, objectId, objectName }: AssignmentTarget) {
  return {
    role_definition: {
      id: role.id,
      name: role.name,
      description: role.description,
      managed: role.managed,
    },
    content_object: { id: objectId, name: objectName },
  };
}

/**
 * A team's role on one object. Like the API, the content type comes from the
 * role definition, not from the request.
 */
export function buildRoleTeamAssignment(
  id: number,
  team: PlatformTeam,
  target: AssignmentTarget
): GatewayRoleTeamAssignment {
  return {
    id,
    url: `/api/gateway/v1/role_team_assignments/${id}/`,
    related: {},
    summary_fields: {
      ...assignmentSummary(target),
      team: { id: team.id, name: team.name },
    },
    created: mockDates.created,
    created_by: 1,
    content_type: target.role.content_type as GatewayRoleTeamAssignment['content_type'],
    object_id: (target.objectId === null ? null : String(target.objectId)) as string,
    role_definition: target.role.id,
    team: team.id,
  };
}

export function buildRoleUserAssignment(
  id: number,
  user: PlatformUser,
  target: AssignmentTarget
): GatewayRoleUserAssignment {
  return {
    id,
    url: `/api/gateway/v1/role_user_assignments/${id}/`,
    related: {},
    summary_fields: {
      ...assignmentSummary(target),
      user: { id: user.id, username: user.username },
    },
    created: mockDates.created,
    created_by: 1,
    content_type: target.role.content_type as GatewayRoleUserAssignment['content_type'],
    object_id: (target.objectId === null ? null : String(target.objectId)) as string,
    role_definition: target.role.id,
    user: user.id,
  };
}
