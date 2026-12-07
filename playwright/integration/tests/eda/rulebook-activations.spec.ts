import {
  buildActivation,
  buildEdaCredential,
  buildEdaOrganization,
  buildEdaProject,
  type EdaActivation,
} from '../../support/factories';
import {
  activationCredentialTypes,
  buildActivationCredential,
  buildActivationDecisionEnvironment,
  buildActivationEventStream,
  buildRulebook,
  buildRulebookSource,
} from '../../support/factories/eda-rulebook-activations';
import type { MockDb } from '../../support/db';
import { expect, test } from '../../support/fixtures';
import { rulebookActivationsCollections } from '../../support/handlers/eda-rulebook-activations';
import { collections } from '../../support/handlers/resources';
import type { Page } from '@playwright/test';

const { edaDecisionEnvironments, edaEventStreams, edaRulebooks, edaRulebookSources } =
  rulebookActivationsCollections;

const activationsUrl = '/decisions/rulebook-activations';

const aapCredential = buildActivationCredential(activationCredentialTypes.aap, {
  id: 1,
  name: 'AAP controller',
});

/** Seeds what the activation form selects from: one project, rulebook, DE, and credentials. */
function seedActivationResources(mockDb: MockDb) {
  mockDb.seed(collections.edaOrganizations, [buildEdaOrganization({ id: 1 })]);
  mockDb.seed(collections.edaProjects, [buildEdaProject({ id: 1, name: 'Event rules' })]);
  mockDb.seed(edaRulebooks, [buildRulebook({ id: 1, name: 'hello_echo.yml', project_id: 1 })]);
  mockDb.seed(edaDecisionEnvironments, [
    buildActivationDecisionEnvironment({ id: 1, name: 'Rulebook runtime' }),
  ]);
  mockDb.seed(collections.edaCredentials, [
    aapCredential,
    buildActivationCredential(activationCredentialTypes.ruleEngine, {
      id: 2,
      name: 'Rule engine database',
    }),
  ]);
}

/** A disabled activation that uses the seeded project, rulebook, DE, and credential. */
const seededActivation = (overrides: Partial<EdaActivation> = {}) =>
  buildActivation({
    id: 21,
    name: 'Order events',
    is_enabled: false,
    status: 'stopped',
    eda_credentials: [{ ...aapCredential, references: null }],
    ...overrides,
  } as Partial<EdaActivation>);

const getActivation = (mockDb: MockDb, id: number) =>
  mockDb.get<
    EdaActivation & { enable_persistence?: boolean; rule_engine_credential_id?: number | null }
  >(collections.edaActivations, id);

async function fillActivationForm(page: Page, name: string) {
  await page.getByRole('textbox', { name: 'Name', exact: true }).fill(name);
  await page.getByRole('button', { name: 'Organization' }).click();
  await page.getByRole('option', { name: 'Default' }).click();
  await page.getByRole('button', { name: 'Project' }).click();
  await page.getByRole('option', { name: 'Event rules' }).click();
  await page.getByRole('button', { name: 'Rulebook', exact: true }).click();
  await page.getByRole('option', { name: 'hello_echo.yml' }).click();
  await page.getByRole('button', { name: 'Decision Environment' }).click();
  await page.getByRole('option', { name: 'Rulebook runtime' }).click();
}

async function selectRuleEngineCredential(page: Page) {
  await page.getByRole('button', { name: /Event persistence credential/ }).click();
  await page.getByRole('option', { name: 'Rule engine database', exact: true }).click();
  await expect(page.getByTestId('rule-engine-credential-select')).toContainText(
    'Rule engine database'
  );
}

const activationRequest = (page: Page, method: 'POST' | 'PATCH') =>
  page.waitForRequest(
    (request) => request.method() === method && /\/activations\/(\d+\/)?$/.test(request.url())
  );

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

