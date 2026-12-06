import type { AnyHandler } from 'msw';
import type { MockDb } from '../db';
import {
  buildEdaProject,
  buildGatewayOrganization,
  buildInventory,
  type ControllerJobTemplate,
  type ControllerWorkflowJobTemplate,
  toActivationRead,
  toProjectRead,
  type EdaProject,
  type EdaActivation,
} from '../factories';
import { controller, eda, notFound, restCollection } from '../http';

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
  edaActivations: 'eda.activations',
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
    controller.get('/api/controller/v2/credential_types/', ({ response }) =>
      response(200).json(emptyPage)
    ),
    controller.get('/api/controller/v2/labels/', ({ response }) => response(200).json(emptyPage)),
    controller.get('/api/controller/v2/inventories/{id}/instance_groups/', ({ response }) =>
      response(200).json(emptyPage)
    ),
    eda.get('/api/eda/v1/eda-credentials/', ({ response }) => response(200).json(emptyPage)),

    // EDA: the detail endpoint returns a richer shape than the list.
    eda.get('/api/eda/v1/activations/{id}/', ({ params, response }) => {
      const activation = db.get<EdaActivation>(collections.edaActivations, params.id);
      return activation
        ? response(200).json(toActivationRead(activation))
        : response.untyped(notFound());
    }),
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
