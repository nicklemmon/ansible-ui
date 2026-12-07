import { HttpResponse, type AnyHandler } from 'msw';
import type { MockDb } from '../db';
import {
  mockDates,
  type EdaActivation,
  type EdaCredential,
  type EdaCredentialType,
  type EdaOrganization,
} from '../factories';
import {
  buildEventStream,
  toEdaCredentialRef,
  toOrganizationRef,
  type EdaEventStream,
  type EdaEventStreamCreate,
} from '../factories/eda-event-streams';
import { eda, notFound, restCollection } from '../http';
import { collections } from './resources';

export const eventStreamCollections = {
  edaEventStreams: 'eda.event_streams',
} as const;

/**
 * EDA event streams. The API takes `eda_credential_id` and `organization_id`
 * on write and returns nested references; the stream type comes from the
 * credential's type.
 */
export function eventStreamHandlers(db: MockDb): AnyHandler[] {
  const { edaEventStreams } = eventStreamCollections;

  /** Resolves write ids to the nested references the API returns, or an error body. */
  const resolveRefs = (body: Partial<EdaEventStreamCreate>) => {
    const changes: { -readonly [K in keyof EdaEventStream]?: EdaEventStream[K] } = {};
    if (body.eda_credential_id !== undefined) {
      const credential = db.get<EdaCredential>(collections.edaCredentials, body.eda_credential_id);
      if (!credential) return { error: { eda_credential_id: ['Invalid EDA credential.'] } };
      const type = db.get<EdaCredentialType>(
        collections.edaCredentialTypes,
        credential.credential_type?.id ?? ''
      );
      changes.eda_credential = toEdaCredentialRef(credential);
      changes.event_stream_type = type?.kind ?? credential.credential_type?.kind;
    }
    if (body.organization_id !== undefined && body.organization_id !== null) {
      const organization = db.get<EdaOrganization>(
        collections.edaOrganizations,
        body.organization_id
      );
      if (!organization) return { error: { organization_id: ['Invalid organization.'] } };
      changes.organization = toOrganizationRef(organization);
    }
    for (const field of ['name', 'test_mode', 'additional_data_headers'] as const) {
      if (body[field] !== undefined) Object.assign(changes, { [field]: body[field] });
    }
    return { changes };
  };

  return [
    eda.post('/api/eda/v1/event-streams/', async ({ request, response }) => {
      const body = await request.json();
      const missing = {
        ...(!body?.name && { name: ['This field is required.'] }),
        ...(body?.eda_credential_id === undefined && {
          eda_credential_id: ['This field is required.'],
        }),
      };
      if (Object.keys(missing).length) {
        return response.untyped(HttpResponse.json(missing, { status: 400 }));
      }
      const { changes, error } = resolveRefs(body);
      if (error) return response.untyped(HttpResponse.json(error, { status: 400 }));
      const id = db.allocateId();
      const eventStream = db.insert<EdaEventStream>(edaEventStreams, {
        ...buildEventStream({ id }),
        ...changes,
        id,
        created_at: mockDates.created,
        modified_at: mockDates.modified,
      });
      return response(201).json(eventStream);
    }),
    eda.patch('/api/eda/v1/event-streams/{id}/', async ({ params, request, response }) => {
      if (!db.get(edaEventStreams, params.id)) return response.untyped(notFound());
      const { changes, error } = resolveRefs((await request.json()) ?? {});
      if (error) return response.untyped(HttpResponse.json(error, { status: 400 }));
      return response(200).json(db.update<EdaEventStream>(edaEventStreams, params.id, changes)!);
    }),
    // Activations whose source mappings use this stream. This filters by
    // activation.event_streams, so seeds must keep event_streams and
    // source_mappings consistent.
    eda.get('/api/eda/v1/event-streams/{id}/activations/', ({ params, request, response }) => {
      const id = Number(params.id);
      if (!db.get(edaEventStreams, id)) return response.untyped(notFound());
      const activations = db
        .all<EdaActivation & { id: number }>(collections.edaActivations)
        .filter((activation) => activation.event_streams?.some((stream) => stream.id === id));
      return response(200).json(db.paginate(activations, new URL(request.url)));
    }),
    ...restCollection(db, {
      collection: edaEventStreams,
      path: '/api/eda/v1/event-streams/',
      methods: ['list', 'retrieve', 'destroy'],
      // EDA filters names by case-insensitive prefix.
      filterLookups: { name: 'name__istartswith' },
    }),
  ];
}
