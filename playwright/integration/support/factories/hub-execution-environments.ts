import { mockDates } from './index';

/** An image in an execution environment, as returned by `_content/images/`. */
export interface HubEeImage {
  id: string;
  repository: string;
  digest: string;
  tags: string[];
  created_at: string;
  media_type: string;
  layers: { digest: string; size: number }[];
  image_manifests: unknown[];
}

/** An execution environment, as returned by `/v3/plugin/execution-environments/repositories/`. */
export interface HubExecutionEnvironment {
  id: string;
  pulp_href: string;
  name: string;
  description: string | null;
  created_at: string;
  updated_at: string;
  readme: string;
  pulp: {
    repository: {
      id: string;
      pulp_type: string;
      version: number;
      name: string;
      description: null;
      created_at: string;
      updated_at: string;
      pulp_labels: Record<string, string>;
      sign_state: 'unsigned' | 'signed';
      remote: {
        id: string;
        pulp_href: string;
        name: string;
        upstream_name: string;
        registry: string;
        last_sync_task: Record<string, string>;
        created_at: string;
        updated_at: string;
        include_foreign_layers: boolean;
        include_tags: string[];
        exclude_tags: string[];
      };
    };
    distribution: {
      id: string;
      name: string;
      base_path: string;
      created_at: string;
      updated_at: string;
      pulp_labels: Record<string, string>;
    };
  };
  namespace: {
    id: string;
    pulp_href: string;
    name: string;
    my_permissions: string[];
    owners: string[];
    created_at: string;
    updated_at: string;
  };
}

const uuid = (prefix: string, index: number) =>
  `${prefix}000000-0000-4000-8000-${String(index).padStart(12, '0')}`;

/** A remote execution environment pulled from `registry`. The README is stored on the record. */
export function buildHubExecutionEnvironment(options: {
  name: string;
  registry: string;
  upstreamName?: string;
  description?: string | null;
  index?: number;
}): HubExecutionEnvironment {
  const {
    name,
    registry,
    upstreamName = 'ansible/awx-ee',
    description = null,
    index = 1,
  } = options;
  const id = uuid('80', index);
  const stamps = { created_at: mockDates.created, updated_at: mockDates.modified };
  return {
    id,
    pulp_href: `/api/galaxy/pulp/api/v3/distributions/container/container/${uuid('81', index)}/`,
    name,
    description,
    readme: '',
    ...stamps,
    pulp: {
      repository: {
        id: uuid('82', index),
        pulp_type: 'container.container',
        version: 1,
        name,
        description: null,
        pulp_labels: {},
        sign_state: 'unsigned',
        ...stamps,
        remote: {
          id: uuid('83', index),
          pulp_href: `/api/galaxy/pulp/api/v3/remotes/container/container/${uuid('83', index)}/`,
          name,
          upstream_name: upstreamName,
          registry,
          last_sync_task: {},
          include_foreign_layers: false,
          include_tags: [],
          exclude_tags: [],
          ...stamps,
        },
      },
      distribution: {
        id: uuid('81', index),
        name,
        base_path: name,
        pulp_labels: {},
        ...stamps,
      },
    },
    namespace: {
      id: uuid('84', index),
      pulp_href: `/api/galaxy/pulp/api/v3/pulp_container/namespaces/${uuid('84', index)}/`,
      name: name.split('/')[0] ?? name,
      my_permissions: [],
      owners: [],
      ...stamps,
    },
  };
}

export function buildHubEeImage(options: {
  repository: string;
  tags: string[];
  index?: number;
}): HubEeImage {
  const { repository, tags, index = 1 } = options;
  const digest = `sha256:${String(index).padStart(64, 'a')}`;
  return {
    id: digest,
    repository,
    digest,
    tags,
    created_at: mockDates.created,
    media_type: 'application/vnd.oci.image.manifest.v1+json',
    layers: [
      { digest: `sha256:${'b'.repeat(64)}`, size: 1048576 },
      { digest: `sha256:${'c'.repeat(64)}`, size: 2097152 },
    ],
    image_manifests: [],
  };
}
