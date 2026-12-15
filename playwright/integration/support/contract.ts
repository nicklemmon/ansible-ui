import Ajv, { type AnySchema, type ValidateFunction } from 'ajv';
import addFormats from 'ajv-formats';
import { loadOpenApiSpec, type OpenApiDocument, type OpenApiService } from './openapi/specs';

/**
 * Validates mocked responses against the backend OpenAPI contracts.
 *
 * A response violates the contract when its endpoint is not in the spec, a
 * success status is not documented for the operation, or its JSON body does
 * not match the documented schema. Error responses (4xx/5xx) are only
 * validated when the spec documents them, because most specs omit errors.
 */

/** URL prefixes the platform UI uses, mapped to the spec that describes them. */
const servicePrefixes: [prefix: string, service: OpenApiService][] = [
  ['/api/controller/v2/', 'controller'],
  ['/api/eda/v1/', 'eda'],
  ['/api/galaxy/', 'hub'],
];

/**
 * Paths that are mocked but have no committed spec yet (see proposal, Phase 4).
 * Responses under them are reported per test as unvalidated, not failed. Any
 * other `/api/` path without a spec is a violation, so new services cannot
 * slip in unchecked.
 */
const unvalidatedPrefixes = ['/api/gateway/', '/api/metrics/', '/api/lightspeed/'];
const unvalidatedExact = ['/api/'];

/**
 * Endpoints the API serves but a committed service spec does not document.
 * Each entry is a path prefix; `{param}` matches one path segment. They are
 * checked only after the spec has no match, and building the contract fails if
 * an entry overlaps a documented path, so an entry can never switch off
 * validation the spec provides.
 */
const undocumentedServicePaths = [
  // Receptor addresses back the instance peers and listener address tabs (`useSelectAssociatePeers`).
  '/api/controller/v2/receptor_addresses/',
  // The User Access tab list (`ResourceUserAccess.tsx`).
  '/api/controller/v2/role_user_access/',
  '/api/eda/v1/credential-input-sources/',
  // Container registry remotes (`RemoteRegistries.tsx`); galaxy_ng's `_ui/v1` views are not in the spec.
  '/api/galaxy/_ui/v1/execution-environments/registries/',
  // Execution environments (`ExecutionEnvironments.tsx`, `ExecutionEnvironmentForm.tsx`).
  '/api/galaxy/v3/plugin/execution-environments/repositories/',
  '/api/galaxy/_ui/v1/execution-environments/remotes/',
  // External credential test actions (`useCredentialsTestModal`, `useCredentialSecretModal`).
  '/api/eda/v1/credential-types/{id}/test/',
  '/api/eda/v1/eda-credentials/{id}/test/',
];

const undocumentedServiceMatchers = undocumentedServicePaths.map(
  (prefix) =>
    new RegExp(
      `^${prefix
        .split(/\{[^}]+\}/)
        .map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
        .join('[^/]+')}`
    )
);

function isUndocumentedServicePath(pathname: string) {
  return undocumentedServiceMatchers.some((matcher) => matcher.test(pathname));
}

/** Whether responses for this path are mocked without contract validation. */
export function isUnvalidatedPath(pathname: string) {
  return (
    unvalidatedExact.includes(pathname) ||
    unvalidatedPrefixes.some((prefix) => pathname.startsWith(prefix)) ||
    isUndocumentedServicePath(pathname)
  );
}

interface PathMatcher {
  template: string;
  regex: RegExp;
  paramCount: number;
}

interface ServiceContract {
  document: OpenApiDocument;
  matchers: PathMatcher[];
  ajv: Ajv;
  validators: Map<string, ValidateFunction | null>;
}

export interface ContractViolation {
  method: string;
  url: string;
  status: number;
  message: string;
}

const contracts = new Map<OpenApiService, Promise<ServiceContract>>();

function getContract(service: OpenApiService) {
  let contract = contracts.get(service);
  if (!contract) {
    contract = buildContract(service);
    contracts.set(service, contract);
  }
  return contract;
}

/**
 * Builds every service contract up front. Building one takes several seconds,
 * so doing it lazily on a worker's first mocked response can push that test's
 * first assertion past its timeout.
 */
export async function preloadContracts() {
  await Promise.all(servicePrefixes.map(([, service]) => getContract(service)));
}

