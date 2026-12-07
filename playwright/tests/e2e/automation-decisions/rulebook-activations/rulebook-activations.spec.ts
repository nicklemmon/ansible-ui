import { clickPageAction } from '@ansible/playwright/commands/clickPageAction';
import { clickTableRow } from '@ansible/playwright/commands/clickTableRow';
import { isSaaS } from '@ansible/playwright/commands/getTopologyType';
import { navigateTo } from '@ansible/playwright/commands/navigateTo';
import { setupAfter, setupBefore } from '@ansible/playwright/commands/setup';
import {
  DecisionEnvironment,
  EdaCredential,
  EdaProject,
  EventStream,
  Organization,
  RulebookActivation,
} from '@ansible/playwright/utils';
import { expect, test } from '@playwright/test';

// List actions, create/edit form options, source mappings, restart, and duplicate are covered by the
// MSW integration spec playwright/integration/tests/eda/rulebook-activations.spec.ts. Tests here need a
// real backend: a create smoke, and an edit after changing the project's branch so the rulebook re-imports.

test.beforeEach(setupBefore({ path: '/decisions/rulebook-activations' }));
test.afterEach(setupAfter);

// Rulebook activations are not available on SaaS deployments
test.describe('Rulebook Activations', () => {
  test.beforeAll(() => {
    if (isSaaS()) {
      test.skip(true, 'Rulebook activations not available on SaaS deployments');
    }
  });

  let organizationName: string;
  let projectName: string;
  let credentialName: string;
  let decisionEnvironmentName: string;

  // Create test resources
  test.beforeEach(async ({ page }) => {
    organizationName = await Organization.ui.create(page);
    projectName = await EdaProject.ui.create(page, { organizationName });
    credentialName = await EdaCredential.ui.create(page, { organizationName });
    decisionEnvironmentName = await DecisionEnvironment.ui.create(page, { organizationName });
  });

  test.afterEach(async ({ page }) => {
    // Clean up resources via API (faster and more reliable than UI)
    await DecisionEnvironment.api.deleteByName(page, decisionEnvironmentName);
    await EdaCredential.api.deleteByName(page, credentialName);
    await EdaProject.api.deleteByName(page, projectName);
    await Organization.api.deleteByName(page, organizationName);
  });

  test.describe('Create', () => {
    test(
      'can create a rulebook activation and assert info on details page',
      { tag: ['@not_mock'] },
      async ({ page }) => {
        test.setTimeout(300000);

        const rulebookActivationName = await RulebookActivation.ui.create(page, {
          projectName,
          credentialName,
          decisionEnvironmentName,
          organizationName,
        });
        await expect(page.getByTestId('name')).toHaveText(rulebookActivationName);
        await expect(page.getByTestId('project')).toHaveText(projectName);
        await expect(page.getByLabel('Label group category').getByRole('listitem')).toContainText(
          credentialName
        );
        await RulebookActivation.ui.delete(page, rulebookActivationName);
      }
    );
  });

  test.describe('Edit', () => {
    test(
      'can edit a rulebook activation with event source mapping and change the rulebook',
      { tag: ['@not_mock'] },
      async ({ page }) => {
        test.setTimeout(180000);
        const eventStreamOne = await EventStream.ui.create(page, { organizationName });
        const rulebookActivationName = await RulebookActivation.ui.create(page, {
          projectName,
          credentialName,
          disabled: true,
          organizationName,
          decisionEnvironmentName,
        });
        await page.getByRole('button', { name: 'Edit rulebook activation' }).click();
        await expect(page.locator('#source-mappings-form-group')).toBeVisible();

        await page
          .locator('#source-mappings-form-group')
          .getByRole('button', { name: 'Options menu' })
          .click();
        await page.getByRole('button', { name: 'Rulebook source' }).click();
        await page.getByRole('option', { name: '__SOURCE_1' }).click();
        await page.getByRole('button', { name: 'Event stream' }).click();
        await page.getByRole('option', { name: eventStreamOne }).click();
        await page.getByRole('button', { name: 'Save' }).click();
        await expect(
          page.getByRole('heading', { name: `Edit ${rulebookActivationName}` })
        ).toBeVisible();
        await expect(page.getByRole('button', { name: 'Save rulebook activation' })).toBeVisible();
        await page.getByRole('button', { name: 'Save rulebook activation' }).click();
        await expect(page.getByRole('tab', { name: 'Details' })).toBeVisible();

        await navigateTo(page, 'Automation Decisions', 'Projects');
        await expect(page.getByRole('heading', { name: 'Projects' })).toBeVisible();
        await page.getByRole('textbox', { name: 'Type to filter' }).fill(projectName);
        await page.getByRole('button', { name: 'apply filter' }).click();
        await page.getByRole('link', { name: projectName }).click();
        await expect(page.getByRole('heading', { name: projectName })).toBeVisible();
        await expect(page.getByRole('button', { name: 'Edit project' })).toBeVisible();
        await page.getByRole('button', { name: 'Edit project' }).click();
        await expect(page.getByRole('heading', { name: `Edit ${projectName}` })).toBeVisible();
        await page.getByRole('textbox', { name: 'Source control branch/tag/' }).click();
        await page
          .getByRole('textbox', { name: 'Source control branch/tag/' })
          .fill('basic-short-new');
        await page.getByRole('button', { name: 'Save project' }).click();
        await navigateTo(page, 'Automation Decisions', 'Rulebook Activations');

        await clickTableRow(
          {
            text: rulebookActivationName,
            pageTitle: 'Rulebook Activations',
            filterLabel: 'Name',
            filterValue: rulebookActivationName,
            clearFilters: true,
          },
          page
        );
        await clickPageAction('Edit rulebook activation', page);
        await page.getByRole('textbox', { name: 'Description' }).click();
        await page.getByRole('textbox', { name: 'Description' }).fill('edited description');
        await expect(page.getByRole('button', { name: 'Save rulebook activation' })).toBeVisible();
        await page.getByRole('button', { name: 'Save rulebook activation' }).click();
        await expect(page.getByRole('tab', { name: 'Details' })).toBeVisible();
        await RulebookActivation.ui.delete(page, rulebookActivationName);
        // Delete event stream via API (more reliable than UI when resources may still be referenced)
        await EventStream.api.deleteByName(page, eventStreamOne);
      }
    );
  });
});
