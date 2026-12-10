import { HttpResponse, http, type AnyHandler } from 'msw';
import type { MockDb, MockRecord } from '../db';
import { buildInventory, mockDates, type ControllerInventory } from '../factories';
import {
  buildInventorySource,
  inventorySourceSummary,
  type ControllerInstanceGroup,
  type ControllerInventorySource,
  type ControllerNotificationTemplate,
  type ControllerProject,
  type ControllerSchedule,
} from '../factories/controller-inventories';
import { controller, notFound, restCollection } from '../http';
import { collections } from './resources';

export const inventoryCollections = {
  controllerInventorySources: 'controller.inventory_sources',
  /** Instance groups of an inventory: `{ id, inventory, instance_group }`, in order. */
  controllerInventoryInstanceGroups: 'controller.inventory_instance_groups',
  /** Input inventories of a constructed inventory: `{ id, inventory, input_inventory }`, in order. */
  controllerInputInventories: 'controller.inventory_input_inventories',
  /** Inventory file paths a project offers: `{ id: projectId, files }`. */
  controllerProjectInventoryFiles: 'controller.project_inventory_files',
  /** Notifiers enabled on an inventory source: `{ id, source, notifier, event }`. */
  controllerInventorySourceNotifiers: 'controller.inventory_source_notifiers',
  // Resources other areas own; the inventory pages only read them (see inventoryPageHandlers).
  controllerInstanceGroups: 'controller.instance_groups',
  controllerProjects: 'controller.projects',
  controllerNotificationTemplates: 'controller.notification_templates',
  controllerSchedules: 'controller.schedules',
} as const;

const {
  controllerInventorySources,
  controllerInventoryInstanceGroups,
  controllerInputInventories,
  controllerProjectInventoryFiles,
  controllerInventorySourceNotifiers,
  controllerInstanceGroups,
  controllerProjects,
  controllerNotificationTemplates,
  controllerSchedules,
} = inventoryCollections;

interface InventoryInstanceGroup extends MockRecord {
  inventory: number;
  instance_group: number;
}
interface InputInventory extends MockRecord {
  inventory: number;
  input_inventory: number;
}
interface ProjectInventoryFiles extends MockRecord {
  files: string[];
}
type NotifierEvent = 'started' | 'success' | 'error';
interface InventorySourceNotifier extends MockRecord {
  source: number;
  notifier: number;
  event: NotifierEvent;
}

/** Association bodies: `{ id }` to associate, `{ id, disassociate: true }` to remove. */
interface AssociationBody {
  id?: number;
  name?: string;
  disassociate?: boolean;
}

const page = <T>(results: T[]) => ({ count: results.length, next: null, previous: null, results });

/**
 * Controller inventories, constructed inventories, and inventory sources. The
 * regular inventory CRUD is the `restCollection` in `resources.ts`; these add
 * the constructed inventory endpoints and the sub-resources the inventory forms
 * and tabs write through.
 */
