# Live E2E to integration migration

Phase 3 of the [proposal](../../docs/dev/msw-integration-testing-proposal.md)
ports `@not_mock` E2E specs that test UI behavior to this suite, area by area.
Each area moves in one pull request, which deletes or slims the live specs it
replaces. Specs in `playwright/tests/e2e/` always run against a real backend,
so the tests that remain need no extra tag.

A live test stays live when it depends on backend behavior: source-control
imports, job execution, RBAC enforcement, or a `@tier1` nightly scenario.

| Area                                         | Live tests before | Live tests after | Integration spec                                                                     | Kept live                                                                                                                                                                                 |
| -------------------------------------------- | ----------------: | ---------------: | ------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| EDA projects                                 |                15 |                3 | `tests/eda/projects.spec.ts`                                                         | Project import from Git; OPTIONS validation (`@tier1`)                                                                                                                                    |
| EDA credentials                              |                21 |                6 | `tests/eda/credentials.spec.ts`, `tests/eda/credential-linking.spec.ts`              | Create smoke; delete blocked by an event stream; one-per-type rule (Basic Analytics); credential requirements for activations, projects, and DEs (3)                                      |
| EDA credential types                         |                 7 |                3 | `tests/eda/credential-types.spec.ts`                                                 | Invalid input configuration rejected by the API (schema validation); OPTIONS validation (`@tier1`, 2)                                                                                     |
| EDA decision environments                    |                 6 |                1 | `tests/eda/decision-environments.spec.ts`                                            | Create with pull policy (smoke for `pull_policy`, which the committed EDA spec does not document)                                                                                         |
| EDA event streams                            |                 8 |                2 | `tests/eda/event-streams.spec.ts`                                                    | Create smoke (API derives stream type and URL); activation source mapping to an event stream                                                                                              |
| EDA rulebook activations                     |                25 |                5 | `tests/eda/rulebook-activations.spec.ts`                                             | Create smoke; edit after a project branch change and rulebook re-import; rule audit after a real run; event persistence smoke with the server's Rule Engine credential type               |
| EDA access management                        |                10 |                4 | `tests/eda/access-management.spec.ts`                                                | RBAC enforcement: a user role grants and denies an activation action; a team role grants and denies project access (4)                                                                    |
| EDA authentication                           |                 1 |                1 | None                                                                                 | Gateway user creation, then logout and login as that user                                                                                                                                 |
| Controller credentials                       |                25 |                6 | `tests/controller/credentials.spec.ts`                                               | Create smoke; team and user access wizards (5, left for the Controller access batch)                                                                                                      |
| Controller credential types                  |                15 |                2 | `tests/controller/credential-types.spec.ts`                                          | Input change on a type in use rejected by the API; deleting a managed type                                                                                                                |
| Controller schedules                         |                12 |                1 | `tests/controller/schedules.spec.ts`                                                 | Create, edit and delete smoke                                                                                                                                                             |
| Controller notifiers                         |                14 |                2 | `tests/controller/notifiers.spec.ts`                                                 | Sending a test notification from the list and the details page (2)                                                                                                                        |
| Controller management jobs                   |                10 |                3 | `tests/controller/management-jobs.spec.ts`                                           | Management job launches: Cleanup Expired Sessions, and two with retention days                                                                                                            |
| Controller hosts and groups                  |                28 |               11 | `tests/controller/hosts-groups.spec.ts`                                              | Ad-hoc commands from hosts, groups, related groups, group hosts, and smart and constructed inventories (8); job template launches against regular, smart, and constructed inventories (3) |
| Controller inventories and inventory sources |                16 |                3 | `tests/controller/inventories.spec.ts`, `tests/controller/inventory-sources.spec.ts` | Constructed inventory sync, and sync failure in strict mode (2); inventory source create from a project (smoke)                                                                           |

Counts are live tests, including tests in a `describe` that is tagged `@not_mock` as a whole.

Known gaps found while migrating:

- **EDA decision environment edit, pull policy:** the edit form reads the pull
  policy choices from `actions.POST` of the detail OPTIONS, which a detail
  endpoint does not return, so the select has no options against the real API.
  The integration test for it is skipped until the form is fixed.
- **EDA decision environment role wizards:** the user and team wizards send
  `content_type: 'eda.decision-environment'`; the API's value is
  `eda.decisionenvironment`. The API derives the content type from the role,
  so nothing breaks today.
- **Access tabs after a role wizard:** the wizards return to the access tab
  without revalidating its list, so finishing within SWR's 2 s deduping window
  shows the old list. The integration spec turns deduping off, as the live
  suite's `setup.ts` does.
- **Controller host and group edit forms:** after saving they return to the
  details page without revalidating the record
  (`InventoryHostForm.tsx:215`, `GroupEdit.tsx:48`), so within SWR's 2 s
  deduping window the page shows the old values. The spec turns deduping off.
- **Controller related group disassociate:** the UI sends
  `disassociate: <parent group id>` instead of `true`
  (`useDisassociateGroups.tsx:35`); the API only checks the field is present.
- **Controller inventory edit:** saving returns to the details page without
  revalidating the inventory; the spec turns SWR deduping off.
- **Controller inventory source form:** `InventorySourceSubForm.tsx:59` requests
  `/projects/{id}` without the trailing slash, which the mock fails, so the
  "Source control branch" field is not covered.
- **Controller inventory source notifications:** `ResourceNotifications.tsx:69`
  also requests `notification_templates_approvals`, which inventory sources
  do not have; the tab ignores the error.
