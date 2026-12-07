import { http, HttpResponse, type AnyHandler } from 'msw';
import type { MockDb } from '../db';
import type { EdaCredential, EdaCredentialType } from '../factories';
import { buildCustomEdaCredentialType } from '../factories/eda-credential-types';
import { eda, notFound } from '../http';
import { collections } from './resources';

/**
 * Write handlers for EDA credential types, and the credential list filtered by
 * type that the credential type Credentials tab requests. List and retrieve
 * come from the shared `restCollection` in `resources.ts`.
 */
export function credentialTypeHandlers(db: MockDb): AnyHandler[] {
  return [
    // The API stores only the writable fields; a new type is custom (not managed).
    eda.post('/api/eda/v1/credential-types/', async ({ request, response }) => {
      const body = await request.json();
      const id = db.allocateId();
      const credentialType = db.insert<EdaCredentialType>(
        collections.edaCredentialTypes,
        buildCustomEdaCredentialType({
          id,
          name: body.name,
          description: body.description ?? '',
          inputs: body.inputs,
          injectors: body.injectors,
        })
      );
      return response(201).json(credentialType);
    }),
    // The edit form sends the whole record back; only writable fields change.
    eda.patch('/api/eda/v1/credential-types/{id}/', async ({ params, request, response }) => {
      const { name, description, inputs, injectors } = (await request.json()) ?? {};
      const changes = Object.fromEntries(
        Object.entries({ name, description, inputs, injectors }).filter(
          ([, value]) => value !== undefined
        )
      );
      const credentialType = db.update<EdaCredentialType>(
        collections.edaCredentialTypes,
        params.id,
        changes
      );
      return credentialType ? response(200).json(credentialType) : response.untyped(notFound());
    }),
    eda.delete('/api/eda/v1/credential-types/{id}/', ({ params, response }) =>
      db.remove(collections.edaCredentialTypes, params.id)
        ? response(204).empty()
        : response.untyped(notFound())
    ),
    // `credential_type_id` filters on the nested `credential_type.id`, which the
    // store cannot apply. Other credential lists fall through to resources.ts.
    http.get('/api/eda/v1/eda-credentials/', ({ request }) => {
      const url = new URL(request.url);
      const typeId = url.searchParams.get('credential_type_id');
      if (typeId === null) return undefined;
      url.searchParams.delete('credential_type_id');
      const name = url.searchParams.get('name');
      if (name !== null) {
        // EDA filters names by case-insensitive prefix.
        url.searchParams.delete('name');
        url.searchParams.set('name__istartswith', name);
      }
      const credentials = db
        .all<EdaCredential>(collections.edaCredentials)
        .filter((credential) => String(credential.credential_type?.id) === typeId);
      return HttpResponse.json(db.paginate(credentials, url));
    }),
  ];
}
