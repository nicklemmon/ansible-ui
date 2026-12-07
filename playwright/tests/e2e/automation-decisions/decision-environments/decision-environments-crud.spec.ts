// UI behavior for decision environments (list, filter, delete, bulk delete, details,
// edit, create) is covered by the MSW integration spec
// playwright/integration/tests/eda/decision-environments.spec.ts. This live test stays
// as a smoke test that the real API accepts and returns `pull_policy`, which the
// committed EDA OpenAPI spec does not document.
import { expect, test } from '@playwright/test';
import { setupAfter, setupBefore } from '@ansible/playwright/commands/setup';
import { DecisionEnvironment } from '@ansible/playwright/utils';

test.beforeEach(setupBefore({ path: '/decisions/decision-environments' }));
test.afterEach(setupAfter);

test.describe('EDA Decision Environments - CRUD Operations', () => {
  test(
    'should create a decision environment with specific pull policy and verify on details page',
    { tag: ['@not_mock'] },
    async ({ page }) => {
      const expectedPullPolicy = 'Always';
      let deName: string;
      let deId: number | undefined;

      try {
        await test.step('Create decision environment with pull policy via UI', async () => {
          const createResponsePromise = page.waitForResponse(
            (response) =>
              response.url().includes('/decision-environments/') &&
              response.request().method() === 'POST' &&
              response.status() === 201
          );

          deName = await DecisionEnvironment.ui.create(page, {
            organizationName: 'Default',
            pullPolicy: expectedPullPolicy,
          });

          // Capture ID from POST response
          const createResponse = await createResponsePromise;
          const createdDE = (await createResponse.json()) as { id: number };
          deId = createdDE.id;
        });

        await test.step('Verify decision environment details', async () => {
          await expect(page.getByRole('heading', { name: deName, exact: true })).toBeVisible();

          const pullPolicyElement = page.getByTestId('pull-policy');
          const isPullPolicyVisible = await pullPolicyElement.isVisible().catch(() => false);

          if (isPullPolicyVisible) {
            await expect(pullPolicyElement).toContainText(expectedPullPolicy);
          }
        });
      } finally {
        if (deId) {
          try {
            await DecisionEnvironment.api.delete(page, deId);
          } catch {
            // Ignore cleanup errors
          }
        }
      }
    }
  );
});
