import { HttpResponse, http, type AnyHandler } from 'msw';
import type { PlatformRbacRole } from '../../../../platform/interfaces/PlatformRbacRole';
import type { PlatformTeam } from '../../../../platform/interfaces/PlatformTeam';
import type { PlatformUser } from '../../../../platform/interfaces/PlatformUser';
import type { MockDb, MockRecord } from '../db';
import {
  buildAccessUser,
  buildGatewayTeam,
  buildRoleDefinition,
  buildRoleTeamAssignment,
  buildRoleUserAssignment,
  type EdaRoleUserAccess,
  type GatewayRoleTeamAssignment,
  type GatewayRoleUserAssignment,
} from '../factories/eda-access-management';
import { eda, gateway, restCollection } from '../http';

export const accessManagementCollections = {
  gatewayUsers: 'gateway.users',
  gatewayTeams: 'gateway.teams',
  gatewayRoleDefinitions: 'gateway.role_definitions',
  gatewayRoleUserAssignments: 'gateway.role_user_assignments',
  gatewayRoleTeamAssignments: 'gateway.role_team_assignments',
} as const;

const {
  gatewayUsers,
  gatewayTeams,
  gatewayRoleDefinitions,
  gatewayRoleUserAssignments,
  gatewayRoleTeamAssignments,
} = accessManagementCollections;

/**
 * The EDA or Controller collection that holds each content type's objects, read by name
 * without importing resources.ts (it imports this file).
 */
const objectCollections: Record<string, string> = {
  'awx.credential': 'controller.credentials',
  'awx.executionenvironment': 'controller.execution_environments',
  'awx.instancegroup': 'controller.instance_groups',
  'eda.activation': 'eda.activations',
  'eda.decisionenvironment': 'eda.decision_environments',
  'eda.edacredential': 'eda.credentials',
  'eda.project': 'eda.projects',
  'galaxy.ansiblerepository': 'hub.repositories',
  'galaxy.collectionremote': 'hub.collection_remotes',
  'galaxy.namespace': 'hub.namespaces',
  'shared.organization': 'gateway.organizations',
  'shared.team': 'gateway.teams',
};

/** An execution environment's container namespace, the object its access tabs assign roles on. */
function containerNamespace(db: MockDb, id: string) {
  const environment = db
    .all<MockRecord & { namespace: { id: string; name: string } }>('hub.execution_environments')
    .find((ee) => ee.namespace.id === id);
  return environment?.namespace;
}

/** Role lists filter by `content_type__api_slug`; the records hold the slug as `content_type`. */
const contentTypeLookup = { content_type__api_slug: 'content_type' };

const emptyPage = { count: 0, next: null, previous: null, results: [] };

/** Resource types the role form offers, from the gateway's service index. */
const roleTypes = [
  ['galaxy', 'namespace', null],
  ['galaxy', 'collectionremote', null],
  ['awx', 'inventory', 'shared.organization'],
  ['awx', 'credential', 'shared.organization'],
  ['eda', 'project', 'shared.organization'],
].map(([service, model, parent]) => ({
  api_slug: `${service}.${model}`,
  service,
  app_label: service,
  model,
  parent_content_type: parent,
  pk_field_type: service === 'galaxy' && model !== 'namespace' ? 'uuid' : 'integer',
}));

const badRequest = (errors: Record<string, string[]>) => HttpResponse.json(errors, { status: 400 });

/**
 * Gateway users, teams, role definitions, and role assignments behind the EDA
 * and Controller User Access and Team Access tabs and their assignment wizards,
 * plus the EDA and Controller `role_user_access` lists. Gateway has no committed spec, so its handlers are
 * untyped and its responses unvalidated; `role_user_access` is checked against
 * the patched EDA spec.
 */
