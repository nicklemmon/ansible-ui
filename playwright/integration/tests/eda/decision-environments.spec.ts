import {
  buildActivation,
  buildEdaCredential,
  buildEdaOrganization,
  edaCredentialTypes,
} from '../../support/factories';
import {
  buildEdaDecisionEnvironment,
  type EdaDecisionEnvironment,
} from '../../support/factories/eda-decision-environments';
import { expect, test } from '../../support/fixtures';
import {
  decisionEnvironmentCollections,
  decisionEnvironmentOptionsHandler,
} from '../../support/handlers/eda-decision-environments';
import { collections } from '../../support/handlers/resources';

const { edaDecisionEnvironments } = decisionEnvironmentCollections;

test.use({ handlers: [decisionEnvironmentOptionsHandler] });

test.describe('EDA decision environments list', () => {
  test('should filter decision environments by name', async ({ page, mockDb }) => {
    mockDb.seed(edaDecisionEnvironments, [
      buildEdaDecisionEnvironment({ id: 1, name: 'Rulebook runtime' }),
      buildEdaDecisionEnvironment({ id: 2, name: 'Legacy runtime' }),
    ]);
    await page.goto('/decisions/decision-environments');
    await page.getByRole('button', { name: 'table view' }).click();

    await expect(page.getByRole('link', { name: 'Legacy runtime' })).toBeVisible();
    const filter = page.getByRole('textbox', { name: 'Type to filter' });
    await filter.fill('rulebook');
    await filter.press('Enter');

    await expect(page.getByRole('link', { name: 'Rulebook runtime' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Legacy runtime' })).toBeHidden();
  });

  test('should bulk delete selected decision environments', async ({ page, mockDb }) => {
    mockDb.seed(edaDecisionEnvironments, [
      buildEdaDecisionEnvironment({ id: 1, name: 'Keep me' }),
      buildEdaDecisionEnvironment({ id: 2, name: 'Obsolete A' }),
      buildEdaDecisionEnvironment({ id: 3, name: 'Obsolete B' }),
    ]);
    await page.goto('/decisions/decision-environments');
    await page.getByRole('button', { name: 'table view' }).click();

    for (const name of ['Obsolete A', 'Obsolete B']) {
      await page
        .getByRole('row')
        .filter({ hasText: name })
        .getByRole('checkbox', { name: 'Select row' })
        .check();
    }
    await page.getByRole('button', { name: 'toolbar actions' }).click();
    await page.getByRole('menuitem', { name: 'Delete decision environments' }).click();

    const dialog = page.getByRole('dialog');
    await dialog.getByRole('checkbox', { name: /Yes, I confirm/ }).check();
    await dialog.getByRole('button', { name: 'Delete decision environments', exact: true }).click();
    // The progress dialog closes itself after a successful delete.
    await expect(dialog).toBeHidden();

    await expect(page.getByRole('link', { name: 'Obsolete A' })).toBeHidden();
    await expect(page.getByRole('link', { name: 'Obsolete B' })).toBeHidden();
    await expect(page.getByRole('link', { name: 'Keep me' })).toBeVisible();
    expect(
      mockDb.all<EdaDecisionEnvironment>(edaDecisionEnvironments).map((de) => de.name)
    ).toEqual(['Keep me']);
  });

  test('should delete a decision environment from its card menu', async ({ page, mockDb }) => {
    mockDb.seed(edaDecisionEnvironments, [
      buildEdaDecisionEnvironment({ id: 1, name: 'Keep me' }),
      buildEdaDecisionEnvironment({ id: 2, name: 'Obsolete' }),
    ]);
    // Cards are the default view.
    await page.goto('/decisions/decision-environments');
    await expect(page.getByRole('link', { name: 'Keep me' })).toBeVisible();

    // Cards have no accessible container, so filter down to the one card first.
    const filter = page.getByRole('textbox', { name: 'Type to filter' });
    await filter.fill('obs');
    await filter.press('Enter');
    await expect(page.getByRole('link', { name: 'Obsolete' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Keep me' })).toBeHidden();
    await page.getByRole('button', { name: 'kebab dropdown toggle' }).click();
    await page.getByRole('menuitem', { name: 'Delete decision environment' }).click();

    const dialog = page.getByRole('dialog');
    await expect(dialog).toContainText('Obsolete');
    await dialog.getByRole('checkbox', { name: /Yes, I confirm/ }).check();
    const deleteRequest = page.waitForRequest(
      (request) =>
        request.method() === 'DELETE' && request.url().includes('/decision-environments/2/')
    );
    await dialog.getByRole('button', { name: /Delete decision environment/ }).click();
    // Not in use by an activation, so the delete is not forced.
    expect(new URL((await deleteRequest).url()).searchParams.has('force')).toBe(false);
    await expect(dialog).toBeHidden();

    await expect(page.getByRole('link', { name: 'Obsolete' })).toBeHidden();
    expect(mockDb.get(edaDecisionEnvironments, 2)).toBeUndefined();
    expect(mockDb.get(edaDecisionEnvironments, 1)).toBeDefined();
  });

  test('should warn and force the delete when an activation uses the decision environment', async ({
    page,
    mockDb,
  }) => {
    mockDb.seed(edaDecisionEnvironments, [
      buildEdaDecisionEnvironment({ id: 1, name: 'Shared runtime' }),
    ]);
    mockDb.seed(collections.edaActivations, [
      buildActivation({ id: 11, name: 'Uses it', decision_environment_id: 1 }),
    ]);
    await page.goto('/decisions/decision-environments');
    await page.getByRole('button', { name: 'table view' }).click();

    await page
      .getByRole('row')
      .filter({ hasText: 'Shared runtime' })
      .getByRole('button', { name: 'kebab dropdown toggle' })
      .click();
    await page.getByRole('menuitem', { name: 'Delete decision environment' }).click();

    const dialog = page.getByRole('dialog');
    await expect(dialog).toContainText(
      'The following decision environments are in use: Shared runtime'
    );
    await dialog.getByRole('checkbox', { name: /Yes, I confirm/ }).check();
    const deleteRequest = page.waitForRequest(
      (request) =>
        request.method() === 'DELETE' && request.url().includes('/decision-environments/1/')
    );
    await dialog.getByRole('button', { name: /Delete decision environment/ }).click();

    expect(new URL((await deleteRequest).url()).searchParams.get('force')).toBe('true');
    await expect(dialog).toBeHidden();
    expect(mockDb.get(edaDecisionEnvironments, 1)).toBeUndefined();
  });
});

test.describe('EDA decision environment details', () => {
  test('should show the decision environment details', async ({ page, mockDb }) => {
    mockDb.seed(collections.edaOrganizations, [
      buildEdaOrganization({ id: 1 }),
      buildEdaOrganization({ id: 2, name: 'Operations' }),
    ]);
    mockDb.seed(collections.edaCredentials, [
      buildEdaCredential({ id: 5, name: 'Quay pull secret' }),
    ]);
    mockDb.seed(edaDecisionEnvironments, [
      buildEdaDecisionEnvironment({
        id: 1,
        name: 'Rulebook runtime',
        description: 'Runs the event rules',
        image_url: 'quay.io/example/de:1.2',
        pull_policy: 'never',
        organization_id: 2,
        eda_credential_id: 5,
      }),
    ]);
    await page.goto('/decisions/decision-environments/1/details');

    await expect(
      page.getByRole('heading', { level: 1, name: 'Rulebook runtime', exact: true })
    ).toBeVisible();
    await expect(page.getByTestId('description')).toHaveText('Runs the event rules');
    await expect(page.getByTestId('organization')).toHaveText('Operations');
    await expect(page.getByTestId('image')).toHaveText('quay.io/example/de:1.2');
    // The stored value is shown with its OPTIONS display name.
    await expect(page.getByTestId('pull-policy')).toHaveText('Never');
    await expect(page.getByRole('link', { name: 'Quay pull secret' })).toBeVisible();
  });

  test('should edit a decision environment from its details page', async ({ page, mockDb }) => {
    mockDb.seed(collections.edaOrganizations, [buildEdaOrganization({ id: 1 })]);
    mockDb.seed(edaDecisionEnvironments, [
      buildEdaDecisionEnvironment({ id: 1, name: 'Rulebook runtime' }),
    ]);
    await page.goto('/decisions/decision-environments/1/details');

    await page.getByRole('button', { name: 'Edit decision environment' }).click();
    await expect(
      page.getByRole('heading', { name: 'Edit Rulebook runtime', exact: true })
    ).toBeVisible();
    await page.getByRole('textbox', { name: 'Name', exact: true }).fill('Rulebook runtime edited');
    await page.getByRole('textbox', { name: 'Image' }).fill('quay.io/example/de:2.0');
    const patchRequest = page.waitForRequest(
      (request) =>
        request.method() === 'PATCH' && request.url().includes('/decision-environments/1/')
    );
    await page.getByRole('button', { name: 'Save decision environment', exact: true }).click();

    expect((await patchRequest).postDataJSON()).toMatchObject({
      name: 'Rulebook runtime edited',
      image_url: 'quay.io/example/de:2.0',
      organization_id: 1,
    });
    await expect(
      page.getByRole('heading', { level: 1, name: 'Rulebook runtime edited', exact: true })
    ).toBeVisible();
    await expect(page.getByTestId('image')).toHaveText('quay.io/example/de:2.0');
    const stored = mockDb.get<EdaDecisionEnvironment>(edaDecisionEnvironments, 1);
    expect(stored).toMatchObject({
      name: 'Rulebook runtime edited',
      image_url: 'quay.io/example/de:2.0',
    });
    // The nested read-only fields the form sends back are not stored.
    expect(stored).not.toHaveProperty('organization');
    expect(stored).not.toHaveProperty('eda_credential');
  });

  test('should delete a decision environment from its details page', async ({ page, mockDb }) => {
    mockDb.seed(edaDecisionEnvironments, [
      buildEdaDecisionEnvironment({ id: 1, name: 'Rulebook runtime' }),
    ]);
    await page.goto('/decisions/decision-environments/1/details');
    await expect(
      page.getByRole('heading', { level: 1, name: 'Rulebook runtime', exact: true })
    ).toBeVisible();

    await page.getByRole('button', { name: 'kebab dropdown toggle' }).click();
    await page.getByRole('menuitem', { name: 'Delete decision environment' }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByRole('checkbox', { name: /Yes, I confirm/ }).check();
    await dialog.getByRole('button', { name: /Delete decision environment/ }).click();

    await expect(
      page.getByRole('heading', { level: 1, name: 'Decision Environments', exact: true })
    ).toBeVisible();
    expect(mockDb.get(edaDecisionEnvironments, 1)).toBeUndefined();
  });
});

test.describe('EDA decision environment form', () => {
  test('should create a decision environment with a pull policy and credential', async ({
    page,
    mockDb,
  }) => {
    mockDb.seed(collections.edaOrganizations, [buildEdaOrganization({ id: 1 })]);
    const { id: typeId, name, namespace, kind } = edaCredentialTypes.containerRegistry;
    mockDb.seed(collections.edaCredentials, [
      buildEdaCredential({
        id: 5,
        name: 'Quay pull secret',
        credential_type: { id: typeId, name, namespace, kind },
        inputs: { host: 'quay.io', username: 'robot', password: '$encrypted$' },
      }),
      // Not a registry credential, so the form does not offer it.
      buildEdaCredential({ id: 6, name: 'Git token' }),
    ]);
    await page.goto('/decisions/decision-environments/create');

    await page.getByRole('textbox', { name: 'Name', exact: true }).fill('Rulebook runtime');
    await page.getByRole('button', { name: 'Organization' }).click();
    await page.getByRole('option', { name: 'Default' }).click();
    await page.getByRole('textbox', { name: 'Image' }).fill('quay.io/example/de:1.0');
    await page.getByRole('button', { name: 'Pull' }).click();
    await page.getByRole('option', { name: 'Always' }).click();
    await page.getByRole('button', { name: 'Credential' }).click();
    await expect(page.getByRole('option', { name: 'Quay pull secret' })).toBeVisible();
    await expect(page.getByRole('option', { name: 'Git token' })).toHaveCount(0);
    await page.getByRole('option', { name: 'Quay pull secret' }).click();
    const postRequest = page.waitForRequest(
      (request) => request.method() === 'POST' && request.url().includes('/decision-environments/')
    );
    await page.getByRole('button', { name: 'Create decision environment', exact: true }).click();

    expect((await postRequest).postDataJSON()).toMatchObject({
      name: 'Rulebook runtime',
      organization_id: 1,
      image_url: 'quay.io/example/de:1.0',
      pull_policy: 'always',
      eda_credential_id: 5,
    });
    await expect(
      page.getByRole('heading', { level: 1, name: 'Rulebook runtime', exact: true })
    ).toBeVisible();
    await expect(page.getByTestId('pull-policy')).toHaveText('Always');
    await expect(page.getByRole('link', { name: 'Quay pull secret' })).toBeVisible();
    expect(mockDb.all<EdaDecisionEnvironment>(edaDecisionEnvironments)).toEqual([
      expect.objectContaining({ name: 'Rulebook runtime', pull_policy: 'always' }),
    ]);
  });
});
