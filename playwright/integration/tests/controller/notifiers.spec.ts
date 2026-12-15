import { buildControllerOrganization } from '../../support/factories';
import {
  asJsonObject,
  buildNotificationTemplate,
  type ControllerNotificationTemplate,
} from '../../support/factories/controller-schedules-notifiers';
import { expect, test } from '../../support/fixtures';
import {
  notificationTemplateOptionsHandler,
  schedulesNotifiersCollections,
} from '../../support/handlers/controller-schedules-notifiers';
import { collections } from '../../support/handlers/resources';
import type { MockDb } from '../../support/db';
import type { Page } from '@playwright/test';
import { waitForBulkActionToClose } from '../../support/dialogs';

const { controllerNotificationTemplates } = schedulesNotifiersCollections;

test.use({ handlers: [notificationTemplateOptionsHandler] });

const notifiersPath = '/api/controller/v2/notification_templates/';
const isRequest =
  (method: string, path: string) => (request: { method(): string; url(): string }) =>
    request.method() === method && new URL(request.url()).pathname === path;

const getNotifier = (mockDb: MockDb, id: number) =>
  mockDb.get<ControllerNotificationTemplate>(controllerNotificationTemplates, id);
const notifierNames = (mockDb: MockDb) =>
  mockDb.all<ControllerNotificationTemplate>(controllerNotificationTemplates).map((n) => n.name);

/**
 * The details page shows the channels in a read-only text area with no
 * accessible name (accessibility gap), so find the only text box on the page.
 */
const destinationChannels = (page: Page) => page.getByRole('main').getByRole('textbox');

function seedOrganizations(mockDb: MockDb) {
  mockDb.seed(collections.controllerOrganizations, [buildControllerOrganization({ id: 1 })]);
}

interface NotifierTypeCase {
  label: string;
  type: string;
  fill: (page: Page) => Promise<void>;
  configuration: Record<string, unknown>;
}

const typeCases: NotifierTypeCase[] = [
  {
    label: 'Email',
    type: 'email',
    fill: async (page) => {
      await page.getByLabel('Username').fill('test@example.com');
      await page.getByLabel('Password').fill('password123');
      await page.getByLabel('Host').fill('https://smtp.example.com');
      await page.getByLabel('Recipient list').fill('recipient@example.com');
      await page.getByLabel('Sender email').fill('sender@example.com');
      await page.getByLabel('Port').fill('587');
      await page.getByLabel('Timeout').fill('30');
      await page.getByRole('checkbox', { name: 'Use TLS' }).check();
      await page.getByRole('checkbox', { name: 'Use SSL' }).check();
    },
    configuration: {
      username: 'test@example.com',
      password: 'password123',
      host: 'https://smtp.example.com',
      recipients: ['recipient@example.com'],
      sender: 'sender@example.com',
      port: 587,
      timeout: 30,
      use_tls: true,
      use_ssl: true,
    },
  },
  {
    label: 'Grafana',
    type: 'grafana',
    fill: async (page) => {
      await page.getByLabel('Grafana URL').fill('https://grafana.example.com');
      await page.getByLabel('Grafana API key').fill('test-key');
      await page.getByLabel('ID of the dashboard').fill('dashboard-id');
      await page.getByLabel('ID of the panel').fill('panel-id');
      await page.getByLabel('Tags for the annotation').fill('test-tag');
      await page.getByRole('checkbox', { name: 'Disable SSL verification' }).check();
    },
    configuration: {
      grafana_url: 'https://grafana.example.com',
      grafana_key: 'test-key',
      dashboardId: 'dashboard-id',
      panelId: 'panel-id',
      annotation_tags: ['test-tag'],
      grafana_no_verify_ssl: true,
    },
  },
  {
    label: 'IRC',
    type: 'irc',
    fill: async (page) => {
      await page.getByLabel('IRC server port').fill('6667');
      await page.getByLabel('IRC server address').fill('https://irc.server.com');
      await page.getByLabel('IRC nick').fill('irc_nickname');
      await page.getByLabel('Destination channels or users').fill('channel1');
      await page.getByRole('checkbox', { name: 'Disable SSL verification' }).check();
    },
    configuration: {
      port: 6667,
      server: 'https://irc.server.com',
      nickname: 'irc_nickname',
      targets: ['channel1'],
      use_ssl: true,
      password: '',
    },
  },
  {
    label: 'Mattermost',
    type: 'mattermost',
    fill: async (page) => {
      await page.getByLabel('Target URL').fill('https://mattermost.example.com');
      await page.getByLabel('Username').fill('mattermost-user');
      await page.getByLabel('Channel').fill('test-channel');
      await page.getByLabel('Icon URL').fill('https://icon.example.com');
      await page.getByRole('checkbox', { name: 'Verify SSL' }).check();
    },
    configuration: {
      mattermost_url: 'https://mattermost.example.com',
      mattermost_username: 'mattermost-user',
      mattermost_channel: 'test-channel',
      mattermost_icon_url: 'https://icon.example.com',
      mattermost_no_verify_ssl: true,
    },
  },
  {
    label: 'Pagerduty',
    type: 'pagerduty',
    fill: async (page) => {
      await page.getByLabel('Pagerduty subdomain').fill('test-subdomain');
      await page.getByLabel('API token').fill('test-token');
      await page.getByLabel('API service/integration key').fill('test-service-key');
      await page.getByLabel('Client identifier').fill('test-client');
    },
    configuration: {
      subdomain: 'test-subdomain',
      token: 'test-token',
      service_key: 'test-service-key',
      client_name: 'test-client',
    },
  },
  {
    label: 'Rocket.Chat',
    type: 'rocketchat',
    fill: async (page) => {
      await page.getByLabel('Target URL').fill('https://rocketchat.example.com');
      await page.getByLabel('Username').fill('rocketchat-user');
      await page.getByLabel('Icon URL').fill('https://icon.example.com');
      await page.getByRole('checkbox', { name: 'Disable SSL verification' }).check();
    },
    configuration: {
      rocketchat_url: 'https://rocketchat.example.com',
      rocketchat_username: 'rocketchat-user',
      rocketchat_icon_url: 'https://icon.example.com',
      rocketchat_no_verify_ssl: true,
    },
  },
  {
    label: 'Slack',
    type: 'slack',
    fill: async (page) => {
      await page.getByLabel('Token').fill('test-token');
      await page.getByLabel('Destination channels').fill('#test-channel');
      await page.getByLabel('Notification color').fill('#3366ff');
    },
    configuration: { token: 'test-token', channels: ['#test-channel'], hex_color: '#3366ff' },
  },
  {
    label: 'Twilio',
    type: 'twilio',
    fill: async (page) => {
      await page.getByLabel('Account SID').fill('test-sid');
      await page.getByLabel('Account token').fill('test-token');
      await page.getByLabel('Source phone number').fill('+1234567890');
      await page.getByLabel('Destination SMS numbers').fill('+0987654321');
    },
    configuration: {
      account_sid: 'test-sid',
      account_token: 'test-token',
      from_number: '+1234567890',
      to_numbers: ['+0987654321'],
    },
  },
  {
    label: 'Webhook',
    type: 'webhook',
    fill: async (page) => {
      await page.getByLabel('Username').fill('webhook-user');
      await page.getByLabel('Target URL').fill('https://webhook.example.com');
      await page.getByRole('checkbox', { name: 'Disable SSL verification' }).check();
      await page.getByLabel('HTTP method').click();
      await page.getByRole('option', { name: 'POST' }).click();
    },
    configuration: {
      username: 'webhook-user',
      password: '',
      url: 'https://webhook.example.com',
      disable_ssl_verification: true,
      http_method: 'POST',
      headers: {},
    },
  },
];

