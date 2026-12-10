import { Credential as CredentialType } from '@ansible/awx-ui/interfaces/Credential';
import { PlatformTeam } from '@ansible/platform-ui/interfaces/PlatformTeam';
import { PlatformUser } from '@ansible/platform-ui/interfaces/PlatformUser';
import { expect, test } from '@playwright/test';
import { clickPageAction } from '../../../../../commands/clickPageAction';
import { createE2EName } from '../../../../../commands/createE2EName';
import { filterTable } from '../../../../../commands/filterTable';
import { navigateTo } from '../../../../../commands/navigateTo';
import { setupAfter, setupBefore } from '../../../../../commands/setup';
import { Credential, Team, User } from '@ansible/playwright/utils';
import { lookupCredentialTypeId } from '@ansible/playwright/utils/credential';

// List, details, edit, delete, copy, type-specific forms, external credential
// tests, and input sources are covered by the MSW integration suite
// (playwright/integration/tests/controller/credentials.spec.ts).

test.beforeEach(setupBefore({ path: '/execution/infrastructure/credentials' }));
test.afterEach(setupAfter);

// Smoke test: the API derives the credential kind and summary fields.
test.describe('Credentials - Create', () => {
  test(
    'can create credential using custom credential type',
    { tag: ['@not_mock'] },
    async ({ page }) => {
      const credentialName = createE2EName('credential');

      await navigateTo(page, 'Automation Execution', 'Infrastructure', 'Credentials');
      await page.getByText('Create credential', { exact: true }).click();
      await page.getByPlaceholder('Enter credential name').fill(credentialName);
      await page.getByRole('button', { name: 'Credential type' }).click();
      await page.getByRole('textbox', { name: 'Search input' }).fill('Machine');
      await page.getByRole('option', { name: 'Machine' }).click();
      await page.getByRole('textbox', { name: 'Username', exact: true }).fill('testuser');
      await page.getByRole('textbox', { name: 'Password', exact: true }).fill('testpass');
      await page.getByRole('button', { name: 'Create credential' }).click();
      await expect(page.getByRole('heading', { name: credentialName, exact: true })).toBeVisible();
      await clickPageAction('Delete credential', page);
      await page.locator('#confirm').click();
      await page.getByRole('button', { name: 'Delete credential' }).click();
      await expect(page.getByRole('heading', { name: 'Credentials' })).toBeVisible();
    }
  );
});

