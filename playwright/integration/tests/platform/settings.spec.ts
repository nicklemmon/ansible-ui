import { HttpResponse, http } from 'msw';
import { buildGatewayUser } from '../../support/factories';
import { expect, test } from '../../support/fixtures';
import { currentUserCollection } from '../../support/handlers/bootstrap';

/** `config/` with the given license compliance; the default config is compliant. */
const config = (compliant: boolean) =>
  http.get('/api/controller/v2/config/', () =>
    HttpResponse.json({
      version: '4.6.0',
      license_type: 'enterprise',
      license_info: {
        compliant,
        time_remaining: compliant ? 365 * 24 * 60 * 60 : 0,
        grace_period_remaining: compliant ? 0 : 7 * 24 * 60 * 60,
        subscription_name: 'Red Hat Ansible Automation Platform',
        license_type: 'enterprise',
        instance_count: 100,
        current_instances: compliant ? 10 : 150,
        free_instances: compliant ? 90 : 0,
        automated_instances: compliant ? 10 : 150,
        automated_since: 1700000000,
        valid_key: true,
        date_expired: false,
        trial: false,
      },
    })
  );

test.describe('Platform user preferences', () => {
  test('should change the table layout', async ({ page }) => {
    await page.goto('/settings/preferences');
    await expect(page.getByRole('heading', { name: 'User Preferences' })).toBeVisible();
    for (const layout of ['Compact', 'Comfortable']) {
      await page.getByRole('button', { name: 'Edit', exact: true }).click();
      await page.getByLabel('Table layout').click();
      await page.getByRole('option', { name: layout }).click();
      await page.getByText('Save user preferences').click();
      await expect(page.getByTestId('tablelayout')).toContainText(layout);
    }
  });
});

test.describe('Platform license compliance', () => {
  test.describe('compliant', () => {
    test.use({ handlers: [config(true)] });

    test('should show a compliant subscription without a banner', async ({ page }) => {
      await page.goto('/settings/subscription');
      await expect(page.getByTestId('status')).toHaveText('Compliant');
      await expect(page.getByTestId('subscription-grace-period-banner')).toBeHidden();
      await page.getByRole('button', { name: /^Edit subscription/ }).click();
      await expect(
        page.getByRole('heading', { name: 'Welcome to Red Hat Ansible Automation Platform!' })
      ).toBeVisible();
      await expect(page).toHaveURL(/settings\/subscription\/wizard/);
    });
  });

  test.describe('out of compliance', () => {
    test.use({ handlers: [config(false)] });

    test('should show the out of compliance banner and status', async ({ page }) => {
      await page.goto('/settings/subscription');
      await expect(page.getByTestId('subscription-grace-period-banner')).toContainText(
        'Your subscription is out of compliance.'
      );
      await expect(page.getByTestId('status')).toHaveText('Out of compliance');
      await page.getByRole('button', { name: /^Edit subscription/ }).click();
      await expect(page).toHaveURL(/settings\/subscription\/wizard/);
    });
  });
});

test.describe('Platform feature flags for a normal user', () => {
  // A normal user's navigation reads the gateway flags list; it has no runtime flags.
  test.use({
    handlers: [
      http.get('/api/gateway/v1/feature_flags/', () =>
        HttpResponse.json({ count: 0, next: null, previous: null, results: [] })
      ),
    ],
  });

  test('should hide feature flags and show page not found', async ({ page, mockDb }) => {
    mockDb.seed(currentUserCollection, [
      buildGatewayUser({
        id: 5,
        username: 'normal',
        is_superuser: false,
        is_platform_auditor: false,
      }),
    ]);
    await page.goto('/settings/preferences');
    const settings = page
      .locator('.pf-v6-c-nav li')
      .filter({ hasText: /^Settings/i })
      .first();
    await expect(settings).toBeVisible();
    if (!(await settings.evaluate((el) => el.classList.contains('pf-m-expanded')))) {
      await settings.getByRole('button').click();
    }
    await expect(settings.locator('li').filter({ hasText: /^Feature Flags/i })).toBeHidden();

    await page.goto('/settings/feature-flags');
    await expect(page.getByText('Page not found')).toBeVisible();
  });
});
