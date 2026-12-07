import { http, HttpResponse, type AnyHandler } from 'msw';
import type { MockDb } from '../db';
import {
  buildEdaDecisionEnvironment,
  toDecisionEnvironmentRead,
  type EdaDecisionEnvironment,
} from '../factories/eda-decision-environments';
import type { EdaCredential, EdaOrganization } from '../factories';
import { eda, notFound, restCollection } from '../http';

export const decisionEnvironmentCollections = {
  edaDecisionEnvironments: 'eda.decision_environments',
} as const;

// Read through the shared collection names without importing resources.ts (it imports this file).
const edaOrganizations = 'eda.organizations';
const edaCredentials = 'eda.credentials';

export function decisionEnvironmentHandlers(db: MockDb): AnyHandler[] {
  const collection = decisionEnvironmentCollections.edaDecisionEnvironments;
  return [
    // The detail endpoint nests the organization and credential.
    eda.get('/api/eda/v1/decision-environments/{id}/', ({ params, response }) => {
      const decisionEnvironment = db.get<EdaDecisionEnvironment>(collection, params.id);
      if (!decisionEnvironment) return response.untyped(notFound());
      const { organization_id: organizationId, eda_credential_id: credentialId } =
        decisionEnvironment;
      return response(200).json(
        toDecisionEnvironmentRead(decisionEnvironment, {
          organization: db.get<EdaOrganization>(edaOrganizations, organizationId ?? 1),
          credential: credentialId
            ? db.get<EdaCredential>(edaCredentials, credentialId)
            : undefined,
        })
      );
    }),
    // The edit form sends the whole detail record back, including the nested
    // organization and credential; the API stores only the writable fields.
    eda.patch('/api/eda/v1/decision-environments/{id}/', async ({ params, request, response }) => {
      const body = (await request.json()) ?? {};
      const writable: (keyof typeof body)[] = [
        'name',
        'description',
        'image_url',
        'pull_policy',
        'organization_id',
        'eda_credential_id',
      ];
      const changes = Object.fromEntries(
        writable.filter((field) => body[field] !== undefined).map((field) => [field, body[field]])
      );
      const decisionEnvironment = db.update<EdaDecisionEnvironment>(collection, params.id, changes);
      return decisionEnvironment
        ? response(200).json(decisionEnvironment)
        : response.untyped(notFound());
    }),
    ...restCollection(db, {
      collection,
      path: '/api/eda/v1/decision-environments/',
      create: (body, id) => ({ ...buildEdaDecisionEnvironment({ id }), ...body, id }),
      // EDA filters names by case-insensitive prefix.
      filterLookups: { name: 'name__istartswith' },
    }),
  ];
}

/** Pull policy choices as the API's OPTIONS metadata reports them. */
export const decisionEnvironmentPullPolicies = [
  { value: 'always', display_name: 'Always' },
  { value: 'missing', display_name: 'If not present' },
  { value: 'never', display_name: 'Never' },
];

/** OPTIONS metadata field for the pull policy choices. */
const pullPolicyMetadata = {
  type: 'choice',
  required: false,
  read_only: false,
  label: 'Pull policy',
  choices: decisionEnvironmentPullPolicies,
};

/**
 * OPTIONS for the decision environment list and detail. The create form and
 * details page read the pull policy choices from the list's `actions.POST`. A
 * detail route allows no POST, so its metadata describes the fields under
 * PATCH (the edit form checks `actions.PATCH` to allow editing). The bootstrap
 * OPTIONS handler answers every path first, so register this with
 * `test.use({ handlers: [...] })`.
 */
export const decisionEnvironmentOptionsHandler = http.options(
  /\/api\/eda\/v1\/decision-environments\/(\d+\/)?$/,
  ({ request }) => {
    const isDetail = /\/\d+\/$/.test(new URL(request.url).pathname);
    const fields = { pull_policy: pullPolicyMetadata };
    return HttpResponse.json({
      actions: isDetail ? { GET: {}, PATCH: fields } : { GET: {}, POST: fields },
    });
  }
);
