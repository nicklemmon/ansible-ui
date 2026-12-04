import { buildActivation } from '../../../msw/factories';
import { expect, test } from '../../../msw/fixtures';
import { collections } from '../../../msw/handlers/resources';

test.describe('Rulebook activation details', () => {
  test('should show activation details', async ({ page, mockDb }) => {
    mockDb.seed(collections.edaActivations, [
      buildActivation({ id: 31, name: 'Order events', rules_count: 8, rules_fired_count: 124 }),
    ]);

    await page.goto('/decisions/rulebook-activations/31/details');

    await expect(page.getByRole('heading', { level: 1, name: 'Order events' })).toBeVisible();
    await expect(page.getByText('124', { exact: true })).toBeVisible();
  });
});
