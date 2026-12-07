import type { PlatformOrganization } from '../../../../platform/interfaces/PlatformOrganization';
import type { PlatformUser } from '../../../../platform/interfaces/PlatformUser';
import type { components as ControllerComponents } from '../openapi/generated/controller';
import type { components as EdaComponents } from '../openapi/generated/eda';

/**
 * Deterministic, typed factories for mock records. Every factory returns a
 * complete, contract-valid record and accepts overrides for the fields a test
 * cares about. There is no random data, so tests are reproducible.
 */

type ControllerSchema<T extends keyof ControllerComponents['schemas']> =
  ControllerComponents['schemas'][T];
type EdaSchema<T extends keyof EdaComponents['schemas']> = EdaComponents['schemas'][T];

/** Fixed timestamps so rendered relative dates stay stable. */
export const mockDates = {
  created: '2025-01-15T10:00:00.000000Z',
  modified: '2025-01-20T15:30:00.000000Z',
} as const;

const userSummary = { id: 1, username: 'admin', first_name: 'Admin', last_name: 'User' };

export function buildGatewayUser(overrides: Partial<PlatformUser> = {}): PlatformUser {
  const id = overrides.id ?? 1;
  return {
    id,
    url: `/api/gateway/v1/users/${id}/`,
    created: mockDates.created,
    created_by: '',
    modified: mockDates.modified,
    modified_by: '',
    related: {},
    summary_fields: {
      created_by: userSummary,
      modified_by: userSummary,
      resource: { ansible_id: `user-${id}`, resource_type: 'shared.user' },
    },
    username: 'admin',
    email: 'admin@example.test',
    first_name: 'Admin',
    last_name: 'User',
    is_superuser: true,
    is_platform_auditor: false,
    last_login_map_results: [],
    last_login: mockDates.modified,
    managed: false,
    ...overrides,
  };
}

export type EdaUser = EdaSchema<'UserDetail'>;

/** EDA's view of a gateway user, as returned by `/api/eda/v1/users/me/`. */
export function buildEdaUser(user: PlatformUser): EdaUser {
  return {
    id: user.id,
    username: user.username,
    email: user.email ?? '',
    first_name: user.first_name ?? '',
    last_name: user.last_name ?? '',
    is_superuser: !!user.is_superuser,
    resource: user.summary_fields.resource,
    created_at: user.created,
    modified_at: user.modified,
  };
}

export function buildGatewayOrganization(
  overrides: Partial<PlatformOrganization> = {}
): PlatformOrganization {
  const id = overrides.id ?? 1;
  return {
    id,
    name: `Organization ${id}`,
    description: '',
    url: `/api/gateway/v1/organizations/${id}/`,
    created: mockDates.created,
    created_by: 1,
    modified: mockDates.modified,
    modified_by: 1,
    related: {
      created_by: '/api/gateway/v1/users/1/',
      modified_by: '/api/gateway/v1/users/1/',
      teams: `/api/gateway/v1/organizations/${id}/teams/`,
    },
    summary_fields: {
      created_by: userSummary,
      modified_by: userSummary,
      resource: { ansible_id: `organization-${id}`, resource_type: 'shared.organization' },
      related_field_counts: { teams: 0, users: 0 },
    },
    managed: false,
    ...overrides,
  };
}

export type ControllerJobTemplate = ControllerSchema<'JobTemplate'> & { id: number };

export function buildJobTemplate(
  overrides: Partial<ControllerJobTemplate> = {}
): ControllerJobTemplate {
  const id = overrides.id ?? 1;
  return {
    id,
    type: 'job_template',
    url: `/api/controller/v2/job_templates/${id}/`,
    name: `Job Template ${id}`,
    description: '',
    created: mockDates.created,
    modified: mockDates.modified,
    job_type: 'run',
    inventory: 1,
    project: 1,
    playbook: 'hello_world.yml',
    status: 'never updated',
    related: {},
    summary_fields: {
      organization: { id: 1, name: 'Default', description: '' },
      inventory: { id: 1, name: 'Demo Inventory' },
      project: { id: 1, name: 'Demo Project', status: 'successful' },
      labels: { count: 0, results: [] },
      recent_jobs: [],
      user_capabilities: { edit: true, delete: true, start: true, schedule: true, copy: true },
    },
    ...overrides,
  } as ControllerJobTemplate;
}

export type ControllerWorkflowJobTemplate = ControllerSchema<'WorkflowJobTemplate'> & {
  id: number;
};

