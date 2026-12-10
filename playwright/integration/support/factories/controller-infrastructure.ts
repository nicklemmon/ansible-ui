import type { components as ControllerComponents } from '../openapi/generated/controller';
import { mockDates } from './index';

type ControllerSchema<T extends keyof ControllerComponents['schemas']> =
  ControllerComponents['schemas'][T];

const userSummary = { id: 1, username: 'admin', first_name: 'Admin', last_name: 'User' };

export type ControllerExecutionEnvironment = ControllerSchema<'ExecutionEnvironment'> & {
  id: number;
};

/** An execution environment, as returned by `/execution_environments/{id}/`. */
export function buildExecutionEnvironment(
  overrides: Partial<ControllerExecutionEnvironment> = {}
): ControllerExecutionEnvironment {
  const id = overrides.id ?? 1;
  return {
    id,
    type: 'execution_environment',
    url: `/api/controller/v2/execution_environments/${id}/`,
    name: `Execution environment ${id}`,
    description: '',
    created: mockDates.created,
    modified: mockDates.modified,
    image: 'quay.io/ansible/awx-ee:latest',
    managed: false,
    organization: null,
    credential: null,
    pull: '',
    related: {},
    summary_fields: {
      created_by: userSummary,
      modified_by: userSummary,
      user_capabilities: { edit: true, delete: true, copy: true },
    },
    ...overrides,
  } as unknown as ControllerExecutionEnvironment;
}

export type ControllerInstance = ControllerSchema<'Instance'> & {
  id: number;
  peers?: number[];
  peers_from_control_nodes?: boolean;
  managed?: boolean;
  protocol?: string;
};

/** An execution node, as returned by `/instances/{id}/`. */
export function buildInstance(overrides: Partial<ControllerInstance> = {}): ControllerInstance {
  const id = overrides.id ?? 1;
  return {
    id,
    type: 'instance',
    url: `/api/controller/v2/instances/${id}/`,
    hostname: `execution-${id}.example.com`,
    uuid: `00000000-0000-4000-8000-${String(id).padStart(12, '0')}`,
    created: mockDates.created,
    modified: mockDates.modified,
    last_seen: mockDates.modified,
    last_health_check: mockDates.modified,
    errors: '',
    capacity_adjustment: '1.00',
    version: '4.6.0',
    capacity: 50,
    consumed_capacity: 0,
    percent_capacity_remaining: 100,
    jobs_running: 0,
    jobs_total: 0,
    cpu: '4.0',
    memory: 8_000_000_000,
    cpu_capacity: 16,
    mem_capacity: 50,
    enabled: true,
    managed_by_policy: true,
    node_type: 'execution',
    node_state: 'installed',
    ip_address: null,
    listener_port: 27199,
    peers: [],
    peers_from_control_nodes: false,
    managed: false,
    protocol: 'tcp',
    health_check_pending: false,
    related: {},
    summary_fields: { links: [], user_capabilities: { edit: true } },
    ...overrides,
  } as unknown as ControllerInstance;
}

/** A receptor address an instance listens on; peers are lists of these. */
export interface ControllerReceptorAddress {
  id: number;
  url: string;
  address: string;
  port: number;
  protocol: string;
  websocket_path: string;
  is_internal: boolean;
  canonical: boolean;
  instance: number;
  peers_from_control_nodes: boolean;
  full_address: string;
}

/** The canonical receptor address of an instance. */
export function buildReceptorAddress(
  instance: Pick<ControllerInstance, 'id' | 'hostname' | 'listener_port'>,
  overrides: Partial<ControllerReceptorAddress> = {}
): ControllerReceptorAddress {
  const id = overrides.id ?? instance.id;
  const port = instance.listener_port ?? 27199;
  return {
    id,
    url: `/api/controller/v2/receptor_addresses/${id}/`,
    address: instance.hostname ?? '',
    port,
    protocol: 'tcp',
    websocket_path: '',
    is_internal: false,
    canonical: true,
    instance: instance.id,
    peers_from_control_nodes: false,
    full_address: `${instance.hostname ?? ''}:${port}`,
    ...overrides,
  };
}
