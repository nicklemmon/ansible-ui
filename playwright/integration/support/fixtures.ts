import { defineNetworkFixture, type NetworkFixture } from '@msw/playwright';
import { test as base, expect } from '@playwright/test';
import { http, HttpResponse, RequestHandler, type AnyHandler } from 'msw';
import {
  formatViolations,
  isUnvalidatedPath,
  preloadContracts,
  validateMockedResponse,
  type ContractViolation,
} from './contract';
import { MockDb } from './db';
import { bootstrapHandlers, seedBootstrap } from './handlers/bootstrap';
import { resourceHandlers } from './handlers/resources';

/**
 * Playwright fixtures for the MSW integration layer.
 *
 * - `mockDb`: fresh in-memory backend state for each test.
 * - `network`: the `@msw/playwright` fixture; call `network.use(...)` to
 *   override a handler for one test.
 * - Every API request must be answered by a handler. Any `/api/` request with
 *   no handler gets a 501 and fails the test. Requests to any other origin are
 *   aborted (never sent) and fail the test.
 * - Every mocked response is validated against the OpenAPI contract for its
 *   service before it reaches the browser; violations fail the test. Paths
 *   with no committed spec yet are listed in an `unvalidated-responses`
 *   attachment.
 */
interface MswWorkerFixtures {
  /** Builds the OpenAPI contracts once per worker, before its first test starts. */
  contracts: void;
}

interface MswFixtures {
  /** Extra default handlers for every test in a file: `test.use({ handlers: [...] })`. */
  handlers: AnyHandler[];
  mockDb: MockDb;
  network: NetworkFixture;
}

export const test = base.extend<MswFixtures, MswWorkerFixtures>({
  contracts: [
    async ({}, provide) => {
      await preloadContracts();
      await provide();
    },
    { scope: 'worker', auto: true },
  ],

  handlers: [[], { option: true }],

  mockDb: async ({}, provide) => {
    const db = new MockDb();
    seedBootstrap(db);
    await provide(db);
  },

  network: [
    async ({ context, handlers, mockDb, baseURL }, provide, testInfo) => {
      if (!baseURL) throw new Error('The integration fixtures require `use.baseURL`.');
      const appOrigin = new URL(baseURL).origin;
      const unhandled: string[] = [];
      const violations: ContractViolation[] = [];
      const unvalidated = new Set<string>();
      const pending: Promise<void>[] = [];

      // Validate each mocked response in the test process before it is fulfilled,
      // so no response is lost if the page closes while the test tears down.
      const onMocked = (request: Request, response: Response) => {
        const url = new URL(request.url);
        if (!url.pathname.startsWith('/api/') || response.type === 'error') return;
        if (isUnvalidatedPath(url.pathname)) unvalidated.add(`${request.method} ${url.pathname}`);
        pending.push(
          validateMockedResponse(request, response).then(
            (violation) => {
              if (violation) violations.push(violation);
            },
            (error: unknown) => {
              violations.push({
                method: request.method,
                url: url.pathname + url.search,
                status: response.status,
                message: `Contract validation failed: ${String(error)}`,
              });
            }
          )
        );
      };
      const observe = (handler: AnyHandler) => observeResponses(handler, onMocked);

      // Registered before MSW, so it runs after MSW falls back: requests to other
      // origins (including fonts and images) are recorded and never sent.
      await context.route(
        (url) => url.origin !== appOrigin,
        (route) => {
          const request = route.request();
          unhandled.push(`${request.method()} ${request.url()}`);
          return route.abort('blockedbyclient');
        }
      );

      // Also registered before MSW: once the test ends and MSW stops routing, API
      // requests the page still makes (polling, revalidation) are aborted instead
      // of reaching the preview server's proxy. While MSW is enabled, its
      // catch-all answers every `/api/` request, so this never runs mid-test.
      await context.route(
        (url) => url.origin === appOrigin && url.pathname.startsWith('/api/'),
        (route) => route.abort('blockedbyclient')
      );

      const network = defineNetworkFixture({
        context,
        handlers: [
          ...handlers,
          ...bootstrapHandlers(mockDb),
          ...resourceHandlers(mockDb),
          // Last resort: no API request may reach a real server.
          http.all(/\/api\//, ({ request }) => {
            const url = new URL(request.url);
            unhandled.push(`${request.method} ${url.pathname}${url.search}`);
            return HttpResponse.json(
              { detail: 'No MSW handler is registered for this request.' },
              { status: 501 }
            );
          }),
        ].map(observe),
        // Same-origin static files (HTML, locales, chunks) come from the UI server;
        // anything else falls through to the abort route above.
        onUnhandledRequest: 'bypass',
      });
      const addHandlers = network.use.bind(network);
      network.use = (...overrides) => addHandlers(...overrides.map(observe));

      await network.enable();
      await provide(network);
      await network.disable();
      await Promise.all(pending);

      if (unvalidated.size) {
        await testInfo.attach('unvalidated-responses', { body: [...unvalidated].join('\n') });
      }
      if (mockDb.ignoredFilters.size) {
        await testInfo.attach('ignored-filters', { body: [...mockDb.ignoredFilters].join('\n') });
      }
      if (unhandled.length) {
        await testInfo.attach('unhandled-requests', { body: unhandled.join('\n') });
      }
      if (violations.length) {
        await testInfo.attach('contract-violations', { body: formatViolations(violations) });
      }
      expect(unhandled, 'Every request must be answered by an MSW handler').toEqual([]);
      expect(
        violations,
        `Mocked responses must match the OpenAPI contract:\n${formatViolations(violations)}`
      ).toEqual([]);
    },
    { auto: true },
  ],
});

export { expect };

/**
 * Wraps a request handler so every response it produces is reported. The
 * original handler is left untouched, so handlers shared across tests are safe.
 */
function observeResponses(
  handler: AnyHandler,
  onResponse: (request: Request, response: Response) => void
): AnyHandler {
  if (!(handler instanceof RequestHandler)) return handler;
  const observed = Object.create(handler) as RequestHandler;
  observed.run = async (args) => {
    const result = await handler.run(args);
    if (result?.response) onResponse(args.request, result.response.clone());
    return result;
  };
  return observed;
}
