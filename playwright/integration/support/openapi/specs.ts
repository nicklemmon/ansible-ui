import { readFileSync } from 'node:fs';
import path from 'node:path';
import converter from 'swagger2openapi';

/**
 * Backend services whose OpenAPI contracts back the MSW integration layer.
 *
 * Each source spec is committed by its product workspace. The loader converts
 * it to OpenAPI 3 when needed and rewrites its paths to the absolute URLs the
 * platform UI calls, so typed handlers and runtime validation use one path
 * vocabulary.
 */
export type OpenApiService = 'controller' | 'eda' | 'hub';

interface ServiceSource {
  /** Spec path relative to the repository root. */
  file: string;
  /** Maps a spec path to the URL the platform UI requests. */
  toAppPath: (specPath: string) => string;
  /** Documented corrections for known differences between the spec and the API. */
  patch?: (document: OpenApiDocument) => void;
}

const repoRoot = path.resolve(import.meta.dirname, '../../../..');

export const openApiServices: Record<OpenApiService, ServiceSource> = {
  controller: {
    file: 'frontend/awx/interfaces/generated-from-swagger/swagger.json',
    toAppPath: (specPath) => specPath.replace(/^\/api\/\{version\}\//, '/api/controller/v2/'),
    patch: (document) => widenAwxObjectFields(document),
  },
  eda: {
    file: 'frontend/eda/interfaces/generated/openapi.json',
    toAppPath: (specPath) => `/api/eda/v1${specPath}`,
    patch: (document) => {
      addEdaMissingFields(document);
      addEdaMissingOperations(document);
    },
  },
  hub: {
    file: 'frontend/hub/interfaces/swagger.json',
    toAppPath: (specPath) => specPath.replace(/^\/api\//, '/api/galaxy/'),
  },
};

export interface OpenApiDocument {
  openapi: string;
  paths: Record<string, Record<string, unknown>>;
  components?: Record<string, unknown>;
  [key: string]: unknown;
}

const cache = new Map<OpenApiService, Promise<OpenApiDocument>>();

/** Loads a service spec as OpenAPI 3 with app-absolute paths. Cached per process. */
export function loadOpenApiSpec(service: OpenApiService): Promise<OpenApiDocument> {
  let spec = cache.get(service);
  if (!spec) {
    spec = normalize(service);
    cache.set(service, spec);
  }
  return spec;
}

async function normalize(service: OpenApiService): Promise<OpenApiDocument> {
  const source = openApiServices[service];
  const raw = JSON.parse(readFileSync(path.join(repoRoot, source.file), 'utf8')) as Record<
    string,
    unknown
  >;
  const document =
    'swagger' in raw
      ? ((await converter.convertObj(raw, { patch: true, warnOnly: true }))
          .openapi as OpenApiDocument)
      : (raw as OpenApiDocument);

  const paths: OpenApiDocument['paths'] = {};
  for (const [specPath, item] of Object.entries(document.paths)) {
    paths[source.toAppPath(specPath)] = item;
  }
  const normalized = { ...document, servers: [{ url: '/' }], paths };
  source.patch?.(normalized);
  return normalized;
}

type SchemaObject = {
  type?: string;
  properties?: Record<string, SchemaObject>;
  [key: string]: unknown;
};

/** Pull policy values; the API reports their labels as OPTIONS choices. */
const edaPullPolicy: SchemaObject = { type: 'string', enum: ['always', 'missing', 'never'] };

/**
 * The committed EDA spec predates fields that the API returns and the UI
 * reads (`frontend/eda/interfaces/EdaProject.ts` and
 * `EdaRulebookActivation.ts`): project sync options, the activation
 * restart-on-project-update flag, and the decision environment pull policy
 * (`EdaDecisionEnvironment.ts`). Add exactly those properties, optional, so
 * fixtures can carry them and their types are still enforced.
 */
const edaMissingFields: Record<string, Record<string, SchemaObject>> = {
  Project: {
    update_revision_on_launch: { type: 'boolean' },
    scm_update_cache_timeout: { type: 'integer' },
  },
  ProjectRead: {
    update_revision_on_launch: { type: 'boolean' },
    scm_update_cache_timeout: { type: 'integer' },
    last_synced_at: { type: 'string', format: 'date-time', nullable: true, readOnly: true },
  },
  ActivationList: {
    restart_on_project_update: { type: 'boolean' },
    enable_persistence: { type: 'boolean' },
    rule_engine_credential_id: { type: 'integer', nullable: true },
  },
  ActivationRead: {
    restart_on_project_update: { type: 'boolean' },
    enable_persistence: { type: 'boolean' },
    rule_engine_credential_id: { type: 'integer', nullable: true },
    rule_engine_credential: {
      allOf: [{ $ref: '#/components/schemas/EdaCredential' }],
      nullable: true,
    },
  },
  ActivationCreate: {
    restart_on_project_update: { type: 'boolean' },
    enable_persistence: { type: 'boolean' },
    rule_engine_credential_id: { type: 'integer', nullable: true },
  },
  DecisionEnvironment: { pull_policy: edaPullPolicy },
  DecisionEnvironmentRead: { pull_policy: edaPullPolicy },
  DecisionEnvironmentCreate: { pull_policy: edaPullPolicy },
  PatchedDecisionEnvironmentCreate: { pull_policy: edaPullPolicy },
};

/**
 * Fields the generator typed as strings because the serializer computes them,
 * but that the API returns as objects. `EventStreamOut.organization` is an
 * organization reference (`OrganizationRef` in `frontend/eda/interfaces/generated/eda-api.ts`).
 */
const edaObjectFields: Record<string, Record<string, SchemaObject>> = {
  EventStreamOut: {
    organization: { allOf: [{ $ref: '#/components/schemas/OrganizationRef' }], readOnly: true },
  },
};

/**
 * Activation operations the API serves and the UI calls, but the committed
 * EDA spec omits: editing an activation (`PATCH /activations/{id}/`, used by
 * the edit form) and duplicating it (`POST /activations/{id}/copy/`). Both
 * return the activation detail. Also the resource User Access tab's list
 * (`GET /role_user_access/{model_name}/{pk}/`, `ResourceUserAccess.tsx`): users
 * with a role on one object, each with the roles they hold on it.
 */
const edaMissingOperations: Record<string, Record<string, unknown>> = {
  '/api/eda/v1/activations/{id}/': {
    patch: {
      operationId: 'activations_partial_update',
      parameters: [{ in: 'path', name: 'id', schema: { type: 'integer' }, required: true }],
      requestBody: {
        content: {
          'application/json': {
            schema: { $ref: '#/components/schemas/PatchedActivationCreate' },
          },
        },
      },
      responses: {
        '200': {
          description: 'Return the updated activation.',
          content: {
            'application/json': { schema: { $ref: '#/components/schemas/ActivationRead' } },
          },
        },
      },
    },
  },
  '/api/eda/v1/role_user_access/{model_name}/{pk}/': {
    get: {
      operationId: 'role_user_access_list',
      parameters: [
        { in: 'path', name: 'model_name', schema: { type: 'string' }, required: true },
        { in: 'path', name: 'pk', schema: { type: 'string' }, required: true },
        { in: 'query', name: 'page', schema: { type: 'integer' } },
        { in: 'query', name: 'page_size', schema: { type: 'integer' } },
      ],
      responses: {
        '200': {
          description: 'Users with a role on the object.',
          content: {
            'application/json': {
              schema: { $ref: '#/components/schemas/PaginatedRoleUserAccessList' },
            },
          },
        },
      },
    },
  },
  '/api/eda/v1/activations/{id}/copy/': {
    post: {
      operationId: 'activations_copy_create',
      parameters: [{ in: 'path', name: 'id', schema: { type: 'integer' }, required: true }],
      requestBody: {
        content: {
          'application/json': {
            schema: {
              type: 'object',
              properties: { name: { type: 'string' } },
              required: ['name'],
            },
          },
        },
      },
      responses: {
        '201': {
          description: 'Return the duplicated activation.',
          content: {
            'application/json': { schema: { $ref: '#/components/schemas/ActivationRead' } },
          },
        },
      },
    },
  },
};

/**
 * Schemas for the operations above. `RoleUserAccess` describes the fields the
 * UI declares (`frontend/common/access/interfaces/UserRoleAccess.ts`); the ones
 * the User Access tab does not need to render a row are optional.
 */
const edaMissingSchemas: Record<string, SchemaObject> = {
  RoleUserAccess: {
    type: 'object',
    properties: {
      id: { type: 'integer', readOnly: true },
      url: { type: 'string' },
      related: {
        type: 'object',
        // The "Manage roles" row action reads the model, object, and user
        // ansible_id from the last segments of `details`.
        properties: { details: { type: 'string' } },
      },
      username: { type: 'string' },
      first_name: { type: 'string' },
      last_name: { type: 'string' },
      is_superuser: { type: 'boolean' },
      object_role_assignments: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            id: { type: 'integer' },
            type: { type: 'string' },
            role_definition: {
              type: 'object',
              properties: {
                id: { type: 'integer' },
                name: { type: 'string' },
                url: { type: 'string' },
              },
              required: ['name'],
            },
          },
          required: ['role_definition'],
        },
      },
    },
    required: [
      'id',
      'username',
      'first_name',
      'last_name',
      'is_superuser',
      'object_role_assignments',
    ],
  },
  PaginatedRoleUserAccessList: {
    type: 'object',
    properties: {
      count: { type: 'integer' },
      next: { type: 'string', nullable: true },
      previous: { type: 'string', nullable: true },
      page_size: { type: 'integer', nullable: true },
      page: { type: 'integer', nullable: true },
      results: { type: 'array', items: { $ref: '#/components/schemas/RoleUserAccess' } },
    },
    required: ['count', 'results'],
  },
};

