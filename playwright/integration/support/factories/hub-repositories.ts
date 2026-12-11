import { mockDates } from './index';

/** A collection repository, as returned by `/pulp/api/v3/repositories/ansible/ansible/`. */
export interface HubRepository {
  id: string;
  pulp_href: string;
  versions_href: string;
  latest_version_href: string;
  name: string;
  description: string | null;
  pulp_labels: Record<string, string>;
  remote: string | null;
  retain_repo_versions: number | null;
  private: boolean;
  gpgkey: string | null;
  last_synced_metadata_time: string | null;
  pulp_created: string;
  last_sync_task?: Record<string, unknown>;
}

/** A distribution, as returned by `/pulp/api/v3/distributions/ansible/ansible/`. */
export interface HubDistribution {
  id: string;
  pulp_href: string;
  name: string;
  base_path: string;
  client_url: string;
  repository: string | null;
  content_guard: string | null;
  pulp_labels: Record<string, string>;
  pulp_created: string;
}

const uuid = (prefix: number, index: number) =>
  `${prefix}0000000-0000-4000-8000-${String(index).padStart(12, '0')}`;

export function buildHubRepository(
  overrides: Partial<HubRepository> & Pick<HubRepository, 'name'> & { index?: number }
): HubRepository {
  const { index = 1, ...rest } = overrides;
  const id = rest.id ?? uuid(3, index);
  const href = `/api/galaxy/pulp/api/v3/repositories/ansible/ansible/${id}/`;
  return {
    id,
    pulp_href: href,
    versions_href: `${href}versions/`,
    latest_version_href: `${href}versions/0/`,
    description: null,
    pulp_labels: {},
    remote: null,
    retain_repo_versions: 1,
    private: false,
    gpgkey: null,
    last_synced_metadata_time: null,
    pulp_created: mockDates.created,
    ...rest,
  };
}

export function buildHubDistribution(
  overrides: Partial<HubDistribution> & Pick<HubDistribution, 'name'> & { index?: number }
): HubDistribution {
  const { index = 1, ...rest } = overrides;
  const id = rest.id ?? uuid(4, index);
  const basePath = rest.base_path ?? rest.name;
  return {
    id,
    pulp_href: `/api/galaxy/pulp/api/v3/distributions/ansible/ansible/${id}/`,
    base_path: basePath,
    client_url: `http://localhost/api/galaxy/content/${basePath}/`,
    repository: null,
    content_guard: null,
    pulp_labels: {},
    pulp_created: mockDates.created,
    ...rest,
  };
}
