import { HttpResponse, http } from 'msw';
import { buildGatewayOrganization } from '../../support/factories';
import { expect, test } from '../../support/fixtures';
import { accessManagementCollections } from '../../support/handlers/eda-access-management';
import { collections } from '../../support/handlers/resources';

const textPattern = {
  pattern: '^[^<>{}]*$',
  pattern_description: 'Must not contain angle brackets or braces.',
};
const descriptionError =
  "This field can't include HTML tags, script markup, or unsafe URI schemes.";

/** The name and description patterns the team form reads from `OPTIONS teams/`. */
const teamOptions = http.options(/\/api\/gateway\/v1\/teams\/$/, () =>
  HttpResponse.json({
    actions: {
      POST: {
        name: { type: 'string', required: true, ...textPattern },
        description: { type: 'string', required: false, ...textPattern },
        organization: { type: 'field', required: true },
      },
    },
  })
);

/**
 * The gateway decodes HTML entities before validating, so encoded markup the
 * OPTIONS pattern lets through is still rejected on submit.
 */
const rejectEncodedMarkup = http.post('/api/gateway/v1/teams/', async ({ request }) => {
  const body = (await request.clone().json()) as { description?: string };
  return /&lt;|&gt;/.test(body.description ?? '')
    ? HttpResponse.json({ description: [descriptionError] }, { status: 400 })
    : undefined;
});

test.use({ handlers: [teamOptions] });

test.describe('Platform team validation', () => {
  test('should show the OPTIONS pattern error for an invalid name', async ({ page }) => {
    await page.goto('/access/teams/create');
    const name = page.getByPlaceholder('Enter team name');
    await name.fill('<b>ops</b>');
    await name.blur();
    await expect(page.getByText(textPattern.pattern_description)).toBeVisible();
  });

  test('should accept a valid name', async ({ page }) => {
    await page.goto('/access/teams/create');
    const name = page.getByPlaceholder('Enter team name');
    await name.fill('Operators');
    await name.blur();
    await expect(page.getByText(textPattern.pattern_description)).toBeHidden();
  });

  test('should show the server error for encoded markup in the description', async ({
    page,
    mockDb,
    network,
  }) => {
    network.use(rejectEncodedMarkup);
    mockDb.seed(collections.gatewayOrganizations, [
      buildGatewayOrganization({ id: 1, name: 'Default' }),
    ]);
    await page.goto('/access/teams/create');
    await page.getByLabel('Name').fill('Operators');
    await page.getByLabel('Organization').click();
    const menu = page.locator('.pf-v6-c-menu__content');
    await menu.getByLabel('Search input').fill('Default');
    await menu.getByRole('option', { name: 'Default' }).click();
    await page.getByPlaceholder('Enter description').fill('&lt;script&gt;alert(1)&lt;/script&gt;');
    await page.getByRole('button', { name: 'Create team' }).click();
    await expect(page.getByText(descriptionError)).toBeVisible();
    expect(mockDb.all(accessManagementCollections.gatewayTeams)).toEqual([]);
  });
});
