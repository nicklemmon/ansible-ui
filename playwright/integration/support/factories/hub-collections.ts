import type { HubRepository } from './hub-repositories';
import { mockDates } from './index';

/** One collection version in one repository, as returned by the collection version search. */
export interface HubCollectionVersion {
  id: string;
  collection_version: {
    pulp_href: string;
    namespace: string;
    name: string;
    version: string;
    description: string;
    requires_ansible: string;
    pulp_created: string;
    contents: unknown[];
    dependencies: Record<string, string>;
    tags: { name: string }[];
  };
  repository: {
    name: string;
    description: string | null;
    pulp_href: string;
    pulp_labels: Record<string, string>;
    gpgkey: string | null;
    latest_version_href: string;
    versions_href: string;
    retain_repo_versions: number | null;
    pulp_created: string;
  };
  repository_version: string;
  namespace_metadata: null;
  is_highest: boolean;
  is_deprecated: boolean;
  is_signed: boolean;
}

/** The search's summary of the repository a version is in. */
export function repositorySummary(repository: HubRepository): HubCollectionVersion['repository'] {
  return {
    name: repository.name,
    description: repository.description,
    pulp_href: repository.pulp_href,
    pulp_labels: repository.pulp_labels,
    gpgkey: repository.gpgkey,
    latest_version_href: repository.latest_version_href,
    versions_href: repository.versions_href,
    retain_repo_versions: repository.retain_repo_versions,
    pulp_created: repository.pulp_created,
  };
}

export function buildHubCollectionVersion(
  overrides: { namespace: string; name: string; version?: string; index?: number },
  repository: HubRepository
): HubCollectionVersion {
  const { namespace, name, version = '1.0.0', index = 1 } = overrides;
  const contentId = `50000000-0000-4000-8000-${String(index).padStart(12, '0')}`;
  return {
    id: `${contentId}@${repository.name}`,
    collection_version: {
      pulp_href: `/api/galaxy/pulp/api/v3/content/ansible/collection_versions/${contentId}/`,
      namespace,
      name,
      version,
      description: `The ${namespace}.${name} collection`,
      requires_ansible: '>=2.15.0',
      pulp_created: mockDates.created,
      contents: [],
      dependencies: {},
      tags: [],
    },
    repository: repositorySummary(repository),
    repository_version: `${repository.versions_href}1/`,
    namespace_metadata: null,
    is_highest: true,
    is_deprecated: false,
    is_signed: false,
  };
}