test.describe('Rulebook activation list actions', () => {
  test('should delete an activation from its row actions', async ({ page, mockDb }) => {
    mockDb.seed(collections.edaActivations, [
      seededActivation({ id: 21, name: 'Order events' }),
      seededActivation({ id: 22, name: 'Inventory drift' }),
    ]);
    await page.goto(activationsUrl);

    const row = page.getByRole('row').filter({ hasText: 'Order events' });
    await row.getByRole('button', { name: 'kebab dropdown toggle' }).click();
    await page.getByRole('menuitem', { name: 'Delete rulebook activation' }).click();

    const dialog = page.getByRole('dialog');
    await expect(dialog.getByRole('gridcell', { name: 'Order events' })).toBeVisible();
    await dialog.getByRole('checkbox', { name: /Yes, I confirm that I want to delete/ }).check();
    await dialog.getByRole('button', { name: 'Delete rulebook activations', exact: true }).click();
    await expect(dialog).toBeHidden();

    await expect(page.getByRole('link', { name: 'Order events' })).toBeHidden();
    await expect(page.getByRole('link', { name: 'Inventory drift' })).toBeVisible();
    expect(mockDb.all<EdaActivation>(collections.edaActivations).map((a) => a.name)).toEqual([
      'Inventory drift',
    ]);
  });

  test('should bulk delete selected activations from the toolbar', async ({ page, mockDb }) => {
    mockDb.seed(collections.edaActivations, [
      seededActivation({ id: 21, name: 'Keep me' }),
      seededActivation({ id: 22, name: 'Obsolete A' }),
      seededActivation({ id: 23, name: 'Obsolete B' }),
    ]);
    await page.goto(activationsUrl);

    for (const name of ['Obsolete A', 'Obsolete B']) {
      await page
        .getByRole('row')
        .filter({ hasText: name })
        .getByRole('checkbox', { name: 'Select row' })
        .check();
    }
    await page.getByRole('button', { name: 'toolbar actions' }).click();
    await page.getByRole('menuitem', { name: 'Delete rulebook activations' }).click();

    const dialog = page.getByRole('dialog');
    await dialog.getByRole('checkbox', { name: /Yes, I confirm that I want to delete/ }).check();
    await dialog.getByRole('button', { name: 'Delete rulebook activations', exact: true }).click();
    await expect(dialog).toBeHidden();

    await expect(page.getByRole('link', { name: 'Obsolete A' })).toBeHidden();
    await expect(page.getByRole('link', { name: 'Obsolete B' })).toBeHidden();
    await expect(page.getByRole('link', { name: 'Keep me' })).toBeVisible();
    expect(mockDb.all<EdaActivation>(collections.edaActivations).map((a) => a.name)).toEqual([
      'Keep me',
    ]);
  });

  test('should restart a running activation from its row actions', async ({ page, mockDb }) => {
    seedActivationResources(mockDb);
    mockDb.seed(collections.edaActivations, [
      seededActivation({ is_enabled: true, status: 'running', restart_policy: 'always' }),
    ]);
    await page.goto(activationsUrl);

    const row = page.getByRole('row').filter({ hasText: 'Order events' });
    await row.getByRole('button', { name: 'kebab dropdown toggle' }).click();
    await page.getByRole('menuitem', { name: 'Restart rulebook activation' }).click();

    const dialog = page.getByRole('dialog', { name: 'Restart rulebook activations' });
    await dialog.getByRole('checkbox', { name: /Yes, I confirm that I want to restart/ }).check();
    const restartRequest = page.waitForRequest(
      (request) => request.method() === 'POST' && request.url().endsWith('/activations/21/restart/')
    );
    await dialog.getByRole('button', { name: 'Restart rulebook activations', exact: true }).click();
    await restartRequest;
    await expect(dialog).toBeHidden();
    expect(getActivation(mockDb, 21)).toMatchObject({ restart_count: 1 });
  });
});

