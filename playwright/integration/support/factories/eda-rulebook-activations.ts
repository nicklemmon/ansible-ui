import type { components as EdaComponents } from '../openapi/generated/eda';
import { buildEdaCredential, type EdaCredential, mockDates } from './index';

/**
 * Factories for the records behind the rulebook activation form and details
 * page: decision environments, rulebooks and their sources, event streams,
 * and the credentials an activation can use.
 */

type EdaSchema<T extends keyof EdaComponents['schemas']> = EdaComponents['schemas'][T];

export type EdaDecisionEnvironment = EdaSchema<'DecisionEnvironment'>;

export function buildActivationDecisionEnvironment(
  overrides: Partial<EdaDecisionEnvironment> = {}
): EdaDecisionEnvironment {
  const id = overrides.id ?? 1;
  return {
    id,
    name: `Decision environment ${id}`,
    description: '',
    image_url: 'quay.io/ansible/ansible-rulebook:latest',
    organization_id: 1,
    eda_credential_id: null,
    created_at: mockDates.created,
    modified_at: mockDates.modified,
    ...overrides,
  };
}

export type EdaRulebook = EdaSchema<'Rulebook'>;

export function buildRulebook(overrides: Partial<EdaRulebook> = {}): EdaRulebook {
  const id = overrides.id ?? 1;
  return {
    id,
    name: 'hello_echo.yml',
    description: '',
    rulesets: '',
    project_id: 1,
    organization_id: 1,
    created_at: mockDates.created,
    modified_at: mockDates.modified,
    ...overrides,
  };
}

/** A rulebook source, stored with the rulebook it belongs to. */
export type EdaRulebookSource = EdaSchema<'Source'> & { id: number; rulebook_id: number };

export function buildRulebookSource(overrides: Partial<EdaRulebookSource> = {}): EdaRulebookSource {
  const id = overrides.id ?? 1;
  return {
    id,
    rulebook_id: 1,
    name: `__SOURCE_${id}`,
    source_info: 'ansible.eda.range:\n  limit: 5\n',
    rulebook_hash: 'f1a2b3c4',
    ...overrides,
  };
}

export type EdaEventStream = EdaSchema<'EventStreamOut'>;

export function buildActivationEventStream(
  overrides: Partial<EdaEventStream> = {}
): EdaEventStream {
  const id = overrides.id ?? 1;
  return {
    id,
    name: `Event stream ${id}`,
    test_mode: false,
    additional_data_headers: '',
    organization: { id: 1, name: 'Default', description: '' },
    eda_credential: {
      id: 1,
      name: 'Webhook token',
      description: '',
      inputs: {},
      managed: false,
      credential_type_id: 1,
      organization_id: 1,
    },
    event_stream_type: 'hmac',
    owner: 'admin',
    url: `https://eda.example.test/eda-event-streams/api/eda/v1/external_event_stream/${id}/post/`,
    created_at: mockDates.created,
    modified_at: mockDates.modified,
    test_content_type: '',
    test_content: '',
    test_error_message: '',
    test_headers: '',
    events_received: 0,
    last_event_received_at: null,
    ...overrides,
  };
}

/** Credential types an activation form offers. Ids avoid the managed types in `edaCredentialTypes`. */
export const activationCredentialTypes = {
  aap: { id: 11, name: 'Red Hat Ansible Automation Platform', namespace: 'aap', kind: 'cloud' },
  ruleEngine: {
    id: 12,
    name: 'Event-Driven Ansible Rule Engine',
    namespace: 'drools',
    kind: 'cloud',
  },
} as const;

/** A credential of one of `activationCredentialTypes`. */
export function buildActivationCredential(
  type: (typeof activationCredentialTypes)[keyof typeof activationCredentialTypes],
  overrides: Partial<EdaCredential> = {}
): EdaCredential {
  return buildEdaCredential({ credential_type: { ...type }, inputs: {}, ...overrides });
}