function addEdaMissingOperations(document: OpenApiDocument) {
  // A partial update takes any subset of the create fields, so its body is
  // `ActivationCreate` without the required list.
  const schemas = (document.components?.schemas ?? {}) as Record<string, SchemaObject>;
  if (!schemas.ActivationCreate) throw new Error('EDA spec has no ActivationCreate schema');
  if (schemas.PatchedActivationCreate) {
    throw new Error('EDA spec already defines PatchedActivationCreate; remove the patch');
  }
  const { required: _required, ...patchedActivationCreate } = schemas.ActivationCreate;
  schemas.PatchedActivationCreate = patchedActivationCreate;
  for (const [name, schema] of Object.entries(edaMissingSchemas)) {
    if (schemas[name]) throw new Error(`EDA spec already defines ${name}; remove the patch`);
    schemas[name] = schema;
  }
  for (const [specPath, operations] of Object.entries(edaMissingOperations)) {
    const item = (document.paths[specPath] ??= {});
    for (const [method, operation] of Object.entries(operations)) {
      if (method in item) {
        throw new Error(
          `EDA spec already defines ${method.toUpperCase()} ${specPath}; remove the patch`
        );
      }
      item[method] = operation;
    }
  }
}

function addEdaMissingFields(document: OpenApiDocument) {
  const schemas = (document.components?.schemas ?? {}) as Record<string, SchemaObject>;
  for (const [name, fields] of Object.entries(edaObjectFields)) {
    for (const [field, property] of Object.entries(fields)) {
      const current = schemas[name]?.properties?.[field];
      if (current?.type !== 'string') {
        throw new Error(`EDA spec no longer types ${name}.${field} as a string; remove the patch`);
      }
      schemas[name].properties![field] = property;
    }
  }
  for (const [name, fields] of Object.entries(edaMissingFields)) {
    const schema = schemas[name];
    if (!schema?.properties) throw new Error(`EDA spec has no ${name} schema to patch`);
    for (const [field, property] of Object.entries(fields)) {
      if (field in schema.properties) {
        throw new Error(`EDA spec already defines ${name}.${field}; remove the patch`);
      }
      schema.properties[field] = property;
    }
  }
}

/**
 * AWX serializers describe `related` and `summary_fields` as strings in the
 * generated swagger, but the API returns objects. Widen exactly those
 * properties so fixtures can carry realistic data; everything else in the
 * schema stays enforced.
 */
function widenAwxObjectFields(document: OpenApiDocument) {
  const schemas = (document.components?.schemas ?? {}) as Record<string, SchemaObject>;
  for (const schema of Object.values(schemas)) {
    for (const field of ['related', 'summary_fields']) {
      const property = schema.properties?.[field];
      if (property?.type === 'string') {
        schema.properties![field] = {
          type: 'object',
          additionalProperties: true,
          readOnly: property.readOnly,
        };
      }
    }
  }
}
