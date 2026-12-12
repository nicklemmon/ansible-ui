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
    patch: (document) => {
      widenAwxObjectFields(document);
      allowAwxBlankChoices(document);
      relaxAwxSettingsRequired(document);
      fixAwxCredentialFields(document);
      addAwxCredentialTestStatus(document);
      addAwxFeatureFlagsState(document);
      patchAwxScheduleContracts(document);
      addAwxAttachDetachResponses(document);
      widenAwxHostFactsResponse(document);
      patchAwxInventoryApi(document);
    },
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
    patch: patchHubContracts,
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

const awxPaginated = (ref: string): SchemaObject => ({
  type: 'object',
  required: ['count', 'results'],
  properties: {
    count: { type: 'integer' },
    next: { type: 'string', format: 'uri', nullable: true },
    previous: { type: 'string', format: 'uri', nullable: true },
    results: { type: 'array', items: { $ref: `#/components/schemas/${ref}` } },
  },
});

const awxIdParameter = { in: 'path', name: 'id', schema: { type: 'string' }, required: true };

const awxJson = (ref: string, description: string) => ({
  description,
  content: { 'application/json': { schema: { $ref: `#/components/schemas/${ref}` } } },
});

const awxJsonBody = (ref: string) => ({
  content: { 'application/json': { schema: { $ref: `#/components/schemas/${ref}` } } },
});

/** Associating or disassociating an existing object by id answers 204 with no body. */
const awxAssociated = { description: 'The object was associated or disassociated.' };

/**
 * Constructed inventories (`awx/api/views/inventory.py`, `ConstructedInventorySerializer`):
 * inventories of kind `constructed` with the settings of their generated
 * inventory source. The UI creates and edits them through
 * `/constructed_inventories/` and orders their input inventories through
 * `/inventories/{id}/input_inventories/` (`InventoryForm.tsx`). The committed
 * swagger predates both.
 */
const awxMissingInventoryOperations: Record<string, Record<string, unknown>> = {
  '/api/controller/v2/constructed_inventories/': {
    get: {
      operationId: 'api_constructed_inventories_list',
      responses: {
        '200': {
          description: '',
          content: { 'application/json': { schema: awxPaginated('ConstructedInventory') } },
        },
      },
    },
    post: {
      operationId: 'api_constructed_inventories_create',
      requestBody: awxJsonBody('ConstructedInventory'),
      responses: { '201': awxJson('ConstructedInventory', '') },
    },
  },
  '/api/controller/v2/constructed_inventories/{id}/': {
    parameters: [awxIdParameter],
    get: {
      operationId: 'api_constructed_inventories_read',
      responses: { '200': awxJson('ConstructedInventory', '') },
    },
    patch: {
      operationId: 'api_constructed_inventories_partial_update',
      requestBody: awxJsonBody('ConstructedInventory'),
      responses: { '200': awxJson('ConstructedInventory', '') },
    },
  },
  '/api/controller/v2/inventories/{id}/input_inventories/': {
    parameters: [awxIdParameter],
    get: {
      operationId: 'api_inventories_input_inventories_list',
      responses: {
        '200': {
          description: '',
          content: { 'application/json': { schema: awxPaginated('Inventory') } },
        },
      },
    },
    post: {
      operationId: 'api_inventories_input_inventories_create',
      requestBody: {
        content: {
          'application/json': {
            schema: {
              type: 'object',
              properties: { id: { type: 'integer' }, disassociate: { type: 'boolean' } },
              required: ['id'],
            },
          },
        },
      },
      responses: { '204': awxAssociated },
    },
  },
};

/**
 * Sublist endpoints the inventory and organization pages associate existing
 * objects through.
 * The swagger documents only the 201 of creating a new related object.
 */