export function inventoryHandlers(db: MockDb): AnyHandler[] {
  const inventories = collections.controllerInventories;
  const getInventory = (id: string | number) => db.get<ControllerInventory>(inventories, id);
  const inventoryList = (request: Request, records: ControllerInventory[]) =>
    db.paginate(records, new URL(request.url));

  const inventorySourceSummaryFor = (inventoryId: number, projectId?: number | null) => {
    const inventory = getInventory(inventoryId) ?? buildInventory({ id: inventoryId });
    const project = projectId
      ? db.get<ControllerProject>(controllerProjects, projectId)
      : undefined;
    return inventorySourceSummary(inventory, project);
  };

  const notifierHandlers = (['started', 'success', 'error'] as const).flatMap((event) => {
    const path =
      `/api/controller/v2/inventory_sources/{id}/notification_templates_${event}/` as const;
    return [
      controller.get(path, ({ params, request, response }) => {
        const enabled = new Set(
          db
            .all<InventorySourceNotifier>(controllerInventorySourceNotifiers)
            .filter((link) => link.source === Number(params.id) && link.event === event)
            .map((link) => link.notifier)
        );
        const notifiers = db
          .all<ControllerNotificationTemplate>(controllerNotificationTemplates)
          .filter((notifier) => enabled.has(notifier.id));
        return response(200).json(db.paginate(notifiers, new URL(request.url)));
      }),
      controller.post(path, async ({ params, request, response }) => {
        const body = ((await request.json()) ?? {}) as AssociationBody;
        const source = Number(params.id);
        const links = db
          .all<InventorySourceNotifier>(controllerInventorySourceNotifiers)
          .filter(
            (link) => link.source === source && link.event === event && link.notifier === body.id
          );
        if (body.disassociate) {
          links.forEach((link) => db.remove(controllerInventorySourceNotifiers, link.id));
        } else if (!links.length && body.id !== undefined) {
          db.insert<InventorySourceNotifier>(controllerInventorySourceNotifiers, {
            source,
            notifier: body.id,
            event,
          });
        }
        return response(204).empty();
      }),
    ];
  });

  return [
    // Constructed inventories share the inventory collection, with kind "constructed".
    controller.get('/api/controller/v2/constructed_inventories/', ({ request, response }) =>
      response(200).json(
        inventoryList(
          request,
          db.all<ControllerInventory>(inventories).filter((inv) => inv.kind === 'constructed')
        )
      )
    ),
    controller.post(
      '/api/controller/v2/constructed_inventories/',
      async ({ request, response }) => {
        const body = await request.json();
        const id = db.allocateId();
        const created = db.insert<ControllerInventory>(inventories, {
          ...buildInventory({ id }),
          url: `/api/controller/v2/constructed_inventories/${id}/`,
          has_inventory_sources: true,
          total_inventory_sources: 1,
          ...body,
          kind: 'constructed',
          id,
        });
        return response(201).json(created);
      }
    ),
    controller.get('/api/controller/v2/constructed_inventories/{id}/', ({ params, response }) => {
      const inventory = getInventory(params.id);
      return inventory?.kind === 'constructed'
        ? response(200).json(inventory)
        : response.untyped(notFound());
    }),
    controller.patch(
      '/api/controller/v2/constructed_inventories/{id}/',
      async ({ params, request, response }) => {
        if (getInventory(params.id)?.kind !== 'constructed') return response.untyped(notFound());
        const { id: _id, kind: _kind, ...changes } = (await request.json()) ?? {};
        return response(200).json(db.update<ControllerInventory>(inventories, params.id, changes)!);
      }
    ),

    // Inventory sub-resources
    controller.post(
      '/api/controller/v2/inventories/{id}/copy/',
      async ({ params, request, response }) => {
        const original = getInventory(params.id);
        if (!original) return response.untyped(notFound());
        const body = await request.json();
        const id = db.allocateId();
        const copy = db.insert<ControllerInventory>(inventories, {
          ...original,
          id,
          url: `/api/controller/v2/inventories/${id}/`,
          name: body?.name ?? `${original.name} copy`,
        });
        return response(201).json({ ...copy, name: copy.name ?? '' });
      }
    ),
    controller.get(
      '/api/controller/v2/inventories/{id}/instance_groups/',
      ({ params, response }) => {
        const groups = db
          .all<InventoryInstanceGroup>(controllerInventoryInstanceGroups)
          .filter((link) => link.inventory === Number(params.id))
          .map((link) =>
            db.get<ControllerInstanceGroup>(controllerInstanceGroups, link.instance_group)
          )
          .filter((group): group is ControllerInstanceGroup => !!group);
        return response(200).json(page(groups));
      }
    ),
    controller.post(
      '/api/controller/v2/inventories/{id}/instance_groups/',
      async ({ params, request, response }) => {
        const body = ((await request.json()) ?? {}) as AssociationBody;
        const inventory = Number(params.id);
        const existing = db
          .all<InventoryInstanceGroup>(controllerInventoryInstanceGroups)
          .filter((link) => link.inventory === inventory && link.instance_group === body.id);
        if (body.disassociate) {
          existing.forEach((link) => db.remove(controllerInventoryInstanceGroups, link.id));
        } else if (!existing.length && body.id !== undefined) {
          db.insert<InventoryInstanceGroup>(controllerInventoryInstanceGroups, {
            inventory,
            instance_group: body.id,
          });
        }
        return response(204).empty();
      }
    ),
    // Labels are created and associated in one call, and kept in the inventory's summary.
    controller.post(
      '/api/controller/v2/inventories/{id}/labels/',
      async ({ params, request, response }) => {
        const inventory = getInventory(params.id);
        if (!inventory) return response.untyped(notFound());
        const body = ((await request.json()) ?? {}) as AssociationBody & { organization?: number };
        const summary = inventory.summary_fields as {
          labels: { count: number; results: { id: number; name: string }[] };
        };
        const labels = summary.labels.results;
        if (body.disassociate) {
          const results = labels.filter((label) => label.id !== body.id);
          db.update<ControllerInventory>(inventories, inventory.id, {
            summary_fields: { ...summary, labels: { count: results.length, results } },
          });
          return response(204).empty();
        }
        const label = {
          id: body.id ?? db.allocateId(),
          type: 'label',
          url: '',
          name: body.name ?? '',
          organization: body.organization ?? inventory.organization ?? 1,
          created: mockDates.created,
          modified: mockDates.modified,
          related: {},
          summary_fields: {},
        };
        label.url = `/api/controller/v2/labels/${label.id}/`;
        const results = [...labels, { id: label.id, name: label.name }];
        db.update<ControllerInventory>(inventories, inventory.id, {
          summary_fields: { ...summary, labels: { count: results.length, results } },
        });
        return response(201).json(label);
      }
    ),
    controller.get(
      '/api/controller/v2/inventories/{id}/input_inventories/',
      ({ params, request, response }) => {
        const inputs = db
          .all<InputInventory>(controllerInputInventories)
          .filter((link) => link.inventory === Number(params.id))
          .map((link) => getInventory(link.input_inventory))
          .filter((inventory): inventory is ControllerInventory => !!inventory);
        return response(200).json(inventoryList(request, inputs));
      }
    ),
    controller.post(
      '/api/controller/v2/inventories/{id}/input_inventories/',
      async ({ params, request, response }) => {
        const body = await request.json();
        const inventory = Number(params.id);
        const existing = db
          .all<InputInventory>(controllerInputInventories)
          .filter((link) => link.inventory === inventory && link.input_inventory === body?.id);
        if (body?.disassociate) {
          existing.forEach((link) => db.remove(controllerInputInventories, link.id));
        } else if (!existing.length && body) {
          // Appended, so the order of association is the order of execution.
          db.insert<InputInventory>(controllerInputInventories, {
            inventory,
            input_inventory: body.id,
          });
        }
        return response(204).empty();
      }
    ),
    controller.get(
      '/api/controller/v2/inventories/{id}/inventory_sources/',
      ({ params, request, response }) =>
        response(200).json(
          db.paginate(
            db
              .all<ControllerInventorySource>(controllerInventorySources)
              .filter((source) => source.inventory === Number(params.id)),
            new URL(request.url)
          )
        )
    ),

    // Inventory sources: the API takes ids and nests inventory and project summaries.
    controller.post('/api/controller/v2/inventory_sources/', async ({ request, response }) => {
      const body = await request.json();
      if (!body?.inventory) {
        return response.untyped(
          HttpResponse.json({ inventory: ['This field is required.'] }, { status: 400 })
        );
      }
      const id = db.allocateId();
      const source = db.insert<ControllerInventorySource>(controllerInventorySources, {
        ...buildInventorySource({ id }),
        source_project: null,
        ...body,
        id,
        summary_fields: inventorySourceSummaryFor(body.inventory, body.source_project),
      });
      return response(201).json(source);
    }),
    controller.patch(
      '/api/controller/v2/inventory_sources/{id}/',
      async ({ params, request, response }) => {
        const existing = db.get<ControllerInventorySource>(controllerInventorySources, params.id);
        if (!existing) return response.untyped(notFound());
        const body = (await request.json()) ?? {};
        const updated = { ...existing, ...body };
        return response(200).json(
          db.update<ControllerInventorySource>(controllerInventorySources, params.id, {
            ...body,
            summary_fields: inventorySourceSummaryFor(
              updated.inventory ?? existing.inventory ?? 0,
              updated.source_project
            ),
          })!
        );
      }
    ),
    ...restCollection(db, {
      collection: controllerInventorySources,
      path: '/api/controller/v2/inventory_sources/',
      methods: ['list', 'retrieve', 'destroy'],
    }),
    ...notifierHandlers,
    controller.get(
      '/api/controller/v2/inventory_sources/{id}/schedules/',
      ({ params, request, response }) =>
        response(200).json(
          db.paginate(
            db
              .all<ControllerSchedule>(controllerSchedules)
              .filter((schedule) => schedule.unified_job_template === Number(params.id)),
            new URL(request.url)
          )
        )
    ),
    // Product bug: the notifications tab also asks inventory sources for approval
    // notifiers (`ResourceNotifications.tsx`), an endpoint the API does not have.
    // The tab ignores the result, so fail the request like the missing endpoint
    // would, without a response the contract would reject.
    http.get('/api/controller/v2/inventory_sources/:id/notification_templates_approvals/', () =>
      HttpResponse.error()
    ),
    // Product bug: the source form reads the project's allow_override from
    // `/projects/{id}` without the trailing slash (`InventorySourceSubForm.tsx`),
    // which the API answers with a redirect the contract has no path for. Fail
    // it instead; the form then hides the branch override, as for most projects.
    http.get(/\/api\/controller\/v2\/projects\/\d+$/, () => HttpResponse.error()),
    controller.get('/api/controller/v2/projects/{id}/inventories/', ({ params, response }) =>
      response(200).json(
        db.get<ProjectInventoryFiles>(controllerProjectInventoryFiles, params.id)?.files ?? []
      )
    ),
  ];
}