test.describe('Controller notifiers create form', () => {
  for (const typeCase of typeCases) {
    test(`should create a ${typeCase.label} notifier`, async ({ page, mockDb }) => {
      seedOrganizations(mockDb);
      await page.goto('/execution/administration/notifiers');
      await page.getByRole('link', { name: 'Create notifier' }).click();

      await page.getByLabel('Name').fill(`${typeCase.label} alerts`);
      await page.getByLabel('Organization').click();
      await page.getByRole('option', { name: 'Default' }).click();
      await page.getByLabel('Notification type').click();
      await page.getByRole('option', { name: typeCase.label, exact: true }).click();
      await typeCase.fill(page);

      const createRequest = page.waitForRequest(isRequest('POST', notifiersPath));
      await page.getByRole('button', { name: 'Save notifier' }).click();

      const body = (await createRequest).postDataJSON() as Record<string, unknown>;
      expect(body).toMatchObject({
        name: `${typeCase.label} alerts`,
        organization: 1,
        notification_type: typeCase.type,
        messages: null,
      });
      expect(body.notification_configuration).toEqual(typeCase.configuration);
      await expect(
        page.getByRole('heading', { level: 1, name: `${typeCase.label} alerts` })
      ).toBeVisible();
      expect(notifierNames(mockDb)).toEqual([`${typeCase.label} alerts`]);
    });
  }
});