async function buildContract(service: OpenApiService): Promise<ServiceContract> {
  const document = await loadOpenApiSpec(service);
  const matchers = Object.keys(document.paths)
    .map((template) => {
      const params = template.match(/\{[^}]+\}/g) ?? [];
      const pattern = template
        .split(/\{[^}]+\}/)
        .map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
        .join('[^/]+');
      return { template, regex: new RegExp(`^${pattern}$`), paramCount: params.length };
    })
    // Prefer literal paths (e.g. `/me/`) over templated ones (e.g. `/{id}/`).
    .sort((a, b) => a.paramCount - b.paramCount);

  const ajv = new Ajv({ strict: false, allErrors: true, logger: false });
  addFormats(ajv);
  // AWX and EDA return relative pagination links such as `/api/eda/v1/x/?page=2`.
  ajv.addFormat('uri', true);
  ajv.addSchema(toJsonSchemaNullable(structuredClone(document)) as AnySchema, service);
  // Spec templates such as `/x/{id}/test/` are checked with their params as plain segments.
  const documented = Object.keys(document.paths).find((specPath) =>
    isUndocumentedServicePath(specPath.replace(/\{[^}]+\}/g, '0'))
  );
  if (documented) {
    throw new Error(
      `${documented} is now in the ${service} spec; remove it from undocumentedServicePaths`
    );
  }
  return { document, matchers, ajv, validators: new Map() };
}

/**
 * OpenAPI 3.0 allows `nullable: true` next to `$ref`/`allOf` without `type`;
 * Ajv requires `type`. Rewrite those cases as `anyOf: [schema, null]`.
 */
function toJsonSchemaNullable(node: unknown): unknown {
  if (Array.isArray(node)) return node.map(toJsonSchemaNullable);
  if (!node || typeof node !== 'object') return node;
  const entries = Object.entries(node).map(([key, value]) => [key, toJsonSchemaNullable(value)]);
  const object = Object.fromEntries(entries) as Record<string, unknown>;
  if (object.nullable === true && object.type === undefined) {
    const { nullable: _nullable, ...rest } = object;
    return { anyOf: [rest, { type: 'null' }] };
  }
  return object;
}

function escapePointer(segment: string) {
  return segment.replace(/~/g, '~0').replace(/\//g, '~1');
}

type ResponseObject = { content?: Record<string, { schema?: unknown }> };

export async function validateMockedResponse(
  request: Request,
  response: Response
): Promise<ContractViolation | undefined> {
  const url = new URL(request.url);
  const method = request.method.toLowerCase();
  const status = response.status;
  const fail = (message: string): ContractViolation => ({
    method: request.method,
    url: url.pathname + url.search,
    status,
    message,
  });

  if (method === 'options' || method === 'head') return undefined;
  // Django's APPEND_SLASH redirect of a path missing its trailing slash is not an
  // API response; the redirected request is validated in its own right.
  const location = response.headers.get('location');
  if (status === 301 && location && new URL(location, url).pathname === `${url.pathname}/`) {
    return undefined;
  }
  const service = servicePrefixes.find(([prefix]) => url.pathname.startsWith(prefix))?.[1];
  if (!service) {
    return isUnvalidatedPath(url.pathname)
      ? undefined
      : fail('No OpenAPI spec covers this path, and it is not listed as unvalidated.');
  }

  const contract = await getContract(service);
  const matcher = contract.matchers.find((m) => m.regex.test(url.pathname));
  if (!matcher) {
    return isUndocumentedServicePath(url.pathname)
      ? undefined
      : fail(`Endpoint is not documented in the ${service} OpenAPI spec.`);
  }

  const operation = contract.document.paths[matcher.template][method] as
    | { responses?: Record<string, ResponseObject> }
    | undefined;
  if (!operation) {
    return fail(`${request.method} is not documented for ${matcher.template} (${service}).`);
  }

  const responses = operation.responses ?? {};
  const statusKey = [String(status), `${String(status)[0]}XX`, 'default'].find(
    (key) => key in responses
  );
  if (!statusKey) {
    return status < 400
      ? fail(`Status ${status} is not documented for ${request.method} ${matcher.template}.`)
      : undefined;
  }

  const contentType = response.headers.get('content-type') ?? '';
  if (!contentType.includes('json')) return undefined;
  const mediaType = Object.keys(responses[statusKey].content ?? {}).find((type) =>
    type.includes('json')
  );
  if (!mediaType) return undefined;

  const validatorKey = `${matcher.template} ${method} ${statusKey}`;
  let validate = contract.validators.get(validatorKey);
  if (validate === undefined) {
    const pointer = [
      'paths',
      matcher.template,
      method,
      'responses',
      statusKey,
      'content',
      mediaType,
      'schema',
    ]
      .map(escapePointer)
      .join('/');
    validate = responses[statusKey].content?.[mediaType]?.schema
      ? contract.ajv.compile({ $ref: `${service}#/${pointer}` })
      : null;
    contract.validators.set(validatorKey, validate);
  }
  if (!validate) return undefined;

  const text = await response.text();
  if (!text) return undefined;
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    return fail('Response body is not valid JSON.');
  }
  if (validate(body)) return undefined;

  const details = (validate.errors ?? [])
    .slice(0, 10)
    .map((error) => `  ${error.instancePath || '(root)'} ${error.message ?? ''}`)
    .join('\n');
  return fail(`Response body does not match the ${service} OpenAPI schema:\n${details}`);
}

export function formatViolations(violations: ContractViolation[]) {
  return violations.map((v) => `${v.method} ${v.url} → ${v.status}\n${v.message}`).join('\n\n');
}