/** Inventory source types the OPTIONS of `/inventory_sources/` offers (a subset). */
const inventorySourceChoices = [
  ['file', 'File, Directory or Script'],
  ['constructed', 'Template additional groups and hostvars at runtime'],
  ['scm', 'Sourced from a Project'],
  ['ec2', 'Amazon EC2'],
  ['gce', 'Google Compute Engine'],
];

/**
 * Handlers for resources other areas own (instance groups, projects,
 * notification templates, schedules) that the inventory pages read, plus the
 * inventory source OPTIONS. Register them per spec with
 * `test.beforeEach(({ network, mockDb }) => network.use(...inventoryPageHandlers(mockDb)))`
 * so they never shadow those areas' own handlers.
 */
export function inventoryPageHandlers(db: MockDb): AnyHandler[] {
  return [
    // OPTIONS is not part of the contract; the source select reads its choices.
    http.options('/api/controller/v2/inventory_sources/', () =>
      HttpResponse.json({
        actions: {
          GET: { source: { type: 'choice', label: 'Source', choices: inventorySourceChoices } },
          POST: { source: { type: 'choice', label: 'Source', choices: inventorySourceChoices } },
        },
      })
    ),
    controller.get('/api/controller/v2/instance_groups/', ({ request, response }) =>
      response(200).json(
        db.list<ControllerInstanceGroup>(controllerInstanceGroups, new URL(request.url))
      )
    ),
    controller.get('/api/controller/v2/projects/', ({ request, response }) =>
      response(200).json(db.list<ControllerProject>(controllerProjects, new URL(request.url)))
    ),
    controller.get('/api/controller/v2/projects/{id}/', ({ params, response }) => {
      const project = db.get<ControllerProject>(controllerProjects, params.id);
      return project ? response(200).json(project) : response.untyped(notFound());
    }),
    controller.get('/api/controller/v2/notification_templates/', ({ request, response }) =>
      response(200).json(
        db.list<ControllerNotificationTemplate>(
          controllerNotificationTemplates,
          new URL(request.url)
        )
      )
    ),
    controller.delete('/api/controller/v2/schedules/{id}/', ({ params, response }) =>
      db.remove(controllerSchedules, params.id)
        ? response(204).empty()
        : response.untyped(notFound())
    ),
  ];
}