test.describe('Rulebook activation restart alerts', () => {
  test('should list the activations sharing a project that updates on restart', async ({
    page,
    mockDb,
  }) => {
    seedActivationResources(mockDb);
    mockDb.seed(collections.edaProjects, [
      buildEdaProject({ id: 1, name: 'Event rules', update_revision_on_launch: true }),
      buildEdaProject({ id: 2, name: 'Other rules' }),
    ]);
    mockDb.seed(collections.edaActivations, [
      seededActivation({ id: 21, name: 'Order events', is_enabled: true, status: 'running' }),
      seededActivation({ id: 22, name: 'Inventory drift', project_id: 1 }),
      seededActivation({ id: 23, name: 'Unrelated', project_id: 2 }),
    ]);
    await page.goto(`${activationsUrl}/21/details`);
    await expect(page.getByTestId('page-title')).toHaveText('Order events');

    const sharedProjectRequest = page.waitForRequest(
      (request) =>
        request.method() === 'GET' &&
        new URL(request.url()).pathname.endsWith('/activations/') &&
        new URL(request.url()).searchParams.get('project_id') === '1'
    );
    await page.getByRole('button', { name: 'kebab dropdown toggle' }).click();
    await page.getByRole('menuitem', { name: 'Restart rulebook activation' }).click();
    await sharedProjectRequest;
    const dialog = page.getByRole('dialog', { name: 'Restart rulebook activations' });
    await expect(dialog).toContainText(
      'Project Event rules is assigned to this rulebook activation. It is configured to update on rulebook activation restart, which may impact the following rulebook activations: Inventory drift, Order events'
    );

    await dialog.getByRole('button', { name: 'Cancel' }).click();
    await expect(dialog).toBeHidden();
    expect(getActivation(mockDb, 21)).toMatchObject({ restart_count: 0 });
  });

  test('should not warn about a project that does not update on restart', async ({
    page,
    mockDb,
  }) => {
    seedActivationResources(mockDb);
    mockDb.seed(collections.edaActivations, [
      seededActivation({ id: 21, name: 'Order events', is_enabled: true, status: 'running' }),
      seededActivation({ id: 22, name: 'Inventory drift', project_id: 1 }),
    ]);
    await page.goto(`${activationsUrl}/21/details`);
    await expect(page.getByTestId('page-title')).toHaveText('Order events');

    await page.getByRole('button', { name: 'kebab dropdown toggle' }).click();
    await page.getByRole('menuitem', { name: 'Restart rulebook activation' }).click();
    const dialog = page.getByRole('dialog', { name: 'Restart rulebook activations' });
    await expect(dialog.getByRole('gridcell', { name: 'Order events' })).toBeVisible();
    await expect(dialog).not.toContainText('is assigned to this rulebook activation');
    await expect(dialog).not.toContainText('Inventory drift');

    await dialog.getByRole('checkbox', { name: /Yes, I confirm that I want to restart/ }).check();
    await dialog.getByRole('button', { name: 'Restart rulebook activations', exact: true }).click();
    await expect(dialog).toBeHidden();
    expect(getActivation(mockDb, 21)).toMatchObject({ restart_count: 1 });
  });
});