export function accessManagementHandlers(db: MockDb): AnyHandler[] {
  /** Resolves the role and object an assignment POST names, or the API's 400 response. */
  /** A gateway record by its `summary_fields.resource.ansible_id`. */
  const byAnsibleId = <T extends MockRecord>(collection: string, ansibleId: string) =>
    db
      .all<T & { summary_fields?: { resource?: { ansible_id?: string } } }>(collection)
      .find((record) => record.summary_fields?.resource?.ansible_id === ansibleId);

  const assignmentTarget = (body: Record<string, unknown>) => {
    const role = db.get<PlatformRbacRole & MockRecord>(
      gatewayRoleDefinitions,
      Number(body.role_definition)
    );
    if (!role) return badRequest({ role_definition: ['Invalid role definition.'] });
    // A system role (Platform Auditor) applies to no object.
    if (!role.content_type) return { role, objectId: null, objectName: '' };
    // Hub objects have uuid ids; the rest are numbers. Gateway objects may be
    // given by `object_ansible_id` instead.
    const id = String(body.object_id);
    const collection = objectCollections[role.content_type] ?? '';
    const object =
      role.content_type === 'galaxy.containernamespace'
        ? containerNamespace(db, id)
        : body.object_ansible_id
          ? byAnsibleId<MockRecord & { name: string }>(collection, String(body.object_ansible_id))
          : db.get<MockRecord & { name: string }>(collection, id);
    if (!object) return badRequest({ object_id: ['Object does not exist.'] });
    return { role, objectId: object.id, objectName: object.name };
  };

  const teamAssignments = (roleName: string, contentType = 'shared.team') =>
    db
      .all<GatewayRoleUserAssignment>(gatewayRoleUserAssignments)
      .filter(
        (assignment) =>
          assignment.content_type === contentType &&
          (assignment.summary_fields.role_definition as { name: string }).name === roleName
      );
  const teamMembers = (teamId: string, roleName: string, contentType = 'shared.team') => {
    const userIds = teamAssignments(roleName, contentType)
      .filter((assignment) => assignment.object_id === teamId)
      .map((assignment) => assignment.user);
    return db.all<PlatformUser>(gatewayUsers).filter((user) => userIds.includes(user.id));
  };

  const roleUserAccessRow = (
    prefix: string,
    params: { model_name: string; pk: string },
    user: PlatformUser
  ) => ({
    id: user.id,
    url: user.url,
    related: {
      details: `${prefix}/role_user_access/${params.model_name}/${params.pk}/${user.summary_fields.resource.ansible_id}/`,
    },
    username: user.username,
    first_name: user.first_name ?? '',
    last_name: user.last_name ?? '',
    is_superuser: !!user.is_superuser,
  });

  const roleUserAccess = (
    prefix: string,
    params: { model_name: string; pk: string }
  ): EdaRoleUserAccess[] => {
    const roleUrl = (id: number) =>
      db.get<PlatformRbacRole & MockRecord>(gatewayRoleDefinitions, id)?.url;
    const assignments = db
      .all<GatewayRoleUserAssignment>(gatewayRoleUserAssignments)
      .filter(
        (assignment) =>
          assignment.content_type === params.model_name && assignment.object_id === params.pk
      );
    const users: EdaRoleUserAccess[] = db
      .all<PlatformUser>(gatewayUsers)
      .map((user) => ({
        ...roleUserAccessRow(prefix, params, user),
        object_role_assignments: assignments
          .filter((assignment) => assignment.user === user.id)
          .map((assignment) => ({
            id: assignment.id,
            type: 'direct',
            role_definition: {
              ...(assignment.summary_fields.role_definition as { id: number; name: string }),
              url: roleUrl(assignment.role_definition),
            },
          })),
      }))
      .filter((user) => user.is_superuser || user.object_role_assignments.length > 0);
    return users;
  };

  /**
   * One user's Team Member assignments on the teams that hold a role on the object;
   * each names the team's role on the object as its intermediary role.
   */
  const teamRolesOnObject = (params: Record<string, unknown>) => {
    const user = byAnsibleId<PlatformUser & MockRecord>(gatewayUsers, String(params.ansible_id));
    if (!user) return [];
    const teamRoles = db
      .all<GatewayRoleTeamAssignment>(gatewayRoleTeamAssignments)
      .filter(
        (assignment) =>
          assignment.content_type === params.model_name &&
          assignment.object_id === String(params.pk)
      );
    return teamAssignments('Team Member')
      .filter((membership) => membership.user === user.id)
      .flatMap((membership) =>
        teamRoles
          .filter((teamRole) => String(teamRole.team) === String(membership.object_id))
          .map((teamRole) => ({
            ...membership,
            intermediary_roles: [
              {
                role_definition: {
                  name: (teamRole.summary_fields.role_definition as { name: string }).name,
                  url: db.get<PlatformRbacRole & MockRecord>(
                    gatewayRoleDefinitions,
                    teamRole.role_definition
                  )?.url,
                },
              },
            ],
            summary_fields: {
              ...membership.summary_fields,
              content_object: teamRole.summary_fields.team,
            },
          }))
      );
  };

  /**
   * Adds an `indirect` Team Member assignment for each user who belongs to a team
   * holding a role on the object; the access tables show it as inherited access.
   */
  const withInheritedAccess = (
    prefix: string,
    params: { model_name: string; pk: string }
  ): EdaRoleUserAccess[] => {
    const direct = roleUserAccess(prefix, params);
    const teamIds = db
      .all<GatewayRoleTeamAssignment>(gatewayRoleTeamAssignments)
      .filter(
        (assignment) =>
          assignment.content_type === params.model_name && assignment.object_id === params.pk
      )
      .map((assignment) => String(assignment.team));
    const memberships = teamAssignments('Team Member').filter((assignment) =>
      teamIds.includes(String(assignment.object_id))
    );
    if (!memberships.length) return direct;
    const inherited = (userId: number) =>
      memberships
        .filter((assignment) => assignment.user === userId)
        .slice(0, 1)
        .map((assignment) => ({
          id: assignment.id,
          type: 'indirect',
          role_definition: {
            ...(assignment.summary_fields.role_definition as { id: number; name: string }),
            url: db.get<PlatformRbacRole & MockRecord>(
              gatewayRoleDefinitions,
              assignment.role_definition
            )?.url,
          },
        }));
    const listed = new Set(direct.map((user) => user.id));
    const extra = db
      .all<PlatformUser>(gatewayUsers)
      .filter((user) => !listed.has(user.id) && inherited(user.id).length)
      .map((user) => ({
        ...roleUserAccessRow(prefix, params, user),
        object_role_assignments: inherited(user.id),
      }));
    return [
      ...direct.map((user) => ({
        ...user,
        object_role_assignments: [...user.object_role_assignments, ...inherited(user.id)],
      })),
      ...extra,
    ] as EdaRoleUserAccess[];
  };

  return [
    // Permission and resource type names for the role columns; none are needed.
    gateway.get('/api/gateway/v1/service-index/role-types/', () =>
      HttpResponse.json({ ...emptyPage, count: roleTypes.length, results: roleTypes })
    ),
    gateway.get('/api/gateway/v1/service-index/role-permissions/', () =>
      HttpResponse.json(emptyPage)
    ),
    // Users are fully editable for the Platform user pages; the API never returns
    // a password.
    ...restCollection(db, {
      collection: gatewayUsers,
      path: '/api/gateway/v1/users/',
      create: (body, id) => {
        const { password: _password, ...fields } = body;
        return { ...buildAccessUser({ id }), ...fields, id };
      },
      // The Manage roles pages look a user up by ansible id.
      filterLookups: { resource__ansible_id: 'summary_fields__resource__ansible_id' },
    }),
    // Teams are fully editable for the Platform team pages; a new team's summary
    // names its organization.
    ...restCollection(db, {
      collection: gatewayTeams,
      path: '/api/gateway/v1/teams/',
      create: (body, id) => {
        const organization = db.get<MockRecord & { name: string }>(
          'gateway.organizations',
          Number(body.organization)
        );
        const team = buildGatewayTeam({ id });
        return {
          ...team,
          ...body,
          id,
          // The form sends the id as a string; the API stores a number.
          organization: Number(body.organization),
          summary_fields: {
            ...team.summary_fields,
            organization: { id: Number(body.organization), name: organization?.name ?? '' },
          },
        };
      },
    }),
    // Role names are unique; other writes fall through to the collection.
    http.post('/api/gateway/v1/role_definitions/', async ({ request }) => {
      const { name } = (await request.clone().json()) as { name?: string };
      const taken = db
        .all<PlatformRbacRole & MockRecord>(gatewayRoleDefinitions)
        .some((role) => role.name === name);
      return taken
        ? badRequest({ name: ['Role definition with this name already exists.'] })
        : undefined;
    }),
    http.patch('/api/gateway/v1/role_definitions/:id/', async ({ params, request }) => {
      const { name } = (await request.clone().json()) as { name?: string };
      const taken = db
        .all<PlatformRbacRole & MockRecord>(gatewayRoleDefinitions)
        .some((role) => role.name === name && String(role.id) !== params.id);
      return taken
        ? badRequest({ name: ['Role definition with this name already exists.'] })
        : undefined;
    }),
    ...restCollection(db, {
      collection: gatewayRoleDefinitions,
      path: '/api/gateway/v1/role_definitions/',
      filterLookups: contentTypeLookup,
      create: (body, id) => ({
        ...buildRoleDefinition({ id, name: String(body.name) }),
        ...body,
        id,
        managed: false,
      }),
    }),

    gateway.post('/api/gateway/v1/role_user_assignments/', async ({ request }) => {
      const body = (await request.json()) as Record<string, unknown>;
      const user = db.get<PlatformUser>(gatewayUsers, Number(body.user));
      if (!user) return badRequest({ user: ['Invalid user.'] });
      const target = assignmentTarget(body);
      if (target instanceof Response) return target;
      if (target.role.name === 'Platform Auditor') {
        db.update<PlatformUser>(gatewayUsers, user.id, { is_platform_auditor: true });
      }
      // Assigning a role the user already holds returns the existing assignment.
      const candidate = buildRoleUserAssignment(0, user, target);
      const existing = db
        .all<GatewayRoleUserAssignment>(gatewayRoleUserAssignments)
        .find(
          (assignment) =>
            assignment.user === candidate.user &&
            assignment.role_definition === candidate.role_definition &&
            assignment.object_id === candidate.object_id
        );
      if (existing) return HttpResponse.json(existing, { status: 201 });
      const assignment = db.insert(
        gatewayRoleUserAssignments,
        buildRoleUserAssignment(db.allocateId(), user, target)
      );
      return HttpResponse.json(assignment, { status: 201 });
    }),
    ...restCollection(db, {
      collection: gatewayRoleUserAssignments,
      path: '/api/gateway/v1/role_user_assignments/',
      methods: ['list', 'retrieve', 'destroy'],
      filterLookups: contentTypeLookup,
    }),

    gateway.post('/api/gateway/v1/role_team_assignments/', async ({ request }) => {
      const body = (await request.json()) as Record<string, unknown>;
      const team = body.team_ansible_id
        ? byAnsibleId<PlatformTeam & MockRecord>(gatewayTeams, String(body.team_ansible_id))
        : db.get<PlatformTeam>(gatewayTeams, Number(body.team));
      if (!team) return badRequest({ team: ['Invalid team.'] });
      const target = assignmentTarget(body);
      if (target instanceof Response) return target;
      // Assigning a role the team already holds returns the existing assignment.
      const candidate = buildRoleTeamAssignment(0, team, target);
      const existing = db
        .all<typeof candidate & { id: number }>(gatewayRoleTeamAssignments)
        .find(
          (assignment) =>
            assignment.team === candidate.team &&
            assignment.role_definition === candidate.role_definition &&
            assignment.object_id === candidate.object_id
        );
      if (existing) return HttpResponse.json(existing, { status: 201 });
      const assignment = db.insert(
        gatewayRoleTeamAssignments,
        buildRoleTeamAssignment(db.allocateId(), team, target)
      );
      return HttpResponse.json(assignment, { status: 201 });
    }),
    ...restCollection(db, {
      collection: gatewayRoleTeamAssignments,
      path: '/api/gateway/v1/role_team_assignments/',
      methods: ['list', 'retrieve', 'destroy'],
      filterLookups: contentTypeLookup,
    }),

    // Superusers, and users with a direct role on one object, each with the
    // roles they hold on it.
    eda.get('/api/eda/v1/role_user_access/{model_name}/{pk}/', ({ params, request, response }) =>
      response(200).json(
        db.paginate(withInheritedAccess('/api/eda/v1', params), new URL(request.url))
      )
    ),
    // One user's roles on an object through their teams, shown on the Manage
    // roles pages.
    http.get(
      '/api/controller/v2/role_user_access/:model_name/:pk/:ansible_id/',
      ({ params, request }) =>
        HttpResponse.json(db.paginate(teamRolesOnObject(params), new URL(request.url)))
    ),
    // Team membership is a `Team Member` or `Team Admin` role on the team.
    http.get('/api/gateway/v1/teams/:id/users/', ({ params, request }) =>
      HttpResponse.json(
        db.paginate(teamMembers(String(params.id), 'Team Member'), new URL(request.url))
      )
    ),
    http.get('/api/gateway/v1/teams/:id/admins/', ({ params, request }) =>
      HttpResponse.json(
        db.paginate(teamMembers(String(params.id), 'Team Admin'), new URL(request.url))
      )
    ),
    // Organization administrators hold `Organization Admin` on the organization.
    http.get('/api/gateway/v1/organizations/:id/admins/', ({ params, request }) =>
      HttpResponse.json(
        db.paginate(
          teamMembers(String(params.id), 'Organization Admin', 'shared.organization'),
          new URL(request.url)
        )
      )
    ),
    http.get('/api/gateway/v1/users/:id/teams/', ({ params, request }) => {
      const teamIds = teamAssignments('Team Member')
        .filter((assignment) => String(assignment.user) === params.id)
        .map((assignment) => assignment.object_id);
      const teams = db
        .all<PlatformTeam>(gatewayTeams)
        .filter((team) => teamIds.includes(String(team.id)));
      return HttpResponse.json(db.paginate(teams, new URL(request.url)));
    }),
    // A user's organizations and authenticators, and the authenticator plugins,
    // shown on the user pages; none in these tests.
    http.get('/api/gateway/v1/users/:id/organizations/', () => HttpResponse.json(emptyPage)),
    http.get('/api/gateway/v1/users/:id/authenticators/', () => HttpResponse.json(emptyPage)),
    // The Hub User Access tabs read the gateway's list.
    http.get(
      '/api/gateway/v1/role_user_access/:model_name/:pk/:ansible_id/',
      ({ params, request }) =>
        HttpResponse.json(db.paginate(teamRolesOnObject(params), new URL(request.url)))
    ),
    http.get('/api/gateway/v1/role_user_access/:model_name/:pk/', ({ params, request }) =>
      HttpResponse.json(
        db.paginate(
          withInheritedAccess('/api/gateway/v1', {
            model_name: String(params.model_name),
            pk: String(params.pk),
          }),
          new URL(request.url)
        )
      )
    ),
    // The Controller list is not in the Controller spec (see `contract.ts`).
    http.get('/api/controller/v2/role_user_access/:model_name/:pk/', ({ params, request }) =>
      HttpResponse.json(
        db.paginate(
          withInheritedAccess('/api/controller/v2', {
            model_name: String(params.model_name),
            pk: String(params.pk),
          }),
          new URL(request.url)
        )
      )
    ),
  ];
}
