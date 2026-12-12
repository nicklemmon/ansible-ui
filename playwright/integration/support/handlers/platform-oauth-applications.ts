import { HttpResponse, http, type AnyHandler } from 'msw';
import type { MockDb } from '../db';
import { mockDates } from '../factories';
import { restCollection } from '../http';

export const oauthApplicationCollections = {
  gatewayApplications: 'gateway.applications',
} as const;

export interface GatewayApplication {
  id: number;
  name: string;
  description: string;
  organization: number;
  algorithm: string;
  authorization_grant_type: string;
  client_type: string;
  client_id: string;
  redirect_uris: string;
  post_logout_redirect_uris: string;
  skip_authorization: boolean;
  pkce_required: boolean;
  app_url: string;
  summary_fields: Record<string, unknown>;
  [key: string]: unknown;
}

export function buildGatewayApplication(
  overrides: Partial<GatewayApplication> & { id: number }
): GatewayApplication {
  return {
    name: `Application ${overrides.id}`,
    description: '',
    organization: 1,
    algorithm: '',
    authorization_grant_type: 'authorization-code',
    client_type: 'confidential',
    client_id: `client-${overrides.id}`,
    redirect_uris: 'https://example.com/callback',
    post_logout_redirect_uris: '',
    skip_authorization: false,
    pkce_required: false,
    app_url: '',
    url: `/api/gateway/v1/applications/${overrides.id}/`,
    related: {},
    summary_fields: { organization: { id: overrides.organization ?? 1, name: 'Default' } },
    created: mockDates.created,
    modified: mockDates.modified,
    ...overrides,
  };
}

/** The choices the form reads from `OPTIONS applications/`. */
const applicationOptions = {
  actions: {
    POST: {
      algorithm: {
        type: 'choice',
        choices: [
          { value: '', display_name: 'No OIDC support' },
          { value: 'RS256', display_name: 'RSA with SHA-2 256' },
          { value: 'HS256', display_name: 'HMAC with SHA-2 256' },
        ],
      },
      client_type: {
        type: 'choice',
        choices: [
          { value: 'confidential', display_name: 'Confidential' },
          { value: 'public', display_name: 'Public' },
        ],
      },
      authorization_grant_type: {
        type: 'choice',
        choices: [
          { value: 'authorization-code', display_name: 'Authorization code' },
          { value: 'password', display_name: 'Resource owner password-based' },
        ],
      },
      skip_authorization: { type: 'boolean' },
      pkce_required: { type: 'boolean' },
      redirect_uris: { type: 'string' },
      post_logout_redirect_uris: { type: 'string' },
      app_url: { type: 'url' },
    },
  },
};

/**
 * The bootstrap catch-all answers OPTIONS first, so specs that need the
 * application form choices override it with `test.use({ handlers: [applicationOptionsHandler] })`.
 */
export const applicationOptionsHandler = http.options(
  /\/api\/gateway\/v1\/applications\/(\d+\/)?$/,
  () => HttpResponse.json(applicationOptions)
);

/** Gateway OAuth applications: CRUD and the one-time client secret on create. */
export function oauthApplicationHandlers(db: MockDb): AnyHandler[] {
  return [
    http.get('/api/gateway/v1/app_urls/', () => HttpResponse.json({ count: 0, results: [] })),
    ...restCollection(db, {
      collection: oauthApplicationCollections.gatewayApplications,
      path: '/api/gateway/v1/applications/',
      create: (body, id) => ({
        ...buildGatewayApplication({ id }),
        ...(body as Partial<GatewayApplication>),
        organization: Number((body as { organization?: number | string }).organization ?? 1),
        client_secret: 'mock-client-secret',
      }),
    }),
  ];
}
