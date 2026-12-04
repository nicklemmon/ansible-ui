import { buildActivation, type EdaActivation } from '../../support/factories';
import { expect, test } from '../../support/fixtures';
import { collections } from '../../support/handlers/resources';

test.describe('Rulebook activations list', () => {
  test('should list activations with their status and counts', async ({ page, mockDb }) => {
    mockDb.seed(collections.edaActivations, [
      buildActivation({
        id: 21,
        name: 'Order events',
        status: 'running',
        rules_count: 8,
        rules_fired_count: 124,
      }),
      buildActivation({ id: 22, name: 'Inventory drift', status: 'stopped', is_enabled: false }),
    ]);

    await page.goto('/decisions/rulebook-activations');

    const orderEvents = page.getByRole('row').filter({ hasText: 'Order events' });
    await expect(orderEvents.getByRole('gridcell', { name: 'Running' })).toBeVisible();
    await expect(orderEvents.getByRole('gridcell', { name: '8', exact: true })).toBeVisible();
    await expect(orderEvents.getByRole('gridcell', { name: '124' })).toBeVisible();
    await expect(orderEvents.getByRole('switch')).toBeChecked();

    const inventoryDrift = page.getByRole('row').filter({ hasText: 'Inventory drift' });
    await expect(inventoryDrift.getByRole('gridcell', { name: 'Stopped' })).toBeVisible();
    await expect(inventoryDrift.getByRole('switch')).not.toBeChecked();
  });

  test('should show an empty state when there are no activations', async ({ page }) => {
    await page.goto('/decisions/rulebook-activations');

    await expect(
      page.getByRole('heading', {
        name: 'There are currently no rulebook activations created for your organization.',
      })
    ).toBeVisible();
  });

  test('should disable a running activation after confirmation', async ({ page, mockDb }) => {
    mockDb.seed(collections.edaActivations, [
      buildActivation({ id: 21, name: 'Order events', status: 'running', is_enabled: true }),
    ]);
    await page.goto('/decisions/rulebook-activations');

    const row = page.getByRole('row').filter({ hasText: 'Order events' });
    // The switch toggle overlays its input, so click the toggle as the live EDA specs do.
    await row.getByTestId('toggle-switch').click();

    const dialog = page.getByRole('dialog');
    await dialog.getByRole('checkbox', { name: /Yes, I confirm/ }).check();
    await dialog.getByRole('button', { name: 'Disable rulebook activations', exact: true }).click();
    // The progress dialog closes itself after a successful action.
    await expect(dialog).toBeHidden();

    await expect(row.getByRole('gridcell', { name: 'Stopped' })).toBeVisible();
    await expect(row.getByRole('switch')).not.toBeChecked();
    expect(
      mockDb.get<EdaActivation & { id: number }>(collections.edaActivations, 21)
    ).toMatchObject({
      is_enabled: false,
    });
  });
});
