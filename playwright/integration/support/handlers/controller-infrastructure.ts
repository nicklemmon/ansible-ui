import { HttpResponse, http, type AnyHandler } from 'msw';
import type { MockDb, MockRecord } from '../db';
import type { ControllerOrganization } from '../factories';
import {
  buildExecutionEnvironment,
  buildInstance,
  type ControllerExecutionEnvironment,
  type ControllerInstance,
  type ControllerReceptorAddress,
} from '../factories/controller-infrastructure';
import {
  buildInstanceGroup,
  type ControllerInstanceGroup,
} from '../factories/controller-inventories';
import { controller, notFound, restCollection } from '../http';
import { collections } from './resources';

export const infrastructureCollections = {
  controllerExecutionEnvironments: 'controller.execution_environments',
  controllerInstanceGroups: 'controller.instance_groups',
  controllerInstances: 'controller.instances',
  /** Receptor addresses that instances listen on and peer with. */
  controllerReceptorAddresses: 'controller.receptor_addresses',
  /** Instance group membership: `{ id, instance_group, instance }`. */
  controllerInstanceGroupInstances: 'controller.instance_group_instances',
} as const;

/**
 * Controller infrastructure: execution environments, instance groups,
 * instances and their peers, and the topology view. Writes store the
 * organization summary the API derives, so details pages show the change.
 */
interface GroupMembership extends MockRecord {
  instance_group: number;
  instance: number;
}

export function infrastructureHandlers(db: MockDb): AnyHandler[] {
  const {
    controllerExecutionEnvironments,
    controllerInstanceGroups,
    controllerInstances,
    controllerReceptorAddresses,
    controllerInstanceGroupInstances,
  } = infrastructureCollections;
  const memberships = () => db.all<GroupMembership>(controllerInstanceGroupInstances);
  const getInstance = (id: string | number) => db.get<ControllerInstance>(controllerInstances, id);

  const organizationSummary = (id: unknown) => {
    if (typeof id !== 'number' && typeof id !== 'string') return undefined;
    const organization = db.get<ControllerOrganization>(collections.controllerOrganizations, id);
    return (
      organization && {
        id: organization.id,
        name: organization.name,
        description: organization.description ?? '',
      }
    );
  };

  return [
    ...restCollection(db, {
      collection: controllerExecutionEnvironments,
      path: '/api/controller/v2/execution_environments/',
      create: (body, id) => {
        const base = buildExecutionEnvironment({ id });
        return {
          ...base,
          ...body,
          id,
          summary_fields: {
            ...base.summary_fields,
            organization: organizationSummary(body.organization),
          },
        } as ControllerExecutionEnvironment;
      },
    }),
    ...restCollection(db, {
      collection: controllerInstanceGroups,
      path: '/api/controller/v2/instance_groups/',
      create: (body, id) => ({ ...buildInstanceGroup({ id }), ...body, id }),
    }),
    // Groups an instance belongs to, which the topology sidebar links to.
    controller.get(
      '/api/controller/v2/instances/{id}/instance_groups/',
      ({ params, request, response }) => {
        if (!getInstance(params.id)) return response.untyped(notFound());
        const groupIds = new Set(
          memberships()
            .filter((link) => link.instance === Number(params.id))
            .map((link) => link.instance_group)
        );
        const groups = db
          .all<ControllerInstanceGroup>(controllerInstanceGroups)
          .filter((group) => groupIds.has(group.id));
        return response(200).json(db.paginate(groups, new URL(request.url)));
      }
    ),
    // An instance's peers are the receptor addresses listed in its `peers`.
    controller.get('/api/controller/v2/instances/{id}/peers/', ({ params, request, response }) => {
      const instance = getInstance(params.id);
      if (!instance) return response.untyped(notFound());
      const peers = new Set(instance.peers ?? []);
      const addresses = db
        .all<ControllerReceptorAddress>(controllerReceptorAddresses)
        .filter((address) => peers.has(address.id));
      return response(200).json(db.paginate(addresses, new URL(request.url)) as never);
    }),
    // `reverse_peers` is derived, like the API's: the instances whose peers
    // include one of this instance's receptor addresses.
    http.get('/api/controller/v2/instances/:id/', ({ params }) => {
      const instance = getInstance(String(params.id));
      if (!instance) return undefined;
      const addresses = new Set(
        db
          .all<ControllerReceptorAddress>(controllerReceptorAddresses)
          .filter((address) => address.instance === instance.id)
          .map((address) => address.id)
      );
      const reversePeers = db
        .all<ControllerInstance>(controllerInstances)
        .filter((other) => other.peers?.some((peer) => addresses.has(peer)))
        .map((other) => other.id);
      return HttpResponse.json({ ...instance, reverse_peers: reversePeers });
    }),
    ...restCollection(db, {
      collection: controllerInstances,
      path: '/api/controller/v2/instances/',
      create: (body, id) => ({ ...buildInstance({ id }), ...body, id }),
    }),
    // Receptor addresses are not in the published spec (see `contract.ts`).
    http.get('/api/controller/v2/receptor_addresses/', ({ request }) =>
      HttpResponse.json(db.list(controllerReceptorAddresses, new URL(request.url)))
    ),
    controller.get(
      '/api/controller/v2/instance_groups/{id}/instances/',
      ({ params, request, response }) => {
        if (!db.get(controllerInstanceGroups, String(params.id)))
          return response.untyped(notFound());
        const instanceIds = new Set(
          memberships()
            .filter((link) => link.instance_group === Number(params.id))
            .map((link) => link.instance)
        );
        const instances = db
          .all<ControllerInstance>(controllerInstances)
          .filter((instance) => instanceIds.has(instance.id));
        return response(200).json(db.paginate(instances, new URL(request.url)));
      }
    ),
    controller.post(
      '/api/controller/v2/instance_groups/{id}/instances/',
      async ({ params, request, response }) => {
        const body = ((await request.json()) ?? {}) as { id?: number; disassociate?: boolean };
        const group = Number(params.id);
        const links = memberships().filter(
          (link) => link.instance_group === group && link.instance === body.id
        );
        if (body.disassociate) {
          links.forEach((link) => db.remove(controllerInstanceGroupInstances, link.id));
        } else if (!links.length && body.id !== undefined) {
          db.insert<GroupMembership>(controllerInstanceGroupInstances, {
            instance_group: group,
            instance: body.id,
          });
        }
        return response(204).empty();
      }
    ),
    systemSettingsHandler({ isK8s: false }),
    controller.get('/api/controller/v2/mesh_visualizer/', ({ response }) =>
      response.untyped(
        HttpResponse.json({
          nodes: db.all<ControllerInstance>(controllerInstances).map((instance) => ({
            id: instance.id,
            hostname: instance.hostname,
            node_type: instance.node_type,
            node_state: instance.node_state,
            enabled: instance.enabled,
          })),
          links: [],
        })
      )
    ),
  ];
}

