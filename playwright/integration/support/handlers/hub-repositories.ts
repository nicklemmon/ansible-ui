import { HttpResponse, http, type AnyHandler } from 'msw';
import type { MockDb } from '../db';
import { mockDates } from '../factories';
import {
  buildHubDistribution,
  buildHubRepository,
  type HubDistribution,
  type HubRepository,
} from '../factories/hub-repositories';
import { acceptedTask, pulpPage } from './hub-pulp';

export const hubRepositoryCollections = {
  hubRepositories: 'hub.repositories',
  hubDistributions: 'hub.distributions',
} as const;

const { hubRepositories, hubDistributions } = hubRepositoryCollections;
const repositoriesPath = '/api/galaxy/pulp/api/v3/repositories/ansible/ansible/';
const distributionsPath = '/api/galaxy/pulp/api/v3/distributions/ansible/ansible/';

const notFound = () => HttpResponse.json({ detail: 'Not found.' }, { status: 404 });

/**
 * Collection repositories and their distributions in Pulp: list (by name),
 * create, update, delete and sync (as completed tasks), and the empty version
 * and collection lists on the repository tabs.
 */
export function hubRepositoryHandlers(db: MockDb): AnyHandler[] {
  const repository = (id: unknown) => db.get<HubRepository>(hubRepositories, String(id));
  return [
    http.get(repositoriesPath, ({ request }) => {
      const url = new URL(request.url);
      // `pulp_label_select=pipeline=approved` selects by label.
      const labels = url.searchParams.getAll('pulp_label_select').map((label) => label.split('='));
      url.searchParams.delete('pulp_label_select');
      const repositories = db
        .all<HubRepository>(hubRepositories)
        .filter((repository) =>
          labels.every(([key, value]) => repository.pulp_labels[key] === value)
        );
      return HttpResponse.json(pulpPage(db, repositories, url));
    }),
    http.post(repositoriesPath, async ({ request }) => {
      const body = (await request.json()) as Partial<HubRepository> & { name: string };
      const existing = db.all<HubRepository>(hubRepositories);
      if (existing.some((item) => item.name === body.name)) {
        return HttpResponse.json({ name: ['This field must be unique.'] }, { status: 400 });
      }
      const created = db.insert(
        hubRepositories,
        buildHubRepository({ ...body, index: existing.length + 100 })
      );
      return HttpResponse.json(created, { status: 201 });
    }),
    http.get(`${repositoriesPath}:id/`, ({ params }) => {
      const item = repository(params.id);
      return item ? HttpResponse.json(item) : notFound();
    }),
    ...(['put', 'patch'] as const).map((method) =>
      http[method](`${repositoriesPath}:id/`, async ({ params, request }) => {
        const item = repository(params.id);
        if (!item) return notFound();
        const body = (await request.json()) as Partial<HubRepository>;
        db.update<HubRepository>(hubRepositories, item.id, { ...body, id: item.id });
        return acceptedTask();
      })
    ),
    http.delete(`${repositoriesPath}:id/`, ({ params }) =>
      db.remove(hubRepositories, String(params.id)) ? acceptedTask() : notFound()
    ),
    http.post(`${repositoriesPath}:id/sync/`, ({ params }) => {
      const item = repository(params.id);
      if (!item) return notFound();
      db.update<HubRepository>(hubRepositories, item.id, {
        last_sync_task: {
          pulp_href: '/api/galaxy/pulp/api/v3/tasks/00000000-0000-4000-8000-000000000999/',
          pulp_id: '00000000-0000-4000-8000-000000000999',
          name: 'pulp_ansible.app.tasks.collections.sync',
          state: 'completed',
          child_tasks: [],
          created_at: mockDates.modified,
          started_at: mockDates.modified,
          finished_at: mockDates.modified,
          updated_at: mockDates.modified,
        },
      });
      return acceptedTask();
    }),
    http.get(`${repositoriesPath}:id/versions/`, ({ request }) =>
      HttpResponse.json(pulpPage(db, [], new URL(request.url)))
    ),

    http.get(distributionsPath, ({ request }) =>
      HttpResponse.json(
        pulpPage(db, db.all<HubDistribution>(hubDistributions), new URL(request.url))
      )
    ),
    http.post(distributionsPath, async ({ request }) => {
      const body = (await request.json()) as Partial<HubDistribution> & { name: string };
      const existing = db.all<HubDistribution>(hubDistributions);
      if (existing.some((item) => item.name === body.name || item.base_path === body.base_path)) {
        return HttpResponse.json({ name: ['This field must be unique.'] }, { status: 400 });
      }
      db.insert(hubDistributions, buildHubDistribution({ ...body, index: existing.length + 100 }));
      return acceptedTask();
    }),
    http.delete(`${distributionsPath}:id/`, ({ params }) =>
      db.remove(hubDistributions, String(params.id)) ? acceptedTask() : notFound()
    ),
  ];
}
