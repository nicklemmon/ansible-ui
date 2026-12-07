// Event stream list, form, details, and delete UI is covered by the MSW integration
// spec playwright/integration/tests/eda/event-streams.spec.ts. This smoke test stays
// live to check that the API derives the stream type and URL from a real credential.
import { isSaaS } from '@ansible/playwright/commands/getTopologyType';
import { createE2EName } from '@ansible/playwright/commands/createE2EName';
import { navigateTo } from '@ansible/playwright/commands/navigateTo';
import { setupAfter, setupBefore } from '@ansible/playwright/commands/setup';
import { singleSelectByLabel } from '@ansible/playwright/commands/singleSelectByLabel';
import { EdaCredential, EventStream } from '@ansible/playwright/utils';
import { expect, test } from '@playwright/test';

test.beforeEach(setupBefore({ path: '/decisions/event-streams' }));
test.afterEach(setupAfter);

test.describe('EDA Event Streams - CRUD Operations', () => {
  test(
    'should create an event stream and assert the information on details page',
    { tag: ['@not_mock'] },
    async ({ page }) => {
      if (isSaaS()) {
        test.skip();
        return;
      }

      const eventStreamName = createE2EName('event-stream');
      const credentialName = createE2EName('event-stream-credential');
      let eventStreamCreated = false;
      let credentialId: number | undefined;

      try {
        await test.step('Create credential via API', async () => {
          const credential = await EdaCredential.api.create(page, {
            name: credentialName,
            credentialTypeName: 'Basic Event Stream',
            description: 'Credential for event stream test',
            inputs: {
              username: 'testuser',
              password: 'testpass',
            },
          });
          credentialId = credential.id;
        });

        await test.step('Navigate and start creation', async () => {
          await navigateTo(page, 'Automation Decisions', 'Event Streams');
          await expect(
            page.getByRole('heading', { name: 'Event Streams', exact: true })
          ).toBeVisible();
          await page.getByText('Create event stream').click();
        });

        await test.step('Verify create form loaded', async () => {
          await expect(
            page.getByRole('heading', { name: 'Create event stream', exact: true })
          ).toBeVisible();
        });

        await test.step('Fill event stream form', async () => {
          await page.getByRole('textbox', { name: 'Name', exact: true }).fill(eventStreamName);
          await singleSelectByLabel('Organization', 'Default', page);
        });

        await test.step('Select event stream type', async () => {
          await page.getByRole('button', { name: 'Event stream type' }).click();
          await page.getByRole('textbox', { name: 'Search input' }).fill('Basic Event Stream');
          await page.getByRole('option', { name: 'Basic Event Stream Credential' }).click();
        });

        await test.step('Select credential', async () => {
          await page.getByRole('button', { name: 'Credential' }).click();
          await page.getByRole('textbox', { name: 'Search input' }).click();
          await page.getByRole('textbox', { name: 'Search input' }).fill(credentialName);
          await page.getByRole('option', { name: credentialName }).click();
        });

        await test.step('Submit and verify details', async () => {
          await page.getByRole('button', { name: 'Create event stream', exact: true }).click();
          await expect(
            page.getByRole('heading', { name: eventStreamName, exact: true })
          ).toBeVisible();
          eventStreamCreated = true;

          // Verify details page
          await expect(page.getByTestId('name')).toContainText(eventStreamName);
          await expect(page.getByTestId('event-stream-type')).toContainText('basic');
          await expect(page.getByTestId('url')).toContainText('external_event_stream');
        });
      } finally {
        // Cleanup event stream
        if (eventStreamCreated) {
          await EventStream.api.deleteByName(page, eventStreamName);
        }
        // Cleanup credential
        if (credentialId) {
          await EdaCredential.api.delete(page, credentialId);
        }
      }
    }
  );
});
