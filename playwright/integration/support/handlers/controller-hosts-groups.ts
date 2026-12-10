import { HttpResponse, type AnyHandler } from 'msw';
import type { MockDb } from '../db';
import { mockDates, type ControllerInventory } from '../factories';
import {
  buildGroup,
  buildHost,
  childGroup,
  hostInGroup,
  type ControllerGroup,
  type ControllerHost,
  type GroupChild,
  type HostFacts,
  type HostGroupMembership,
} from '../factories/controller-hosts-groups';
import { controller, notFound, restCollection } from '../http';
import { collections } from './resources';

export const hostsGroupsCollections = {
  controllerHosts: 'controller.hosts',
  controllerGroups: 'controller.groups',
  /** Host and group memberships: seed with `hostInGroup(host, group)`. */
  controllerHostGroups: 'controller.host_groups',
  /** Parent and child groups: seed with `childGroup(parent, child)`. */
  controllerGroupChildren: 'controller.group_children',
  /** Stored facts per host: `{ id: hostId, facts }`. */
  controllerHostFacts: 'controller.host_facts',
} as const;

type AttachDetachBody = { id?: number; disassociate?: boolean };

/** Fields of a host or group that a PATCH may change; the inventory is fixed. */
const writableHostFields = ['name', 'description', 'enabled', 'instance_id', 'variables'] as const;
const writableGroupFields = ['name', 'description', 'variables'] as const;

function pick<T extends object>(body: T, fields: readonly string[]): Partial<T> {
  return Object.fromEntries(
    Object.entries(body).filter(([field]) => fields.includes(field))
  ) as Partial<T>;
}

/** Removes related-object filters the store cannot apply and returns their values. */
function takeParam(url: URL, name: string) {
  const value = url.searchParams.get(name);
  url.searchParams.delete(name);
  return value;
}

/**
 * Controller hosts and groups, their memberships, and the attach and detach
 * actions of their sub-lists. Memberships live in join collections, so host
 * and group records stay exactly what the API returns. `all_groups` and
 * `all_hosts` follow group nesting like the API does.
 */
