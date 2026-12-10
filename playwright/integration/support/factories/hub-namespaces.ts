import { mockDates } from './index';

/** A collection namespace, as returned by `/_ui/v1/namespaces/{name}/`. */
export interface HubNamespace {
  id: number;
  name: string;
  company: string;
  description: string;
  email: string;
  avatar_url: string;
  resources: string;
  links: { name: string; url: string }[];
  groups: unknown[];
  pulp_href: string;
  metadata_sha256: string;
  related_fields: { my_permissions?: string[] };
}

export function buildHubNamespace(
  overrides: Partial<HubNamespace> & Pick<HubNamespace, 'name'>
): HubNamespace {
  const id = overrides.id ?? 1;
  return {
    id,
    company: '',
    description: '',
    email: '',
    avatar_url: '',
    resources: '',
    links: [],
    groups: [],
    pulp_href: `/api/galaxy/pulp/api/v3/content/ansible/namespaces/${id}/`,
    metadata_sha256: `sha-${id}-${mockDates.created}`,
    related_fields: {},
    ...overrides,
  };
}
