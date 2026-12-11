import { HttpResponse, http, type AnyHandler } from 'msw';
import type { MockDb } from '../db';
import { mockDates } from '../factories';
import { buildHubRemoteRegistry, type HubRemoteRegistry } from '../factories/hub-remote-registries';
import { hubPage } from './hub-namespaces';
import { acceptedTask } from './hub-pulp';

export const hubRemoteRegistryCollections = {
  hubRemoteRegistries: 'hub.remote_registries',
} as const;

const { hubRemoteRegistries } = hubRemoteRegistryCollections;
const registriesPath = '/api/galaxy/_ui/v1/execution-environments/registries/';

const notFound = () => HttpResponse.json({ detail: 'Not found.' }, { status: 404 });

/**
 * Container registry remotes. galaxy_ng's `_ui/v1` registry endpoints are not in
 * the Hub spec, so these handlers are listed in `contract.ts` as undocumented.
 * Sync records a completed sync task; index only starts a task.
 */
export function hubRemoteRegistryHandlers(db: MockDb): AnyHandler[] {
  const registry = (id: unknown) => db.get<HubRemoteRegistry>(hubRemoteRegistries, String(id));
  return [
    http.get(registriesPath, ({ request }) =>
      HttpResponse.json(
        hubPage(db, db.all<HubRemoteRegistry>(hubRemoteRegistries), new URL(request.url))
      )
    ),
    http.post(registriesPath, async ({ request }) => {
      const body = (await request.json()) as Partial<HubRemoteRegistry> & { name: string };
      const existing = db.all<HubRemoteRegistry>(hubRemoteRegistries);
      if (existing.some((item) => item.name === body.name)) {
        return HttpResponse.json(
          {
            errors: [
              {
                status: '400',
                code: 'invalid',
                detail: 'This field must be unique.',
                source: { parameter: 'name' },
              },
            ],
          },
          { status: 400 }
        );
      }
      const created = db.insert(
        hubRemoteRegistries,
        buildHubRemoteRegistry({ ...body, index: existing.length + 100 })
      );
      return HttpResponse.json(created, { status: 201 });
    }),
    http.get(`${registriesPath}:id/`, ({ params }) => {
      const item = registry(params.id);
      return item ? HttpResponse.json(item) : notFound();
    }),
    http.put(`${registriesPath}:id/`, async ({ params, request }) => {
      const item = registry(params.id);
      if (!item) return notFound();
      const body = (await request.json()) as Partial<HubRemoteRegistry>;
      db.update(hubRemoteRegistries, item.id, { ...body, id: item.id });
      return acceptedTask();
    }),
    http.delete(`${registriesPath}:id/`, ({ params }) =>
      db.remove(hubRemoteRegistries, String(params.id)) ? acceptedTask() : notFound()
    ),
    http.post(`${registriesPath}:id/sync/`, ({ params }) => {
      const item = registry(params.id);
      if (!item) return notFound();
      db.update<HubRemoteRegistry>(hubRemoteRegistries, item.id, {
        last_sync_task: {
          task_id: `sync-${item.id}`,
          state: 'completed',
          started_at: mockDates.modified,
          finished_at: mockDates.modified,
          error: null,
        },
      });
      return acceptedTask();
    }),
    http.post(`${registriesPath}:id/index/`, ({ params }) =>
      registry(params.id) ? acceptedTask() : notFound()
    ),
  ];
}
