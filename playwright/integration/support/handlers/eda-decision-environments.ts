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

/**
 * OPTIONS for the decision environment list. The form and details page read
 * the pull policy choices from it. The bootstrap OPTIONS handler answers every
 * path first, so register this with `test.use({ handlers: [...] })`.
 */
export const decisionEnvironmentOptionsHandler = http.options(
  '/api/eda/v1/decision-environments/',
  () =>
    HttpResponse.json({
      actions: {
        GET: {},
        POST: {
          pull_policy: {
            type: 'choice',
            required: false,
            read_only: false,
            label: 'Pull policy',
            choices: decisionEnvironmentPullPolicies,
          },
        },
      },
    })
);
