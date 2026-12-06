# Live E2E to integration migration

Phase 3 of the [proposal](../../docs/dev/msw-integration-testing-proposal.md)
ports `@not_mock` E2E specs that test UI behavior to this suite, area by area.
Each area moves in one pull request, which deletes or slims the live specs it
replaces. Specs in `playwright/tests/e2e/` always run against a real backend,
so the tests that remain need no extra tag.

A live test stays live when it depends on backend behavior: source-control
imports, job execution, RBAC enforcement, or a `@tier1` nightly scenario.

| Area         | Live tests before | Live tests after | Integration spec             | Kept live                                              |
| ------------ | ----------------: | ---------------: | ---------------------------- | ------------------------------------------------------ |
| EDA projects |                15 |                3 | `tests/eda/projects.spec.ts` | Project import from Git; OPTIONS validation (`@tier1`) |

Count live tests with `git grep -c "@not_mock" -- playwright/tests/e2e/<area>`.
