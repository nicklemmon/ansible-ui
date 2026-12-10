import type { components } from '../openapi/generated/controller';
import { mockDates } from './index';

/**
 * Controller credentials, credential types, and credential input sources.
 *
 * Credentials store the credential type as an id; the type name lives in
 * `summary_fields.credential_type` and the type namespace in `kind`, like the API.
 */

export type ControllerCredentialType = components['schemas']['CredentialType'] & {
  id: number;
};
export type ControllerCredential = components['schemas']['Credential'] & { id: number };
export type ControllerCredentialInputSource = components['schemas']['CredentialInputSource'] & {
  id: number;
};

/**
 * Overrides for a record whose JSON fields the generated types declare as
 * `Record<string, never>` (an object schema without properties); they hold any JSON.
 */
type JsonOverrides<T, K extends keyof T> = Partial<Omit<T, K>> & {
  [P in K]?: Record<string, unknown>;
};

const userSummary = { id: 1, username: 'admin', first_name: 'Admin', last_name: 'User' };

export interface CredentialInputField {
  id: string;
  label: string;
  type: string;
  secret?: boolean;
  [key: string]: unknown;
}

export interface CredentialTypeDefinition {
  id: number;
  name: string;
  kind: NonNullable<ControllerCredentialType['kind']>;
  namespace: string;
  fields: CredentialInputField[];
  metadata?: CredentialInputField[];
  required?: string[];
}

/** Managed credential types, with the input fields the API defines for them. */
export const controllerCredentialTypes = {
  machine: {
    id: 1,
    name: 'Machine',
    kind: 'ssh',
    namespace: 'ssh',
    fields: [
      { id: 'username', label: 'Username', type: 'string' },
      { id: 'password', label: 'Password', type: 'string', secret: true, ask_at_runtime: true },
      {
        id: 'ssh_key_data',
        label: 'SSH Private Key',
        type: 'string',
        format: 'ssh_private_key',
        secret: true,
        multiline: true,
      },
      {
        id: 'ssh_key_unlock',
        label: 'Private Key Passphrase',
        type: 'string',
        secret: true,
        ask_at_runtime: true,
      },
      { id: 'become_method', label: 'Privilege Escalation Method', type: 'string' },
      { id: 'become_username', label: 'Privilege Escalation Username', type: 'string' },
      {
        id: 'become_password',
        label: 'Privilege Escalation Password',
        type: 'string',
        secret: true,
        ask_at_runtime: true,
      },
    ],
  },
  vault: {
    id: 3,
    name: 'Vault',
    kind: 'vault',
    namespace: 'vault',
    fields: [
      {
        id: 'vault_password',
        label: 'Vault Password',
        type: 'string',
        secret: true,
        ask_at_runtime: true,
      },
      { id: 'vault_id', label: 'Vault Identifier', type: 'string', format: 'vault_id' },
    ],
    required: ['vault_password'],
  },
  amazonWebServices: {
    id: 5,
    name: 'Amazon Web Services',
    kind: 'cloud',
    namespace: 'aws',
    fields: [
      { id: 'username', label: 'Access Key', type: 'string' },
      { id: 'password', label: 'Secret Key', type: 'string', secret: true },
      { id: 'security_token', label: 'STS Token', type: 'string', secret: true },
    ],
    required: ['username', 'password'],
  },
  googleComputeEngine: {
    id: 8,
    name: 'Google Compute Engine',
    kind: 'cloud',
    namespace: 'gce',
    fields: [
      { id: 'username', label: 'Service Account Email Address', type: 'string' },
      { id: 'project', label: 'Project', type: 'string' },
    ],
    required: ['username'],
  },
  hashiVaultSecretLookup: {
    id: 20,
    name: 'HashiCorp Vault Secret Lookup',
    kind: 'external',
    namespace: 'hashivault_kv',
    fields: [
      { id: 'url', label: 'Server URL', type: 'string' },
      { id: 'token', label: 'Token', type: 'string', secret: true },
      {
        id: 'api_version',
        label: 'API Version',
        type: 'string',
        choices: ['v1', 'v2'],
        default: 'v1',
      },
    ],
    metadata: [
      { id: 'secret_path', label: 'Path to Secret', type: 'string' },
      { id: 'secret_key', label: 'Key Name', type: 'string' },
    ],
    required: ['url', 'api_version', 'secret_path', 'secret_key'],
  },
} satisfies Record<string, CredentialTypeDefinition>;

