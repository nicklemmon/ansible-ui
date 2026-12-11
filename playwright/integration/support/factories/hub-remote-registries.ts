import { mockDates } from './index';

/** A container registry remote, as returned by `/_ui/v1/execution-environments/registries/`. */
export interface HubRemoteRegistry {
  id: string;
  pk: string;
  pulp_href: string;
  name: string;
  url: string;
  policy: 'immediate';
  created_at: string;
  updated_at: string;
  tls_validation: boolean;
  client_cert: string | null;
  ca_cert: string | null;
  /** `{}` until the first sync; the list shows "Never synced" for an empty object. */
  last_sync_task:
    | {
        task_id: string;
        state: string;
        started_at: string;
        finished_at: string;
        error: null;
      }
    | Record<string, never>;
  download_concurrency: number | null;
  proxy_url: string | null;
  write_only_fields: { name: string; is_set: boolean }[];
  rate_limit: number | null;
  is_indexable: boolean;
}

const writeOnlyFields = ['client_key', 'username', 'password', 'proxy_username', 'proxy_password'];

export function buildHubRemoteRegistry(
  overrides: Partial<HubRemoteRegistry> & Pick<HubRemoteRegistry, 'name'> & { index?: number }
): HubRemoteRegistry {
  const { index = 1, ...rest } = overrides;
  const id = rest.id ?? `20000000-0000-4000-8000-${String(index).padStart(12, '0')}`;
  return {
    id,
    pk: id,
    pulp_href: `/api/galaxy/pulp/api/v3/remotes/container/container/${id}/`,
    url: 'https://quay.io',
    policy: 'immediate',
    created_at: mockDates.created,
    updated_at: mockDates.modified,
    tls_validation: true,
    client_cert: null,
    ca_cert: null,
    last_sync_task: {},
    download_concurrency: null,
    proxy_url: null,
    write_only_fields: writeOnlyFields.map((name) => ({ name, is_set: false })),
    rate_limit: null,
    is_indexable: false,
    ...rest,
  };
}