const awxAssociationPaths = [
  '/api/controller/v2/inventories/{id}/instance_groups/',
  '/api/controller/v2/inventories/{id}/labels/',
  '/api/controller/v2/inventory_sources/{id}/notification_templates_started/',
  '/api/controller/v2/inventory_sources/{id}/notification_templates_success/',
  '/api/controller/v2/inventory_sources/{id}/notification_templates_error/',
  '/api/controller/v2/organizations/{id}/notification_templates_started/',
  '/api/controller/v2/organizations/{id}/notification_templates_success/',
  '/api/controller/v2/organizations/{id}/notification_templates_error/',
  '/api/controller/v2/organizations/{id}/notification_templates_approvals/',
];

/**
 * Inventory API corrections, each checked so the patch fails once the
 * committed swagger catches up:
 *
 * - `Inventory.kind` also takes `constructed`, and inventories carry the
 *   `opa_query_path` policy enforcement field (`InventoryDetails.tsx`).
 * - `InventorySource.source_project` is a project id, not a string.
 * - `GET /projects/{id}/inventories/` returns the inventory file paths as an
 *   array of strings (`PageFormInventoryFileSelect.tsx`), not a
 *   `ProjectInventories` object.
 * - Constructed inventory endpoints and associations (see above).
 */
function patchAwxInventoryApi(document: OpenApiDocument) {
  const schemas = (document.components?.schemas ?? {}) as Record<string, SchemaObject>;
  const inventory = schemas.Inventory?.properties;
  const source = schemas.InventorySource?.properties;
  if (!inventory || !source) throw new Error('Controller spec has no Inventory schemas to patch');

  const kind = inventory.kind as SchemaObject & { enum?: unknown[] };
  if (kind.enum?.includes('constructed')) {
    throw new Error(
      'Controller spec already defines the constructed inventory kind; remove the patch'
    );
  }
  kind.enum = [...(kind.enum ?? []), 'constructed'];
  if ('opa_query_path' in inventory) {
    throw new Error('Controller spec already defines Inventory.opa_query_path; remove the patch');
  }
  inventory.opa_query_path = { type: 'string', nullable: true };
  if (source.source_project?.type !== 'string') {
    throw new Error(
      'Controller spec no longer types InventorySource.source_project as a string; remove the patch'
    );
  }
  source.source_project = { ...source.source_project, type: 'integer' };

  if (schemas.ConstructedInventory) {
    throw new Error('Controller spec already defines ConstructedInventory; remove the patch');
  }
  schemas.ConstructedInventory = {
    ...structuredClone(schemas.Inventory),
    properties: {
      ...structuredClone(inventory),
      source_vars: { type: 'string', nullable: true },
      update_cache_timeout: { type: 'integer', minimum: 0, nullable: true },
      limit: { type: 'string', nullable: true },
      verbosity: { type: 'integer', minimum: 0, maximum: 5, nullable: true },
    },
  };

  const projectInventories = document.paths['/api/controller/v2/projects/{id}/inventories/']
    ?.get as {
    responses?: Record<string, { content?: Record<string, { schema?: SchemaObject }> }>;
  };
  const filesContent = projectInventories?.responses?.['200']?.content?.['application/json'];
  if (filesContent?.schema?.$ref !== '#/components/schemas/ProjectInventories') {
    throw new Error('Controller spec changed GET /projects/{id}/inventories/; remove the patch');
  }
  filesContent.schema = { type: 'array', items: { type: 'string' } };

  for (const specPath of awxAssociationPaths) {
    const post = document.paths[specPath]?.post as
      | { responses: Record<string, unknown> }
      | undefined;
    if (!post) throw new Error(`Controller spec has no POST ${specPath} to patch`);
    if ('204' in post.responses) {
      throw new Error(
        `Controller spec already documents 204 for POST ${specPath}; remove the patch`
      );
    }
    post.responses['204'] = awxAssociated;
  }

  for (const [specPath, operations] of Object.entries(awxMissingInventoryOperations)) {
    if (document.paths[specPath]) {
      throw new Error(`Controller spec already defines ${specPath}; remove the patch`);
    }
    document.paths[specPath] = operations;
  }
}

