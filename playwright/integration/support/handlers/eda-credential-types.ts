import { HttpResponse, type AnyHandler } from 'msw';
import type { MockDb } from '../db';
import type { EdaCredential, EdaCredentialType } from '../factories';
import { buildCustomEdaCredentialType } from '../factories/eda-credential-types';
import { eda, notFound } from '../http';
import { collections } from './resources';

/**
 * Write handlers for EDA credential types. List and retrieve come from the
 * shared `restCollection` in `resources.ts`, as does the credential list the
 * Credentials tab requests (`credential_type_id` maps to `credential_type__id`).
 *
 * Like the API, managed types reject edits and deletes with 403, and a type that
 * credentials still use rejects deletes with 409.
 */
const managedError = () =>
  HttpResponse.json({ detail: 'Managed credential types cannot be modified.' }, { status: 403 });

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
      const existing = db.get<EdaCredentialType>(collections.edaCredentialTypes, params.id);
      if (!existing) return response.untyped(notFound());
      if (existing.managed) return response.untyped(managedError());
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
      return response(200).json(credentialType!);
    }),
    eda.delete('/api/eda/v1/credential-types/{id}/', ({ params, response }) => {
      const existing = db.get<EdaCredentialType>(collections.edaCredentialTypes, params.id);
      if (!existing) return response.untyped(notFound());
      if (existing.managed) return response.untyped(managedError());
      const inUse = db
        .all<EdaCredential>(collections.edaCredentials)
        .some((credential) => String(credential.credential_type?.id) === String(existing.id));
      if (inUse) {
        return response.untyped(
          HttpResponse.json(
            { detail: 'Credential type is referenced by credentials and cannot be deleted.' },
            { status: 409 }
          )
        );
      }
      db.remove(collections.edaCredentialTypes, params.id);
      return response(204).empty();
    }),
  ];
}