export function hostsGroupsHandlers(db: MockDb): AnyHandler[] {
  const {
    controllerHosts,
    controllerGroups,
    controllerHostGroups,
    controllerGroupChildren,
    controllerHostFacts,
  } = hostsGroupsCollections;

  const inventoryOf = (id: number | string | undefined | null) =>
    id === undefined || id === null
      ? undefined
      : db.get<ControllerInventory>(collections.controllerInventories, id);
  const hosts = () => db.all<ControllerHost>(controllerHosts);
  const groups = () => db.all<ControllerGroup>(controllerGroups);
  const memberships = () => db.all<HostGroupMembership>(controllerHostGroups);
  const children = () => db.all<GroupChild>(controllerGroupChildren);

  const childIds = (parent: number) =>
    children()
      .filter((link) => link.parent === parent)
      .map((link) => link.child);
  const parentIds = (child: number) =>
    children()
      .filter((link) => link.child === child)
      .map((link) => link.parent);
  /** The ids reachable from `start` (included) by repeatedly following `next`. */
  const closure = (start: number[], next: (id: number) => number[]) => {
    const seen = new Set<number>();
    const queue = [...start];
    while (queue.length) {
      const id = queue.shift()!;
      if (seen.has(id)) continue;
      seen.add(id);
      queue.push(...next(id));
    }
    return seen;
  };
  const directGroupIds = (host: number) =>
    memberships()
      .filter((membership) => membership.host === host)
      .map((membership) => membership.group);
  const directHostIds = (group: number) =>
    memberships()
      .filter((membership) => membership.group === group)
      .map((membership) => membership.host);

  const attachHost = (host: number, group: number) => {
    const membership = hostInGroup(host, group);
    if (!db.get(controllerHostGroups, membership.id)) db.insert(controllerHostGroups, membership);
  };
  const attachChild = (parent: number, child: number) => {
    const link = childGroup(parent, child);
    if (!db.get(controllerGroupChildren, link.id)) db.insert(controllerGroupChildren, link);
  };

  const createHost = (body: Partial<ControllerHost>) => {
    const inventory = inventoryOf(body.inventory);
    if (!inventory || !body.name) return undefined;
    const id = db.allocateId();
    return db.insert<ControllerHost>(controllerHosts, {
      ...buildHost({ id }, inventory),
      ...pick(body, writableHostFields),
      id,
      created: mockDates.created,
      modified: mockDates.modified,
    });
  };
  const createGroup = (body: Partial<ControllerGroup>) => {
    const inventory = inventoryOf(body.inventory);
    if (!inventory || !body.name) return undefined;
    const id = db.allocateId();
    return db.insert<ControllerGroup>(controllerGroups, {
      ...buildGroup({ id }, inventory),
      ...pick(body, writableGroupFields),
      id,
      created: mockDates.created,
      modified: mockDates.modified,
    });
  };
  const invalid = (fields: string[]) =>
    HttpResponse.json(
      Object.fromEntries(fields.map((field) => [field, ['This field is required.']])),
      { status: 400 }
    );

  return [
    // Hosts
    controller.post('/api/controller/v2/hosts/', async ({ request, response }) => {
      const host = createHost((await request.json()) ?? {});
      return host ? response(201).json(host) : response.untyped(invalid(['name', 'inventory']));
    }),
    controller.patch('/api/controller/v2/hosts/{id}/', async ({ params, request, response }) => {
      const body = (await request.json()) ?? {};
      const host = db.update<ControllerHost>(
        controllerHosts,
        params.id,
        pick(body, writableHostFields)
      );
      return host ? response(200).json(host) : response.untyped(notFound());
    }),
    controller.delete('/api/controller/v2/hosts/{id}/', ({ params, response }) => {
      if (!db.remove(controllerHosts, params.id)) return response.untyped(notFound());
      for (const membership of memberships()) {
        if (String(membership.host) === params.id) db.remove(controllerHostGroups, membership.id);
      }
      return response(204).empty();
    }),
    // Every group the host belongs to, directly or through a child group.
    controller.get('/api/controller/v2/hosts/{id}/all_groups/', ({ params, request, response }) => {
      const ids = closure(directGroupIds(Number(params.id)), parentIds);
      return response(200).json(
        db.paginate(
          groups().filter((group) => ids.has(group.id)),
          new URL(request.url)
        )
      );
    }),
    controller.post(
      '/api/controller/v2/hosts/{id}/groups/',
      async ({ params, request, response }) => {
        const host = Number(params.id);
        if (!db.get(controllerHosts, host)) return response.untyped(notFound());
        const body = ((await request.json()) ?? {}) as Partial<ControllerGroup> & AttachDetachBody;
        if (body.id !== undefined) {
          if (!db.get(controllerGroups, body.id)) return response.untyped(notFound());
          if (body.disassociate) db.remove(controllerHostGroups, hostInGroup(host, body.id).id);
          else attachHost(host, body.id);
          return response(204).empty();
        }
        const group = createGroup(body);
        if (!group) return response.untyped(invalid(['name', 'inventory']));
        attachHost(host, group.id);
        return response(201).json(group);
      }
    ),
    controller.get('/api/controller/v2/hosts/{id}/ansible_facts/', ({ params, response }) => {
      if (!db.get(controllerHosts, params.id)) return response.untyped(notFound());
      return response(200).json(db.get<HostFacts>(controllerHostFacts, params.id)?.facts ?? {});
    }),
    ...restCollection(db, {
      collection: controllerHosts,
      path: '/api/controller/v2/hosts/',
      methods: ['list', 'retrieve'],
    }),

    // Groups
    controller.post('/api/controller/v2/groups/', async ({ request, response }) => {
      const group = createGroup((await request.json()) ?? {});
      return group ? response(201).json(group) : response.untyped(invalid(['name', 'inventory']));
    }),
    controller.patch('/api/controller/v2/groups/{id}/', async ({ params, request, response }) => {
      const body = (await request.json()) ?? {};
      const group = db.update<ControllerGroup>(
        controllerGroups,
        params.id,
        pick(body, writableGroupFields)
      );
      return group ? response(200).json(group) : response.untyped(notFound());
    }),
    controller.delete('/api/controller/v2/groups/{id}/', ({ params, response }) => {
      if (!db.remove(controllerGroups, params.id)) return response.untyped(notFound());
      const id = Number(params.id);
      for (const membership of memberships()) {
        if (membership.group === id) db.remove(controllerHostGroups, membership.id);
      }
      for (const link of children()) {
        if (link.parent === id || link.child === id) db.remove(controllerGroupChildren, link.id);
      }
      return response(204).empty();
    }),
    controller.get('/api/controller/v2/groups/{id}/children/', ({ params, request, response }) => {
      const ids = new Set(childIds(Number(params.id)));
      return response(200).json(
        db.paginate(
          groups().filter((group) => ids.has(group.id)),
          new URL(request.url)
        )
      );
    }),
    controller.post(
      '/api/controller/v2/groups/{id}/children/',
      async ({ params, request, response }) => {
        const parent = Number(params.id);
        if (!db.get(controllerGroups, parent)) return response.untyped(notFound());
        const body = ((await request.json()) ?? {}) as Partial<ControllerGroup> & AttachDetachBody;
        if (body.id !== undefined) {
          if (!db.get(controllerGroups, body.id)) return response.untyped(notFound());
          if (body.disassociate) db.remove(controllerGroupChildren, childGroup(parent, body.id).id);
          else attachChild(parent, body.id);
          return response(204).empty();
        }
        const group = createGroup(body);
        if (!group) return response.untyped(invalid(['name', 'inventory']));
        attachChild(parent, group.id);
        return response(201).json(group);
      }
    ),
    // Groups of the same inventory that can become children: not the group,
    // its ancestors, or its current children.
    controller.get(
      '/api/controller/v2/groups/{id}/potential_children/',
      ({ params, request, response }) => {
        const id = Number(params.id);
        const group = db.get<ControllerGroup>(controllerGroups, id);
        if (!group) return response.untyped(notFound());
        const url = new URL(request.url);
        takeParam(url, 'not__parents');
        const excluded = new Set([...closure([id], parentIds), ...childIds(id)]);
        return response(200).json(
          db.paginate(
            groups().filter(
              (candidate) => candidate.inventory === group.inventory && !excluded.has(candidate.id)
            ),
            url
          )
        );
      }
    ),
    // Every host in the group or in any of its descendants.
    controller.get('/api/controller/v2/groups/{id}/all_hosts/', ({ params, request, response }) => {
      const groupIds = closure([Number(params.id)], childIds);
      const hostIds = new Set([...groupIds].flatMap(directHostIds));
      return response(200).json(
        db.paginate(
          hosts().filter((host) => hostIds.has(host.id)),
          new URL(request.url)
        )
      );
    }),
    controller.post(
      '/api/controller/v2/groups/{id}/hosts/',
      async ({ params, request, response }) => {
        const group = Number(params.id);
        if (!db.get(controllerGroups, group)) return response.untyped(notFound());
        const body = ((await request.json()) ?? {}) as Partial<ControllerHost> & AttachDetachBody;
        if (body.id !== undefined) {
          if (!db.get(controllerHosts, body.id)) return response.untyped(notFound());
          if (body.disassociate) db.remove(controllerHostGroups, hostInGroup(body.id, group).id);
          else attachHost(body.id, group);
          return response(204).empty();
        }
        const host = createHost(body);
        if (!host) return response.untyped(invalid(['name', 'inventory']));
        attachHost(host.id, group);
        return response(201).json(host);
      }
    ),
    ...restCollection(db, {
      collection: controllerGroups,
      path: '/api/controller/v2/groups/',
      methods: ['list', 'retrieve'],
    }),

    // Inventory sub-lists. A smart inventory lists the hosts its host filter
    // matches (simple `field__lookup=value` filters only).
    controller.get(
      '/api/controller/v2/inventories/{id}/hosts/',
      ({ params, request, response }) => {
        const inventory = inventoryOf(params.id);
        if (!inventory) return response.untyped(notFound());
        const url = new URL(request.url);
        const notInGroup = takeParam(url, 'not__groups');
        const grouped = notInGroup ? new Set(directHostIds(Number(notInGroup))) : new Set();
        let source = hosts().filter((host) => !grouped.has(host.id));
        if (inventory.kind === 'smart') {
          for (const [key, value] of new URLSearchParams(inventory.host_filter ?? '')) {
            url.searchParams.append(key, value);
          }
        } else {
          source = source.filter((host) => host.inventory === inventory.id);
        }
        return response(200).json(db.paginate(source, url));
      }
    ),
    controller.get(
      '/api/controller/v2/inventories/{id}/groups/',
      ({ params, request, response }) => {
        const inventory = inventoryOf(params.id);
        if (!inventory) return response.untyped(notFound());
        const url = new URL(request.url);
        const notWithHost = takeParam(url, 'not__hosts');
        const withHost = notWithHost ? new Set(directGroupIds(Number(notWithHost))) : new Set();
        return response(200).json(
          db.paginate(
            groups().filter((group) => group.inventory === inventory.id && !withHost.has(group.id)),
            url
          )
        );
      }
    ),
  ];
}