test.describe('Controller notifiers list', () => {
  test('should delete a notifier from its details page', async ({ page, mockDb }) => {
    mockDb.seed(controllerNotificationTemplates, [
      buildNotificationTemplate({ id: 1, name: 'Keep me' }),
      buildNotificationTemplate({ id: 2, name: 'Remove me' }),
    ]);
    await page.goto('/execution/administration/notifiers/2/details');
    await expect(page.getByRole('heading', { level: 1, name: 'Remove me' })).toBeVisible();

    await page.getByRole('button', { name: 'kebab dropdown toggle' }).click();
    await page.getByRole('menuitem', { name: 'Delete notifier' }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByRole('checkbox', { name: /Yes, I confirm/ }).check();
    await dialog.getByRole('button', { name: 'Delete notifiers', exact: true }).click();

    await expect(page.getByRole('link', { name: 'Keep me' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Remove me' })).toBeHidden();
    expect(notifierNames(mockDb)).toEqual(['Keep me']);
  });

  test('should duplicate a notifier from its row and bulk delete both', async ({
    page,
    mockDb,
  }) => {
    mockDb.seed(controllerNotificationTemplates, [
      buildNotificationTemplate({ id: 1, name: 'Ops alerts' }),
      buildNotificationTemplate({ id: 2, name: 'Keep me' }),
    ]);
    await page.goto('/execution/administration/notifiers');

    const row = page.getByRole('row').filter({ hasText: 'Ops alerts' });
    const copyRequest = page.waitForRequest(isRequest('POST', `${notifiersPath}1/copy/`));
    await row.getByRole('button', { name: 'kebab dropdown toggle' }).click();
    await page.getByRole('menuitem', { name: 'Duplicate notifier' }).click();

    const { name: copyName } = (await copyRequest).postDataJSON() as { name: string };
    expect(copyName).toMatch(/^Ops alerts @ /);
    await expect(page.getByText('Ops alerts duplicated.')).toBeVisible();
    await expect(page.getByRole('link', { name: copyName })).toBeVisible();

    for (const name of ['Ops alerts', copyName]) {
      await page
        .getByRole('row')
        .filter({ has: page.getByRole('link', { name, exact: true }) })
        .getByRole('checkbox', { name: 'Select row' })
        .check();
    }
    await page.getByRole('button', { name: 'toolbar actions' }).click();
    await page.getByRole('menuitem', { name: 'Delete notifiers' }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByRole('checkbox', { name: /Yes, I confirm/ }).check();
    await dialog.getByRole('button', { name: 'Delete notifiers', exact: true }).click();
    await waitForBulkActionToClose(page);

    await expect(page.getByRole('link', { name: 'Keep me' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Ops alerts', exact: true })).toBeHidden();
    expect(notifierNames(mockDb)).toEqual(['Keep me']);
  });
});

test.describe('Controller notifier details', () => {
  test('should edit a Slack notifier and show the changes', async ({ page, mockDb }) => {
    seedOrganizations(mockDb);
    mockDb.seed(controllerNotificationTemplates, [
      buildNotificationTemplate({
        id: 1,
        name: 'Ops alerts',
        notification_configuration: asJsonObject({
          token: '$encrypted$',
          channels: ['#test-channel'],
          hex_color: '#3366ff',
        }),
      }),
    ]);
    await page.goto('/execution/administration/notifiers/1/details');

    await expect(page.getByRole('heading', { level: 1, name: 'Ops alerts' })).toBeVisible();
    await expect(destinationChannels(page)).toHaveValue('#test-channel');

    await page.getByRole('button', { name: 'Edit notifier' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Edit Ops alerts' })).toBeVisible();
    await page.getByLabel('Destination channels').fill('#new-test-channel');
    await page.getByLabel('Notification color').fill('#123abc');

    const patchRequest = page.waitForRequest(isRequest('PATCH', `${notifiersPath}1/`));
    await page.getByRole('button', { name: 'Save notifier' }).click();

    expect((await patchRequest).postDataJSON()).toMatchObject({
      name: 'Ops alerts',
      notification_type: 'slack',
      notification_configuration: {
        token: '$encrypted$',
        channels: ['#new-test-channel'],
        hex_color: '#123abc',
      },
    });
    // Not exact, the name would also match the edit page's "Edit Ops alerts".
    await expect(
      page.getByRole('heading', { level: 1, name: 'Ops alerts', exact: true })
    ).toBeVisible();
    await expect(destinationChannels(page)).toHaveValue('#new-test-channel');
    expect(getNotifier(mockDb, 1)?.notification_configuration).toEqual({
      token: '$encrypted$',
      channels: ['#new-test-channel'],
      hex_color: '#123abc',
    });
  });

  test('should duplicate a notifier from its details page', async ({ page, mockDb }) => {
    mockDb.seed(controllerNotificationTemplates, [
      buildNotificationTemplate({ id: 1, name: 'Ops alerts' }),
    ]);
    await page.goto('/execution/administration/notifiers/1/details');
    await expect(page.getByRole('heading', { level: 1, name: 'Ops alerts' })).toBeVisible();

    const copyRequest = page.waitForRequest(isRequest('POST', `${notifiersPath}1/copy/`));
    await page.getByRole('button', { name: 'kebab dropdown toggle' }).click();
    await page.getByRole('menuitem', { name: 'Duplicate notifier' }).click();

    const { name: copyName } = (await copyRequest).postDataJSON() as { name: string };
    await expect(page.getByText('Ops alerts duplicated.')).toBeVisible();
    expect(notifierNames(mockDb)).toEqual(['Ops alerts', copyName]);
  });
});
