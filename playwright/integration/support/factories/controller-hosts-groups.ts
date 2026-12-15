import type { components as ControllerComponents } from '../openapi/generated/controller';
import { buildInventory, mockDates, type ControllerInventory } from './index';

type ControllerSchema<T extends keyof ControllerComponents['schemas']> =
  ControllerComponents['schemas'][T];

export type ControllerHost = ControllerSchema<'Host'> & { id: number };
export type ControllerGroup = ControllerSchema<'Group'> & { id: number };

/** A host's membership in a group (the `main_host_groups` join table). */
export interface HostGroupMembership {
  id: string;
  host: number;
  group: number;
}

/** A parent group's child group (the `main_group_parents` join table). */
export interface GroupChild {
  id: string;
  parent: number;
  child: number;
}

/** The facts stored for a host, served by `/hosts/{id}/ansible_facts/`. */
export interface HostFacts {
  /** The host id. */
  id: number;
  facts: Record<string, unknown>;
}

const userSummary = { id: 1, username: 'admin', first_name: 'Admin', last_name: 'User' };

export const hostInGroup = (host: number, group: number): HostGroupMembership => ({
  id: `${host}:${group}`,
  host,
  group,
});

export const childGroup = (parent: number, child: number): GroupChild => ({
  id: `${parent}:${child}`,
  parent,
  child,
});

/** The inventory summary the API nests in hosts and groups. */
export function toInventorySummary(inventory: ControllerInventory) {
  return {
    id: inventory.id,
    name: inventory.name,
    description: inventory.description ?? '',
    kind: inventory.kind ?? '',
    organization_id: inventory.organization,
    has_active_failures: false,
    total_hosts: inventory.total_hosts ?? 0,
    hosts_with_active_failures: 0,
    total_groups: inventory.total_groups ?? 0,
    has_inventory_sources: false,
    total_inventory_sources: 0,
    inventory_sources_with_failures: 0,
  };
}

/**
 * A host in `inventory` (default: inventory 1). Computed read-only fields that
 * the generated swagger mistypes (`has_active_failures`, `last_job`) are left
 * out; the UI does not read them.
 */
export function buildHost(
  overrides: Partial<ControllerHost> = {},
  inventory: ControllerInventory = buildInventory({ id: overrides.inventory ?? 1 })
): ControllerHost {
  const id = overrides.id ?? 1;
  return {
    id,
    type: 'host',
    url: `/api/controller/v2/hosts/${id}/`,
    name: `host-${id}.example.test`,
    description: '',
    created: mockDates.created,
    modified: mockDates.modified,
    inventory: inventory.id,
    enabled: true,
    instance_id: '',
    variables: '',
    related: {
      inventory: `/api/controller/v2/inventories/${inventory.id}/`,
      groups: `/api/controller/v2/hosts/${id}/groups/`,
      all_groups: `/api/controller/v2/hosts/${id}/all_groups/`,
      ansible_facts: `/api/controller/v2/hosts/${id}/ansible_facts/`,
    },
    summary_fields: {
      inventory: toInventorySummary(inventory),
      groups: { count: 0, results: [] },
      recent_jobs: [],
      created_by: userSummary,
      modified_by: userSummary,
      user_capabilities: { edit: true, delete: true },
    },
    ...overrides,
  } as ControllerHost;
}

/** A group in `inventory` (default: inventory 1). */
export function buildGroup(
  overrides: Partial<ControllerGroup> = {},
  inventory: ControllerInventory = buildInventory({ id: overrides.inventory ?? 1 })
): ControllerGroup {
  const id = overrides.id ?? 1;
  return {
    id,
    type: 'group',
    url: `/api/controller/v2/groups/${id}/`,
    name: `group-${id}`,
    description: '',
    created: mockDates.created,
    modified: mockDates.modified,
    inventory: inventory.id,
    variables: '',
    related: {
      inventory: `/api/controller/v2/inventories/${inventory.id}/`,
      hosts: `/api/controller/v2/groups/${id}/hosts/`,
      children: `/api/controller/v2/groups/${id}/children/`,
    },
    summary_fields: {
      inventory: toInventorySummary(inventory),
      created_by: userSummary,
      modified_by: userSummary,
      user_capabilities: { edit: true, delete: true, copy: true },
    },
    ...overrides,
  } as ControllerGroup;
}
