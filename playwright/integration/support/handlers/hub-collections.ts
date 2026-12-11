import { HttpResponse, http, type AnyHandler } from 'msw';
import type { MockDb } from '../db';
import { repositorySummary, type HubCollectionVersion } from '../factories/hub-collections';
import type { HubRepository } from '../factories/hub-repositories';
import { hubPage } from './hub-namespaces';
import { acceptedTask } from './hub-pulp';
import { hubRepositoryCollections } from './hub-repositories';

export const hubCollectionCollections = {
  hubCollectionVersions: 'hub.collection_versions',
} as const;

const { hubCollectionVersions } = hubCollectionCollections;
const { hubRepositories } = hubRepositoryCollections;

/** Search filters that read nested fields of a search result. */
const searchFields: Record<string, (item: HubCollectionVersion) => string> = {
  namespace: (item) => item.collection_version.namespace,
  name: (item) => item.collection_version.name,
  version: (item) => item.collection_version.version,
  repository_name: (item) => item.repository.name,
};

function search(items: HubCollectionVersion[], url: URL) {
  const params = url.searchParams;
  return items.filter((item) => {
    for (const [param, read] of Object.entries(searchFields)) {
      const values = params.getAll(param);
      if (values.length && !values.includes(read(item))) return false;
    }
    for (const label of params.getAll('repository_label')) {
      const [key, value] = label.split('=');
      if (item.repository.pulp_labels[key] !== value) return false;
    }
    const keywords = params.get('keywords')?.toLowerCase();
    if (
      keywords &&
      !`${item.collection_version.namespace}.${item.collection_version.name}`
        .toLowerCase()
        .includes(keywords)
    ) {
      return false;
    }
    for (const flag of ['is_highest', 'is_deprecated', 'is_signed'] as const) {
      const value = params.get(flag);
      if (value !== null && String(item[flag]) !== value) return false;
    }
    return true;
  });
}

/** Query parameters `search` applies itself, removed before `hubPage` pages the result. */
const handledParams = [
  ...Object.keys(searchFields),
  'repository_label',
  'is_highest',
  'is_deprecated',
  'is_signed',
  'order_by',
];

/**
 * Collection versions: the cross-repository search that backs the collection,
 * approval and namespace pages, and Pulp's move and copy of versions between
 * repositories (approve, reject and copy to repository).
 */
export function hubCollectionHandlers(db: MockDb): AnyHandler[] {
  /** Moves or copies the versions named by href from one repository to others. */
  const transfer = async (request: Request, sourceId: string, move: boolean) => {
    const source = db.get<HubRepository>(hubRepositories, sourceId);
    if (!source) return HttpResponse.json({ detail: 'Not found.' }, { status: 404 });
    const body = (await request.json()) as {
      collection_versions: string[];
      destination_repositories: string[];
    };
    const destinations = db
      .all<HubRepository>(hubRepositories)
      .filter((repository) => body.destination_repositories.includes(repository.pulp_href));
    const versions = db
      .all<HubCollectionVersion>(hubCollectionVersions)
      .filter(
        (item) =>
          item.repository.name === source.name &&
          body.collection_versions.includes(item.collection_version.pulp_href)
      );
    for (const version of versions) {
      if (move) db.remove(hubCollectionVersions, version.id);
      for (const destination of destinations) {
        const id = `${version.id.split('@')[0]}@${destination.name}`;
        db.remove(hubCollectionVersions, id);
        db.insert<HubCollectionVersion>(hubCollectionVersions, {
          ...version,
          id,
          repository: repositorySummary(destination),
          repository_version: `${destination.versions_href}1/`,
        });
      }
    }
    return acceptedTask();
  };

  return [
    http.get('/api/galaxy/v3/plugin/ansible/search/collection-versions/', ({ request }) => {
      const url = new URL(request.url);
      const matches = search(db.all<HubCollectionVersion>(hubCollectionVersions), url);
      const order = url.searchParams.get('order_by');
      if (order) {
        const field = order.replace(/^-/, '');
        const read =
          searchFields[field] ??
          ((item: HubCollectionVersion) => item.collection_version.pulp_created);
        matches.sort((a, b) => read(a).localeCompare(read(b)) * (order.startsWith('-') ? -1 : 1));
      }
      const query = new URL(url);
      for (const param of handledParams) query.searchParams.delete(param);
      return HttpResponse.json(hubPage(db, matches, query));
    }),
    http.post(
      '/api/galaxy/pulp/api/v3/repositories/ansible/ansible/:id/move_collection_version/',
      ({ params, request }) => transfer(request, String(params.id), true)
    ),
    http.post(
      '/api/galaxy/pulp/api/v3/repositories/ansible/ansible/:id/copy_collection_version/',
      ({ params, request }) => transfer(request, String(params.id), false)
    ),
  ];
}