export function buildWorkflowJobTemplate(
  overrides: Partial<ControllerWorkflowJobTemplate> = {}
): ControllerWorkflowJobTemplate {
  const id = overrides.id ?? 1;
  return {
    id,
    type: 'workflow_job_template',
    url: `/api/controller/v2/workflow_job_templates/${id}/`,
    name: `Workflow Template ${id}`,
    description: '',
    created: mockDates.created,
    modified: mockDates.modified,
    status: 'never updated',
    related: {},
    summary_fields: {
      organization: { id: 1, name: 'Default', description: '' },
      labels: { count: 0, results: [] },
      recent_jobs: [],
      user_capabilities: { edit: true, delete: true, start: true, schedule: true, copy: true },
    },
    ...overrides,
  } as ControllerWorkflowJobTemplate;
}

export type ControllerInventory = ControllerSchema<'Inventory'> & { id: number };

export function buildInventory(overrides: Partial<ControllerInventory> = {}): ControllerInventory {
  const id = overrides.id ?? 1;
  return {
    id,
    type: 'inventory',
    url: `/api/controller/v2/inventories/${id}/`,
    name: `Inventory ${id}`,
    description: '',
    created: mockDates.created,
    modified: mockDates.modified,
    organization: 1,
    kind: '',
    host_filter: null,
    variables: '---',
    has_active_failures: false,
    total_hosts: 0,
    hosts_with_active_failures: 0,
    total_groups: 0,
    has_inventory_sources: false,
    total_inventory_sources: 0,
    inventory_sources_with_failures: 0,
    pending_deletion: false,
    prevent_instance_group_fallback: false,
    related: {},
    summary_fields: {
      organization: { id: 1, name: 'Default', description: '' },
      created_by: userSummary,
      modified_by: userSummary,
      labels: { count: 0, results: [] },
      user_capabilities: { edit: true, delete: true, copy: true, adhoc: true },
    },
    ...overrides,
  } as ControllerInventory;
}

export type ControllerOrganization = ControllerSchema<'Organization'> & { id: number };

export function buildControllerOrganization(
  overrides: Partial<ControllerOrganization> = {}
): ControllerOrganization {
  const id = overrides.id ?? 1;
  return {
    id,
    type: 'organization',
    url: `/api/controller/v2/organizations/${id}/`,
    name: id === 1 ? 'Default' : `Organization ${id}`,
    description: '',
    created: mockDates.created,
    modified: mockDates.modified,
    max_hosts: 0,
    default_environment: null,
    related: {},
    summary_fields: { user_capabilities: { edit: true, delete: true } },
    ...overrides,
  } as ControllerOrganization;
}

export type EdaProject = EdaSchema<'Project'>;

export function buildEdaProject(overrides: Partial<EdaProject> = {}): EdaProject {
  const id = overrides.id ?? 1;
  return {
    id,
    name: `Project ${id}`,
    description: '',
    url: 'https://github.com/ansible/event-driven-ansible',
    scm_type: 'git',
    scm_branch: '',
    scm_refspec: '',
    proxy: '',
    verify_ssl: true,
    git_hash: '',
    import_state: 'completed',
    import_error: null,
    organization_id: 1,
    eda_credential_id: null,
    signature_validation_credential_id: null,
    update_revision_on_launch: false,
    scm_update_cache_timeout: 0,
    created_at: mockDates.created,
    modified_at: mockDates.modified,
    ...overrides,
  } as EdaProject;
}

export type EdaProjectRead = EdaSchema<'ProjectRead'>;

/** The detail view of a project (`GET /projects/{id}/`), derived from its list record. */
export function toProjectRead(project: EdaProject): EdaProjectRead {
  const {
    organization_id: organizationId,
    eda_credential_id: _edaCredentialId,
    signature_validation_credential_id: _signatureValidationCredentialId,
    ...shared
  } = project;
  return {
    ...shared,
    organization: { id: organizationId ?? 1, name: 'Default', description: '' },
    eda_credential: null,
    signature_validation_credential: null,
    last_synced_at: project.import_state === 'completed' ? project.modified_at : null,
  };
}

export type EdaOrganization = EdaSchema<'Organization'>;

export function buildEdaOrganization(overrides: Partial<EdaOrganization> = {}): EdaOrganization {
  const id = overrides.id ?? 1;
  return {
    id,
    name: id === 1 ? 'Default' : `Organization ${id}`,
    description: '',
    created: mockDates.created,
    created_by: null,
    modified: mockDates.modified,
    modified_by: null,
    resource: { ansible_id: `organization-${id}`, resource_type: 'shared.organization' },
    ...overrides,
  } as EdaOrganization;
}

export type EdaActivation = EdaSchema<'ActivationList'>;
export type EdaActivationRead = EdaSchema<'ActivationRead'>;

/** The detail view of an activation (`GET /activations/{id}/`), derived from its list record. */
export function toActivationRead(activation: EdaActivation): EdaActivationRead {
  const {
    decision_environment_id: _decisionEnvironmentId,
    project_id: _projectId,
    rulebook_id: _rulebookId,
    organization_id: organizationId,
    eda_credentials: _edaCredentials,
    event_streams: _eventStreams,
    ...shared
  } = activation;
  return {
    ...shared,
    instances: [],
    organization: { id: organizationId ?? 1, name: 'Default', description: '' },
    project: null,
    rulebook: null,
    decision_environment: null,
    eda_credentials: [],
    event_streams: [],
  } as EdaActivationRead;
}

