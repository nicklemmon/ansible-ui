# Integration tests (MSW)

Browser tests for the platform UI with **every API response mocked** by
[MSW](https://mswjs.io/) handlers. The tests drive the production build in
Chromium and WebKit through user-facing locators, like the live E2E suite, but
need no AAP backend, no credentials, and no shared test data. Mocked Controller, EDA, and
Hub responses are checked against the backend OpenAPI contracts, so those mocks
cannot drift from the API unnoticed. Gateway has no committed spec yet; its
responses are listed per test as unvalidated (see [OpenAPI contracts](#openapi-contracts)).

Integration tests live here, in `playwright/integration/`. End-to-end tests that
hit a real backend live in `playwright/tests/` and use `playwright.config.ts`.
The two suites never share specs, fixtures, or configs.

See the [proposal](../../docs/dev/msw-integration-testing-proposal.md) for the
design and rollout plan.

## Running

```bash
# Build the UI once, and again after app code changes. This is a lean build
# (no gzip copies, no source maps); the regular `npm run -w @ansible/platform-ui build`
# works too.
npm run -w @ansible/playwright integration:build

# Run every integration spec in Chromium and WebKit (starts `vite preview` of
# platform/dist on port 4180)
npm run -w @ansible/playwright integration

# One browser only
npm run -w @ansible/playwright integration -- --project="integration chromium"
npm run -w @ansible/playwright integration -- --project="integration webkit"

# Pass Playwright arguments after --
npm run -w @ansible/playwright integration -- integration/tests/platform --headed
npm run -w @ansible/playwright integration -- --repeat-each=10
```

`playwright/scripts/run-msw-tests.sh [args]` runs the same suite with the Node
version from `.nvmrc`, in Chromium only unless `--project` picks a browser. Set
`INTEGRATION_UI_PORT` to use another port. The HTML report is written to
`playwright/integration-report/`. Traces are recorded only in CI; pass
`--trace=retain-on-failure` to record them locally. Install WebKit once with
`npx playwright install webkit`.

The suite uses its own config, `playwright/playwright.integration.config.ts`.
`playwright.config.ts` ignores `integration/**`, so the preview server never
starts for E2E runs and the E2E setup projects never run here.

### CI

`.github/workflows/integration-tests.yml` runs the suite on every pull request
(docs-only changes are skipped) and on pushes to `devel`, as two jobs: Chromium
(`Integration tests (MSW)`) and WebKit (`Integration tests (MSW) (WebKit)`). To
keep it fast it caches `node_modules`, the browsers, and the UI build. The build
cache key is a hash of the UI sources (`frontend`, `framework`, `platform`,
`locales`, the lockfile, and the build command and config), so a PR that only changes tests reuses
the build. The Chromium job also runs `integration:check`. On failure, the HTML report,
traces, and screenshots are uploaded as the `integration-report-<browser>` artifact.

### Lint

The repository ESLint config adds two rules for this folder: mocks may not
answer with `HttpResponse.redirect` (WebKit cannot fulfill a mocked redirect),
and `test.skip` and `test.fixme` need a condition and a reason. The advisory
guardrails (`npm run eslint:guardrails`) cover this folder too.

## How a test works

```ts
import { buildGatewayOrganization } from '../../support/factories';
import { expect, test } from '../../support/fixtures';
import { collections } from '../../support/handlers/resources';

test('should list organizations', async ({ page, mockDb }) => {
  mockDb.seed(collections.gatewayOrganizations, [buildGatewayOrganization({ name: 'Default' })]);
  await page.goto('/access/organizations');
  await expect(page.getByRole('link', { name: 'Default' })).toBeVisible();
});
```

Specs live in `integration/tests/<area>/`. Import `test` and `expect` from
`integration/support/fixtures`. Each test gets:

| Fixture    | Purpose                                                                                                                        |
| ---------- | ------------------------------------------------------------------------------------------------------------------------------ |
| `mockDb`   | A fresh in-memory backend (`support/db.ts`). The bootstrap seeds an authenticated superuser; resource collections start empty. |
| `network`  | The `@msw/playwright` network fixture. `network.use(...)` overrides a handler for one test.                                    |
| `handlers` | Option for extra default handlers in a file: `test.use({ handlers: [[a, b], { option: true }] })` (see below).                 |

Pass more than one handler to `test.use` as `[[a, b], { option: true }]`:
Playwright reads a bare two-element array whose second item is an object as a
`[value, options]` fixture tuple.

The OpenAPI contracts are built once per worker before its first test, so the
first test in a worker does not pay for it. Once a test ends, any `/api/`
request the page still makes is aborted rather than sent to the preview server.

The `network` fixture is automatic. After every test it fails the test if:

- any `/api/` request had no handler (the catch-all answers 501 and records it),
- any request went to another origin (it is aborted, never sent), or
- any mocked response violated the OpenAPI contract.

Responses are validated in the test process before they reach the browser, so
none are missed when a test ends mid-request. The fixture attaches
`unhandled-requests`, `contract-violations`, `unvalidated-responses` (paths with
no committed spec), and `ignored-filters` (see below) to the test result.

## Seeding data

Factories in `support/factories/` return complete, contract-valid records with fixed
ids and timestamps. Override only what the test cares about:

```ts
mockDb.seed(collections.controllerJobTemplates, [
  buildJobTemplate({ id: 1, name: 'Patch Linux Hosts' }),
]);
```

`mockDb` list handlers behave like Django REST Framework: `page`, `page_size`,
`order_by`/`ordering`, `field` and `field__<lookup>` (`exact`, `iexact`,
`contains`, `icontains`, `startswith`, `istartswith`, `endswith`,
`iendswith`, `in`, `isnull`, `gt`, `gte`, `lt`, `lte`, `regex`, `iregex`),
`or__` and `not__` prefixes, and comma-separated exact values (`type=a,b`).
Related-field lookups (`credential_type__kind=external`) follow nested
objects in the stored records, and `<field>__id` also matches a related field
stored as its id (`execution_environment__id=1` on `execution_environment: 1`).
Filters the store cannot apply, such as a
related field the records only hold as an id (`organization__name__icontains`
on a record with `organization_id`) or fields no record has, are ignored and
listed in the `ignored-filters` attachment. Do not assert on the effect of an
ignored filter; override the handler instead. Create, update, and delete handlers write to the store, so a
page reloads with the change. Assert on server state with
`mockDb.get(collection, id)`.

`mockDb` does not reproduce backend rules (RBAC, cascades, validation). Override
a handler when a test needs a specific server reaction.

## Overriding a handler

```ts
import { HttpResponse } from 'msw';
import { controller } from '../../support/http';

network.use(
  controller.get('/api/controller/v2/unified_job_templates/', ({ response }) =>
    response.untyped(HttpResponse.json({ detail: 'boom' }, { status: 500 }))
  )
);
```

`controller`, `eda`, and `hub` from `support/http.ts` are
[openapi-msw](https://github.com/christoph-fricke/openapi-msw) `http` objects
typed from the OpenAPI specs: paths, params, and bodies are checked by `tsc`.
Use `response(200).json(...)` for documented responses and
`response.untyped(...)` for statuses the spec does not document (most error
responses). Use `<service>.untyped.get(...)` only when the spec documents no
response body for an endpoint. `gateway` is plain `msw` `http`, because no
Gateway spec is committed yet. `restCollection` handlers are also untyped; their
responses are still validated at runtime.

## Adding a resource

1. Add a factory in `support/factories/` typed from the generated schema
   (`ControllerSchema<'Inventory'>`) or from `platform/interfaces` for Gateway.
2. Add a collection name to `collections` in `support/handlers/resources.ts` and
   register its handlers, usually with `restCollection(db, { collection, path })`.
   If the API's plain filter is not an exact match (EDA's `name` is a
   case-insensitive prefix), map it with `filterLookups: { name: 'name__istartswith' }`.
   Add typed handlers for custom actions (`/launch/`, `/enable/`).
3. Add the endpoints the page needs that are not resources (for example
   settings) to `support/handlers/bootstrap.ts` only if every page needs them;
   otherwise add them to `resources.ts` or to the spec with `network.use`.
   Pass `create: (body, id) => ({ ...buildX({ id }), ...body, id })` so POSTed
   records are complete and contract-valid.
4. If the detail endpoint returns a different shape from the list (EDA returns
   `ActivationRead` and `ProjectRead` with nested `organization` objects),
   register a typed `GET .../{id}/` handler before `restCollection` that maps
   the stored record (see `toActivationDetail` in `support/handlers/eda-rulebook-activations.ts` and `toProjectRead`).
5. Write the spec and run it. The unhandled-request attachment lists the calls
   that still need handlers, and the contract-violations attachment lists
   responses that do not match the spec.

Current specs (migration progress from the live suite is tracked in
[MIGRATION.md](MIGRATION.md)):

- Platform organizations: list, filter, pagination, delete, details, create wizard.
- Platform team membership: team users and administrators, and a user's teams.
  Membership is a `Team Member` or `Team Admin` role assignment on the team;
  `teams/{id}/users/`, `teams/{id}/admins/` and `users/{id}/teams/` are
  derived from those assignments.
- Platform role assignment: the Assign roles wizard on team and user Roles tabs,
  for a credential role (resource step) and a system role (no resource step).
- Platform OAuth applications: create, details, edit and delete. The form reads
  its algorithm, grant type and client type choices from `OPTIONS applications/`,
  which specs supply with `applicationOptionsHandler`.
- Platform organization members: the Users, Administrators and Teams tabs.
  Membership is a `shared.organization` role assignment; administrators hold
  `Organization Admin`. Assignments accept `team_ansible_id` and
  `object_ansible_id`, and assigning a role that is already held returns the
  existing assignment, as the gateway does.
- Platform authentication methods: `support/handlers/platform-authenticators.ts`
  serves plugin schemas for Local, LDAP, Azure AD, GitHub, Google OAuth and
  TACACS+, authenticator and map CRUD, masked secrets, and the gateway's
  clean-text validation of map triggers.
- Platform organization notifications: the Notifications tab toggles
  notifiers on the organization's Controller twin through
  `organizations/{id}/notification_templates_<event>/`, which the spec patch
  documents as 204 associations.
- Settings: the Controller category pages read and save through
  `settings/all/`; the mock stores each key under the category that owns it.
  User preferences, subscription compliance (compliant and out of compliance)
  and the feature flags page for a normal user are in
  `tests/platform/settings.spec.ts`.
- Overview: `support/handlers/platform-overview.ts` answers the Controller
  dashboard, its jobs graph, Controller `ping/`, the Hub API root and EDA
  rule audits, so the overview page and the About modal render.
- Inherited access: `role_user_access` adds an `indirect` Team Member
  assignment for each member of a team that holds a role on the object, so
  resource User Access tabs show inherited access. One user's
  `role_user_access/.../<ansible_id>/` lists their team memberships with the
  team's role as the intermediary role, for the Manage roles page.
- Hub signing: `test.use({ handlers: [hubSigningHandler] })` turns on the
  signing feature flags and names the signing services in the Hub settings.
  `POST _ui/v1/collection_signing/` and the container repository `sign/`
  mark the records signed and return a completed task. `specs.ts` documents
  the 202 the collection signing endpoints return.
- Controller templates (list, delete); inventories (list, details, create with
  all fields, edit, duplicate, delete, bulk delete), smart inventories (create,
  edit, delete) and constructed inventories (create, delete, input inventory
  order); inventory sources (edit, EC2 create, schedule delete, notifier toggles).
- Controller credentials: list, search, edit, delete, bulk delete, duplicate,
  details, Job Templates tab, type-specific forms (Vault, cloud, machine prompts
  and privilege escalation, custom types), sub-key pattern validation, external
  credential tests, and input-source linking on create and edit.
- Controller credential types: search and user filters, create with JSON or YAML
  configuration, edit, delete, bulk delete with the read-only warning, in-use
  delete errors, and the Credentials tab.
- Controller schedules: create wizard with count, until and time-zone endings,
  preview request, prompts, survey and exceptions, management job days to keep,
  rule edits, survey answers on edit, enable toggle, and bulk delete.
- Controller notifiers (create for all nine types, edit, duplicate, delete, bulk
  delete) and management jobs (list, generated schedules, schedule create, edit
  and delete).
- Controller hosts and groups: host create, edit, delete, bulk delete, facts, and
  group association from standalone and inventory host pages; smart and
  constructed host restrictions; group create with variables, edit, bulk delete,
  related groups, and group hosts.
- Controller infrastructure: execution environments (create, edit from details
  and list, delete, bulk delete, Templates tab); instance and container groups
  (create, edit from list and details, delete, bulk delete); instances on
  Kubernetes (add, listener port validation, disable, remove, bulk remove, peers,
  listener addresses); instance group membership (associate, toggle, bulk
  disassociate); and the topology view (nodes, sidebar links, a 50-node mesh).
- Controller administration: policy settings (details, edit form, save with a
  secret token), the Automation Execution settings navigation, activity stream
  links to resources, project edit, duplicate and Job Templates tab, job delete
  from a row and the toolbar, and job template form validation (duplicate machine
  or vault credentials, invalid extra-vars YAML).
- Controller access management: assigning user and team roles to credentials,
  execution environments and instance groups from their access tabs, removing
  team roles, and removing a user role from the Manage roles page.
- Hub namespaces: create with resources and links, edit, delete from details and
  in bulk, the CLI configuration URL, and the empty Collections tab.
- Hub collection remotes: create and delete from a row, bulk delete, edit with
  credentials and advanced options, an empty requirements file, and saving a
  field that was typed into and cleared. Pulp operations that run as tasks
  answer 202 and `/tasks/{id}/` reports them completed.
- Hub remote registries: card, list and table views with bulk delete, sync
  status, indexing (offered only for registry.redhat.io), create, delete and
  edit.
- Hub repositories: create (details show labels, remote and retained versions),
  edit with a pipeline label and a remote, delete (and the disabled delete of a
  protected repository), sync from the list, and copying the CLI configuration.
- Hub collection approvals: approving a collection moves it from `staging` to
  the approved repository; rejecting moves it to `rejected`. The collection
  version search and Pulp's move and copy are backed by `hub-collections.ts`.
- Hub collection details: details and documentation, the distributions that
  serve a collection, deleting a version from one repository or a collection
  from the system, copying a version to another repository, and deprecating and
  undeprecating. Hub feature flags are a standalone install's defaults
  (repositories shown, no signing service).
- Hub my imports and task management: opening a namespace's imports and
  resetting to the empty state, an import with its log, and a task's details.
- Hub execution environments: creating a remote execution environment, editing
  its description and upstream name, deleting it, adding and editing its README,
  and its images and activity tabs.
- Hub access: assigning a user role and assigning and removing a team role on a
  namespace, an execution environment (its container namespace), a repository
  and a remote. The gateway `role_user_access` list backs the Hub User Access
  tabs; Hub objects are addressed by uuid.
- Platform teams and users: create, edit and delete from the list and details
  pages, and bulk delete. Creating an auditor assigns the `Platform Auditor`
  system role, which marks the user `is_platform_auditor`.
- Platform roles: creating custom roles from the gateway's role types, required
  field and duplicate name validation, editing, and deleting. Role names are
  unique on create and update, as in the API.
- Platform organizations: create with policy enforcement, edit, delete and
  bulk delete, and OPTIONS-driven name validation. A new gateway organization
  gets a Controller twin with the same `ansible_id` (the wizard waits for it and
  PATCHes `opa_query_path` there); renames and deletes follow.
- EDA projects: list, edit, delete, bulk delete, sync, sync warnings, details,
  create, and update-on-launch options.
- EDA credentials: list, filter, details, create, edit, delete, bulk delete, and
  in-use deletes.
- EDA credential linking: testing external credentials, test failures, linking
  and clearing fields, relinking on edit, the external-only credential picker, and
  links on details pages.
- EDA credential types: bulk delete, create with generated extra vars, API errors,
  edit, custom fields in the credential form, and the Credentials tab list and delete.
- EDA decision environments: list, filter, delete, bulk delete, in-use forced
  delete, details, edit, and create with pull policy and credential.
- EDA event streams: list, filter, forwarding toggle, bulk delete, create, edit,
  delete, activations tab, in-use delete guard, and activation links.
- EDA rulebook activations: list, disable, details, delete, bulk delete, restart
  and restart alerts, create and edit forms (auto-restart, event persistence, event
  stream mappings), and duplicate.
- EDA access management: assigning user and team roles through the User Access
  and Team Access wizards, wizard validation, and bulk team role removal, for
  credentials and decision environments.

## OpenAPI contracts

| Service    | Committed spec                                                                                | App URL prefix        | Runtime validation |
| ---------- | --------------------------------------------------------------------------------------------- | --------------------- | ------------------ |
| Controller | `frontend/awx/interfaces/generated-from-swagger/swagger.json` (Swagger 2, converted to OAS 3) | `/api/controller/v2/` | Yes                |
| EDA        | `frontend/eda/interfaces/generated/openapi.json`                                              | `/api/eda/v1/`        | Yes                |
| Hub        | `frontend/hub/interfaces/swagger.json`                                                        | `/api/galaxy/`        | Yes                |
| Gateway    | None yet (Phase 4)                                                                            | `/api/gateway/v1/`    | No (reported)      |

`support/openapi/specs.ts` loads each spec, rewrites its paths to the URLs the
UI calls, and applies documented patches. `support/contract.ts` validates every
mocked JSON response with Ajv. Paths without a spec must be listed in
`unvalidatedPrefixes` there (Gateway, metrics, Lightspeed, and `/api/`); any
other unknown `/api/` path is a violation. Endpoints the API serves but a
committed spec omits (EDA credential input sources, the external credential test actions, and Controller receptor addresses; entries may contain `{param}` segments) go in
`undocumentedServicePaths`; they are accepted only when the spec has no match,
and the contract fails to build once the spec documents them. A 301 that only
appends a trailing slash (Django's `APPEND_SLASH`) is not validated; the
redirected request is. It reports a violation when the endpoint or method is
not in the spec, a success status is not documented, or the body does not match
the schema. Error statuses are validated only when the spec documents them.

### Regenerating types

```bash
npm run -w @ansible/playwright integration:generate   # rewrite support/openapi/generated/*.d.ts
npm run -w @ansible/playwright integration:check      # fail if the generated types are stale
```

Run `integration:generate` after a committed spec or a patch in `specs.ts` changes, and
commit the result.

### Contract patches

When a spec is known to be wrong, patch it in the service's `patch` function in
`support/openapi/specs.ts` with a comment that explains the real API behavior. Keep
patches as narrow as possible; never disable validation for a whole service.
Current patches:

- **Controller:** `related` and `summary_fields` are typed as strings in the
  generated swagger but are objects in API responses. They are widened to
  objects.
- **Controller:** `managed`, `cloud` and `kubernetes` on credentials and
  `managed` on credential types are booleans, not strings; credential `kind` and
  credential type `namespace` can be null.
- **Controller:** `POST credentials/{id}/test/` and `POST credential_types/{id}/test/`
  also answer 202 with an empty body; the spec documents only 201.
- **Controller:** `GET /feature_flags_state/` (flag names mapped to booleans,
  read by the credential form) is missing from the spec and is added.
- **Controller:** the schedule wizard reads fields the swagger mistypes:
  `JobTemplate.project` is a nullable integer; `Schedule.dtend` and `next_run`
  are nullable and the `job_type` and `verbosity` enums accept null; `JobLaunch`
  returns object `defaults` and `job_template_data`, boolean flags and string
  arrays. `POST /schedules/preview/` answers 200 with `{ local, utc }`, and
  `GET /job_templates/{id}/survey_spec/` returns the survey object.
- **Controller:** sub-lists that attach with `{ id }` and detach with
  `{ id, disassociate }` answer 204, but the spec documents only 201; 204 is
  added for the group, host and inventory group sub-lists the UI uses.
- **Controller:** `GET /hosts/{id}/ansible_facts/` returns a free-form object,
  but the spec types it as `AnsibleFacts`, which requires `name`; it is widened.
- **Controller:** the swagger predates or mistypes parts of the inventory API:
  the `constructed` inventory kind and `Inventory.opa_query_path` are added,
  `InventorySource.source_project` is an integer, `GET /projects/{id}/inventories/`
  returns path strings, `/constructed_inventories/` and
  `/inventories/{id}/input_inventories/` are added, and 204 is documented for
  associating instance groups, labels and notifiers.
- **Controller:** `managed` on execution environments is a boolean, and an
  execution environment's `pull` may be blank (`''`, the form's "None"), which
  the enum omits. Instance capacity and health fields (`consumed_capacity`,
  `percent_capacity_remaining`, `health_check_pending`, `errors`) are typed as
  non-empty strings but are numbers, a flag and a possibly empty string.
  `GET /instances/{id}/peers/` returns receptor addresses, not instances, and
  204 is documented for `/instance_groups/{id}/instances/` associations.
  `/receptor_addresses/` is undocumented and listed in `contract.ts`.
- **Controller:** `GET /settings/{category_slug}/` returns only that category's
  fields, but `SettingSingleton` requires the `system` and `jobs` fields, so its
  `required` list is dropped. Computed fields of `UnifiedJobList`
  (`unified_job_template`, `launched_by`, `elapsed`, `canceled_on`,
  `work_unit_id`, `job_explanation`, `controller_node`) and
  `ActivityStream.changes` are retyped, and `GET /projects/{id}/playbooks/`
  returns a list of strings.
- **Hub:** the namespace serializers describe `groups` as a string; the API
  returns a list of groups with their object roles (`HubNamespace.tsx`).
- **Hub:** galaxy_ng's `_ui/v1/execution-environments/registries/` views are
  not in the spec, so that path is listed in `contract.ts`.
- **Hub:** in the collection version search, `RepositoryResponse.gpgkey` is
  nullable, and `contents` in `CollectionSummaryResponse` and
  `ansible.CollectionVersionResponse` is a list; an import's `messages` is a list
  and its `error` is nullable.
- **EDA:** the committed spec predates fields the API returns and the UI reads:
  `update_revision_on_launch`, `scm_update_cache_timeout`, and
  `last_synced_at` on projects, `restart_on_project_update` on activations, `pull_policy` on decision environments (an enum of `always`, `missing` and `never`), and `enable_persistence`, `rule_engine_credential_id`, and `rule_engine_credential` on activations.
  They are added as optional properties. The patch throws if the spec already
  defines one of them, so it is removed when the spec is refreshed.
- **EDA:** `EventStreamOut.organization` is typed as a string but the API
  returns an organization reference; it is replaced with `OrganizationRef`.
- **EDA:** `PATCH /activations/{id}/` and `POST /activations/{id}/copy/` are
  missing from the spec and are added; the patch throws once the spec defines them.
- **EDA:** `GET /role_user_access/{model_name}/{pk}/` (the User Access tab list)
  is missing from the spec. It is added with `RoleUserAccess` and
  `PaginatedRoleUserAccessList` schemas that describe the fields the UI
  declares (`UserRoleAccess.ts`), with `url`, `related.details` and the
  assignment `type` and role `url` optional; the patch throws once the spec
  defines them.

## Troubleshooting

- **Test fails with "Every request must be answered by an MSW handler":** open
  the `unhandled-requests` attachment and add handlers for the listed calls.
- **Test fails with a contract violation:** fix the factory or handler so it
  returns what the API returns. If the spec is wrong, add a patch (see above).
- **Page shows stale UI:** rebuild with `npm run -w @ansible/platform-ui build`.
- **Port 4180 is busy:** set `INTEGRATION_UI_PORT`. Locally an already running server on
  the port is reused.
- Traces and screenshots of failed tests are in `playwright/test-results/`;
  `error-context.md` holds the page's ARIA snapshot.