test.describe('Rulebook activation form', () => {
  test('should create an activation and show its details', async ({ page, mockDb }) => {
    seedActivationResources(mockDb);
    mockDb.seed(collections.edaCredentials, [
      ...mockDb.all(collections.edaCredentials),
      // A source control credential cannot be attached to an activation.
      buildEdaCredential({ id: 3, name: 'Git token' }),
    ]);
    await page.goto(`${activationsUrl}/create`);

    await fillActivationForm(page, 'Order events');
    await page.getByRole('textbox', { name: 'Description' }).fill('Routes order events');
    const credentialsRequest = page.waitForRequest(
      (request) =>
        new URL(request.url()).pathname.endsWith('/eda-credentials/') &&
        new URL(request.url()).searchParams.has('credential_type__kind__in')
    );
    await page.getByRole('button', { name: 'Credential' }).click();
    expect(
      new URL((await credentialsRequest).url()).searchParams.get('credential_type__kind__in')
    ).toBe('vault,cloud');
    await expect(page.getByRole('menuitem', { name: /AAP controller/ })).toBeVisible();
    await expect(page.getByRole('menuitem', { name: /Git token/ })).toBeHidden();
    await page.getByRole('menuitem', { name: /AAP controller/ }).click();
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: 'On failure' }).click();
    await page.getByRole('option', { name: 'Always' }).click();
    const createRequest = activationRequest(page, 'POST');
    await page.getByRole('button', { name: 'Create rulebook activation' }).click();

    expect((await createRequest).postDataJSON()).toMatchObject({
      name: 'Order events',
      description: 'Routes order events',
      organization_id: 1,
      rulebook_id: 1,
      decision_environment_id: 1,
      eda_credentials: [1],
      restart_policy: 'always',
      log_level: 'error',
      is_enabled: true,
    });
    await expect(page.getByRole('heading', { level: 1, name: 'Order events' })).toBeVisible();
    await expect(page.getByTestId('project')).toHaveText('Event rules');
    await expect(page.getByTestId('rulebook')).toHaveText('hello_echo.yml');
    await expect(page.getByTestId('decision-environment')).toHaveText('Rulebook runtime');
    await expect(page.getByTestId('credential(s)')).toHaveText('AAP controller');
    await expect(page.getByTestId('restart-policy')).toHaveText('Always');
    expect(mockDb.all(collections.edaActivations)).toEqual([
      expect.objectContaining({ name: 'Order events', rulebook_id: 1, restart_policy: 'always' }),
    ]);
  });

  test('should create a disabled activation with auto-restart and skipped audit events', async ({
    page,
    mockDb,
  }) => {
    seedActivationResources(mockDb);
    await page.goto(`${activationsUrl}/create`);

    await fillActivationForm(page, 'Order events');
    const autoRestart = page.getByRole('checkbox', { name: 'Auto-restart on project update' });
    await expect(autoRestart).not.toBeChecked();
    await autoRestart.check();
    await autoRestart.uncheck();
    await expect(autoRestart).not.toBeChecked();
    await autoRestart.check();
    await page.getByRole('checkbox', { name: 'Skip audit events' }).check();
    const enabledSwitch = page.getByRole('switch', { name: 'Rulebook activation enabled?' });
    // The switch toggle overlays its input; toggle it from the keyboard instead.
    await enabledSwitch.focus();
    await page.keyboard.press('Space');
    await expect(enabledSwitch).not.toBeChecked();
    const createRequest = activationRequest(page, 'POST');
    await page.getByRole('button', { name: 'Create rulebook activation' }).click();

    expect((await createRequest).postDataJSON()).toMatchObject({
      is_enabled: false,
      restart_on_project_update: true,
      skip_audit_events: true,
      enable_persistence: false,
      rule_engine_credential_id: null,
    });
    await expect(page.getByRole('heading', { level: 1, name: 'Order events' })).toBeVisible();
    const enabledOptions = page.locator('#enabled-option');
    await expect(enabledOptions).toContainText('Auto-restart on project update');
    await expect(enabledOptions).toContainText('Skip audit events');
    await expect(page.getByTestId('enable-persistence')).toBeHidden();
    expect(mockDb.all(collections.edaActivations)).toEqual([
      expect.objectContaining({ is_enabled: false, restart_on_project_update: true }),
    ]);
  });

  test('should create an activation with event persistence', async ({ page, mockDb }) => {
    seedActivationResources(mockDb);
    await page.goto(`${activationsUrl}/create`);

    await fillActivationForm(page, 'Order events');
    await expect(page.getByRole('button', { name: /Event persistence credential/ })).toBeHidden();
    await page.getByRole('checkbox', { name: 'Enable event persistence' }).check();
    await selectRuleEngineCredential(page);
    const createRequest = activationRequest(page, 'POST');
    await page.getByRole('button', { name: 'Create rulebook activation' }).click();

    expect((await createRequest).postDataJSON()).toMatchObject({
      enable_persistence: true,
      rule_engine_credential_id: 2,
    });
    await expect(page.getByRole('heading', { level: 1, name: 'Order events' })).toBeVisible();
    await expect(page.getByTestId('enable-persistence')).toBeVisible();
    await expect(page.getByTestId('rule-engine-credential')).toHaveText('Rule engine database');
  });

  test('should clear the persistence credential when event persistence is unchecked', async ({
    page,
    mockDb,
  }) => {
    seedActivationResources(mockDb);
    await page.goto(`${activationsUrl}/create`);

    const persistence = page.getByRole('checkbox', { name: 'Enable event persistence' });
    const credentialSelect = page.getByRole('button', { name: /Event persistence credential/ });
    await persistence.check();
    await selectRuleEngineCredential(page);

    await persistence.uncheck();
    await expect(credentialSelect).toBeHidden();
    await persistence.check();
    await expect(credentialSelect).toBeVisible();
    await expect(page.getByTestId('rule-engine-credential-select')).not.toContainText(
      'Rule engine database'
    );
  });
});

