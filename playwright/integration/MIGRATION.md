# Live E2E to integration migration

Phase 3 of the [proposal](../../docs/dev/msw-integration-testing-proposal.md)
ports `@not_mock` E2E specs that test UI behavior to this suite, area by area.
Each area moves in one pull request, which deletes or slims the live specs it
replaces. Specs in `playwright/tests/e2e/` always run against a real backend,
so the tests that remain need no extra tag.

A live test stays live when it depends on backend behavior: source-control
imports, job execution, RBAC enforcement, or a `@tier1` nightly scenario.

| Area                      | Live tests before | Live tests after | Integration spec                                                        | Kept live                                                                                                                                                                                                                                    |
| ------------------------- | ----------------: | ---------------: | ----------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| EDA projects              |                15 |                3 | `tests/eda/projects.spec.ts`                                            | Project import from Git; OPTIONS validation (`@tier1`)                                                                                                                                                                                       |
| EDA credentials           |                21 |                6 | `tests/eda/credentials.spec.ts`, `tests/eda/credential-linking.spec.ts` | Create smoke; delete blocked by an event stream; one-per-type rule (Basic Analytics); credential requirements for activations, projects, and DEs (3)                                                                                         |
| EDA credential types      |                 7 |                3 | `tests/eda/credential-types.spec.ts`                                    | Invalid input configuration rejected by the API (schema validation); OPTIONS validation (`@tier1`, 2)                                                                                                                                        |
| EDA decision environments |                 6 |                1 | `tests/eda/decision-environments.spec.ts`                               | Create with pull policy (smoke for `pull_policy`, which the committed EDA spec does not document)                                                                                                                                            |
| EDA event streams         |                 8 |                2 | `tests/eda/event-streams.spec.ts`                                       | Create smoke (API derives stream type and URL); activation source mapping to an event stream                                                                                                                                                 |
| EDA rulebook activations  |                25 |                5 | `tests/eda/rulebook-activations.spec.ts`                                | Create smoke; edit after the project branch changes and the rulebook re-imports; rule audit after a real run; event persistence create smoke with the server's Rule Engine credential type, plus the skipped backend-default-credential case |

Counts are live tests, including tests in a `describe` that is tagged `@not_mock` as a whole.
