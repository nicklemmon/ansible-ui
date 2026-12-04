import { defineNetworkFixture, type NetworkFixture } from '@msw/playwright';
import { test as base, expect, type Response as PlaywrightResponse } from '@playwright/test';
import { http, HttpResponse, type AnyHandler } from 'msw';
import { formatViolations, validateMockedResponse, type ContractViolation } from './contract';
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
 *   no handler gets a 501 and fails the test, and so does any request to
 *   another origin.
 * - Every mocked JSON response is validated against the OpenAPI contract
 *   for its service; violations fail the test.
 */
interface MswFixtures {
  /** Extra default handlers for every test in a file: `test.use({ handlers: [...] })`. */
  handlers: AnyHandler[];
  mockDb: MockDb;
  network: NetworkFixture;
}

export const test = base.extend<MswFixtures>({
  handlers: [[], { option: true }],

  mockDb: async ({}, provide) => {
    const db = new MockDb();
    seedBootstrap(db);
    await provide(db);
  },

  network: [
    async ({ context, handlers, mockDb, baseURL }, provide, testInfo) => {
      const unhandled: string[] = [];
      const violations: ContractViolation[] = [];
      const pending: Promise<void>[] = [];
      const appOrigin = new URL(baseURL ?? 'http://localhost:4100').origin;

      const network = defineNetworkFixture({
        context,
        handlers: [
          ...handlers,
          ...bootstrapHandlers(mockDb),
          ...resourceHandlers(mockDb),
          // Last resort: no API request may reach a real server.
          http.all(/\/api\//, ({ request }) => {
            unhandled.push(
              `${request.method} ${new URL(request.url).pathname}${new URL(request.url).search}`
            );
            return HttpResponse.json(
              { detail: 'No MSW handler is registered for this request.' },
              { status: 501 }
            );
          }),
        ],
        onUnhandledRequest: (request) => {
          // Same-origin static files (HTML, locales, chunks) come from the UI server.
          if (new URL(request.url).origin !== appOrigin) {
            unhandled.push(`${request.method} ${request.url}`);
          }
        },
      });

      const onResponse = (response: PlaywrightResponse) => {
        const request = response.request();
        if (!new URL(request.url()).pathname.startsWith('/api/')) return;
        pending.push(
          (async () => {
            const body = await response.body().catch(() => Buffer.alloc(0));
            const violation = await validateMockedResponse(
              new Request(request.url(), { method: request.method() }),
              new Response(body.length ? body : null, {
                status: response.status(),
                headers: response.headers(),
              })
            );
            if (violation) violations.push(violation);
          })()
        );
      };
      context.on('response', onResponse);

      await network.enable();
      await provide(network);
      await network.disable();
      context.off('response', onResponse);
      await Promise.all(pending);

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