/**
 * Fields the AWX swagger mistypes on endpoints the schedule wizard and details
 * read. drf-yasg typed computed or JSON fields as strings, and model fields
 * that can be empty as non-null:
 *
 * - `JobTemplate.project` is the project id, an integer, as on `JobTemplate.inventory`.
 * - `Schedule.dtend` and `next_run` are null for a schedule that never ends or
 *   has no future run (`ScheduleDetails.tsx` hides them then).
 * - `GET /job_templates/{id}/launch/` (`JobLaunch`) returns `defaults` and
 *   `job_template_data` as objects, the `*_needed_to_start` lists as arrays and
 *   the flags as booleans (`frontend/awx/interfaces/LaunchConfiguration.ts`).
 */
const awxMistypedFields: Record<string, Record<string, SchemaObject>> = {
  JobTemplate: { project: { type: 'integer', nullable: true } },
  // Computed job fields in the unified jobs list (`awx/api/serializers.py`).
  UnifiedJobList: {
    unified_job_template: { type: 'integer', nullable: true, readOnly: true },
    launched_by: { type: 'object', additionalProperties: true, readOnly: true },
    elapsed: { type: 'number', readOnly: true },
    canceled_on: { type: 'string', format: 'date-time', nullable: true, readOnly: true },
    work_unit_id: { type: 'string', nullable: true, readOnly: true },
    job_explanation: { type: 'string', readOnly: true },
    controller_node: { type: 'string', readOnly: true },
  },
  // The fields an activity entry changed, keyed by field name.
  ActivityStream: { changes: { type: 'object', additionalProperties: true, readOnly: true } },
  // Instance capacity and health fields are computed numbers and flags; `errors` is '' when healthy.
  Instance: {
    consumed_capacity: { type: 'number', readOnly: true },
    percent_capacity_remaining: { type: 'number', readOnly: true },
    health_check_pending: { type: 'boolean', readOnly: true },
    errors: { type: 'string', readOnly: true },
  },
  Schedule: {
    dtend: { type: 'string', format: 'date-time', readOnly: true, nullable: true },
    next_run: { type: 'string', format: 'date-time', readOnly: true, nullable: true },
  },
  JobLaunch: {
    defaults: { type: 'object', additionalProperties: true, readOnly: true },
    job_template_data: { type: 'object', additionalProperties: true, readOnly: true },
    survey_enabled: { type: 'boolean', readOnly: true },
    credential_needed_to_start: { type: 'boolean', readOnly: true },
    inventory_needed_to_start: { type: 'boolean', readOnly: true },
    passwords_needed_to_start: { type: 'array', items: { type: 'string' }, readOnly: true },
    variables_needed_to_start: { type: 'array', items: { type: 'string' }, readOnly: true },
  },
};

/**
 * Nullable enum fields: the API returns null for launch prompts a schedule
 * does not set, but the converted spec's enums do not list null, so a null
 * fails validation.
 */
const awxNullableEnums: Record<string, string[]> = { Schedule: ['job_type', 'verbosity'] };

/**
 * Responses the AWX swagger documents with the wrong status or body:
 *
 * - `POST /schedules/preview/` answers 200 with the next occurrences in local
 *   time and UTC (`useScheduleSteps.tsx`, `ScheduleSummary.tsx`), not 201 with
 *   the posted rrule.
 * - `GET /job_templates/{id}/survey_spec/` returns the survey itself
 *   (`frontend/awx/interfaces/Survey.ts`), not a paginated list.
 *
 * `mistyped` recognizes the wrong documentation, so the patch throws once the
 * spec is fixed.
 */
type ResponsesObject = Record<
  string,
  { description?: string; content?: Record<string, { schema?: SchemaObject }> }
>;
const jsonSchema = (responses: ResponsesObject, status: string) =>
  responses[status]?.content?.['application/json']?.schema;

const awxMistypedResponses: Record<
  string,
  {
    method: string;
    status: string;
    mistyped: (responses: ResponsesObject) => boolean;
    schema: SchemaObject;
  }
