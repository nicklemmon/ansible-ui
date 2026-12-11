import { mockDates } from './index';

/** A collection remote, as returned by `/pulp/api/v3/remotes/ansible/collection/{id}/`. */
export interface HubRemote {
  id: string;
  pk: string;
  pulp_href: string;
  name: string;
  url: string;
  auth_url: string | null;
  ca_cert: string | null;
  client_cert: string | null;
  download_concurrency: number | null;
  proxy_url: string | null;
  rate_limit: number | null;
  requirements_file: string | null;
  signed_only: boolean;
  sync_dependencies: boolean;
  tls_validation: boolean;
  username: string | null;
  policy: 'immediate';
  created_at: string;
  updated_at: string;
  hidden_fields: { name: string; is_set: boolean }[];
}

const hiddenFields = ['client_key', 'proxy_password', 'password', 'token'];

export function buildHubRemote(
  overrides: Partial<HubRemote> & Pick<HubRemote, 'name'> & { index?: number }
): HubRemote {
  const { index = 1, ...rest } = overrides;
  const id = rest.id ?? `10000000-0000-4000-8000-${String(index).padStart(12, '0')}`;
  return {
    id,
    pk: id,
    pulp_href: `/api/galaxy/pulp/api/v3/remotes/ansible/collection/${id}/`,
    url: 'https://console.redhat.com/api/automation-hub/',
    auth_url: null,
    ca_cert: null,
    client_cert: null,
    download_concurrency: null,
    proxy_url: null,
    rate_limit: null,
    requirements_file: null,
    signed_only: false,
    sync_dependencies: false,
    tls_validation: true,
    username: null,
    policy: 'immediate',
    created_at: mockDates.created,
    updated_at: mockDates.modified,
    hidden_fields: hiddenFields.map((name) => ({ name, is_set: false })),
    ...rest,
  };
}
