import {
  buildActivation,
  buildEdaCredential,
  buildEdaCredentialType,
  buildEdaOrganization,
  edaCredentialTypes,
} from '../../support/factories';
import {
  basicEventStreamType,
  buildEventStreamCredentialType,
  buildEventStream,
  buildEventStreamCredential,
  toEdaCredentialRef,
  tokenEventStreamType,
  type EdaEventStream,
} from '../../support/factories/eda-event-streams';
import { expect, test } from '../../support/fixtures';
import { eventStreamCollections } from '../../support/handlers/eda-event-streams';
import { collections } from '../../support/handlers/resources';
import type { MockDb } from '../../support/db';
import { waitForBulkActionToClose } from '../../support/dialogs';

const { edaEventStreams } = eventStreamCollections;

const getEventStream = (mockDb: MockDb, id: number) =>
  mockDb.get<EdaEventStream>(edaEventStreams, id);

test.describe('EDA event streams list', () => {
  test('should list event streams and filter by name', async ({ page, mockDb }) => {
    mockDb.seed(edaEventStreams, [
      buildEventStream({ id: 1, name: 'Orders webhook', events_received: 42 }),
      buildEventStream({ id: 2, name: 'Orders replay' }),
      buildEventStream({ id: 3, name: 'Alerts webhook' }),
    ]);
    await page.goto('/decisions/event-streams');

    const orders = page.getByRole('row').filter({ hasText: 'Orders webhook' });
    await expect(orders.getByRole('gridcell', { name: '42' })).toBeVisible();
    await expect(orders.getByRole('gridcell', { name: 'Basic' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Alerts webhook' })).toBeVisible();

    await page.getByRole('textbox', { name: 'Type to filter' }).fill('orders');
    await page.getByRole('button', { name: 'apply filter' }).click();

    await expect(page.getByRole('link', { name: 'Alerts webhook' })).toBeHidden();
    await expect(page.getByRole('link', { name: 'Orders webhook' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Orders replay' })).toBeVisible();
  });

  test('should disable forwarding of events from the list', async ({ page, mockDb }) => {
    mockDb.seed(edaEventStreams, [buildEventStream({ id: 1, name: 'Orders webhook' })]);
    await page.goto('/decisions/event-streams');

    const row = page.getByRole('row').filter({ hasText: 'Orders webhook' });
    await expect(row.getByRole('switch')).toBeChecked();
    // The switch toggle overlays its input, so click the toggle as the live EDA specs do.
    await row.getByTestId('toggle-switch').click();

    const dialog = page.getByRole('dialog', { name: 'Disable forwarding of events?' });
    await dialog
      .getByRole('checkbox', { name: 'Yes, I confirm I want to disable the forwarding of events.' })
      .check();
    const patchRequest = page.waitForRequest((request) => request.method() === 'PATCH');
    await dialog.getByRole('button', { name: 'Disable forwarding of events' }).click();

    expect((await patchRequest).postDataJSON()).toEqual({ test_mode: true });
    await expect(dialog).toBeHidden();
    await expect(row.getByRole('switch')).not.toBeChecked();
    expect(getEventStream(mockDb, 1)).toMatchObject({ test_mode: true });
  });

  test('should enable forwarding of events from the list', async ({ page, mockDb }) => {
    mockDb.seed(edaEventStreams, [
      buildEventStream({ id: 1, name: 'Orders webhook', test_mode: true }),
    ]);
    await page.goto('/decisions/event-streams');

    const row = page.getByRole('row').filter({ hasText: 'Orders webhook' });
    await expect(row.getByRole('switch')).not.toBeChecked();
    const patchRequest = page.waitForRequest((request) => request.method() === 'PATCH');
    await row.getByTestId('toggle-switch').click();

    expect((await patchRequest).postDataJSON()).toEqual({ test_mode: false });
    await expect(page.getByText('Orders webhook switched to production mode.')).toBeVisible();
    await expect(row.getByRole('switch')).toBeChecked();
    expect(getEventStream(mockDb, 1)).toMatchObject({ test_mode: false });
  });

  test('should bulk delete selected event streams', async ({ page, mockDb }) => {
    mockDb.seed(edaEventStreams, [
      buildEventStream({ id: 1, name: 'Keep me' }),
      buildEventStream({ id: 2, name: 'Obsolete A' }),
      buildEventStream({ id: 3, name: 'Obsolete B' }),
    ]);
    await page.goto('/decisions/event-streams');

    for (const name of ['Obsolete A', 'Obsolete B']) {
      await page
        .getByRole('row')
        .filter({ hasText: name })
        .getByRole('checkbox', { name: 'Select row' })
        .check();
    }
    await page.getByRole('button', { name: 'toolbar actions' }).click();
    await page.getByRole('menuitem', { name: 'Delete selected event streams' }).click();

    const dialog = page.getByRole('dialog');
    await dialog.getByRole('checkbox', { name: /Yes, I confirm/ }).check();
    await dialog.getByRole('button', { name: 'Delete event streams', exact: true }).click();
    await waitForBulkActionToClose(page);

    await expect(page.getByRole('link', { name: 'Obsolete A' })).toBeHidden();
    await expect(page.getByRole('link', { name: 'Keep me' })).toBeVisible();
    expect(mockDb.all<EdaEventStream>(edaEventStreams).map((stream) => stream.name)).toEqual([
      'Keep me',
    ]);
  });
});

test.describe('EDA event stream form', () => {
  function seedFormData(mockDb: MockDb) {
    mockDb.seed(collections.edaOrganizations, [buildEdaOrganization({ id: 1 })]);
    mockDb.seed(collections.edaCredentialTypes, [
      buildEdaCredentialType(edaCredentialTypes.sourceControl),
      buildEventStreamCredentialType(basicEventStreamType),
      buildEventStreamCredentialType(tokenEventStreamType),
    ]);
    mockDb.seed(collections.edaCredentials, [
      buildEdaCredential({ id: 4, name: 'GitHub token' }),
      buildEventStreamCredential({ id: 5, name: 'Webhook auth' }),
      buildEventStreamCredential({ id: 6, name: 'Rotated webhook auth' }),
    ]);
  }

  test('should create an event stream and show its details', async ({ page, mockDb }) => {
    seedFormData(mockDb);
    await page.goto('/decisions/event-streams/create');
    await expect(page.getByRole('heading', { name: 'Create event stream' })).toBeVisible();

    await page.getByRole('textbox', { name: 'Name', exact: true }).fill('Orders webhook');
    await page.getByRole('button', { name: 'Organization' }).click();
    await page.getByRole('option', { name: 'Default' }).click();
    await page.getByRole('button', { name: 'Event stream type' }).click();
    // Only event stream credential types are offered.
    const basicOption = page.getByRole('option', { name: basicEventStreamType.name });
    await expect(basicOption).toBeVisible();
    await expect(page.getByRole('option', { name: 'Source Control' })).toBeHidden();
    await basicOption.click();
    // Credentials are fetched for the selected type, filtered by its kind.
    const credentialsRequest = page.waitForRequest((request) =>
      request.url().includes('/eda-credentials/?')
    );
    await page.getByRole('button', { name: 'Credential' }).click();
    expect(
      new URL((await credentialsRequest).url()).searchParams.get('credential_type__kind')
    ).toBe('basic');
    const webhookAuthOption = page.getByRole('option', { name: 'Webhook auth', exact: true });
    await expect(webhookAuthOption).toBeVisible();
    await expect(page.getByRole('option', { name: 'GitHub token' })).toBeHidden();
    await webhookAuthOption.click();
    await page.getByRole('textbox', { name: 'Headers' }).fill('X-Request-Id');

    const createRequest = page.waitForRequest(
      (request) => request.method() === 'POST' && request.url().endsWith('/event-streams/')
    );
    await page.getByRole('button', { name: 'Create event stream' }).click();

    expect((await createRequest).postDataJSON()).toMatchObject({
      name: 'Orders webhook',
      organization_id: 1,
      eda_credential_id: 5,
      event_stream_type: 'basic',
      additional_data_headers: 'X-Request-Id',
      test_mode: false,
    });
    await expect(page.getByTestId('page-title')).toHaveText('Orders webhook');
    await expect(page.getByTestId('event-stream-type')).toHaveText('basic');
    await expect(page.getByTestId('credential')).toHaveText('Webhook auth');
    await expect(page.getByTestId('headers')).toHaveText('X-Request-Id');
    const [eventStream] = mockDb.all<EdaEventStream>(edaEventStreams);
    expect(eventStream).toMatchObject({
      name: 'Orders webhook',
      eda_credential: { id: 5 },
      organization: { id: 1 },
      test_mode: false,
    });
    await expect(page).toHaveURL(`/decisions/event-streams/${eventStream.id}/details`);
  });

  test('should edit an event stream from its details page', async ({ page, mockDb }) => {
    seedFormData(mockDb);
    mockDb.seed(edaEventStreams, [
      buildEventStream({
        id: 1,
        name: 'Orders webhook',
        eda_credential: toEdaCredentialRef(
          buildEventStreamCredential({ id: 5, name: 'Webhook auth' })
        ),
      }),
    ]);
    await page.goto('/decisions/event-streams/1/details');

    await page.getByRole('button', { name: 'Edit event stream' }).click();
    await expect(page.getByRole('heading', { name: 'Edit Orders webhook' })).toBeVisible();
    await page.getByRole('textbox', { name: 'Name', exact: true }).fill('Orders webhook v2');
    await page.getByRole('button', { name: 'Credential' }).click();
    await page.getByRole('option', { name: 'Rotated webhook auth' }).click();
    const patchRequest = page.waitForRequest((request) => request.method() === 'PATCH');
    await page.getByRole('button', { name: 'Save event stream' }).click();

    expect((await patchRequest).postDataJSON()).toMatchObject({
      name: 'Orders webhook v2',
      eda_credential_id: 6,
      organization_id: 1,
      test_mode: false,
    });
    await expect(page.getByTestId('page-title')).toHaveText('Orders webhook v2');
    await expect(page.getByTestId('credential')).toHaveText('Rotated webhook auth');
    expect(getEventStream(mockDb, 1)).toMatchObject({
      name: 'Orders webhook v2',
      eda_credential: { id: 6, name: 'Rotated webhook auth' },
    });
  });
});

test.describe('EDA event stream details', () => {
  test('should delete an event stream from its details page', async ({ page, mockDb }) => {
    mockDb.seed(edaEventStreams, [buildEventStream({ id: 1, name: 'Orders webhook' })]);
    await page.goto('/decisions/event-streams/1/details');
    await expect(page.getByTestId('page-title')).toHaveText('Orders webhook');

    await page.getByRole('button', { name: 'kebab dropdown toggle' }).click();
    await page.getByRole('menuitem', { name: 'Delete event stream' }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByRole('checkbox', { name: /Yes, I confirm/ }).check();
    await dialog.getByRole('button', { name: 'Delete event streams', exact: true }).click();

    await expect(page.getByTestId('page-title')).toHaveText('Event Streams');
    expect(getEventStream(mockDb, 1)).toBeUndefined();
  });

  test('should link an event stream and the activations that use it', async ({ page, mockDb }) => {
    // The activations mock filters by activation.event_streams, while the UI reads
    // source_mappings; keep both consistent when seeding.
    const eventStream = buildEventStream({ id: 1, name: 'Orders webhook' });
    mockDb.seed(edaEventStreams, [eventStream]);
    mockDb.seed(collections.edaActivations, [
      buildActivation({
        id: 21,
        name: 'Order events',
        event_streams: [eventStream],
        source_mappings: [
          '- source_name: __SOURCE_1',
          '  rulebook_hash: 0123456789abcdef',
          '  event_stream_name: Orders webhook',
          '  event_stream_id: 1',
        ].join('\n'),
      }),
      buildActivation({ id: 22, name: 'Unrelated activation' }),
    ]);
    await page.goto('/decisions/event-streams/1/details');
    await expect(page.getByTestId('page-title')).toHaveText('Orders webhook');

    // An event stream in use cannot be deleted.
    await page.getByRole('button', { name: 'kebab dropdown toggle' }).click();
    await expect(page.getByRole('menuitem', { name: 'Delete event stream' })).toHaveAttribute(
      'aria-disabled',
      'true'
    );
    await page.keyboard.press('Escape');

    await page.getByRole('tab', { name: 'Activations' }).click();
    const orderEventsLink = page.getByRole('link', { name: 'Order events' });
    await expect(orderEventsLink).toBeVisible();
    await expect(page.getByRole('link', { name: 'Unrelated activation' })).toBeHidden();
    await orderEventsLink.click();
    await expect(page.getByTestId('page-title')).toHaveText('Order events');

    await page.getByRole('link', { name: 'Orders webhook' }).click();
    await expect(page.getByTestId('page-title')).toHaveText('Orders webhook');
    await expect(page).toHaveURL('/decisions/event-streams/1/details');
  });
});
