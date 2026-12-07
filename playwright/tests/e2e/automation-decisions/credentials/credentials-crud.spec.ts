import { edaAPI } from '@ansible/playwright/commands/apiClient';
import { clickPageAction } from '@ansible/playwright/commands/clickPageAction';
import { clickTableRow } from '@ansible/playwright/commands/clickTableRow';
import { isSaaS } from '@ansible/playwright/commands/getTopologyType';
import { createE2EName } from '@ansible/playwright/commands/createE2EName';
import { navigateTo } from '@ansible/playwright/commands/navigateTo';
import { setupAfter, setupBefore } from '@ansible/playwright/commands/setup';
import { EdaCredential } from '@ansible/playwright/utils';
import { expect, test } from '@playwright/test';

// Skip all tests if running on SaaS deployment
test.beforeAll(() => {
  if (isSaaS()) {
    test.skip(true, 'EDA credentials not available on SaaS deployments');
  }
});

test.beforeEach(setupBefore({ path: '/decisions/infrastructure/credentials' }));
test.afterEach(setupAfter);

// UI behavior is covered by playwright/integration/tests/eda/credentials.spec.ts.
// This test checks the backend rule that blocks deleting a credential that an
// event stream references.
test.describe('EDA Credentials - CRUD Operations', () => {
  test(
    'should show error when deleting credential in use by event stream',
    { tag: ['@not_mock'] },
    async ({ page }) => {
      const credentialName = createE2EName('event-stream-credential');
      const eventStreamName = createE2EName('event-stream');
      let credentialId: number | undefined;
      let eventStreamId: number | undefined;

      try {
        await test.step('Create Basic Event Stream credential', async () => {
          const credential = await EdaCredential.api.create(page, {
            name: credentialName,
            credentialTypeName: 'Basic Event Stream',
            description: 'Credential for event stream',
            inputs: {
              username: 'testuser',
              password: 'testpass',
            },
          });
          credentialId = credential.id;
        });

        await test.step('Create event stream using the credential', async () => {
          const eventStream = (await edaAPI.post(page, '/event-streams/', {
            name: eventStreamName,
            event_stream_type: 'basic',
            eda_credential_id: credentialId,
            organization_id: 1,
          })) as { id: number };
          eventStreamId = eventStream.id;
        });

        await test.step('Navigate to credential details', async () => {
          await navigateTo(page, 'Automation Decisions', 'Infrastructure', 'Credentials');
          await expect(
            page.getByRole('heading', { name: 'Credentials', exact: true })
          ).toBeVisible();

          await clickTableRow(
            {
              text: credentialName,
              pageTitle: 'Credentials',
              filterLabel: 'Name',
              filterValue: credentialName,
              clearFilters: true,
            },
            page
          );
          await expect(
            page.getByRole('heading', { name: credentialName, exact: true })
          ).toBeVisible();
        });

        await test.step('Attempt delete and verify error', async () => {
          const deleteResponsePromise = page.waitForResponse(
            (response) =>
              response.url().includes('/eda-credentials/') &&
              response.url().includes('?force=true') &&
              response.request().method() === 'DELETE' &&
              response.status() === 409
          );

          await clickPageAction('Delete credential', page);
          await page.getByRole('checkbox', { name: 'Yes, I confirm that I want to' }).check();
          await page.getByRole('button', { name: 'Delete credentials' }).click();

          // Verify error message
          await expect(
            page.getByText(
              new RegExp(
                `Credential ${credentialName} is being referenced by some event streams and cannot be deleted`
              )
            )
          ).toBeVisible();

          const deleteResponse = await deleteResponsePromise;
          expect(deleteResponse.status()).toBe(409);

          await page
            .getByRole('dialog')
            .getByRole('contentinfo')
            .getByRole('button', { name: 'Close' })
            .click();
        });
      } finally {
        // Cleanup in reverse order
        if (eventStreamId) {
          try {
            await edaAPI.delete(page, `/event-streams/${eventStreamId}/`, { expectStatus: 204 });
          } catch {
            // Ignore cleanup errors
          }
        }
        if (credentialId) {
          try {
            await edaAPI.delete(page, `/eda-credentials/${credentialId}/`, {
              expectStatus: 204,
            });
          } catch {
            // Ignore cleanup errors
          }
        }
      }
    }
  );
});
