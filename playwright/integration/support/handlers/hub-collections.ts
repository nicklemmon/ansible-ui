import { HttpResponse, http, type AnyHandler } from 'msw';
import type { MockDb } from '../db';
import { repositorySummary, type HubCollectionVersion } from '../factories/hub-collections';
import type { HubDistribution, HubRepository } from '../factories/hub-repositories';
import { hubPage } from './hub-namespaces';
import { acceptedTask, pulpPage } from './hub-pulp';
import { hubRepositoryCollections } from './hub-repositories';

export const hubCollectionCollections = {
  hubCollectionVersions: 'hub.collection_versions',
} as const;

const { hubCollectionVersions } = hubCollectionCollections;
const { hubRepositories, hubDistributions } = hubRepositoryCollections;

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

/** A version's Pulp content record; the API leaves out `exclude_fields`. */
function contentRecord(item: HubCollectionVersion, exclude: string[]) {
  const { collection_version: version } = item;
  const record: Record<string, unknown> = {
    pulp_href: version.pulp_href,
    namespace: version.namespace,
    name: version.name,
    version: version.version,
    description: version.description,
    requires_ansible: version.requires_ansible,
    pulp_created: version.pulp_created,
    authors: ['Ansible'],
    license: ['GPL-3.0-or-later'],
    tags: version.tags,
    dependencies: version.dependencies,
    contents: version.contents,
    docs_blob: {
      collection_readme: {
        name: 'README.md',
        html: `<h1>${version.namespace}.${version.name}</h1><p>${version.description}</p>`,
      },
      documentation_files: [],
      contents: [],
    },
    files: {},
    manifest: {},
  };
  for (const field of exclude) delete record[field];
  return record;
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
/**
 * A Hub with a collection signing service: the feature flags and settings that
 * show the Sign actions. Use with `test.use({ handlers: [hubSigningHandler] })`.
 */
export const hubSigningHandler = http.get(
  /\/api\/galaxy\/_ui\/v1\/(feature-flags|settings)\/$/,
  ({ request }) =>
    HttpResponse.json(
      new URL(request.url).pathname.endsWith('/settings/')
        ? {
            GALAXY_COLLECTION_SIGNING_SERVICE: 'ansible-default',
            GALAXY_CONTAINER_SIGNING_SERVICE: 'container-default',
          }
        : {
            display_repositories: true,
            display_signatures: true,
            can_create_signatures: true,
            can_upload_signatures: false,
            require_upload_signatures: false,
            collection_signing: true,
            collection_auto_sign: false,
            signatures_enabled: true,
            execution_environments: true,
            container_signing: true,
          }
    )
);

export function hubCollectionHandlers(db: MockDb): AnyHandler[] {
  /**
   * Signs a collection, or one version of it, in the repository the distribution
   * serves.
   */
  const sign = async (request: Request) => {
    const body = (await request.json()) as {
      distro_base_path: string;
      namespace: string;
      collection: string;
      version?: string;
    };
    const distribution = db
      .all<HubDistribution>(hubDistributions)
      .find((item) => item.base_path === body.distro_base_path);
    if (!distribution) return HttpResponse.json({ detail: 'Not found.' }, { status: 404 });
    for (const item of db.all<HubCollectionVersion>(hubCollectionVersions)) {
      const { collection_version: cv } = item;
      if (
        item.repository.pulp_href === distribution.repository &&
        cv.namespace === body.namespace &&
        cv.name === body.collection &&
        (!body.version || cv.version === body.version)
      ) {
        db.update(hubCollectionVersions, item.id, {
          is_signed: true,
        } as Partial<HubCollectionVersion>);
      }
    }
    return acceptedTask();
  };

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

  const removeEverywhere = (namespace: string, name: string, version?: string) => {
    for (const item of db.all<HubCollectionVersion>(hubCollectionVersions)) {
      const { collection_version: cv } = item;
      if (cv.namespace === namespace && cv.name === name && (!version || cv.version === version)) {
        db.remove(hubCollectionVersions, item.id);
      }
    }
    return acceptedTask();
  };

  return [
    http.post('/api/galaxy/_ui/v1/collection_signing/', ({ request }) => sign(request)),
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
    // Pulp content for one version (details, documentation and contents tabs).
    http.get('/api/galaxy/pulp/api/v3/content/ansible/collection_versions/', ({ request }) => {
      const url = new URL(request.url);
      const exclude = (url.searchParams.get('exclude_fields') ?? '').split(',').filter(Boolean);
      const seen = new Set<string>();
      const records = search(db.all<HubCollectionVersion>(hubCollectionVersions), url)
        .filter(
          (item) =>
            !seen.has(item.collection_version.pulp_href) &&
            !!seen.add(item.collection_version.pulp_href)
        )
        .map((item) => ({
          id: item.collection_version.pulp_href.split('/').at(-2) ?? '',
          ...contentRecord(item, exclude),
        }));
      const query = new URL(url);
      for (const param of [...handledParams, 'exclude_fields']) query.searchParams.delete(param);
      return HttpResponse.json(pulpPage(db, records, query));
    }),
    // Versions that depend on this one: none in these tests.
    http.get('/api/galaxy/_ui/v1/collection-versions/', ({ request }) =>
      HttpResponse.json(hubPage(db, [], new URL(request.url)))
    ),
    // Removing versions from one repository.
    http.post(
      '/api/galaxy/pulp/api/v3/repositories/ansible/ansible/:id/modify/',
      async ({ params, request }) => {
        const repository = db.get<HubRepository>(hubRepositories, String(params.id));
        if (!repository) return HttpResponse.json({ detail: 'Not found.' }, { status: 404 });
        const body = (await request.json()) as { remove_content_units?: string[] };
        for (const item of db.all<HubCollectionVersion>(hubCollectionVersions)) {
          if (
            item.repository.name === repository.name &&
            body.remove_content_units?.includes(item.collection_version.pulp_href)
          ) {
            db.remove(hubCollectionVersions, item.id);
          }
        }
        return acceptedTask();
      }
    ),
    // Deleting a collection or one version everywhere, and deprecating a collection
    // in the repository a distribution serves.
    http.delete(
      '/api/galaxy/v3/plugin/ansible/content/:basePath/collections/index/:namespace/:name/',
      ({ params }) => removeEverywhere(String(params.namespace), String(params.name))
    ),
    http.delete(
      '/api/galaxy/v3/plugin/ansible/content/:basePath/collections/index/:namespace/:name/versions/:version/',
      ({ params }) =>
        removeEverywhere(String(params.namespace), String(params.name), String(params.version))
    ),
    http.patch(
      '/api/galaxy/v3/plugin/ansible/content/:basePath/collections/index/:namespace/:name/',
      async ({ params, request }) => {
        const { deprecated } = (await request.json()) as { deprecated: boolean };
        const distribution = db
          .all<HubDistribution>(hubDistributions)
          .find((item) => item.base_path === params.basePath);
        const repository = db
          .all<HubRepository>(hubRepositories)
          .find((item) => item.pulp_href === distribution?.repository);
        for (const item of db.all<HubCollectionVersion>(hubCollectionVersions)) {
          if (
            item.repository.name === repository?.name &&
            item.collection_version.namespace === params.namespace &&
            item.collection_version.name === params.name
          ) {
            db.update<HubCollectionVersion>(hubCollectionVersions, item.id, {
              is_deprecated: deprecated,
            });
          }
        }
        return acceptedTask();
      }
    ),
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