> = {
  '/api/controller/v2/schedules/preview/': {
    method: 'post',
    status: '200',
    mistyped: (responses) => !responses['200'] && !!responses['201'],
    schema: {
      type: 'object',
      properties: {
        local: { type: 'array', items: { type: 'string' } },
        utc: { type: 'array', items: { type: 'string' } },
      },
      required: ['local', 'utc'],
    },
  },
  '/api/controller/v2/job_templates/{id}/survey_spec/': {
    method: 'get',
    status: '200',
    mistyped: (responses) => !!jsonSchema(responses, '200')?.properties?.count,
    schema: {
      type: 'object',
      properties: {
        name: { type: 'string' },
        description: { type: 'string' },
        spec: { type: 'array', items: { type: 'object', additionalProperties: true } },
      },
      required: ['spec'],
    },
  },
  // A project's playbooks are a list of paths (`PageFormPlaybookSelect.tsx`).
  '/api/controller/v2/projects/{id}/playbooks/': {
    method: 'get',
    status: '200',
    mistyped: (responses) => jsonSchema(responses, '200')?.type !== 'array',
    schema: { type: 'array', items: { type: 'string' } },
  },
  // An instance's peers are the receptor addresses it connects to (`InstancePeers.tsx`).
  '/api/controller/v2/instances/{id}/peers/': {
    method: 'get',
    status: '200',
    mistyped: (responses) =>
      JSON.stringify(jsonSchema(responses, '200') ?? {}).includes('Instance'),
    schema: {
      type: 'object',
      properties: {
        count: { type: 'integer' },
        next: { type: 'string', nullable: true },
        previous: { type: 'string', nullable: true },
        results: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              id: { type: 'integer' },
              address: { type: 'string' },
              port: { type: 'integer' },
              protocol: { type: 'string' },
              instance: { type: 'integer' },
              canonical: { type: 'boolean' },
              is_internal: { type: 'boolean' },
            },
            required: ['id', 'address', 'instance'],
          },
        },
      },
      required: ['count', 'results'],
    },
  },
};

function patchAwxScheduleContracts(document: OpenApiDocument) {
  const schemas = (document.components?.schemas ?? {}) as Record<string, SchemaObject>;
  for (const [name, fields] of Object.entries(awxMistypedFields)) {
    for (const [field, property] of Object.entries(fields)) {
      const current = schemas[name]?.properties?.[field];
      // Every patched field is a string in the spec; a nullable patch of a string field
      // is stale once the spec makes the field nullable.
      const stale = property.type === 'string' ? current?.nullable : false;
      if (current?.type !== 'string' || stale) {
        throw new Error(`Controller spec now types ${name}.${field} correctly; remove the patch`);
      }
      const { title, description } = current as { title?: string; description?: string };
      schemas[name].properties![field] = {
        ...(title && { title }),
        ...(description && { description }),
        ...property,
      };
    }
  }
  for (const [name, fields] of Object.entries(awxNullableEnums)) {
    for (const field of fields) {
      const property = schemas[name]?.properties?.[field] as
        | (SchemaObject & { enum?: unknown[] })
        | undefined;
      if (!property?.nullable || !property.enum || property.enum.includes(null)) {
        throw new Error(`Controller spec now allows null for ${name}.${field}; remove the patch`);
      }
      property.enum = [...property.enum, null];
    }
  }
  for (const [specPath, entry] of Object.entries(awxMistypedResponses)) {
    const operation = document.paths[specPath]?.[entry.method] as
      | { responses?: ResponsesObject }
      | undefined;
    if (!operation?.responses || !entry.mistyped(operation.responses)) {
      throw new Error(
        `Controller spec now documents ${entry.method.toUpperCase()} ${specPath}; remove the patch`
      );
    }
    operation.responses = {
      [entry.status]: {
        description: '',
        content: { 'application/json': { schema: entry.schema } },
      },
    };
  }
}