test.describe('Rulebook activation edit', () => {
  test('should edit an activation from its row action', async ({ page, mockDb }) => {
    seedActivationResources(mockDb);
    mockDb.seed(collections.edaActivations, [seededActivation()]);
    await page.goto(activationsUrl);

    await page
      .getByRole('row')
      .filter({ hasText: 'Order events' })
      .getByRole('button', { name: 'Edit rulebook activation' })
      .click();
    await expect(page.getByRole('heading', { name: 'Edit Order events' })).toBeVisible();
    await page.getByRole('textbox', { name: 'Description' }).fill('edited description');
    await page.getByRole('checkbox', { name: 'Skip audit events' }).check();
    const patchRequest = activationRequest(page, 'PATCH');
    await page.getByRole('button', { name: 'Save rulebook activation' }).click();

    expect((await patchRequest).postDataJSON()).toMatchObject({
      description: 'edited description',
      skip_audit_events: true,
      eda_credentials: [1],
    });
    await page.getByRole('link', { name: 'Order events' }).click();
    await expect(page.getByTestId('description')).toHaveText('edited description');
    await expect(page.locator('#enabled-option')).toContainText('Skip audit events');
    expect(getActivation(mockDb, 21)).toMatchObject({
      description: 'edited description',
      skip_audit_events: true,
    });
  });

  test('should keep auto-restart enabled after editing from the details page', async ({
    page,
    mockDb,
  }) => {
    seedActivationResources(mockDb);
    mockDb.seed(collections.edaActivations, [seededActivation()]);
    await page.goto(`${activationsUrl}/21/details`);

    await page.getByRole('button', { name: 'Edit rulebook activation' }).click();
    await expect(page.getByRole('heading', { name: 'Edit Order events' })).toBeVisible();
    await page.getByRole('textbox', { name: 'Description' }).fill('edited description');
    const autoRestart = page.getByRole('checkbox', { name: 'Auto-restart on project update' });
    await expect(autoRestart).not.toBeChecked();
    await autoRestart.check();
    const patchRequest = activationRequest(page, 'PATCH');
    await page.getByRole('button', { name: 'Save rulebook activation' }).click();

    expect((await patchRequest).postDataJSON()).toMatchObject({
      description: 'edited description',
      restart_on_project_update: true,
    });
    await expect(page.getByTestId('description')).toHaveText('edited description');
    await expect(page.locator('#enabled-option')).toContainText('Auto-restart on project update');
    expect(getActivation(mockDb, 21)).toMatchObject({ restart_on_project_update: true });

    await page.getByRole('button', { name: 'Edit rulebook activation' }).click();
    await expect(page.getByRole('heading', { name: 'Edit Order events' })).toBeVisible();
    await expect(autoRestart).toBeChecked();
  });

  test('should enable event persistence on an existing activation', async ({ page, mockDb }) => {
    seedActivationResources(mockDb);
    mockDb.seed(collections.edaActivations, [seededActivation()]);
    await page.goto(`${activationsUrl}/21/details`);
    await expect(page.getByTestId('page-title')).toHaveText('Order events');
    await expect(page.getByTestId('enable-persistence')).toBeHidden();

    await page.getByRole('button', { name: 'Edit rulebook activation' }).click();
    await page.getByRole('checkbox', { name: 'Enable event persistence' }).check();
    await selectRuleEngineCredential(page);
    const patchRequest = activationRequest(page, 'PATCH');
    await page.getByRole('button', { name: 'Save rulebook activation' }).click();

    expect((await patchRequest).postDataJSON()).toMatchObject({
      enable_persistence: true,
      rule_engine_credential_id: 2,
    });
    await expect(page.getByTestId('enable-persistence')).toBeVisible();
    await expect(page.getByTestId('rule-engine-credential')).toHaveText('Rule engine database');
    expect(getActivation(mockDb, 21)).toMatchObject({
      enable_persistence: true,
      rule_engine_credential_id: 2,
    });
  });

  test('should clear the persistence credential when event persistence is disabled', async ({
    page,
    mockDb,
  }) => {
    seedActivationResources(mockDb);
    mockDb.seed(collections.edaActivations, [
      seededActivation({
        enable_persistence: true,
        rule_engine_credential_id: 2,
      } as Partial<EdaActivation>),
    ]);
    await page.goto(`${activationsUrl}/21/details`);
    await expect(page.getByTestId('rule-engine-credential')).toHaveText('Rule engine database');

    await page.getByRole('button', { name: 'Edit rulebook activation' }).click();
    const persistence = page.getByRole('checkbox', { name: 'Enable event persistence' });
    await expect(persistence).toBeChecked();
    await persistence.uncheck();
    await expect(page.getByRole('button', { name: /Event persistence credential/ })).toBeHidden();
    const patchRequest = activationRequest(page, 'PATCH');
    await page.getByRole('button', { name: 'Save rulebook activation' }).click();

    expect((await patchRequest).postDataJSON()).toMatchObject({
      enable_persistence: false,
      rule_engine_credential_id: null,
    });
    await expect(page.getByTestId('page-title')).toHaveText('Order events');
    await expect(page.getByTestId('enable-persistence')).toBeHidden();
    await expect(page.getByTestId('rule-engine-credential')).toBeHidden();
    expect(getActivation(mockDb, 21)).toMatchObject({
      enable_persistence: false,
      rule_engine_credential_id: null,
    });
  });

  test('should map a rulebook source to an event stream and change the mapping', async ({
    page,
    mockDb,
  }) => {
    seedActivationResources(mockDb);
    mockDb.seed(edaRulebookSources, [buildRulebookSource({ id: 1, rulebook_id: 1 })]);
    mockDb.seed(edaEventStreams, [
      buildActivationEventStream({ id: 1, name: 'Orders stream' }),
      buildActivationEventStream({ id: 2, name: 'Alerts stream' }),
    ]);
    mockDb.seed(collections.edaActivations, [seededActivation()]);

    const mapSource = async (eventStream: string) => {
      await page.getByRole('button', { name: 'Edit rulebook activation' }).click();
      await expect(page.getByRole('heading', { name: 'Edit Order events' })).toBeVisible();
      await page.getByTestId('select-event-stream-button').click();
      const modal = page.getByRole('dialog', { name: 'Event streams' });
      await modal.getByRole('button', { name: 'Rulebook source' }).click();
      await page.getByRole('option', { name: '__SOURCE_1' }).click();
      await modal.getByRole('button', { name: 'Event stream' }).click();
      await page.getByRole('option', { name: eventStream }).click();
      await modal.getByRole('button', { name: 'Save' }).click();
      await expect(modal).toBeHidden();
      const patchRequest = activationRequest(page, 'PATCH');
      await page.getByRole('button', { name: 'Save rulebook activation' }).click();
      return (await patchRequest).postDataJSON() as { source_mappings: string };
    };

    await page.goto(`${activationsUrl}/21/details`);
    await expect(page.getByTestId('page-title')).toHaveText('Order events');

    const first = await mapSource('Orders stream');
    expect(first.source_mappings).toContain('source_name: __SOURCE_1');
    expect(first.source_mappings).toContain('event_stream_id: 1');
    await expect(page.getByRole('link', { name: 'Orders stream' })).toBeVisible();
    expect(getActivation(mockDb, 21)?.event_streams?.map((stream) => stream.id)).toEqual([1]);

    const second = await mapSource('Alerts stream');
    expect(second.source_mappings).toContain('event_stream_id: 2');
    await expect(page.getByRole('link', { name: 'Alerts stream' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Orders stream' })).toBeHidden();
    expect(getActivation(mockDb, 21)?.event_streams?.map((stream) => stream.id)).toEqual([2]);
  });
});

test.describe('Rulebook activation duplicate', () => {
  test('should duplicate an activation and warn before enabling the copy', async ({
    page,
    mockDb,
  }) => {
    seedActivationResources(mockDb);
    mockDb.seed(collections.edaActivations, [
      seededActivation({ is_enabled: true, status: 'running' }),
    ]);
    await page.goto(`${activationsUrl}/21/details`);
    await expect(page.getByTestId('page-title')).toHaveText('Order events');

    const copyRequest = page.waitForRequest(
      (request) => request.method() === 'POST' && request.url().endsWith('/activations/21/copy/')
    );
    await page.getByRole('button', { name: 'kebab dropdown toggle' }).click();
    await page.getByRole('menuitem', { name: 'Duplicate rulebook activation' }).click();
    const request = await copyRequest;
    const { name: copyName } = request.postDataJSON() as { name: string };
    expect(copyName).toMatch(/^Order events @ \d{2}[-:]\d{2}[-:]\d{2}$/);
    // The success toast closes after 2s, so check the copy response instead.
    expect((await request.response())?.status()).toBe(201);

    const copy = mockDb.all<EdaActivation>(collections.edaActivations).find((a) => a.id !== 21);
    expect(copy).toMatchObject({ name: copyName, is_enabled: false, rulebook_id: 1 });
    await page.goto(`${activationsUrl}/${copy!.id}/details`);
    await expect(page.getByTestId('page-title')).toHaveText(copyName);

    await page.getByTestId('toggle-switch').click();
    const dialog = page.getByRole('dialog', { name: 'Enable rulebook activations' });
    await expect(dialog).toContainText(
      'Note: This warning is triggered if a duplicated rulebook activation'
    );
    await expect(dialog.getByRole('gridcell', { name: 'Order events', exact: true })).toBeVisible();
    await dialog.getByRole('checkbox', { name: /Yes, I confirm that I want to enable/ }).check();
    await dialog.getByRole('button', { name: 'Enable rulebook activations', exact: true }).click();
    await expect(dialog).toBeHidden();

    await expect(page.getByRole('switch', { name: 'Click to disable instance' })).toBeChecked();
    expect(getActivation(mockDb, copy!.id as number)).toMatchObject({ is_enabled: true });
  });
});
