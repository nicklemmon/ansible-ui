import { http, HttpResponse, type AnyHandler } from 'msw';
import type { MockDb } from '../db';
import { mockDates, type ControllerJobTemplate } from '../factories';
import {
  buildJobLaunchConfig,
  buildNotificationTemplate,
  asJsonObject,
  buildSchedule,
  rruleFields,
  toScheduleTemplateRef,
  type ControllerNotificationTemplate,
  type ControllerSchedule,
  type ControllerSystemJobTemplate,
  type ScheduleTemplateRef,
} from '../factories/controller-schedules-notifiers';
import { controller, notFound, restCollection } from '../http';
import { collections } from './resources';

export const schedulesNotifiersCollections = {
  controllerSchedules: 'controller.schedules',
  controllerSystemJobTemplates: 'controller.system_job_templates',
  controllerNotificationTemplates: 'controller.notification_templates',
  /** Organization notifier links: `{ organization, notifier, event }`. */
  controllerOrganizationNotifiers: 'controller.organization_notifiers',
  /** Survey specs keyed by job template id. */
  controllerSurveySpecs: 'controller.survey_specs',
} as const;

const emptyPage = { count: 0, next: null, previous: null, results: [] };

/** Time zones the API lists at `/schedules/zoneinfo/`; enough for the wizard's select. */
export const zoneinfo = {
  zones: ['America/Mexico_City', 'America/New_York', 'Etc/Zulu', 'Europe/London', 'UTC'],
  links: {},
};

/**
 * Occurrences `POST /schedules/preview/` returns. The mock does not expand the
 * rrule; tests assert the rrule the UI sends instead.
 */
export const previewOccurrences = {
  local: ['2025-01-21T10:00:00-05:00', '2025-01-22T10:00:00-05:00'],
  utc: ['2025-01-21T15:00:00Z', '2025-01-22T15:00:00Z'],
};

/**
 * The notification configuration fields each type takes, as the API's OPTIONS
 * metadata reports them. The notifier form converts `int` and `bool` fields
 * and fills in missing ones from this list before saving.
 */
const notificationConfiguration: Record<string, Record<string, { label: string; type: string }>> = {
  email: {
    username: { label: 'Username', type: 'string' },
    password: { label: 'Password', type: 'password' },
    host: { label: 'Host', type: 'string' },
    recipients: { label: 'Recipient List', type: 'list' },
    sender: { label: 'Sender Email', type: 'string' },
    port: { label: 'Port', type: 'int' },
    timeout: { label: 'Timeout', type: 'int' },
    use_tls: { label: 'Use TLS', type: 'bool' },
    use_ssl: { label: 'Use SSL', type: 'bool' },
  },
  grafana: {
    grafana_url: { label: 'Grafana URL', type: 'string' },
    grafana_key: { label: 'Grafana API Key', type: 'password' },
  },
  irc: {
    server: { label: 'IRC Server Address', type: 'string' },
    port: { label: 'IRC Server Port', type: 'int' },
    nickname: { label: 'IRC Nick', type: 'string' },
    password: { label: 'IRC Server Password', type: 'password' },
    use_ssl: { label: 'SSL Connection', type: 'bool' },
    targets: { label: 'Destination Channels or Users', type: 'list' },
  },
  mattermost: {
    mattermost_url: { label: 'Target URL', type: 'string' },
    mattermost_no_verify_ssl: { label: 'Verify SSL', type: 'bool' },
  },
  pagerduty: {
    subdomain: { label: 'Pagerduty subdomain', type: 'string' },
    token: { label: 'API Token', type: 'password' },
    service_key: { label: 'API Service/Integration Key', type: 'string' },
    client_name: { label: 'Client Identifier', type: 'string' },
  },
  rocketchat: {
    rocketchat_url: { label: 'Target URL', type: 'string' },
    rocketchat_no_verify_ssl: { label: 'Verify SSL', type: 'bool' },
  },
  slack: {
    channels: { label: 'Destination Channels', type: 'list' },
    token: { label: 'Token', type: 'password' },
  },
  twilio: {
    account_token: { label: 'Account Token', type: 'password' },
    from_number: { label: 'Source Phone Number', type: 'string' },
    to_numbers: { label: 'Destination SMS Numbers', type: 'list' },
    account_sid: { label: 'Account SID', type: 'string' },
  },
  webhook: {
    username: { label: 'Username', type: 'string' },
    password: { label: 'Password', type: 'password' },
    url: { label: 'Target URL', type: 'string' },
    disable_ssl_verification: { label: 'Verify SSL', type: 'bool' },
    http_method: { label: 'HTTP Method', type: 'string' },
    headers: { label: 'HTTP Headers', type: 'object' },
  },
};

