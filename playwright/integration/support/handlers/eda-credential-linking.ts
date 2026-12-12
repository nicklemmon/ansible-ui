import { http, HttpResponse, type AnyHandler } from 'msw';
import type { MockDb } from '../db';
import {
  buildEdaCredentialInputSource,
  type EdaCredentialInputSource,
} from '../factories/eda-credential-linking';
import { restCollection } from '../http';

export const credentialLinkingCollections = {
  edaCredentialInputSources: 'eda.credential_input_sources',
} as const;

/**
 * Handlers for linking credential fields to external secret management
 * credentials. The secret management picker's `?credential_type__kind=external`
 * list is served by the shared credentials collection, since MockDb follows
 * related-field lookups.
 */
export function credentialLinkingHandlers(db: MockDb): AnyHandler[] {
  return [
    // Not in the committed EDA spec (see `undocumentedServicePaths`), so unvalidated.
    ...restCollection(db, {
      collection: credentialLinkingCollections.edaCredentialInputSources,
      path: '/api/eda/v1/credential-input-sources/',
      methods: ['list', 'create', 'retrieve', 'destroy'],
      create: (body, id) =>
        ({ ...buildEdaCredentialInputSource({ id }), ...body, id }) as EdaCredentialInputSource,
    }),

    // Testing an external credential asks the secret backend for a value. The
    // mock accepts every test; a spec overrides it to simulate a failure.
    http.post(
      '/api/eda/v1/credential-types/:id/test/',
      () => new HttpResponse(null, { status: 202 })
    ),
    http.post(
      '/api/eda/v1/eda-credentials/:id/test/',
      () => new HttpResponse(null, { status: 202 })
    ),
  ];
}