export function buildActivation(overrides: Partial<EdaActivation> = {}): EdaActivation {
  const id = overrides.id ?? 1;
  return {
    id,
    name: `Activation ${id}`,
    description: '',
    is_enabled: true,
    status: 'running',
    status_message: null,
    decision_environment_id: 1,
    project_id: 1,
    rulebook_id: 1,
    rulebook_name: 'hello_echo.yml',
    organization_id: 1,
    awx_token_id: null,
    extra_var: null,
    restart_policy: 'on-failure',
    restart_count: 0,
    rules_count: 1,
    rules_fired_count: 0,
    current_job_id: null,
    created_at: mockDates.created,
    modified_at: mockDates.modified,
    log_level: 'debug',
    eda_credentials: [],
    event_streams: [],
    k8s_service_name: null,
    source_mappings: '',
    skip_audit_events: false,
    restart_on_project_update: false,
    ...overrides,
  } as EdaActivation;
}

export type EdaCredentialType = EdaSchema<'CredentialType'>;
export type EdaCredential = EdaSchema<'EdaCredential'>;
export type EdaCredentialCreate = EdaSchema<'EdaCredentialCreate'>;

interface CredentialTypeField {
  id: string;
  type: string;
  label: string;
  secret?: boolean;
  [key: string]: unknown;
}

/** Managed EDA credential types, with the input fields the API defines for them. */
export const edaCredentialTypes = {
  sourceControl: {
    id: 1,
    name: 'Source Control',
    namespace: 'scm',
    kind: 'scm',
    fields: [
      { id: 'username', type: 'string', label: 'Username' },
      { id: 'password', type: 'string', label: 'Password', secret: true },
      {
        id: 'ssh_key_data',
        type: 'string',
        label: 'SCM Private Key',
        format: 'ssh_private_key',
        secret: true,
        multiline: true,
      },
      { id: 'ssh_key_unlock', type: 'string', label: 'Private Key Passphrase', secret: true },
    ],
  },
  containerRegistry: {
    id: 2,
    name: 'Container Registry',
    namespace: 'registry',
    kind: 'registry',
    fields: [
      {
        id: 'host',
        type: 'string',
        label: 'Authentication URL',
        default: 'quay.io',
        help_text: 'Authentication endpoint for the container registry.',
      },
      { id: 'username', type: 'string', label: 'Username' },
      {
        id: 'password',
        type: 'string',
        label: 'Password or Token',
        secret: true,
        help_text: 'A password or token used to authenticate with.',
      },
      { id: 'verify_ssl', type: 'boolean', label: 'Verify SSL', default: true },
    ],
    required: ['host'],
  },
} satisfies Record<
  string,
  {
    id: number;
    name: string;
    namespace: string;
    kind: string;
    fields: CredentialTypeField[];
    required?: string[];
  }
>;

export function buildEdaCredentialType(
  type: (typeof edaCredentialTypes)[keyof typeof edaCredentialTypes]
): EdaCredentialType {
  return {
    id: type.id,
    name: type.name,
    namespace: type.namespace,
    kind: type.kind,
    description: '',
    inputs: { fields: type.fields, ...('required' in type ? { required: type.required } : {}) },
    injectors: {},
    managed: true,
    created_at: mockDates.created,
    modified_at: mockDates.modified,
  };
}

/** Returns credential inputs as the API does: secret values are replaced with `$encrypted$`. */
export function maskSecretInputs(type: EdaCredentialType | undefined, inputs: object) {
  const fields = ((type?.inputs as { fields?: CredentialTypeField[] } | undefined)?.fields ??
    []) as CredentialTypeField[];
  const secrets = new Set(fields.filter((field) => field.secret).map((field) => field.id));
  return Object.fromEntries(
    Object.entries(inputs).map(([key, value]) => [
      key,
      secrets.has(key) && value !== '' ? '$encrypted$' : value,
    ])
  );
}

export function buildEdaCredential(overrides: Partial<EdaCredential> = {}): EdaCredential {
  const id = overrides.id ?? 1;
  const { id: typeId, name, namespace, kind } = edaCredentialTypes.sourceControl;
  return {
    id,
    name: `Credential ${id}`,
    description: '',
    credential_type: { id: typeId, name, namespace, kind },
    inputs: { username: 'admin', password: '$encrypted$' },
    managed: false,
    organization: { id: 1, name: 'Default', description: '' },
    references: null,
    created_at: mockDates.created,
    modified_at: mockDates.modified,
    ...overrides,
  } as EdaCredential;
}
