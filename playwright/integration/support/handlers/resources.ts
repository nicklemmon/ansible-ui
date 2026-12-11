import { HttpResponse, type AnyHandler } from 'msw';
import type { MockDb } from '../db';
import {
  buildEdaProject,
  type EdaCredential,
  type EdaCredentialCreate,
  type EdaCredentialType,
  maskSecretInputs,
  buildGatewayOrganization,
  buildInventory,
  type ControllerJobTemplate,
  type ControllerWorkflowJobTemplate,
  toProjectRead,
  mockDates,
  type EdaOrganization,
  type EdaProject,
  type EdaActivation,
} from '../factories';
import { controller, eda, notFound, restCollection } from '../http';
import { controllerCredentialHandlers } from './controller-credentials';
import { schedulesNotifiersHandlers } from './controller-schedules-notifiers';
import { hostsGroupsHandlers } from './controller-hosts-groups';
import { administrationHandlers } from './controller-administration';
import { infrastructureHandlers } from './controller-infrastructure';
import { inventoryHandlers } from './controller-inventories';
import { accessManagementHandlers } from './eda-access-management';
import { credentialLinkingHandlers } from './eda-credential-linking';
import { credentialTypeHandlers } from './eda-credential-types';
import { decisionEnvironmentHandlers } from './eda-decision-environments';
import { eventStreamHandlers } from './eda-event-streams';
import { rulebookActivationsHandlers } from './eda-rulebook-activations';
import { hubCollectionHandlers } from './hub-collections';
import { hubExecutionEnvironmentHandlers } from './hub-execution-environments';
import { hubImportHandlers } from './hub-imports';
import { hubNamespaceHandlers } from './hub-namespaces';
import { pulpTaskHandlers } from './hub-pulp';
import { hubRemoteRegistryHandlers } from './hub-remote-registries';
import { hubRemoteHandlers } from './hub-remotes';
import { hubRepositoryHandlers } from './hub-repositories';

/**
 * Default resource handlers backed by `MockDb`. Collections start empty, so
 * pages render their real empty states unless a test seeds data:
 *
 *   mockDb.seed(collections.gatewayOrganizations, [buildGatewayOrganization()]);
 *
 * Add a collection here when a migrated spec needs a new resource.
 */
export const collections = {
  gatewayOrganizations: 'gateway.organizations',
  controllerJobTemplates: 'controller.job_templates',
  controllerWorkflowJobTemplates: 'controller.workflow_job_templates',
  controllerInventories: 'controller.inventories',
  controllerOrganizations: 'controller.organizations',
  controllerCredentials: 'controller.credentials',
  controllerCredentialTypes: 'controller.credential_types',
  controllerCredentialInputSources: 'controller.credential_input_sources',
  edaActivations: 'eda.activations',
  edaCredentials: 'eda.credentials',
  edaCredentialTypes: 'eda.credential_types',
  edaOrganizations: 'eda.organizations',
  edaProjects: 'eda.projects',
} as const;

const emptyPage = { count: 0, next: null, previous: null, results: [] };