/** The `system` settings, which the spec requires in full. */
const systemSettings = {
  ACTIVITY_STREAM_ENABLED: true,
  ACTIVITY_STREAM_ENABLED_FOR_INVENTORY_SYNC: false,
  ALLOW_JINJA_IN_EXTRA_VARS: 'template',
  AUTH_BASIC_ENABLED: true,
  AUTOMATION_ANALYTICS_LAST_GATHER: null,
  AWX_ISOLATION_BASE_PATH: '/tmp',
  DISABLE_LOCAL_AUTH: false,
  EVENT_STDOUT_MAX_BYTES_DISPLAY: 1024,
  GALAXY_TASK_ENV: { ANSIBLE_FORCE_COLOR: 'false' },
  MANAGE_ORGANIZATION_AUTH: true,
  MAX_UI_JOB_EVENTS: 4000,
  ORG_ADMINS_CAN_SEE_ALL_USERS: true,
  PROJECT_UPDATE_VVV: false,
  PROXY_IP_ALLOWED_LIST: [],
  REMOTE_HOST_HEADERS: ['REMOTE_ADDR', 'REMOTE_HOST'],
  SCHEDULE_MAX_JOBS: 10,
  SESSION_COOKIE_AGE: 1800,
  SESSIONS_PER_USER: -1,
  SOCIAL_AUTH_SAML_ORG_INFO: {},
  SOCIAL_AUTH_SAML_SP_PRIVATE_KEY: '',
  SOCIAL_AUTH_SAML_SP_PUBLIC_CERT: '',
  SOCIAL_AUTH_SAML_SUPPORT_CONTACT: {},
  SOCIAL_AUTH_SAML_TECHNICAL_CONTACT: {},
  STDOUT_MAX_BYTES_DISPLAY: 1048576,
  // Shows subscription compliance (`SubscriptionDetails.tsx`).
  SUBSCRIPTION_USAGE_MODEL: 'unique_managed_hosts',
  TOWER_URL_BASE: 'https://controller.example.com',
  UI_LIVE_UPDATES_ENABLED: true,
};

/** The `system` settings; `IS_K8S` decides whether instances can be added and removed. */
export function systemSettingsHandler({ isK8s }: { isK8s: boolean }) {
  return controller.get('/api/controller/v2/settings/{category_slug}/', ({ params, response }) =>
    params.category_slug === 'system'
      ? response.untyped(HttpResponse.json({ ...systemSettings, IS_K8S: isK8s }))
      : undefined
  );
}

/** A Kubernetes deployment, where instances can be added and removed from the UI. */
export const k8sSettingsHandler = systemSettingsHandler({ isK8s: true });

/**
 * The container group form reads the default pod spec from the OPTIONS
 * metadata of `/instance_groups/`.
 */
export const instanceGroupOptionsHandler = http.options('/api/controller/v2/instance_groups/', () =>
  HttpResponse.json({
    actions: {
      POST: {
        pod_spec_override: {
          type: 'string',
          label: 'Pod spec override',
          default: {
            apiVersion: 'v1',
            kind: 'Pod',
            metadata: { namespace: 'awx' },
            spec: { containers: [{ name: 'worker', image: 'quay.io/ansible/awx-ee:latest' }] },
          },
        },
      },
    },
  })
);
