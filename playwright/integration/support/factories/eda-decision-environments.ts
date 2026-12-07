import type { components as EdaComponents } from '../openapi/generated/eda';
import { mockDates, type EdaCredential, type EdaOrganization } from './index';

type EdaSchema<T extends keyof EdaComponents['schemas']> = EdaComponents['schemas'][T];

export type EdaDecisionEnvironment = EdaSchema<'DecisionEnvironment'>;
export type EdaDecisionEnvironmentRead = EdaSchema<'DecisionEnvironmentRead'>;

export function buildEdaDecisionEnvironment(
  overrides: Partial<EdaDecisionEnvironment> = {}
): EdaDecisionEnvironment {
  const id = overrides.id ?? 1;
  return {
    id,
    name: `Decision Environment ${id}`,
    description: '',
    image_url: 'quay.io/ansible/ansible-rulebook:main',
    pull_policy: 'missing',
    organization_id: 1,
    eda_credential_id: null,
    created_at: mockDates.created,
    modified_at: mockDates.modified,
    ...overrides,
  };
}

/**
 * The detail view of a decision environment (`GET /decision-environments/{id}/`):
 * organization and credential ids are expanded to nested references.
 */
export function toDecisionEnvironmentRead(
  decisionEnvironment: EdaDecisionEnvironment,
  related: { organization?: EdaOrganization; credential?: EdaCredential } = {}
): EdaDecisionEnvironmentRead {
  const {
    organization_id: organizationId,
    eda_credential_id: _edaCredentialId,
    ...shared
  } = decisionEnvironment;
  const { organization, credential } = related;
  return {
    ...shared,
    organization: {
      id: organizationId ?? 1,
      name: organization?.name ?? 'Default',
      description: organization?.description ?? '',
    },
    eda_credential: credential
      ? {
          id: credential.id,
          name: credential.name,
          description: credential.description,
          inputs: credential.inputs,
          managed: credential.managed,
          credential_type_id: credential.credential_type?.id ?? null,
          organization_id: credential.organization.id,
        }
      : null,
  };
}