export function resourceHandlers(db: MockDb): AnyHandler[] {
  return [
    // Gateway
    ...restCollection(db, {
      collection: collections.gatewayOrganizations,
      path: '/api/gateway/v1/organizations/',
      create: (body, id) => ({ ...buildGatewayOrganization({ id }), ...body, id }),
    }),

    // Controller: unified templates are a read-only union of both template types.
    controller.get('/api/controller/v2/unified_job_templates/', ({ request, response }) =>
      response(200).json(
        db.paginate<ControllerJobTemplate | ControllerWorkflowJobTemplate>(
          [
            ...db.all<ControllerJobTemplate>(collections.controllerJobTemplates),
            ...db.all<ControllerWorkflowJobTemplate>(collections.controllerWorkflowJobTemplates),
          ],
          new URL(request.url)
        )
      )
    ),
    ...restCollection(db, {
      collection: collections.controllerJobTemplates,
      path: '/api/controller/v2/job_templates/',
    }),
    ...restCollection(db, {
      collection: collections.controllerWorkflowJobTemplates,
      path: '/api/controller/v2/workflow_job_templates/',
    }),
    ...inventoryHandlers(db),
    ...restCollection(db, {
      collection: collections.controllerInventories,
      path: '/api/controller/v2/inventories/',
      create: (body, id) => ({ ...buildInventory({ id }), ...body, id }),
    }),
    ...restCollection(db, {
      collection: collections.controllerOrganizations,
      path: '/api/controller/v2/organizations/',
      methods: ['list', 'retrieve'],
    }),

    // Controller organization relations used by the platform organization pages
    controller.get('/api/controller/v2/organizations/{id}/galaxy_credentials/', ({ response }) =>
      response(200).json(emptyPage)
    ),
    controller.get('/api/controller/v2/organizations/{id}/instance_groups/', ({ response }) =>
      response(200).json(emptyPage)
    ),
    ...controllerCredentialHandlers(db),
    controller.get('/api/controller/v2/labels/', ({ response }) => response(200).json(emptyPage)),

    ...schedulesNotifiersHandlers(db),
    ...hostsGroupsHandlers(db),
    ...infrastructureHandlers(db),
    ...administrationHandlers(db),
    ...hubNamespaceHandlers(db),
    ...hubRemoteHandlers(db),
    ...hubRemoteRegistryHandlers(db),
    ...hubRepositoryHandlers(db),
    ...hubCollectionHandlers(db),
    ...hubImportHandlers(db),
    ...hubExecutionEnvironmentHandlers(db),
    ...pulpTaskHandlers(),
    ...accessManagementHandlers(db),
    ...credentialTypeHandlers(db),
    ...decisionEnvironmentHandlers(db),
    ...eventStreamHandlers(db),
    ...rulebookActivationsHandlers(db),
    ...restCollection(db, {
      collection: collections.edaActivations,
      path: '/api/eda/v1/activations/',
    }),
    eda.get('/api/eda/v1/projects/{id}/', ({ params, response }) => {
      const project = db.get<EdaProject>(collections.edaProjects, params.id);
      return project ? response(200).json(toProjectRead(project)) : response.untyped(notFound());
    }),
    ...restCollection(db, {
      collection: collections.edaProjects,
      path: '/api/eda/v1/projects/',
      create: (body, id) => ({ ...buildEdaProject({ id }), ...body, id }),
    }),
    ...restCollection(db, {
      collection: collections.edaOrganizations,
      path: '/api/eda/v1/organizations/',
      methods: ['list', 'retrieve'],
    }),
    ...credentialLinkingHandlers(db),
    // EDA credentials: the API takes ids on write and returns nested refs with
    // secret inputs masked.
    ...restCollection(db, {
      collection: collections.edaCredentialTypes,
      path: '/api/eda/v1/credential-types/',
      methods: ['list', 'retrieve'],
    }),
    // Secret inputs are stored masked, so a test asserts the raw value on the
    // request body. modified_at stays at the fixed mock date.
    eda.post('/api/eda/v1/eda-credentials/', async ({ request, response }) => {
      const body = await request.json();
      if (!body || !db.get(collections.edaCredentialTypes, body.credential_type_id ?? '')) {
        return response.untyped(
          HttpResponse.json({ credential_type_id: ['Invalid credential type.'] }, { status: 400 })
        );
      }
      const id = db.allocateId();
      const credential = db.insert<EdaCredential>(collections.edaCredentials, {
        ...toEdaCredential(db, body),
        id,
        managed: false,
        references: null,
        created_at: mockDates.created,
        modified_at: mockDates.modified,
      });
      return response(201).json(credential);
    }),
    eda.patch('/api/eda/v1/eda-credentials/{id}/', async ({ params, request, response }) => {
      const existing = db.get<EdaCredential>(collections.edaCredentials, params.id);
      if (!existing) return response.untyped(notFound());
      const body = (await request.json()) ?? {};
      const changes = toEdaCredential(db, {
        credential_type_id: existing.credential_type?.id ?? null,
        organization_id: existing.organization.id,
        name: existing.name,
        ...body,
        // Secret inputs left as `$encrypted$` keep their stored value.
        inputs: { ...existing.inputs, ...body.inputs },
      });
      const credential = db.update<EdaCredential>(collections.edaCredentials, params.id, changes);
      return response(200).json(credential!);
    }),
    // `references` is only filled in when the UI asks for it with `?refs=true`.
    eda.get('/api/eda/v1/eda-credentials/{id}/', ({ params, query, response }) => {
      const credential = db.get<EdaCredential>(collections.edaCredentials, params.id);
      if (!credential) return response.untyped(notFound());
      return response(200).json(
        query.get('refs') === 'true' ? credential : { ...credential, references: null }
      );
    }),
    ...restCollection(db, {
      collection: collections.edaCredentials,
      path: '/api/eda/v1/eda-credentials/',
      methods: ['list', 'destroy'],
      // EDA filters names by case-insensitive prefix; the type id is nested.
      filterLookups: { name: 'name__istartswith', credential_type_id: 'credential_type__id' },
    }),

    // Syncing queues an import; the project stays pending until a test moves it on.
    eda.post('/api/eda/v1/projects/{id}/sync/', ({ params, response }) => {
      const project = db.update<EdaProject>(collections.edaProjects, params.id, {
        import_state: 'pending',
      });
      return project ? response(202).json(project) : response.untyped(notFound());
    }),
    eda.post('/api/eda/v1/activations/{id}/enable/', ({ params, response }) =>
      db.update<EdaActivation>(collections.edaActivations, params.id, {
        is_enabled: true,
        status: 'running',
      })
        ? response(204).empty()
        : response.untyped(notFound())
    ),
    eda.post('/api/eda/v1/activations/{id}/disable/', ({ params, response }) =>
      db.update<EdaActivation>(collections.edaActivations, params.id, {
        is_enabled: false,
        status: 'stopped',
      })
        ? response(204).empty()
        : response.untyped(notFound())
    ),
  ];
}

/** Maps an `EdaCredentialCreate` body to the fields of the stored `EdaCredential`. */
function toEdaCredential(
  db: MockDb,
  body: Partial<EdaCredentialCreate>
): Omit<EdaCredential, 'id' | 'managed' | 'created_at' | 'modified_at'> {
  const type =
    typeof body.credential_type_id === 'number'
      ? db.get<EdaCredentialType>(collections.edaCredentialTypes, body.credential_type_id)
      : undefined;
  const organization = db.get<EdaOrganization>(
    collections.edaOrganizations,
    body.organization_id ?? 1
  );
  return {
    name: body.name ?? '',
    description: body.description ?? '',
    credential_type: type
      ? { id: type.id, name: type.name, namespace: type.namespace, kind: type.kind }
      : null,
    organization: {
      id: body.organization_id ?? 1,
      name: organization?.name ?? 'Default',
      description: organization?.description ?? '',
    },
    inputs: maskSecretInputs(type, body.inputs ?? {}),
  };
}