/**
 * AWX sub-lists (`SubListCreateAttachDetachAPIView`) attach an existing object
 * when the POST body is `{ id }` and detach it with `{ id, disassociate: true }`,
 * answering 204 with no body. The generated swagger documents only the 201 for
 * creating a new related object, so add the 204 to the sub-lists the UI
 * attaches to and detaches from. The patch throws once the spec documents it.
 */
const awxAttachDetachPaths = [
  '/api/controller/v2/groups/{id}/children/',
  '/api/controller/v2/groups/{id}/hosts/',
  '/api/controller/v2/hosts/{id}/groups/',
  '/api/controller/v2/inventories/{id}/groups/',
  '/api/controller/v2/instance_groups/{id}/instances/',
];

function addAwxAttachDetachResponses(document: OpenApiDocument) {
  for (const specPath of awxAttachDetachPaths) {
    const post = document.paths[specPath]?.post as
      | { responses?: Record<string, unknown> }
      | undefined;
    if (!post?.responses) throw new Error(`Controller spec has no POST ${specPath} to patch`);
    if ('204' in post.responses) {
      throw new Error(
        `Controller spec already documents 204 for POST ${specPath}; remove the patch`
      );
    }
    post.responses['204'] = { description: 'The object was attached or detached.' };
  }
}

/**
 * `GET /hosts/{id}/ansible_facts/` returns the host's facts as a free-form
 * object (`HostAnsibleFactsDetail`), but the generated swagger types it as the
 * `AnsibleFacts` serializer, which requires `name`. Type it as any object.
 */
