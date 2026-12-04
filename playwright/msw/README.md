# MSW integration tests

Browser tests for the platform UI with **every API response mocked** by
[MSW](https://mswjs.io/) handlers. The tests drive the production build in
Chromium through user-facing locators, like the live E2E suite, but need no AAP
backend, no credentials, and no shared test data. Mocked responses are checked
against the backend OpenAPI contracts, so the mocks cannot silently drift from
the real API.

See the [proposal](../../docs/dev/msw-integration-testing-proposal.md) for the
design and rollout plan.

## Running

```bash
# Build the UI once, and again after app code changes
npm run -w @ansible/platform-ui build

# Run every MSW spec (starts `vite preview` of platform/dist on port 4173)
npm run -w @ansible/playwright msw

# Pass Playwright arguments after --
npm run -w @ansible/playwright msw -- tests/msw/platform --headed
npm run -w @ansible/playwright msw -- --repeat-each=10
```

`playwright/scripts/run-msw-tests.sh [args]` runs the same suite with the Node
version from `.nvmrc`. Set `MSW_UI_PORT` to use another port. The HTML report is
written to `playwright/msw-report/`.

The suite uses its own config, `playwright/playwright.msw.config.ts`, rather than
a project in `playwright.config.ts`, so the preview server never starts for live
runs and the live suite's setup projects never run here.

## How a test works

```ts
import { buildGatewayOrganization } from '../../../msw/factories';
import { expect, test } from '../../../msw/fixtures';
import { collections } from '../../../msw/handlers/resources';

test('should list organizations', async ({ page, mockDb }) => {
  mockDb.seed(collections.gatewayOrganizations, [buildGatewayOrganization({ name: 'Default' })]);
  await page.goto('/access/organizations');
  await expect(page.getByRole('link', { name: 'Default' })).toBeVisible();
});
```

Import `test` and `expect` from `msw/fixtures`. Each test gets:

| Fixture    | Purpose                                                                                                                    |
| ---------- | -------------------------------------------------------------------------------------------------------------------------- |
| `mockDb`   | A fresh in-memory backend (`msw/db.ts`). The bootstrap seeds an authenticated superuser; resource collections start empty. |
| `network`  | The `@msw/playwright` network fixture. `network.use(...)` overrides a handler for one test.                                |
| `handlers` | Option for extra default handlers in a file: `test.use({ handlers: [...] })`.                                              |

The `network` fixture is automatic. After every test it fails the test if:

- any `/api/` request had no handler (the catch-all answers 501 and records it),
- any request went to another origin, or
- any mocked response violated the OpenAPI contract.

The unhandled requests and violations are attached to the test result.

## Seeding data

Factories in `msw/factories/` return complete, contract-valid records with fixed
ids and timestamps. Override only what the test cares about:

```ts
mockDb.seed(collections.controllerJobTemplates, [
  buildJobTemplate({ id: 1, name: 'Patch Linux Hosts' }),
]);
```

`mockDb` list handlers behave like Django REST Framework: `page`, `page_size`,
`order_by`/`ordering`, `field`, `field__icontains`, `field__iexact`,
`field__startswith`, `field__in`, `field__isnull`, `or__` prefixes, and
comma-separated exact values (`type=a,b`). Filters on fields a record does not
have are ignored. Create, update, and delete handlers write to the store, so a
page reloads with the change. Assert on server state with
`mockDb.get(collection, id)`.

`mockDb` does not reproduce backend rules (RBAC, cascades, validation). Override
a handler when a test needs a specific server reaction.

## Overriding a handler

```ts
import { HttpResponse } from 'msw';
import { controller } from '../../../msw/http';

network.use(
  controller.get('/api/controller/v2/unified_job_templates/', ({ response }) =>
    response.untyped(HttpResponse.json({ detail: 'boom' }, { status: 500 }))
  )
);
```

`controller`, `eda`, and `hub` from `msw/http.ts` are
[openapi-msw](https://github.com/christoph-fricke/openapi-msw) `http` objects
typed from the OpenAPI specs: paths, params, and bodies are checked by `tsc`.
Use `response(200).json(...)` for documented responses and
`response.untyped(...)` for statuses the spec does not document (most error
responses). Use `<service>.untyped.get(...)` only when the spec documents no
response body for an endpoint. `gateway` is plain `msw` `http`, because no
Gateway spec is committed yet.

## Adding a resource

1. Add a factory in `msw/factories/` typed from the generated schema
   (`ControllerSchema<'Inventory'>`) or from `platform/interfaces` for Gateway.
2. Add a collection name to `collections` in `msw/handlers/resources.ts` and
   register its handlers, usually with `restCollection(db, { collection, path })`.
   Add typed handlers for custom actions (`/launch/`, `/enable/`).
3. Add the endpoints the page needs that are not resources (for example
   settings) to `msw/handlers/bootstrap.ts` only if every page needs them;
   otherwise add them to `resources.ts` or to the spec with `network.use`.
   Pass `create: (body, id) => ({ ...buildX({ id }), ...body, id })` so POSTed
   records are complete and contract-valid.
4. If the detail endpoint returns a different shape from the list (EDA returns
   `ActivationRead` and `ProjectRead` with nested `organization` objects),
   register a typed `GET .../{id}/` handler before `restCollection` that maps
   the stored record (see `toActivationRead` and `toProjectRead`).
5. Write the spec and run it. The unhandled-request attachment lists the calls
   that still need handlers, and the contract-violations attachment lists
   responses that do not match the spec.

Current specs: Platform organizations (list, filter, pagination, delete,
details, create wizard), Controller templates (list, delete) and inventories
(list, details, create), and EDA rulebook activations (list, disable, details)
and projects (create).

## OpenAPI contracts

| Service    | Committed spec                                                                                | App URL prefix        | Runtime validation |
| ---------- | --------------------------------------------------------------------------------------------- | --------------------- | ------------------ |
| Controller | `frontend/awx/interfaces/generated-from-swagger/swagger.json` (Swagger 2, converted to OAS 3) | `/api/controller/v2/` | Yes                |
| EDA        | `frontend/eda/interfaces/generated/openapi.json`                                              | `/api/eda/v1/`        | Yes                |
| Hub        | `frontend/hub/interfaces/swagger.json`                                                        | `/api/galaxy/`        | Yes                |
| Gateway    | None yet (Phase 4)                                                                            | `/api/gateway/v1/`    | No                 |

`msw/openapi/specs.ts` loads each spec, rewrites its paths to the URLs the UI
calls, and applies documented patches. `msw/contract.ts` validates every mocked
JSON response with Ajv. It reports a violation when the endpoint or method is
not in the spec, a success status is not documented, or the body does not match
the schema. Error statuses are validated only when the spec documents them.

### Regenerating types

```bash
npm run -w @ansible/playwright msw:generate   # rewrite msw/openapi/generated/*.d.ts
npm run -w @ansible/playwright msw:check      # fail if the generated types are stale
```

Run `msw:generate` after a committed spec or a patch in `specs.ts` changes, and
commit the result.

### Contract patches

When a spec is known to be wrong, patch it in the service's `patch` function in
`msw/openapi/specs.ts` with a comment that explains the real API behavior. Keep
patches as narrow as possible; never disable validation for a whole service.
Current patches:

- **Controller:** `related` and `summary_fields` are typed as strings in the
  generated swagger but are objects in API responses. They are widened to
  objects.

## Troubleshooting

- **Test fails with "Every request must be answered by an MSW handler":** open
  the `unhandled-requests` attachment and add handlers for the listed calls.
- **Test fails with a contract violation:** fix the factory or handler so it
  returns what the API returns. If the spec is wrong, add a patch (see above).
- **Page shows stale UI:** rebuild with `npm run -w @ansible/platform-ui build`.
- **Port 4173 is busy:** set `MSW_UI_PORT`. Locally an already running server on
  the port is reused.
- Traces and screenshots of failed tests are in `playwright/test-results/`;
  `error-context.md` holds the page's ARIA snapshot.
