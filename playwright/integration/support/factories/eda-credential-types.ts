import type { components } from '../openapi/generated/eda';
import { mockDates } from './index';

type EdaCredentialType = components['schemas']['CredentialType'];
type EdaCredentialTypeRef = components['schemas']['CredentialTypeRef'];

/**
 * A user-defined EDA credential type. The API stores custom types with kind
 * `cloud`, no namespace, and `managed: false`, so they can be edited and deleted.
 */
export function buildCustomEdaCredentialType(
  overrides: Partial<EdaCredentialType> = {}
): EdaCredentialType {
  const id = overrides.id ?? 1;
  return {
    id,
    name: `Credential Type ${id}`,
    description: '',
    namespace: null,
    kind: 'cloud',
    inputs: { fields: [{ id: 'username', type: 'string', label: 'Username' }] },
    injectors: {},
    managed: false,
    created_at: mockDates.created,
    modified_at: mockDates.modified,
    ...overrides,
  };
}

/** The nested `credential_type` reference a credential carries for this type. */
export function toCredentialTypeRef(type: EdaCredentialType): EdaCredentialTypeRef {
  return { id: type.id, name: type.name, namespace: type.namespace, kind: type.kind };
}
