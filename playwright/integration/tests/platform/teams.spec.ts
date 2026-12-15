import type { Page } from '@playwright/test';
import { buildGatewayOrganization } from '../../support/factories';
import { buildGatewayTeam } from '../../support/factories/eda-access-management';
import { expect, test } from '../../support/fixtures';
import type { MockDb } from '../../support/db';
import { accessManagementCollections } from '../../support/handlers/eda-access-management';
import { collections } from '../../support/handlers/resources';
import { waitForBulkActionToClose } from '../../support/dialogs';

const { gatewayTeams } = accessManagementCollections;
const listUrl = '/access/teams';

function seed(mockDb: MockDb, teams = [buildGatewayTeam({ id: 1, name: 'Operators' })]) {
  mockDb.seed(collections.gatewayOrganizations, [
    buildGatewayOrganization({ id: 1, name: 'Default' }),
    buildGatewayOrganization({ id: 2, name: 'Engineering' }),
  ]);
  mockDb.seed(gatewayTeams, teams);
}

const teamNames = (mockDb: MockDb) =>
  mockDb.all<{ id: number; name: string }>(gatewayTeams).map((team) => team.name);

async function rename(page: Page, from: string, to: string) {
  await expect(page.getByRole('heading', { name: `Edit ${from}`, exact: true })).toBeVisible();
  await page.getByRole('textbox', { name: 'Name', exact: true }).fill(to);
  await page.getByRole('button', { name: 'Save team', exact: true }).click();
}

// Forms return to pages without revalidating them; see
// `tests/controller/access-management.spec.ts`.
test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    (window as unknown as Record<string, unknown>).__SWR_DEDUPING_INTERVAL__ = 0;
  });
});

test.describe('Platform teams', () => {
  test('should create a team in an organization', async ({ page, mockDb }) => {
    seed(mockDb, []);
    await page.goto(listUrl);
    await page.getByText('Create team', { exact: true }).first().click();
    await expect(page.getByRole('heading', { name: 'Create team' })).toBeVisible();
    await page.getByLabel('Name').fill('Release managers');
    await page.getByRole('textbox', { name: 'Description' }).fill('Ship it');
    await page.getByLabel('Organization').click();
    const menu = page.locator('.pf-v6-c-menu__content');
    await menu.getByLabel('Search input').fill('Engineering');
    await menu.getByRole('option', { name: 'Engineering' }).click();
    await page.getByRole('button', { name: 'Create team' }).click();

    await expect(page.getByRole('heading', { name: 'Release managers' })).toBeVisible();
    expect(mockDb.all(gatewayTeams)).toEqual([
      expect.objectContaining({
        name: 'Release managers',
        description: 'Ship it',
        organization: 2,
      }),
    ]);
  });

  test('should edit a team from the list', async ({ page, mockDb }) => {
    seed(mockDb);
    await page.goto(listUrl);
    await page
      .getByRole('row')
      .filter({ hasText: 'Operators' })
      .getByRole('button', { name: 'Edit team' })
      .click();
    await rename(page, 'Operators', 'Site reliability');
    await expect(page.getByRole('link', { name: 'Site reliability' })).toBeVisible();
    expect(teamNames(mockDb)).toEqual(['Site reliability']);
  });

  test('should edit a team from its details page', async ({ page, mockDb }) => {
    seed(mockDb);
    await page.goto(`${listUrl}/1/details`);
    await page.getByRole('button', { name: 'Edit team', exact: true }).click();
    await rename(page, 'Operators', 'Site reliability');
    await expect(
      page.getByRole('heading', { name: 'Site reliability', exact: true })
    ).toBeVisible();
    expect(teamNames(mockDb)).toEqual(['Site reliability']);
  });

  test('should delete a team from the list', async ({ page, mockDb }) => {
    seed(mockDb, [
      buildGatewayTeam({ id: 1, name: 'Operators' }),
      buildGatewayTeam({ id: 2, name: 'Auditors' }),
    ]);
    await page.goto(listUrl);
    await page
      .getByRole('row')
      .filter({ hasText: 'Operators' })
      .getByTestId('actions-dropdown')
      .click();
    await page.getByRole('menuitem', { name: 'Delete team' }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByRole('checkbox', { name: /Yes, I confirm/ }).check();
    await dialog.getByRole('button', { name: 'Delete team' }).click();
    await waitForBulkActionToClose(page);
    await expect(page.getByRole('link', { name: 'Operators' })).toBeHidden();
    expect(teamNames(mockDb)).toEqual(['Auditors']);
  });

  test('should delete a team from its details page', async ({ page, mockDb }) => {
    seed(mockDb);
    await page.goto(`${listUrl}/1/details`);
    await page.getByTestId('actions-dropdown').click();
    await page.getByRole('menuitem', { name: 'Delete team' }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByRole('checkbox', { name: /Yes, I confirm/ }).check();
    await dialog.getByRole('button', { name: 'Delete team' }).click();
    await expect(page).toHaveURL(/\/access\/teams/);
    expect(teamNames(mockDb)).toEqual([]);
  });

  test('should bulk delete teams from the toolbar', async ({ page, mockDb }) => {
    seed(mockDb, [
      buildGatewayTeam({ id: 1, name: 'Operators' }),
      buildGatewayTeam({ id: 2, name: 'Auditors' }),
      buildGatewayTeam({ id: 3, name: 'Developers' }),
    ]);
    await page.goto(listUrl);
    for (const name of ['Operators', 'Auditors']) {
      await page.getByRole('row').filter({ hasText: name }).getByRole('checkbox').check();
    }
    await page.getByRole('button', { name: 'toolbar actions' }).click();
    await page.getByRole('menuitem', { name: 'Delete teams' }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByRole('checkbox', { name: /Yes, I confirm/ }).check();
    await dialog.getByRole('button', { name: 'Delete teams' }).click();
    await waitForBulkActionToClose(page);
    expect(teamNames(mockDb)).toEqual(['Developers']);
  });
});