function widenAwxHostFactsResponse(document: OpenApiDocument) {
  const specPath = '/api/controller/v2/hosts/{id}/ansible_facts/';
  const get = document.paths[specPath]?.get as
    | { responses?: Record<string, { content?: Record<string, { schema?: unknown }> }> }
    | undefined;
  const media = get?.responses?.['200']?.content?.['application/json'];
  const schema = media?.schema as { $ref?: string } | undefined;
  if (!media || schema?.$ref !== '#/components/schemas/AnsibleFacts') {
    throw new Error(
      `Controller spec no longer types GET ${specPath} as AnsibleFacts; remove the patch`
    );
  }
  media.schema = { type: 'object', additionalProperties: true };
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

/**
 * Credential and credential type serializers describe some computed fields as
 * non-null strings, but the API returns other types (`awx/api/serializers.py`):
 * `managed`, and a credential's `cloud` and `kubernetes` flags, are booleans;
 * a custom credential type has no `namespace` (null), and so a credential of
 * that type has no `kind`, which mirrors the type's namespace. The UI reads
 * `managed` to mark types read-only (`useDeleteCredentialTypes.tsx`).
 */
/**
 * Choice fields with a blank default: an execution environment's `pull` is `''`
 * until a policy is chosen (the form's "None" option), but the generated enum
 * lists only the named policies.
 */
const awxBlankChoiceFields: Record<string, string[]> = { ExecutionEnvironment: ['pull'] };

const awxCredentialSchemas = [
  'Credential',
  'CredentialSerializerCreate',
  'OrganizationCredentialSerializerCreate',
  'TeamCredentialSerializerCreate',
  'UserCredentialSerializerCreate',
];
const awxCredentialFieldFixes: Record<string, Record<string, SchemaObject>> = {
  ...Object.fromEntries(
    awxCredentialSchemas.map((name) => [
      name,
      {
        managed: { type: 'boolean', readOnly: true },
        cloud: { type: 'boolean', readOnly: true },
        kubernetes: { type: 'boolean', readOnly: true },
        kind: { type: 'string', nullable: true, readOnly: true },
      },
    ])
  ),
  // Execution environments return `managed` as a boolean too (the UI marks managed ones read-only).
  ExecutionEnvironment: { managed: { type: 'boolean', readOnly: true } },
  CredentialType: {
    managed: { type: 'boolean', readOnly: true },
    namespace: { type: 'string', nullable: true, readOnly: true },
  },
};

/**
 * `SettingSingleton` merges every settings category and marks the `system` and
 * `jobs` fields required, but `GET /settings/{category_slug}/` returns only the
 * requested category's fields (for example just the `OPA_*` fields for
 * `policyascode`), so nothing is required.
 */
function relaxAwxSettingsRequired(document: OpenApiDocument) {
  const schema = ((document.components?.schemas ?? {}) as Record<string, SchemaObject>)
    .SettingSingleton as (SchemaObject & { required?: string[] }) | undefined;
  if (!schema?.required?.length) {
    throw new Error('Controller spec no longer requires SettingSingleton fields; remove the patch');
  }
  delete schema.required;
}

function allowAwxBlankChoices(document: OpenApiDocument) {
  const schemas = (document.components?.schemas ?? {}) as Record<string, SchemaObject>;
  for (const [name, fields] of Object.entries(awxBlankChoiceFields)) {
    for (const field of fields) {
      const property = schemas[name]?.properties?.[field] as
        | (SchemaObject & { enum?: unknown[] })
        | undefined;
      if (!property?.enum || property.enum.includes('')) {
        throw new Error(`Controller spec now allows a blank ${name}.${field}; remove the patch`);
      }
      property.enum = [...property.enum, ''];
    }
  }
}

function fixAwxCredentialFields(document: OpenApiDocument) {
  const schemas = (document.components?.schemas ?? {}) as Record<string, SchemaObject>;
  for (const [name, fields] of Object.entries(awxCredentialFieldFixes)) {
    for (const [field, property] of Object.entries(fields)) {
      const current = schemas[name]?.properties?.[field];
      if (current?.type !== 'string' || current.nullable) {
        throw new Error(
          `Controller spec no longer types ${name}.${field} as a non-null string; remove the patch`
        );
      }
      schemas[name].properties![field] = { title: current.title, ...property };
    }
  }
}

/**
 * The external credential test actions (`POST /credentials/{id}/test/` and
 * `POST /credential_types/{id}/test/`, used by `CredentialsExternalTestModal`
 * and the credential plugins dialog) answer `202 Accepted` with an empty
 * object when the secret lookup succeeds, but the spec documents only 201.
 */
const awxCredentialTestPaths = [
  '/api/controller/v2/credentials/{id}/test/',
  '/api/controller/v2/credential_types/{id}/test/',
];

function addAwxCredentialTestStatus(document: OpenApiDocument) {
  for (const specPath of awxCredentialTestPaths) {
    const post = document.paths[specPath]?.post as
      | { responses?: Record<string, unknown> }
      | undefined;
    if (!post?.responses) throw new Error(`Controller spec has no POST ${specPath}`);
    if ('202' in post.responses) {
      throw new Error(
        `Controller spec already documents 202 for POST ${specPath}; remove the patch`
      );
    }
    post.responses['202'] = {
      description: 'The secret lookup succeeded.',
      content: { 'application/json': { schema: { $ref: '#/components/schemas/Empty' } } },
    };
  }
}

/**
 * `GET /feature_flags_state/` (`frontend/awx/common/useFeatureFlags.tsx`, read by
 * the credential form for the OIDC workload identity flag) is missing from the
 * committed spec. The API returns each feature flag name mapped to whether it
 * is enabled.
 */
function addAwxFeatureFlagsState(document: OpenApiDocument) {
  const specPath = '/api/controller/v2/feature_flags_state/';
  if (document.paths[specPath]) {
    throw new Error(`Controller spec already defines ${specPath}; remove the patch`);
  }
  document.paths[specPath] = {
    get: {
      operationId: 'api_feature_flags_state_list',
      responses: {
        '200': {
          description: 'Feature flag names mapped to whether they are enabled.',
          content: {
            'application/json': {
              schema: { type: 'object', additionalProperties: { type: 'boolean' } },
            },
          },
        },
      },
    },
  };
}

/** A namespace group, as the UI reads it (`frontend/hub/namespaces/HubNamespace.tsx`). */
const hubNamespaceGroup: SchemaObject = {
  type: 'object',
  properties: {
    id: { type: 'integer' },
    name: { type: 'string' },
    object_roles: { type: 'array', items: { type: 'string' } },
  },
};

/**
 * galaxy_ng's namespace serializers describe `groups` as a string, but the API
 * returns the groups with their object roles, and the UI reads them as a list
 * (`HubNamespace.tsx`).
 */
function fixHubNamespaceGroups(document: OpenApiDocument) {
  const schemas = (document.components?.schemas ?? {}) as Record<string, SchemaObject>;
  for (const name of ['NamespaceResponse', 'NamespaceSummaryResponse']) {
    const groups = schemas[name]?.properties?.groups;
    if (groups?.type !== 'string') throw new Error(`${name}.groups is no longer a string`);
    schemas[name].properties!.groups = { type: 'array', items: hubNamespaceGroup };
  }
}

/**
 * The collection version search describes some fields more narrowly than the
 * API returns them (`CollectionVersionSearchListResponse.ts`): a repository
 * without a signing key has a `null` `gpgkey`, and a version's `contents` is
 * the list of its plugins and roles.
 */
function fixHubCollectionSearch(document: OpenApiDocument) {
  const schemas = (document.components?.schemas ?? {}) as Record<string, SchemaObject>;
  const gpgkey = schemas.RepositoryResponse?.properties?.gpgkey;
  if (gpgkey?.type !== 'string' || gpgkey.nullable) {
    throw new Error('RepositoryResponse.gpgkey is no longer a non-null string');
  }
  gpgkey.nullable = true;
  for (const name of ['CollectionSummaryResponse', 'ansible.CollectionVersionResponse']) {
    const properties = schemas[name]?.properties;
    if (properties?.contents?.type !== 'object') {
      throw new Error(`${name}.contents is no longer an object`);
    }
    properties.contents = { type: 'array', items: { type: 'object' }, readOnly: true };
  }
}

/**
 * An import's `messages` is a list of log lines (`CollectionImport.messages`
 * in the frontend), and its `error` is null until the import fails.
 */
function fixHubImportDetail(document: OpenApiDocument) {
  const schemas = (document.components?.schemas ?? {}) as Record<string, SchemaObject>;
  const properties = schemas.ImportTaskDetailResponse?.properties;
  if (properties?.messages?.type !== 'object' || properties.error?.type !== 'object') {
    throw new Error('ImportTaskDetailResponse.messages or .error is no longer an object');
  }
  properties.messages = { type: 'array', items: { type: 'object' } };
  properties.error.nullable = true;
}

/**
 * Signing a collection runs as a Pulp task: Galaxy answers 202 with
 * `{ task }`, which `hubAPIPost` waits on. The spec documents only a 200
 * with no body. The patch throws once the spec documents the 202.
 */
function addHubSigningTaskResponses(document: OpenApiDocument) {
  const signingPaths = Object.keys(document.paths ?? {}).filter((specPath) =>
    specPath.startsWith('/api/galaxy/_ui/v1/collection_signing/')
  );
  if (!signingPaths.length) throw new Error('Hub spec has no collection_signing paths to patch');
  for (const specPath of signingPaths) {
    const post = document.paths[specPath]?.post as
      | { responses?: Record<string, unknown> }
      | undefined;
    if (!post?.responses) throw new Error(`Hub spec has no POST ${specPath} to patch`);
    if ('202' in post.responses) {
      throw new Error(`Hub spec already documents 202 for POST ${specPath}; remove the patch`);
    }
    post.responses['202'] = {
      description: 'The signing task.',
      content: {
        'application/json': {
          schema: {
            type: 'object',
            required: ['task'],
            properties: { task: { type: 'string' } },
          },
        },
      },
    };
  }
}

function patchHubContracts(document: OpenApiDocument) {
  fixHubNamespaceGroups(document);
  fixHubCollectionSearch(document);
  fixHubImportDetail(document);
  addHubSigningTaskResponses(document);
}