/** A managed (read-only) credential type as the API returns it. */
export function buildControllerCredentialType(
  definition: CredentialTypeDefinition
): ControllerCredentialType {
  const { id, name, kind, namespace, fields, metadata, required } = definition;
  return {
    id,
    type: 'credential_type',
    url: `/api/controller/v2/credential_types/${id}/`,
    related: {
      credentials: `/api/controller/v2/credential_types/${id}/credentials/`,
      activity_stream: `/api/controller/v2/credential_types/${id}/activity_stream/`,
    },
    summary_fields: { user_capabilities: { edit: false, delete: false } },
    created: mockDates.created,
    modified: mockDates.modified,
    name,
    description: '',
    kind,
    namespace,
    managed: true,
    inputs: { fields, ...(metadata ? { metadata } : {}), required: required ?? [] },
    injectors: {},
  } as unknown as ControllerCredentialType;
}

/**
 * A user-defined credential type. The API stores custom types with kind
 * `cloud` (the create form sends it), no namespace, and `managed: false`.
 */
export function buildCustomControllerCredentialType(
  overrides: JsonOverrides<ControllerCredentialType, 'inputs' | 'injectors'> = {}
): ControllerCredentialType {
  const id = overrides.id ?? 100;
  return {
    id,
    type: 'credential_type',
    url: `/api/controller/v2/credential_types/${id}/`,
    related: {
      credentials: `/api/controller/v2/credential_types/${id}/credentials/`,
      activity_stream: `/api/controller/v2/credential_types/${id}/activity_stream/`,
    },
    summary_fields: {
      created_by: userSummary,
      modified_by: userSummary,
      user_capabilities: { edit: true, delete: true },
    },
    created: mockDates.created,
    modified: mockDates.modified,
    name: `Credential Type ${id}`,
    description: '',
    kind: 'cloud',
    namespace: null,
    managed: false,
    inputs: {},
    injectors: {},
    ...overrides,
  } as unknown as ControllerCredentialType;
}

/** The fields of a credential that the API derives from its credential type. */
export function credentialTypeFields(type: ControllerCredentialType | undefined) {
  return {
    kind: type?.namespace ?? null,
    cloud: type?.kind === 'cloud',
    kubernetes: type?.kind === 'kubernetes',
  };
}

export function buildControllerCredential(
  overrides: JsonOverrides<ControllerCredential, 'inputs'> = {},
  type: ControllerCredentialType = buildControllerCredentialType(controllerCredentialTypes.machine)
): ControllerCredential {
  const id = overrides.id ?? 1;
  return {
    id,
    type: 'credential',
    url: `/api/controller/v2/credentials/${id}/`,
    related: {
      credential_type: `/api/controller/v2/credential_types/${type.id}/`,
      input_sources: `/api/controller/v2/credentials/${id}/input_sources/`,
      copy: `/api/controller/v2/credentials/${id}/copy/`,
    },
    summary_fields: {
      organization: { id: 1, name: 'Default', description: '' },
      credential_type: { id: type.id, name: type.name, description: type.description ?? '' },
      created_by: userSummary,
      modified_by: userSummary,
      object_roles: {
        admin_role: {
          id: 1,
          name: 'Admin',
          description: 'Can manage all aspects of the credential',
        },
        use_role: { id: 2, name: 'Use', description: 'Can use the credential in a job template' },
        read_role: { id: 3, name: 'Read', description: 'May view settings for the credential' },
      },
      owners: [{ id: 1, type: 'organization', name: 'Default', description: '' }],
      user_capabilities: { edit: true, delete: true, copy: true, use: true },
    },
    created: mockDates.created,
    modified: mockDates.modified,
    name: `Credential ${id}`,
    description: '',
    organization: 1,
    credential_type: type.id,
    managed: false,
    inputs: { username: 'admin', password: '$encrypted$' },
    ...credentialTypeFields(type),
    ...overrides,
  } as unknown as ControllerCredential;
}

export function buildControllerCredentialInputSource(
  overrides: JsonOverrides<ControllerCredentialInputSource, 'metadata'> = {}
): ControllerCredentialInputSource {
  const id = overrides.id ?? 1;
  return {
    id,
    type: 'credential_input_source',
    url: `/api/controller/v2/credential_input_sources/${id}/`,
    related: {},
    summary_fields: {},
    created: mockDates.created,
    modified: mockDates.modified,
    description: '',
    input_field_name: 'password',
    metadata: {},
    target_credential: 1,
    source_credential: 2,
    ...overrides,
  } as unknown as ControllerCredentialInputSource;
}
