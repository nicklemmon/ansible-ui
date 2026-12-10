import { http, HttpResponse, type AnyHandler } from 'msw';
import type { MockDb } from '../db';
import {
  buildControllerCredential,
  buildControllerCredentialInputSource,
  buildCustomControllerCredentialType,
  type ControllerCredential,
  type ControllerCredentialInputSource,
  type ControllerCredentialType,
  type CredentialInputField,
  credentialTypeFields,
} from '../factories/controller-credentials';
import type { ControllerOrganization } from '../factories';
import { controller, notFound, restCollection } from '../http';
import { collections } from './resources';

/** OPTIONS metadata: the list filters are built from the filterable `GET` fields. */
const filterableString = (label: string) => ({ type: 'string', label, filterable: true });
const listOptions = (fields: Record<string, unknown>) => ({
  actions: { GET: fields, POST: {}, PUT: {}, PATCH: {} },
});

/**
 * OPTIONS metadata with the filterable list fields, so the list toolbars and the
 * credential type and external credential pickers render their filters. The
 * bootstrap OPTIONS handler answers every path first, so register this with
 * `test.use({ handlers: [credentialOptionsHandler] })`. OPTIONS responses are
 * not contract-validated, so this uses plain msw `http`.
 */
export const credentialOptionsHandler = http.options(
  /\/api\/controller\/v2\/(credentials|credential_types)\/$/,
  ({ request }) => {
    const isCredentials = new URL(request.url).pathname.endsWith('/credentials/');
    return HttpResponse.json(
      listOptions({
        name: filterableString('Name'),
        description: filterableString('Description'),
        ...(isCredentials
          ? { credential_type: { type: 'id', label: 'Credential Type', filterable: true } }
          : {}),
      })
    );
  }
);

/**
 * AWX's `search` parameter matches any of a resource's search fields; for
 * credentials and credential types those are the name and description.
 */
function withSearch(url: URL) {
  const search = url.searchParams.get('search');
  url.searchParams.delete('search');
  if (search) {
    url.searchParams.set('or__name__icontains', search);
    url.searchParams.set('or__description__icontains', search);
  }
  return url;
}

const permissionDenied = (detail: string) => HttpResponse.json({ detail }, { status: 403 });

/** Returns credential inputs as the API does: secret values are replaced with `$encrypted$`. */
function maskSecrets(
  type: ControllerCredentialType | undefined,
  inputs: object
): ControllerCredential['inputs'] {
  const fields = ((type?.inputs as { fields?: CredentialInputField[] } | undefined)?.fields ??
    []) as CredentialInputField[];
  const secrets = new Set(fields.filter((field) => field.secret).map((field) => field.id));
  return Object.fromEntries(
    Object.entries(inputs).map(([key, value]) => [
      key,
      secrets.has(key) && value !== '' && value !== 'ASK' ? '$encrypted$' : value,
    ])
  ) as ControllerCredential['inputs'];
}

/**
 * Handlers for Controller credentials, credential types, and credential input
 * sources (external secret lookups). Writes take ids and store the summary
 * fields the API derives, so a page reloads with the change.
 *
 * The API rejects edits and deletes of managed credential types, and deletes of
 * types that credentials use, with 403. It also rejects input changes to a type
 * in use; that rule stays covered by the live suite.
 */
