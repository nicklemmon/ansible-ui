import { http, HttpResponse, type AnyHandler } from 'msw';
import type { MockDb } from '../db';
import type { EdaCredential } from '../factories';
import {
  buildEdaCredentialInputSource,
  type EdaCredentialInputSource,
} from '../factories/eda-credential-linking';
import { restCollection } from '../http';

export const credentialLinkingCollections = {
  edaCredentialInputSources: 'eda.credential_input_sources',
} as const;

const credentialsCollection = 'eda.credentials';

/**
 * Handlers for linking credential fields to external secret management
 * credentials. Register them before the EDA credential handlers: the list
 * handler here only answers requests that filter by `credential_type__kind`.
 */
export function credentialLinkingHandlers(db: MockDb): AnyHandler[] {
  return [
    // The secret management picker lists `?credential_type__kind=external`, a
    // related-field lookup MockDb cannot apply. Other list requests fall through.
    http.get('/api/eda/v1/eda-credentials/', ({ request }) => {
      const url = new URL(request.url);
      const kind = url.searchParams.get('credential_type__kind');
      if (kind === null) return undefined;
      url.searchParams.delete('credential_type__kind');
      const name = url.searchParams.get('name');
      url.searchParams.delete('name');
      const credentials = db
        .all<EdaCredential>(credentialsCollection)
        .filter((credential) => credential.credential_type?.kind === kind)
        // EDA filters names by case-insensitive prefix.
        .filter(
          (credential) =>
            name === null || credential.name.toLowerCase().startsWith(name.toLowerCase())
        );
      return HttpResponse.json(db.paginate(credentials, url));
    }),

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
