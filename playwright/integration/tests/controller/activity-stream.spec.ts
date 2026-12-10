import { buildInventory } from '../../support/factories';
import { buildCreatedActivity } from '../../support/factories/controller-administration';
import { expect, test } from '../../support/fixtures';
import { administrationCollections } from '../../support/handlers/controller-administration';
import { collections } from '../../support/handlers/resources';

test.describe('Controller activity stream', () => {
  test.beforeEach(({ mockDb }) => {
    const inventory = buildInventory({ id: 4, name: 'Edge hosts' });
    mockDb.seed(collections.controllerInventories, [inventory]);
    mockDb.seed(administrationCollections.controllerActivityStream, [
      buildCreatedActivity(1, 'inventory', { id: 4, name: 'Edge hosts', kind: '' }),
    ]);
  });

  test('should open a resource from the activity stream list', async ({ page }) => {
    await page.goto('/execution/administration/activity-stream');

    const row = page.getByRole('row').filter({ hasText: 'created inventory Edge hosts' });
    await row.getByTestId('source-resource-detail').click();

    await expect(
      page.getByRole('heading', { level: 1, name: 'Edge hosts', exact: true })
    ).toBeVisible();
  });

  test('should open a resource from the event details', async ({ page }) => {
    await page.goto('/execution/administration/activity-stream');

    const row = page.getByRole('row').filter({ hasText: 'created inventory Edge hosts' });
    await row.getByRole('button', { name: 'View event details' }).click();
    const modal = page.getByTestId('activity-stream-event-modal');
    await modal.getByTestId('source-resource-detail').click();

    await expect(
      page.getByRole('heading', { level: 1, name: 'Edge hosts', exact: true })
    ).toBeVisible();
  });
});