/**
 * OPTIONS for the notifier list and form: the create permission and the
 * configuration fields of each notification type. Register it with
 * `test.use({ handlers: [notificationTemplateOptionsHandler] })`, because the
 * generic OPTIONS handler answers every path first.
 */
export const notificationTemplateOptionsHandler = http.options(
  '*/api/controller/v2/notification_templates/',
  () =>
    HttpResponse.json({
      actions: {
        GET: { notification_configuration: notificationConfiguration },
        POST: {},
      },
    })
);

/** Secret configuration fields the API returns as `$encrypted$`. */
function maskNotificationSecrets(type: string | null | undefined, configuration: object) {
  const fields = notificationConfiguration[type ?? ''] ?? {};
  return Object.fromEntries(
    Object.entries(configuration).map(([key, value]) => [
      key,
      fields[key]?.type === 'password' && value ? '$encrypted$' : value,
    ])
  );
}

/**
 * Controller schedules (top-level and under job templates and management
 * jobs), management jobs (`system_job_templates`), and notifiers
 * (`notification_templates`).
 */
interface OrganizationNotifier {
  id: number;
  organization: number;
  notifier: number;
  event: string;
}

/** An organization's notifiers for one event, toggled from its Notifications tab. */
function organizationNotifierHandlers(db: MockDb): AnyHandler[] {
  const links = schedulesNotifiersCollections.controllerOrganizationNotifiers;
  return (['started', 'success', 'error', 'approvals'] as const).flatMap((event) => {
    const path = `/api/controller/v2/organizations/{id}/notification_templates_${event}/` as const;
    const linksFor = (organization: number) =>
      db
        .all<OrganizationNotifier>(links)
        .filter((link) => link.organization === organization && link.event === event);
    return [
      controller.get(path, ({ params, request, response }) => {
        const enabled = new Set(linksFor(Number(params.id)).map((link) => link.notifier));
        const notifiers = db
          .all<ControllerNotificationTemplate>(
            schedulesNotifiersCollections.controllerNotificationTemplates
          )
          .filter((notifier) => enabled.has(notifier.id));
        return response(200).json(db.paginate(notifiers, new URL(request.url)));
      }),
      controller.post(path, async ({ params, request }) => {
        const body = ((await request.json()) ?? {}) as { id?: number; disassociate?: boolean };
        const organization = Number(params.id);
        const existing = linksFor(organization).filter((link) => link.notifier === body.id);
        if (body.disassociate) {
          existing.forEach((link) => db.remove(links, link.id));
        } else if (!existing.length && body.id !== undefined) {
          db.insert<OrganizationNotifier>(links, {
            id: db.allocateId(),
            organization,
            notifier: body.id,
            event,
          });
        }
        return new HttpResponse(null, { status: 204 });
      }),
    ];
  });
}