export function controllerCredentialHandlers(db: MockDb): AnyHandler[] {
  const { controllerCredentials, controllerCredentialTypes, controllerCredentialInputSources } =
    collections;
  const getType = (id: unknown) =>
    typeof id === 'number' || typeof id === 'string'
      ? db.get<ControllerCredentialType>(controllerCredentialTypes, id)
      : undefined;

  /** The stored fields of a credential the API derives from its type and organization. */
  const derived = (
    credential: Pick<ControllerCredential, 'id' | 'credential_type'> & {
      organization?: number | null;
    }
  ) => {
    const type = getType(credential.credential_type);
    const base = buildControllerCredential({ id: credential.id }, type);
    const organization =
      credential.organization === null || credential.organization === undefined
        ? undefined
        : db.get<ControllerOrganization>(
            collections.controllerOrganizations,
            credential.organization
          );
    return {
      type,
      fields: {
        ...credentialTypeFields(type),
        summary_fields: {
          ...base.summary_fields,
          organization: organization && {
            id: organization.id,
            name: organization.name,
            description: organization.description ?? '',
          },
        },
      },
    };
  };

  return [
    // The credential form reads the OIDC workload identity flag; all flags are off.
    controller.get('/api/controller/v2/feature_flags_state/', ({ response }) =>
      response(200).json({ FEATURE_OIDC_WORKLOAD_IDENTITY_ENABLED: false })
    ),

    // Credential types: the create form sends kind `cloud`; the API stores only
    // the writable fields, and a new type is custom (not managed).
    controller.post('/api/controller/v2/credential_types/', async ({ request, response }) => {
      const body = await request.json();
      const credentialType = db.insert<ControllerCredentialType>(
        controllerCredentialTypes,
        buildCustomControllerCredentialType({
          id: db.allocateId(),
          name: body.name,
          description: body.description ?? '',
          kind: body.kind,
          inputs: body.inputs ?? {},
          injectors: body.injectors ?? {},
        })
      );
      return response(201).json(credentialType);
    }),
    // The edit form sends the whole record back; only writable fields change.
    controller.patch(
      '/api/controller/v2/credential_types/{id}/',
      async ({ params, request, response }) => {
        const existing = getType(params.id);
        if (!existing) return response.untyped(notFound());
        if (existing.managed) {
          return response.untyped(permissionDenied('Managed credential types cannot be modified.'));
        }
        const { name, description, inputs, injectors } = await request.json();
        const changes = Object.fromEntries(
          Object.entries({ name, description, inputs, injectors }).filter(
            ([, value]) => value !== undefined
          )
        );
        const credentialType = db.update<ControllerCredentialType>(
          controllerCredentialTypes,
          params.id,
          changes
        );
        return response(200).json(credentialType!);
      }
    ),
    controller.delete('/api/controller/v2/credential_types/{id}/', ({ params, response }) => {
      const existing = getType(params.id);
      if (!existing) return response.untyped(notFound());
      if (existing.managed) {
        return response.untyped(permissionDenied('Managed credential types cannot be deleted.'));
      }
      const inUse = db
        .all<ControllerCredential>(controllerCredentials)
        .some((credential) => String(credential.credential_type) === String(existing.id));
      if (inUse) {
        return response.untyped(
          permissionDenied('Credential types that are in use cannot be deleted.')
        );
      }
      db.remove(controllerCredentialTypes, params.id);
      return response(204).empty();
    }),
    controller.get(
      '/api/controller/v2/credential_types/{id}/credentials/',
      ({ params, request, response }) =>
        response(200).json(
          db.paginate(
            db
              .all<ControllerCredential>(controllerCredentials)
              .filter((credential) => String(credential.credential_type) === params.id),
            new URL(request.url)
          )
        )
    ),
    // Testing an external credential asks the secret backend for a value. The
    // mock accepts every test; a spec overrides it to simulate a failure.
    controller.post('/api/controller/v2/credential_types/{id}/test/', ({ response }) =>
      response(202).json({})
    ),
    controller.get('/api/controller/v2/credential_types/', ({ request, response }) =>
      response(200).json(
        db.list<ControllerCredentialType>(
          controllerCredentialTypes,
          withSearch(new URL(request.url))
        )
      )
    ),
    ...restCollection(db, {
      collection: controllerCredentialTypes,
      path: '/api/controller/v2/credential_types/',
      methods: ['retrieve'],
    }),

    // Credentials: `credential_type__kind` (the external credential picker)
    // follows the type, which a credential only holds as an id.
    controller.get('/api/controller/v2/credentials/', ({ request, response }) => {
      const url = withSearch(new URL(request.url));
      const kind = url.searchParams.get('credential_type__kind');
      url.searchParams.delete('credential_type__kind');
      const credentials = db
        .all<ControllerCredential>(controllerCredentials)
        .filter(
          (credential) => kind === null || getType(credential.credential_type)?.kind === kind
        );
      return response(200).json(db.paginate(credentials, url));
    }),
    // Secret inputs are stored masked, so a test asserts the raw value on the request body.
    controller.post('/api/controller/v2/credentials/', async ({ request, response }) => {
      const body = await request.json();
      const id = db.allocateId();
      const { type, fields } = derived({ ...body, id });
      if (!type) {
        return response.untyped(
          HttpResponse.json({ credential_type: ['Invalid credential type.'] }, { status: 400 })
        );
      }
      const credential = db.insert<ControllerCredential>(controllerCredentials, {
        ...buildControllerCredential({ id }, type),
        ...fields,
        name: body.name,
        description: body.description ?? '',
        organization: body.organization ?? null,
        inputs: maskSecrets(type, body.inputs ?? {}),
      });
      return response(201).json(credential);
    }),
    controller.patch(
      '/api/controller/v2/credentials/{id}/',
      async ({ params, request, response }) => {
        const existing = db.get<ControllerCredential>(controllerCredentials, params.id);
        if (!existing) return response.untyped(notFound());
        const body = await request.json();
        const merged = { ...existing, ...body, id: existing.id };
        const { type, fields } = derived(merged);
        const credential = db.update<ControllerCredential>(controllerCredentials, params.id, {
          ...fields,
          name: merged.name,
          description: merged.description ?? '',
          organization: merged.organization ?? null,
          credential_type: merged.credential_type,
          // Secret inputs sent back as `$encrypted$` keep their stored value.
          inputs: maskSecrets(type, merged.inputs ?? {}),
        });
        return response(200).json(credential!);
      }
    ),
    controller.post(
      '/api/controller/v2/credentials/{id}/copy/',
      async ({ params, request, response }) => {
        const existing = db.get<ControllerCredential>(controllerCredentials, params.id);
        if (!existing) return response.untyped(notFound());
        const { name } = await request.json();
        const id = db.allocateId();
        const copy = db.insert<ControllerCredential>(controllerCredentials, {
          ...existing,
          id,
          name,
          url: `/api/controller/v2/credentials/${id}/`,
        });
        // The API returns the new credential; the spec documents only its name.
        return response(201).json({ ...copy, name });
      }
    ),
    controller.post('/api/controller/v2/credentials/{id}/test/', ({ response }) =>
      response(202).json({})
    ),
    controller.get(
      '/api/controller/v2/credentials/{id}/input_sources/',
      ({ params, request, response }) =>
        response(200).json(
          db.paginate(
            db
              .all<ControllerCredentialInputSource>(controllerCredentialInputSources)
              .filter((source) => String(source.target_credential) === params.id),
            new URL(request.url)
          )
        )
    ),
    ...restCollection(db, {
      collection: controllerCredentials,
      path: '/api/controller/v2/credentials/',
      methods: ['retrieve', 'destroy'],
    }),

    // Input sources link a credential field to an external credential. The API
    // adds both credentials to the summary fields; the details page labels the
    // linked field with the source credential.
    controller.post(
      '/api/controller/v2/credential_input_sources/',
      async ({ request, response }) => {
        const body = await request.json();
        const summary = (credentialId: number | null) => {
          const credential =
            credentialId === null
              ? undefined
              : db.get<ControllerCredential>(controllerCredentials, credentialId);
          return credential
            ? {
                id: credential.id,
                name: credential.name,
                description: credential.description ?? '',
                kind: credential.kind,
                cloud: credential.cloud,
                credential_type_id: credential.credential_type,
              }
            : undefined;
        };
        const inputSource = db.insert<ControllerCredentialInputSource>(
          controllerCredentialInputSources,
          buildControllerCredentialInputSource({
            id: db.allocateId(),
            input_field_name: body.input_field_name,
            metadata: body.metadata ?? {},
            source_credential: body.source_credential,
            target_credential: body.target_credential,
            summary_fields: {
              source_credential: summary(body.source_credential),
              target_credential: summary(body.target_credential),
            },
          })
        );
        return response(201).json(inputSource);
      }
    ),
    ...restCollection(db, {
      collection: controllerCredentialInputSources,
      path: '/api/controller/v2/credential_input_sources/',
      methods: ['list', 'retrieve', 'destroy'],
    }),
  ];
}
