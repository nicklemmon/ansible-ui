import type { Page } from '@playwright/test';
import type { MockDb } from '../../support/db';
import { buildControllerOrganization, buildGatewayOrganization } from '../../support/factories';
import { buildNotificationTemplate } from '../../support/factories/controller-schedules-notifiers';
import { expect, test } from '../../support/fixtures';
import { schedulesNotifiersCollections } from '../../support/handlers/controller-schedules-notifiers';
import { collections } from '../../support/handlers/resources';

const { controllerNotificationTemplates, controllerOrganizationNotifiers } =
  schedulesNotifiersCollections;

/** A gateway organization, its Controller twin (id 102) and a Slack notifier in it. */
function seed(mockDb: MockDb) {
  const gateway = buildGatewayOrganization({ id: 2, name: 'Acme' });
  mockDb.seed(collections.gatewayOrganizations, [gateway]);
  mockDb.seed(collections.controllerOrganizations, [
    buildControllerOrganization({
      id: 102,
      name: 'Acme',
      summary_fields: {
        user_capabilities: { edit: true, delete: true },
        resource: gateway.summary_fields.resource,
      },
    } as never),
  ]);
  mockDb.seed(controllerNotificationTemplates, [
    buildNotificationTemplate({ id: 7, name: 'Ops Slack', organization: 102 }),
  ]);
}

/** The events the notifier is enabled for on the organization. */
const enabledEvents = (mockDb: MockDb) =>
  mockDb
    .all<{ id: number; organization: number; notifier: number; event: string }>(
      controllerOrganizationNotifiers
    )
    .filter((link) => link.organization === 102 && link.notifier === 7)
    .map((link) => link.event)
    .sort();

async function openNotifications(page: Page) {
  await page.goto('/access/organizations/2/details');
  await page.getByRole('tab', { name: 'Notifications' }).click();
  await expect(page.locator('tbody')).toContainText('Ops Slack');
}

test.describe('Platform organization notifications', () => {
  test('should open a notifier from the organization notifications list', async ({
    page,
    mockDb,
  }) => {
    seed(mockDb);
    await openNotifications(page);
    await expect(page.locator('tbody tr')).toHaveCount(1);
    await page.getByRole('link', { name: 'Ops Slack' }).click();
    await expect(page.getByRole('heading', { name: 'Ops Slack' })).toBeVisible();
  });

  test('should toggle the approval notification', async ({ page, mockDb }) => {
    seed(mockDb);
    await openNotifications(page);
    await page.getByLabel('Click to enable approval').click();
    await expect(page.getByLabel('Click to disable approval')).toBeVisible();
    expect(enabledEvents(mockDb)).toEqual(['approvals']);

    await page.getByLabel('Click to disable approval').click();
    await expect(page.getByLabel('Click to enable approval')).toBeVisible();
    expect(enabledEvents(mockDb)).toEqual([]);
  });

  test('should toggle start, success and failure notifications', async ({ page, mockDb }) => {
    seed(mockDb);
    await openNotifications(page);
    for (const [label, event] of [
      ['start', 'started'],
      ['success', 'success'],
      ['failure', 'error'],
    ]) {
      await page.getByLabel(`Click to enable ${label}`).first().click();
      await expect(page.getByLabel(`Click to disable ${label}`).first()).toBeVisible();
      expect(enabledEvents(mockDb)).toEqual([event]);

      await page.getByLabel(`Click to disable ${label}`).first().click();
      await expect(page.getByLabel(`Click to enable ${label}`).first()).toBeVisible();
      expect(enabledEvents(mockDb)).toEqual([]);
    }
  });
});
