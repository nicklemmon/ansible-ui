import { buildEdaCredential, mockDates } from './index';
import type { EdaCredential, EdaCredentialType } from './index';

/**
 * External (secret management) credentials and the input sources that link a
 * field of another credential to them.
 */

/** The managed HashiCorp Vault Secret Lookup type, with the fields and metadata the API defines. */
export const hashiVaultCredentialType = {
  id: 20,
  name: 'HashiCorp Vault Secret Lookup',
  namespace: 'hashivault_kv',
  kind: 'external',
  fields: [
    { id: 'url', type: 'string', label: 'Server URL', format: 'url' },
    { id: 'token', type: 'string', label: 'Token', secret: true },
    { id: 'username', type: 'string', label: 'Username' },
    { id: 'password', type: 'string', label: 'Password', secret: true },
    { id: 'default_auth_path', type: 'string', label: 'Path to Auth', default: 'approle' },
    {
      id: 'api_version',
      type: 'string',
      label: 'API Version',
      choices: ['v1', 'v2'],
      default: 'v1',
    },
  ],
  metadata: [
    { id: 'secret_path', type: 'string', label: 'Path to Secret' },
    { id: 'secret_key', type: 'string', label: 'Key Name' },
    { id: 'secret_version', type: 'string', label: 'Secret Version (v2 only)' },
  ],
  required: ['url', 'secret_path', 'api_version', 'secret_key'],
};

export function buildHashiVaultCredentialType(): EdaCredentialType {
  const { id, name, namespace, kind, fields, metadata, required } = hashiVaultCredentialType;
  return {
    id,
    name,
    namespace,
    kind,
    description: '',
    inputs: { fields, metadata, required },
    injectors: {},
    managed: true,
    created_at: mockDates.created,
    modified_at: mockDates.modified,
  };
}

/** A HashiCorp Vault Secret Lookup credential, as the API returns it (secrets masked). */
export function buildHashiVaultCredential(overrides: Partial<EdaCredential> = {}): EdaCredential {
  const { id, name, namespace, kind } = hashiVaultCredentialType;
  return buildEdaCredential({
    credential_type: { id, name, namespace, kind },
    inputs: {
      url: 'https://vault.example.com',
      token: '$encrypted$',
      username: '',
      password: '',
      default_auth_path: 'approle',
      api_version: 'v1',
    },
    ...overrides,
  });
}

/**
 * A credential input source (`/credential-input-sources/`). The endpoint is
 * not in the committed EDA spec; the shape follows the EDA API serializer.
 */
export interface EdaCredentialInputSource {
  id: number;
  description: string;
  input_field_name: string;
  source_credential: number;
  target_credential: number;
  organization_id: number;
  metadata: Record<string, unknown>;
  created_at: string;
  modified_at: string;
}

export function buildEdaCredentialInputSource(
  overrides: Partial<EdaCredentialInputSource> = {}
): EdaCredentialInputSource {
  return {
    id: 1,
    description: '',
    input_field_name: 'password',
    source_credential: 1,
    target_credential: 2,
    organization_id: 1,
    metadata: {},
    created_at: mockDates.created,
    modified_at: mockDates.modified,
    ...overrides,
  };
}
