# Proposal: MSW-backed browser integration tests

Status: **Draft — awaiting approval**

## Summary

Add a new Playwright test layer that runs the real, built UI in a real browser
with **100% of API traffic answered by [MSW](https://mswjs.io) handlers**. The
handlers return data that is **type-checked and runtime-validated against the
backend OpenAPI specs** (Controller, EDA, Hub, Gateway). If a handler returns
something the spec does not allow, the test fails. If the UI calls an endpoint
that has no handler, the test fails. These tests need no AAP backend,
credentials, or seeded data, so they can run on every pull request, in parallel,
in a few minutes.

The existing live-backend Playwright suite stays. Over time it shrinks to true
end-to-end flows such as job execution, RBAC enforcement, upgrades, and
cross-service wiring.

## Why

What the repository looks like today:

| Fact                                                                    | Evidence                                                                                                                                                                                                                                         |
| ----------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Almost every Playwright spec needs a live backend                       | 492 `@not_mock` tags across 150 specs; only 11 E2E specs lack the tag                                                                                                                                                                            |
| The "mock API implementation" the docs promise for PRs no longer exists | `playwright/Playwright.md` documents `npm run mock`, but `playwright/package.json` has no such script; `mock *` projects run only the `@visual` suite                                                                                            |
| Mocking is ad hoc                                                       | `playwright/tests/visual/visualMockApi.ts` and 15 `page.route()` calls in E2E specs each hand-roll untyped JSON                                                                                                                                  |
| Fixtures are not tied to API contracts                                  | Hand-written JSON can drift from the backend without anyone noticing                                                                                                                                                                             |
| OpenAPI specs already exist in the repo                                 | `frontend/awx/interfaces/generated-from-swagger/swagger.json` (Swagger 2.0, 326 paths), `frontend/eda/interfaces/generated/openapi.json` (OAS 3.0.3, 62 paths), `frontend/hub/interfaces/swagger.json` (OAS 3.0.3, 421 paths). Gateway has none. |
| MSW is already a dependency                                             | `msw@2.15.0`, used inline by ~580 Vitest files, with no shared handler library                                                                                                                                                                   |

Costs of a live-backend-only E2E suite: it needs a provisioned AAP; it runs
with one worker (`workers: 1`) and `retries: 2`; failures are often caused by
the environment rather than the UI; and edge cases (errors, empty states,
pagination, permission variants, long-running states) are hard or impossible to
set up.

## Goals

1. Test user-facing flows in a real browser against the production build, with
   no backend.
2. Fail on any API request without a handler. There is no passthrough to a real
   server: `/api/` requests without a handler get a 501, and requests to other
   origins are aborted. Both fail the test.
3. Keep mock data consistent with backend contracts by generating types from
   OpenAPI and validating every mocked response at runtime.
4. Make tests deterministic and parallel (`fullyParallel`, multiple workers,
   `retries: 0` in CI).
5. Let handlers be shared and composed: Playwright tests and, optionally, Vitest
   component tests use the same base handlers.

**Non-goals:** replacing Vitest component tests; replacing the live suite
entirely; and testing backend behavior (job execution, RBAC evaluation,
database constraints).

## Architecture

```
┌──────────────────────────── Playwright worker (Node) ────────────────────────────┐
│  test ──► fixtures: { network, mockDb, page }                                    │
│                       │                                                          │
│       @msw/playwright defineNetworkFixture(context, handlers)                    │
│                       │  (uses context.route under the hood — no SW in app)      │
│     handlers ◄── openapi-msw (typed by openapi-typescript paths)                 │
│        │                                                                         │
│        ├── mockDb (per-test in-memory store seeded by typed factories)           │
│        └── contract validator (ajv against the OpenAPI response schema)          │
└──────────────────────────────────────────────────────────────────────────────────┘
                 ▲ every /api/** request                │ fulfilled response
┌────────────────┴─────────── Browser (Chromium) ───────▼──────────────────────────┐
│               production build of platform UI (`vite preview`, :4180)            │
└──────────────────────────────────────────────────────────────────────────────────┘
```

### Key decisions

| Concern                   | Choice                                                                                                                                                                                                                                                                          | Rationale                                                                                                                                                                                                                      |
| ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Interception              | `@msw/playwright` **0.6.x** (`defineNetworkFixture`)                                                                                                                                                                                                                            | The official MSW binding. It routes browser requests through MSW handlers running in the test process, so the app needs no service worker and no code changes. The 0.6 line supports msw 2.x (`^2.12.10`); 0.7 requires msw 3. |
| Typed handlers            | `openapi-msw` + `openapi-typescript`                                                                                                                                                                                                                                            | Handler paths, params, and response bodies are checked at compile time against generated `paths` types. Typos and wrong shapes fail `tsc`.                                                                                     |
| Runtime contract check    | `ajv` + `ajv-formats` validating every JSON response against the spec's response schema for that operation and status                                                                                                                                                           | Catches drift the type system misses (formats, enums, required fields) and fixtures typed as `any`. A violation fails the test with a readable diff.                                                                           |
| Swagger 2.0 (Controller)  | Convert to OAS 3 with `swagger2openapi` during generation                                                                                                                                                                                                                       | One toolchain for all services.                                                                                                                                                                                                |
| Gateway (no spec in repo) | Add a sync script that downloads `/api/gateway/v1/docs/schema/` from a reference AAP. Until a spec is committed, Gateway handlers use the hand-written `platform/interfaces` types without runtime validation and are listed per test in an `unvalidated-responses` attachment. | Do not block the layer on a missing artifact.                                                                                                                                                                                  |
| Data                      | Deterministic, typed factories (`buildJobTemplate({ name })`) plus a per-test in-memory store (`mockDb`)                                                                                                                                                                        | Create, then list, then edit, then delete flows behave realistically. Explicit overrides keep tests readable. No random data, so no flakiness.                                                                                 |
| Unhandled requests        | A catch-all handler answers unmocked `/api/` requests with 501, and a context route aborts every other-origin request; the fixture fails the test for either                                                                                                                    | This is what "100% mocked" means.                                                                                                                                                                                              |
| Build under test          | Production build via `vite preview`, started by Playwright `webServer`                                                                                                                                                                                                          | Realistic, the same bundle users get, and fast to serve.                                                                                                                                                                       |

### Spec sync and drift detection

- `npm run -w @ansible/playwright integration:generate` generates
  `playwright/integration/support/openapi/generated/{controller,eda,hub}.d.ts`
  from the committed specs. It is deterministic; `integration:check` fails if the output is stale and runs in
  CI from Phase 2. Gateway types are added when its spec is committed (Phase 4).
- An `openapi:sync` script that refreshes the committed spec files from a
  reference AAP is deferred to Phase 4, together with the Gateway spec. Phases 0–1
  validate against the specs already committed by each product workspace.
- Optional later phase: a nightly job runs the live suite with a recorder that
  validates **real** responses against the same specs. That job catches cases
  where the spec itself has drifted from the backend.

## Layout

```
playwright/
  playwright.integration.config.ts  # integration config (E2E keeps playwright.config.ts)
  integration/
    tests/<area>/*.spec.ts   # integration specs
    support/
      fixtures.ts            # test = base.extend({ network, mockDb, handlers })
      handlers/
        bootstrap.ts         # /api/, ui_auth, session, me (all services), ping, config, settings
        resources.ts         # resource collections and custom actions
      factories/             # typed builders per resource
      db.ts                  # per-test in-memory store + paginated list helper
      http.ts                # typed openapi-msw http objects + restCollection
      contract.ts            # ajv validator for every mocked response
      openapi/               # spec loading/patching + generated types
  tests/                     # E2E specs against a real backend (unchanged)
```

Separate Playwright config: `playwright/playwright.integration.config.ts`
defines the `integration chromium` project with `testDir: integration/tests`,
`fullyParallel: true`, `retries: 0`, a `webServer` that serves the built UI with
`vite preview` on port 4180 (not Vite's default, so another preview server is
never reused), and no coverage dependency at first. It is a separate config
rather than a project in `playwright.config.ts` so that the preview `webServer`
never starts for E2E runs and the E2E setup projects never run here;
`playwright.config.ts` ignores `integration/**`. Its grep is independent of the
`@not_mock` tag scheme. Run it with `npm run -w @ansible/playwright integration`.

## Example test

```ts
import { HttpResponse } from 'msw';
import { buildInventory } from '../../support/factories';
import { expect, test } from '../../support/fixtures';
import { collections } from '../../support/handlers/resources';
import { controller } from '../../support/http';

test('should list inventories', async ({ page, mockDb }) => {
  mockDb.seed(collections.controllerInventories, [buildInventory({ id: 1, name: 'Prod' })]);
  await page.goto('/execution/infrastructure/inventories');
  await expect(page.getByRole('link', { name: 'Prod' })).toBeVisible();
});

test('should show an error state when templates fail to load', async ({ page, network }) => {
  network.use(
    controller.get('/api/controller/v2/unified_job_templates/', ({ response }) =>
      response.untyped(HttpResponse.json({ detail: 'boom' }, { status: 500 }))
    )
  );
  await page.goto('/execution/templates');
  await expect(page.getByRole('heading', { name: 'Error loading templates' })).toBeVisible();
});
```

## Rollout plan

| Phase                     | Scope                                                                                                                                                                                                                | Exit criteria                                                                                                                                           |
| ------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **0. Foundation**         | Dependencies, OpenAPI type generation (incl. Swagger→OAS3), contract validator, `@msw/playwright` fixture, bootstrap handlers (auth, `me`, config, ping), `msw chromium` project, docs                               | An authenticated app shell renders with zero backend; any unmocked call fails the test                                                                  |
| **1. Pilot**              | One list/detail/form flow per service: Platform organizations, Controller templates/inventories, EDA activations. Includes empty, error, and pagination states                                                       | Pilot specs pass reliably (10× repeat with no flakes) in under 2 minutes                                                                                |
| **2. CI**                 | Add the `msw chromium` job to the PR workflow as a required check; publish traces on failure                                                                                                                         | Green on `devel` for 1 week                                                                                                                             |
| **3. Migration**          | Port `@not_mock` specs that test UI behavior (forms, validation, tables, wizards, settings, visual) area by area. Move `visualMockApi.ts` onto the shared handlers. Live-only specs stay in `playwright/tests/e2e/`. | Each ported live spec is deleted or slimmed in the same PR. A per-area migration tracker is kept (`scripts/migration-stats.ts` already exists for this) |
| **4. Contract hardening** | Commit the Gateway spec; nightly live-response validation; optionally share handlers with Vitest                                                                                                                     | All four services are validated at runtime                                                                                                              |

### Phase 0–1 status

Delivered on `feat/msw-integration-tests`: 20 specs in `playwright/integration/tests`
covering list, detail, and form flows for Platform organizations, Controller
templates and inventories, and EDA rulebook activations and projects, including
empty, error, filter, pagination, and delete states. The suite passes a
`--repeat-each=10` run (200 of 200) in under 2 minutes, with zero unhandled
requests and zero contract violations. The CI job (Phase 2) is a separate PR.

## Risks and mitigations

| Risk                                                                                                                                           | Mitigation                                                                                                                                                                                                                                                                              |
| ---------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| The committed specs are stale (some date from 2022–2024) and the existing interfaces note "discrepancies between swagger and actual responses" | Add `openapi:sync` with the Gateway spec (Phase 4). Where the spec is known to be wrong, apply a documented, narrow patch in `playwright/integration/support/openapi/specs.ts` (regenerated into the types and used by the runtime validator) instead of disabling validation globally. |
| AWX generic schemas are loose                                                                                                                  | Runtime validation still catches structural errors; tighten over time.                                                                                                                                                                                                                  |
| Mocks can hide integration bugs                                                                                                                | Keep a thin live E2E smoke suite and add nightly live-response validation.                                                                                                                                                                                                              |
| Long-polling and WebSocket traffic (job output)                                                                                                | `@msw/playwright` supports `ws` handlers; the first phases scope these flows out explicitly.                                                                                                                                                                                            |
| Learning curve                                                                                                                                 | Factories, `mockDb`, and examples in `playwright/integration/README.md`; update the `write-playwright-e2e` skill.                                                                                                                                                                       |

## Decisions requested

1. Approve the architecture (`@msw/playwright` + `openapi-msw` + ajv runtime
   validation + typed factories and an in-memory store).
2. Approve Phases 0–1 as the first deliverable: foundation plus pilot specs.
   Later phases follow as separate PRs.
3. Location: `playwright/integration`, separate from the E2E specs in
   `playwright/tests`, in the existing Playwright workspace and tooling.
