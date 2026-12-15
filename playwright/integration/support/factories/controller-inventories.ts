import type { components as ControllerComponents } from '../openapi/generated/controller';
import { mockDates, type ControllerInventory } from './index';

type ControllerSchema<T extends keyof ControllerComponents['schemas']> =
  ControllerComponents['schemas'][T];

const userSummary = { id: 1, username: 'admin', first_name: 'Admin', last_name: 'User' };
const defaultOrganization = { id: 1, name: 'Default', description: '' };

export type ControllerConstructedInventory = ControllerSchema<'ConstructedInventory'> & {
  id: number;
};

/** A constructed inventory, as returned by `/constructed_inventories/{id}/`. */
export function buildConstructedInventory(
  overrides: Partial<ControllerConstructedInventory> = {}
): ControllerConstructedInventory {
  const id = overrides.id ?? 1;
  return {
    id,
    type: 'inventory',
    url: `/api/controller/v2/constructed_inventories/${id}/`,
    name: `Constructed inventory ${id}`,
    description: '',
    created: mockDates.created,
    modified: mockDates.modified,
    organization: 1,
    kind: 'constructed',
    host_filter: null,
    variables: '',
    has_active_failures: false,
    total_hosts: 0,
    hosts_with_active_failures: 0,
    total_groups: 0,
    has_inventory_sources: true,
    total_inventory_sources: 1,
    inventory_sources_with_failures: 0,
    pending_deletion: false,
    prevent_instance_group_fallback: false,
    source_vars: 'plugin: constructed',
    update_cache_timeout: 0,
    limit: '',
    verbosity: 0,
    related: {},
    summary_fields: {
      organization: defaultOrganization,
      created_by: userSummary,
      modified_by: userSummary,
      labels: { count: 0, results: [] },
      user_capabilities: { edit: true, delete: true, copy: false, adhoc: true },
    },
    ...overrides,
  } as ControllerConstructedInventory;
}

export type ControllerInventorySource = ControllerSchema<'InventorySource'> & { id: number };

/** An inventory source sourced from a project. Pass `inventory` and `summary_fields` to match the seeds. */
export function buildInventorySource(
  overrides: Partial<ControllerInventorySource> = {}
): ControllerInventorySource {
  const id = overrides.id ?? 1;
  return {
    id,
    type: 'inventory_source',
    url: `/api/controller/v2/inventory_sources/${id}/`,
    name: `Inventory source ${id}`,
    description: '',
    created: mockDates.created,
    modified: mockDates.modified,
    source: 'scm',
    source_path: '',
    source_vars: '',
    credential: null,
    enabled_var: '',
    enabled_value: '',
    host_filter: '',
    overwrite: false,
    overwrite_vars: false,
    timeout: 0,
    verbosity: 1,
    status: 'never updated',
    execution_environment: null,
    inventory: 1,
    update_on_launch: false,
    update_cache_timeout: 0,
    source_project: 1,
    last_update_failed: false,
    related: {},
    summary_fields: {},
    ...overrides,
  } as ControllerInventorySource;
}

/** The summary fields the API nests in an inventory source. */
export function inventorySourceSummary(
  inventory: Pick<ControllerInventory, 'id' | 'name' | 'kind'>,
  project?: Pick<ControllerProject, 'id' | 'name'>
) {
  return {
    inventory: { id: inventory.id, name: inventory.name, kind: inventory.kind ?? '' },
    organization: defaultOrganization,
    ...(project && {
      source_project: { id: project.id, name: project.name, status: 'successful' },
    }),
    created_by: userSummary,
    modified_by: userSummary,
    user_capabilities: { edit: true, delete: true, start: true, schedule: true },
  };
}

export type ControllerInstanceGroup = ControllerSchema<'InstanceGroup'> & { id: number };

export function buildInstanceGroup(
  overrides: Partial<ControllerInstanceGroup> = {}
): ControllerInstanceGroup {
  const id = overrides.id ?? 1;
  return {
    id,
    type: 'instance_group',
    url: `/api/controller/v2/instance_groups/${id}/`,
    name: `Instance group ${id}`,
    created: mockDates.created,
    modified: mockDates.modified,
    jobs_running: 0,
    jobs_total: 0,
    is_container_group: false,
    credential: null,
    policy_instance_percentage: 0,
    policy_instance_minimum: 0,
    policy_instance_list: [],
    pod_spec_override: '',
    related: {},
    summary_fields: { user_capabilities: { edit: true, delete: true } },
    ...overrides,
  } as ControllerInstanceGroup;
}

export type ControllerProject = ControllerSchema<'Project'> & { id: number };

export function buildProject(overrides: Partial<ControllerProject> = {}): ControllerProject {
  const id = overrides.id ?? 1;
  return {
    id,
    type: 'project',
    url: `/api/controller/v2/projects/${id}/`,
    name: `Project ${id}`,
    description: '',
    created: mockDates.created,
    modified: mockDates.modified,
    scm_type: 'git',
    scm_url: 'https://github.com/ansible/ansible-tower-samples',
    scm_branch: '',
    scm_refspec: '',
    scm_clean: false,
    scm_track_submodules: false,
    scm_delete_on_update: false,
    credential: null,
    timeout: 0,
    status: 'successful',
    organization: 1,
    scm_update_on_launch: false,
    scm_update_cache_timeout: 0,
    allow_override: false,
    default_environment: null,
    signature_validation_credential: null,
    related: {},
    summary_fields: {
      organization: defaultOrganization,
      user_capabilities: { edit: true, delete: true, start: true, schedule: true, copy: true },
    },
    ...overrides,
  } as ControllerProject;
}

export type ControllerNotificationTemplate = ControllerSchema<'NotificationTemplate'> & {
  id: number;
};

export function buildSlackNotificationTemplate(
  overrides: Partial<ControllerNotificationTemplate> = {}
): ControllerNotificationTemplate {
  const id = overrides.id ?? 1;
  return {
    id,
    type: 'notification_template',
    url: `/api/controller/v2/notification_templates/${id}/`,
    name: `Notifier ${id}`,
    description: '',
    created: mockDates.created,
    modified: mockDates.modified,
    organization: 1,
    notification_type: 'slack',
    notification_configuration: { channels: ['#alerts'], token: '$encrypted$' },
    messages: null,
    related: {},
    summary_fields: {
      organization: defaultOrganization,
      user_capabilities: { edit: true, delete: true, copy: true },
    },
    ...overrides,
  } as ControllerNotificationTemplate;
}

export type ControllerSchedule = ControllerSchema<'Schedule'> & { id: number };

/** A schedule of an inventory source (`unified_job_template` is the source id). */
export function buildSchedule(overrides: Partial<ControllerSchedule> = {}): ControllerSchedule {
  const id = overrides.id ?? 1;
  return {
    id,
    type: 'schedule',
    url: `/api/controller/v2/schedules/${id}/`,
    name: `Schedule ${id}`,
    description: '',
    created: mockDates.created,
    modified: mockDates.modified,
    rrule: 'DTSTART;TZID=UTC:20250120T150000 RRULE:FREQ=DAILY;INTERVAL=1',
    extra_data: {},
    unified_job_template: 1,
    enabled: true,
    dtstart: '2025-01-20T15:00:00Z',
    next_run: '2025-01-21T15:00:00Z',
    timezone: 'UTC',
    until: '',
    related: {},
    summary_fields: {
      unified_job_template: {
        id: 1,
        name: 'Inventory source 1',
        unified_job_type: 'inventory_update',
      },
      user_capabilities: { edit: true, delete: true },
    },
    ...overrides,
  } as ControllerSchedule;
}
