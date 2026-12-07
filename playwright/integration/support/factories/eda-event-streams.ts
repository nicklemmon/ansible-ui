import type { components as EdaComponents } from '../openapi/generated/eda';
import {
  mockDates,
  type EdaCredential,
  type EdaCredentialType,
  type EdaOrganization,
} from './index';

type EdaSchema<T extends keyof EdaComponents['schemas']> = EdaComponents['schemas'][T];

export type EdaEventStream = EdaSchema<'EventStreamOut'>;
export type EdaEventStreamCreate = EdaSchema<'EventStreamIn'>;
export type EdaCredentialRef = EdaSchema<'EdaCredentialRef'>;

/** The managed credential type behind basic (username and password) event streams. */
export const basicEventStreamType = {
  id: 11,
  name: 'Basic Event Stream',
  namespace: 'event_stream',
  kind: 'basic',
} as const;

export const tokenEventStreamType = {
  id: 12,
  name: 'Token Event Stream',
  namespace: 'event_stream',
  kind: 'token',
} as const;

/** An event stream credential type. The form reads only its kind, so the fields are the basic type's. */
export function buildEventStreamCredentialType(
  type: typeof basicEventStreamType | typeof tokenEventStreamType = basicEventStreamType
): EdaCredentialType {
  return {
    ...type,
    description: '',
    inputs: {
      fields: [
        {
          id: 'auth_type',
          type: 'string',
          label: 'Event Stream Authentication Type',
          default: type.kind,
          hidden: true,
        },
        { id: 'username', type: 'string', label: 'Username' },
        { id: 'password', type: 'string', label: 'Password', secret: true },
        {
          id: 'http_header_key',
          type: 'string',
          label: 'HTTP Header Key',
          default: 'Authorization',
        },
      ],
      required: ['auth_type', 'password', 'username', 'http_header_key'],
    },
    injectors: {},
    managed: true,
    created_at: mockDates.created,
    modified_at: mockDates.modified,
  };
}

/** A Basic Event Stream credential, as returned by `/eda-credentials/`. */
export function buildEventStreamCredential(overrides: Partial<EdaCredential> = {}): EdaCredential {
  const id = overrides.id ?? 1;
  const { id: typeId, name, namespace, kind } = basicEventStreamType;
  return {
    id,
    name: `Event stream credential ${id}`,
    description: '',
    credential_type: { id: typeId, name, namespace, kind },
    inputs: {
      auth_type: 'basic',
      username: 'stream-user',
      password: '$encrypted$',
      http_header_key: 'Authorization',
    },
    managed: false,
    organization: { id: 1, name: 'Default', description: '' },
    references: null,
    created_at: mockDates.created,
    modified_at: mockDates.modified,
    ...overrides,
  } as EdaCredential;
}

/** The credential reference nested in an event stream. */
export function toEdaCredentialRef(credential: EdaCredential): EdaCredentialRef {
  return {
    id: credential.id,
    name: credential.name,
    description: credential.description ?? '',
    inputs: credential.inputs ?? {},
    managed: credential.managed ?? false,
    credential_type_id: credential.credential_type?.id ?? null,
    organization_id: credential.organization?.id ?? null,
  };
}

export function toOrganizationRef(
  organization: Pick<EdaOrganization, 'id' | 'name' | 'description'>
) {
  return {
    id: organization.id,
    name: organization.name,
    description: organization.description ?? '',
  };
}

/** The URL senders post to; the API derives it from the stream's uuid. */
export const eventStreamUrl = (id: number) =>
  `https://eda.example.test/eda-event-stream/api/eda/v1/external_event_stream/00000000-0000-0000-0000-${String(id).padStart(12, '0')}/post/`;

export function buildEventStream(overrides: Partial<EdaEventStream> = {}): EdaEventStream {
  const id = overrides.id ?? 1;
  return {
    id,
    name: `Event stream ${id}`,
    test_mode: false,
    additional_data_headers: '',
    organization: { id: 1, name: 'Default', description: '' },
    eda_credential: toEdaCredentialRef(buildEventStreamCredential()),
    event_stream_type: basicEventStreamType.kind,
    owner: 'admin',
    url: eventStreamUrl(id),
    created_at: mockDates.created,
    modified_at: mockDates.modified,
    test_content_type: '',
    test_content: '',
    test_error_message: '',
    test_headers: '',
    events_received: 0,
    last_event_received_at: null,
    ...overrides,
  } as EdaEventStream;
}
