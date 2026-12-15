import { expect, test } from '../../support/fixtures';

test.describe('Platform help menu', () => {
  test('should show quick starts and the service versions in About', async ({ page }) => {
    await page.goto('/overview');
    await page.locator('#help-menu-menu-toggle').click();
    await expect(page.getByTestId('masthead-quickstarts')).toContainText('Quick starts');

    await page.getByTestId('masthead-about').click();
    const modal = page.getByRole('dialog');
    await expect(modal.getByText(/Ansible Automation Platform/).first()).toBeVisible();
    await expect(modal.getByText(/Copyright.*Red Hat/)).toBeVisible();
    await expect(modal.getByText('Automation Controller Version')).toBeVisible();
    await expect(modal.getByText('Automation Hub Version')).toBeVisible();
    await expect(modal.getByText('Event-Driven Ansible Version')).toBeVisible();
  });
});

test.describe('Platform quick starts', () => {
  test('should list the quick starts catalog', async ({ page }) => {
    await page.goto('/quickstarts');
    await expect(page.getByRole('heading', { name: 'Quick Starts' })).toBeVisible();
    const titles = page.locator(
      '[class*="catalog-item"] [class*="card__title-text"] [data-test="title"]'
    );
    await expect(titles.first()).toBeVisible();
    expect(await titles.count()).toBeGreaterThanOrEqual(22);
  });
});

test.describe('Platform overview', () => {
  test('should open the EDA resource lists from View all links', async ({ page }) => {
    for (const [link, heading] of [
      ['View all Decision Environments', 'Decision Environments'],
      ['View all Rulebook Activations', 'Rulebook Activations'],
      ['View all Rule Audit', 'Rule Audit'],
    ]) {
      await page.goto('/overview');
      await expect(page.getByTestId('page-title')).toContainText(/Welcome to (?:the )?Ansible/);
      await page.getByRole('link', { name: link, exact: true }).click();
      await expect(page.getByRole('heading', { name: heading, exact: true }).first()).toBeVisible();
    }
  });
});