test.describe('Credentials - Team and User Access', () => {
  let credential: CredentialType;

  test.beforeEach(async ({ page }) => {
    const machineTypeId = await lookupCredentialTypeId(page, 'Machine');
    credential = await Credential.api.create(page, { credentialType: machineTypeId });
  });

  test.afterEach(async ({ page }) => {
    if (credential?.id) {
      await Credential.api.delete(page, credential.id).catch(() => {});
    }
  });

  test.describe('Team Access', () => {
    let team: PlatformTeam;

    test.beforeEach(async ({ page }) => {
      team = await Team.api.create(page, { organization: 1 });
    });

    test.afterEach(async ({ page }) => {
      if (team?.id) {
        await Team.api.delete(page, team.id).catch(() => {});
      }
    });

    test(
      'can assign a team to credential and apply roles',
      { tag: ['@not_mock'] },
      async ({ page }) => {
        await Credential.ui.open(page, credential);
        await page.getByRole('tab', { name: 'Team Access' }).click();
        await expect(page.getByText('No teams are assigned to this credential.')).toBeVisible({
          timeout: 10000,
        });
        await page.getByRole('link', { name: 'Assign teams' }).click();
        await expect(page.getByRole('heading', { name: 'Assign teams' })).toBeVisible();
        await filterTable({ filterLabel: 'Name', filterValue: team.name }, page);
        await page
          .getByRole('row', { name: new RegExp(team.name) })
          .getByRole('checkbox')
          .check();
        await page.getByRole('button', { name: 'Next', exact: true }).click();
        await page
          .getByRole('row', { name: /Credential Admin/ })
          .getByRole('checkbox')
          .check();
        await page.getByRole('button', { name: 'Next', exact: true }).click();
        await page.getByRole('button', { name: 'Finish', exact: true }).click();
        await expect(page.getByText('Success', { exact: true }).first()).toBeVisible();
      }
    );

    test(
      'can remove team role from credential Team Access tab',
      { tag: ['@not_mock'] },
      async ({ page }) => {
        await Credential.ui.open(page, credential);
        await page.getByRole('tab', { name: 'Team Access' }).click();
        await expect(page.getByText('No teams are assigned to this credential.')).toBeVisible({
          timeout: 10000,
        });
        await page.getByRole('link', { name: 'Assign teams' }).click();
        await expect(page.getByRole('heading', { name: 'Assign teams' })).toBeVisible();
        await filterTable({ filterLabel: 'Name', filterValue: team.name }, page);
        await page
          .getByRole('row', { name: new RegExp(team.name) })
          .getByRole('checkbox')
          .check();
        await page.getByRole('button', { name: 'Next', exact: true }).click();
        await page
          .getByRole('row', { name: /Credential Admin/ })
          .getByRole('checkbox')
          .check();
        await page.getByRole('button', { name: 'Next', exact: true }).click();
        await page.getByRole('button', { name: 'Finish', exact: true }).click();
        await expect(page.getByText('Success', { exact: true }).first()).toBeVisible();

        await expect(page.getByRole('link', { name: team.name })).toBeVisible({ timeout: 10000 });
        await filterTable({ filterLabel: 'Team name', filterValue: team.name }, page);
        const teamRow = page.getByRole('row').filter({ hasText: team.name });
        await teamRow.getByRole('checkbox').check();
        await page.getByRole('button', { name: 'Remove role' }).click();
        await expect(page.getByRole('heading', { name: 'Remove role' })).toBeVisible();
        await page.getByRole('checkbox', { name: 'Yes, I confirm that I want to' }).check();
        await page.getByRole('button', { name: 'Remove role' }).click();
        await expect(page.getByText('Success', { exact: true }).first()).toBeVisible({
          timeout: 10000,
        });
      }
    );
  });

  test.describe('User Access', () => {
    let user: PlatformUser;

    test.beforeEach(async ({ page }) => {
      user = await User.api.create(page, { password: 'TestPassword123!' });
    });

    test.afterEach(async ({ page }) => {
      if (user?.id) {
        await User.api.delete(page, user.id).catch(() => {});
      }
    });

    test(
      'can assign a user to credential and apply roles',
      { tag: ['@not_mock'] },
      async ({ page }) => {
        await Credential.ui.open(page, credential);
        await page.getByRole('tab', { name: 'User Access' }).click();
        await page.getByRole('link', { name: 'Assign users' }).click();
        await expect(page.getByRole('heading', { name: 'Assign users' })).toBeVisible();
        await filterTable({ filterLabel: 'Username', filterValue: user.username }, page);
        await page
          .getByRole('row', { name: new RegExp(user.username) })
          .getByRole('checkbox')
          .check();
        await page.getByRole('button', { name: 'Next', exact: true }).click();
        await page
          .getByRole('row', { name: /Credential Admin/ })
          .getByRole('checkbox')
          .check();
        await page.getByRole('button', { name: 'Next', exact: true }).click();
        await page.getByRole('button', { name: 'Finish' }).click();
        await expect(page.getByText('Success', { exact: true }).first()).toBeVisible();
      }
    );

    test(
      'can remove user role from credential User Access tab',
      { tag: ['@not_mock'] },
      async ({ page }) => {
        await Credential.ui.open(page, credential);
        await page.getByRole('tab', { name: 'User Access' }).click();
        await page.getByRole('link', { name: 'Assign users' }).click();
        await expect(page.getByRole('heading', { name: 'Assign users' })).toBeVisible();
        await filterTable({ filterLabel: 'Username', filterValue: user.username }, page);
        await page
          .getByRole('row', { name: new RegExp(user.username) })
          .getByRole('checkbox')
          .check();
        await page.getByRole('button', { name: 'Next', exact: true }).click();
        await page
          .getByRole('row', { name: /Credential Admin/ })
          .getByRole('checkbox')
          .check();
        await page.getByRole('button', { name: 'Next', exact: true }).click();
        await page.getByRole('button', { name: 'Finish' }).click();
        await expect(page.getByText('Success', { exact: true }).first()).toBeVisible();

        await expect(page.getByRole('link', { name: user.username })).toBeVisible({
          timeout: 10000,
        });
        await filterTable({ filterLabel: 'Username', filterValue: user.username }, page);

        const userRow = page.getByRole('row').filter({ hasText: user.username });
        await userRow.getByRole('button', { name: 'Manage roles' }).click();

        await expect(
          page.getByRole('heading', {
            name: new RegExp(`Manage roles directly assigned to ${user.username}`),
          })
        ).toBeVisible();

        const credentialAdminRow = page.getByRole('row', { name: /Credential Admin/ });
        await credentialAdminRow.getByRole('checkbox').uncheck();

        await page.getByRole('button', { name: 'Save roles' }).click();

        await expect(page.getByRole('tab', { name: 'User Access' })).toBeVisible();
      }
    );

    test('can manage user roles from User Access tab', { tag: ['@not_mock'] }, async ({ page }) => {
      await Credential.ui.open(page, credential);
      await page.getByRole('tab', { name: 'User Access' }).click();
      await page.getByRole('link', { name: 'Assign users' }).click();
      await expect(page.getByRole('heading', { name: 'Assign users' })).toBeVisible();
      await filterTable({ filterLabel: 'Username', filterValue: user.username }, page);
      await page
        .getByRole('row', { name: new RegExp(user.username) })
        .getByRole('checkbox')
        .check();
      await page.getByRole('button', { name: 'Next', exact: true }).click();
      await page
        .getByRole('row', { name: /Credential Admin/ })
        .getByRole('checkbox')
        .check();
      await page.getByRole('button', { name: 'Next', exact: true }).click();
      await page.getByRole('button', { name: 'Finish' }).click();
      await expect(page.getByText('Success', { exact: true }).first()).toBeVisible();

      await expect(page.getByRole('link', { name: user.username })).toBeVisible({ timeout: 10000 });
      await filterTable({ filterLabel: 'Username', filterValue: user.username }, page);

      const userRow = page.getByRole('row').filter({ hasText: user.username });
      await userRow.getByLabel('Manage roles').click();

      await expect(
        page.getByRole('heading', {
          name: new RegExp(`Manage roles directly assigned to ${user.username}`),
        })
      ).toBeVisible();

      await expect(page.getByRole('row', { name: /Credential Admin/ })).toBeVisible();
      await expect(page.getByText('Has all permissions to a single credential')).toBeVisible();

      await page.getByRole('button', { name: 'Cancel' }).click();
    });
  });
});