export function schedulesNotifiersHandlers(db: MockDb): AnyHandler[] {
  const {
    controllerSchedules,
    controllerSystemJobTemplates,
    controllerNotificationTemplates,
    controllerSurveySpecs,
  } = schedulesNotifiersCollections;

  const schedulesOf = (templateId: number) =>
    db
      .all<ControllerSchedule>(controllerSchedules)
      .filter((schedule) => schedule.unified_job_template === templateId);

  /** Stores a schedule POSTed under a template, with the fields the API derives. */
  const createSchedule = (template: ScheduleTemplateRef, body: Partial<ControllerSchedule>) => {
    const id = db.allocateId();
    const rrule = body.rrule ?? '';
    return db.insert<ControllerSchedule>(controllerSchedules, {
      ...buildSchedule({ id }, template),
      ...body,
      ...rruleFields(rrule),
      id,
      rrule,
      name: body.name ?? '',
      unified_job_template: template.id,
      created: mockDates.created,
      modified: mockDates.modified,
    });
  };

  const missingScheduleFields = (body: Partial<ControllerSchedule> | undefined) => ({
    ...(!body?.name && { name: ['This field is required.'] }),
    ...(!body?.rrule && { rrule: ['This field is required.'] }),
  });

  return [
    ...organizationNotifierHandlers(db),
    // Schedules. The collection routes come last: `/schedules/:id/` would
    // also match `zoneinfo`.
    controller.untyped.get('/api/controller/v2/schedules/zoneinfo/', () =>
      HttpResponse.json(zoneinfo)
    ),
    controller.post('/api/controller/v2/schedules/preview/', ({ response }) =>
      response(200).json(previewOccurrences)
    ),
    controller.get('/api/controller/v2/schedules/{id}/credentials/', ({ response }) =>
      response(200).json(emptyPage)
    ),
    controller.get('/api/controller/v2/schedules/{id}/labels/', ({ response }) =>
      response(200).json(emptyPage)
    ),
    controller.get('/api/controller/v2/schedules/{id}/instance_groups/', ({ response }) =>
      response(200).json(emptyPage)
    ),
    controller.patch(
      '/api/controller/v2/schedules/{id}/',
      async ({ params, request, response }) => {
        if (!db.get(controllerSchedules, params.id)) return response.untyped(notFound());
        const changes = ((await request.json()) ?? {}) as Partial<ControllerSchedule>;
        const schedule = db.update<ControllerSchedule>(controllerSchedules, params.id, {
          ...changes,
          ...(changes.rrule ? rruleFields(changes.rrule) : {}),
        });
        return response(200).json(schedule!);
      }
    ),
    ...restCollection(db, {
      collection: controllerSchedules,
      path: '/api/controller/v2/schedules/',
      methods: ['list', 'retrieve', 'destroy'],
    }),

    // Job template schedules, launch configuration, and survey
    controller.get(
      '/api/controller/v2/job_templates/{id}/schedules/',
      ({ params, request, response }) =>
        response(200).json(db.paginate(schedulesOf(Number(params.id)), new URL(request.url)))
    ),
    controller.post(
      '/api/controller/v2/job_templates/{id}/schedules/',
      async ({ params, request, response }) => {
        const template = db.get<ControllerJobTemplate>(
          collections.controllerJobTemplates,
          params.id
        );
        if (!template) return response.untyped(notFound());
        const body = (await request.json()) as Partial<ControllerSchedule> | undefined;
        const missing = missingScheduleFields(body);
        if (Object.keys(missing).length) {
          return response.untyped(HttpResponse.json(missing, { status: 400 }));
        }
        return response(201).json(createSchedule(toScheduleTemplateRef(template), body!));
      }
    ),
    controller.get('/api/controller/v2/job_templates/{id}/launch/', ({ params, response }) => {
      const template = db.get<ControllerJobTemplate>(collections.controllerJobTemplates, params.id);
      return template
        ? response(200).json(buildJobLaunchConfig(template))
        : response.untyped(notFound());
    }),
    controller.get('/api/controller/v2/job_templates/{id}/survey_spec/', ({ params, response }) => {
      const survey = db.get<{ id: number; name: string; description: string; spec: [] }>(
        controllerSurveySpecs,
        params.id
      );
      return response(200).json(survey ?? { name: '', description: '', spec: [] });
    }),

    // Management jobs
    controller.get(
      '/api/controller/v2/system_job_templates/{id}/schedules/',
      ({ params, request, response }) =>
        response(200).json(db.paginate(schedulesOf(Number(params.id)), new URL(request.url)))
    ),
    controller.post(
      '/api/controller/v2/system_job_templates/{id}/schedules/',
      async ({ params, request, response }) => {
        const job = db.get<ControllerSystemJobTemplate>(controllerSystemJobTemplates, params.id);
        if (!job) return response.untyped(notFound());
        const body = (await request.json()) as Partial<ControllerSchedule> | undefined;
        const missing = missingScheduleFields(body);
        if (Object.keys(missing).length) {
          return response.untyped(HttpResponse.json(missing, { status: 400 }));
        }
        const ref = { id: job.id, name: job.name, description: '', unified_job_type: 'system_job' };
        return response(201).json(createSchedule(ref as ScheduleTemplateRef, body!));
      }
    ),
    ...restCollection(db, {
      collection: controllerSystemJobTemplates,
      path: '/api/controller/v2/system_job_templates/',
      methods: ['list', 'retrieve'],
    }),

    // Notifiers: secret configuration fields are stored masked, so tests
    // assert the raw values on the request body.
    controller.post('/api/controller/v2/notification_templates/', async ({ request, response }) => {
      const body = await request.json();
      const missing = {
        ...(!body?.name && { name: ['This field is required.'] }),
        ...(!body?.organization && { organization: ['This field is required.'] }),
        ...(!body?.notification_type && { notification_type: ['This field is required.'] }),
      };
      if (Object.keys(missing).length) {
        return response.untyped(HttpResponse.json(missing, { status: 400 }));
      }
      const id = db.allocateId();
      const notifier = db.insert<ControllerNotificationTemplate>(controllerNotificationTemplates, {
        ...buildNotificationTemplate({ id, organization: body!.organization }),
        ...body!,
        id,
        name: body!.name!,
        notification_configuration: asJsonObject(
          maskNotificationSecrets(body!.notification_type, body!.notification_configuration ?? {})
        ),
      });
      return response(201).json(notifier);
    }),
    controller.patch(
      '/api/controller/v2/notification_templates/{id}/',
      async ({ params, request, response }) => {
        const existing = db.get<ControllerNotificationTemplate>(
          controllerNotificationTemplates,
          params.id
        );
        if (!existing) return response.untyped(notFound());
        const body = ((await request.json()) ?? {}) as Partial<ControllerNotificationTemplate>;
        const type = body.notification_type ?? existing.notification_type;
        const notifier = db.update<ControllerNotificationTemplate>(
          controllerNotificationTemplates,
          params.id,
          {
            ...body,
            ...(body.notification_configuration && {
              notification_configuration: asJsonObject(
                maskNotificationSecrets(type, body.notification_configuration)
              ),
            }),
          }
        );
        return response(200).json(notifier!);
      }
    ),
    controller.post(
      '/api/controller/v2/notification_templates/{id}/copy/',
      async ({ params, request, response }) => {
        const source = db.get<ControllerNotificationTemplate>(
          controllerNotificationTemplates,
          params.id
        );
        const body = await request.json();
        if (!source) return response.untyped(notFound());
        if (!body?.name) {
          return response.untyped(
            HttpResponse.json({ name: ['This field is required.'] }, { status: 400 })
          );
        }
        const id = db.allocateId();
        const copy = db.insert<ControllerNotificationTemplate>(controllerNotificationTemplates, {
          ...buildNotificationTemplate({ ...source, id }),
          name: body.name,
          id,
        });
        return response(201).json(copy);
      }
    ),
    ...restCollection(db, {
      collection: controllerNotificationTemplates,
      path: '/api/controller/v2/notification_templates/',
      methods: ['list', 'retrieve', 'destroy'],
    }),
  ];
}
