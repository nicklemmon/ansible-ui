import { http, HttpResponse, ws, type AnyHandler } from 'msw';
import type { PlatformUser } from '../../../../platform/interfaces/PlatformUser';
import type { MockDb } from '../db';
import { buildEdaUser, buildGatewayUser } from '../factories';
import { controller, eda, gateway, hub } from '../http';

/**
 * Handlers every page needs before it can render: service discovery, auth
 * configuration, session, settings, feature flags, and the current user for
 * each service. The default session is an authenticated superuser, so tests
 * can navigate straight to a route without logging in.
 *
 * Integrations that are optional for the platform shell (Lightspeed chatbot,
 * automation analytics) report themselves as disabled by default.
 */

export const currentUserCollection = 'gateway.me';

export function seedBootstrap(db: MockDb) {
  db.seed(currentUserCollection, [buildGatewayUser()]);
}

/** Generic OPTIONS metadata so option-driven forms and actions render. */
const optionsMetadata = { actions: { GET: {}, POST: {}, PUT: {}, PATCH: {} } };

const emptyList = { count: 0, next: null, previous: null, results: [] };

/** The AWX websocket used for live job and status updates. */
const awxWebSocket = ws.link(/\/websocket\//);

export function bootstrapHandlers(db: MockDb): AnyHandler[] {
  const currentUser = () => db.all<PlatformUser & { id: number }>(currentUserCollection)[0];
  const unauthenticated = () =>
    HttpResponse.json({ detail: 'Authentication credentials were not provided.' }, { status: 401 });

  return [
    // OPTIONS for every service: forms whose fields come from OPTIONS metadata
    // render their defaults. Override per test when a form depends on it.
    http.options(/\/api\//, () => HttpResponse.json(optionsMetadata)),

    // Service discovery and authentication
    gateway.get('/api/', () =>
      HttpResponse.json({
        apis: {
          gateway: '/api/gateway',
          controller: '/api/controller',
          eda: '/api/eda',
          galaxy: '/api/galaxy',
        },
      })
    ),
    gateway.get('/api/gateway/v1/ui_auth/', () =>
      HttpResponse.json({
        show_login_form: true,
        passwords: [],
        ssos: [],
        login_redirect_override: '',
        custom_login_info: '',
        custom_logo: '',
        managed_cloud_install: false,
        legacy_automation_hub_sso_url: '',
        legacy_controller_sso_url: '',
        legacy_auth_enabled: false,
      })
    ),
    gateway.get('/api/gateway/v1/ping/', () => HttpResponse.json({ version: '2.6' })),
    gateway.get('/api/gateway/v1/me/', () => {
      const user = currentUser();
      return user
        ? HttpResponse.json({ count: 1, next: null, previous: null, results: [user] })
        : unauthenticated();
    }),
    gateway.get('/api/gateway/v1/session/', () =>
      HttpResponse.json({ expires_in_seconds: 60 * 60 })
    ),
    gateway.post('/api/gateway/v1/session/', () =>
      HttpResponse.json({ expires_in_seconds: 60 * 60 })
    ),

    // Gateway settings and navigation
    gateway.get('/api/gateway/v1/settings/all/', () => HttpResponse.json({})),
    gateway.get('/api/gateway/v1/settings/feature_flags/', () =>
      HttpResponse.json({ RUNTIME_FEATURE_FLAGS: false })
    ),
    gateway.get('/api/gateway/v1/app_urls/', () => HttpResponse.json(emptyList)),

    // Controller
    // The swagger documents no response body for config, so this handler is untyped.
    controller.untyped.get('/api/controller/v2/config/', () =>
      HttpResponse.json({
        version: '4.6.0',
        // A valid subscription with a year left, so no expiry banner renders.
        license_info: { compliant: true, time_remaining: 365 * 24 * 60 * 60 },
      })
    ),
    controller.get('/api/controller/v2/me/', ({ response }) => {
      const user = currentUser();
      return user
        ? response(200).json({ count: 1, next: null, previous: null, results: [user] })
        : response.untyped(unauthenticated());
    }),
    controller.get('/api/controller/v2/workflow_approvals/', () => HttpResponse.json(emptyList)),

    // EDA
    eda.get('/api/eda/v1/users/me/', ({ response }) => {
      const user = currentUser();
      return user ? response(200).json(buildEdaUser(user)) : response.untyped(unauthenticated());
    }),

    // Automation hub
    hub.untyped.get('/api/galaxy/_ui/v1/me/', () => HttpResponse.json(currentUser() ?? {})),
    // The hub spec documents no response body for these, so they are untyped.
    // A standalone install's defaults: repositories and signature display on, no
    // signing service or signature upload.
    hub.untyped.get('/api/galaxy/_ui/v1/feature-flags/', () =>
      HttpResponse.json({
        display_repositories: true,
        display_signatures: true,
        can_upload_signatures: false,
        require_upload_signatures: false,
        collection_signing: false,
        collection_auto_sign: false,
        execution_environments: true,
        container_signing: false,
      })
    ),
    hub.untyped.get('/api/galaxy/_ui/v1/settings/', () => HttpResponse.json({})),

    // Optional integrations, disabled by default
    gateway.get('/api/metrics/v1/dashboard_reports/collection_status/', () =>
      HttpResponse.json({
        enabled: false,
        last_sync: null,
        show_dashboard: false,
        show_leaderboard: false,
      })
    ),
    gateway.get('/api/lightspeed/v1/health/status/chatbot/', () =>
      HttpResponse.json({ 'chatbot-service': 'unavailable' })
    ),

    // Accept live-update sockets without contacting a server.
    awxWebSocket.addEventListener('connection', () => {}),
  ];
}
