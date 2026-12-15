import { HttpResponse, http, type AnyHandler } from 'msw';
import policySettingsOptions from '../../../../frontend/awx/administration/settings/policySettingsOptions.fixture.json' with { type: 'json' };
import type { MockDb, MockRecord } from '../db';
import { buildProject } from '../factories/controller-inventories';
import { controller, notFound, restCollection } from '../http';

export const administrationCollections = {
  /** Values saved per settings category: `{ id: slug, ...values }`. */
  controllerSettings: 'controller.settings',
  controllerActivityStream: 'controller.activity_stream',
  controllerProjects: 'controller.projects',
  /** Every kind of job; `type` picks the detail path (`job`, `project_update`, ...). */
  controllerJobs: 'controller.unified_jobs',
} as const;

const categoryNames: Record<string, string> = {
  system: 'System',
  jobs: 'Jobs',
  logging: 'Logging',
  debug: 'Debug',
  policyascode: 'Policy As Code',
};

/**
 * Settings OPTIONS: the policy pages use the frontend's fixture, the other
 * categories one field per default. Register it with `test.use({ handlers })`
 * so it answers before the bootstrap OPTIONS handler.
 */
export const settingsOptionsHandler = http.options(
  '/api/controller/v2/settings/:category_slug/',
  ({ params }) => {
    const requested = String(params.category_slug);
    if (requested === 'policyascode') return HttpResponse.json(policySettingsOptions);
    const slugs = requested === 'all' ? Object.keys(settingsDefaults) : [requested];
    if (!slugs.every((slug) => settingsDefaults[slug])) return undefined;
    const fields = Object.fromEntries(
      slugs.flatMap((slug) =>
        Object.entries(settingsDefaults[slug]).map(([key, value]) => [
          key,
          {
            type:
              typeof value === 'boolean'
                ? 'boolean'
                : typeof value === 'number'
                  ? 'integer'
                  : Array.isArray(value)
                    ? 'list'
                    : 'string',
            label: fieldLabels[key] ?? key,
            help_text: '',
            category: categoryNames[slug] ?? slug,
            category_slug: slug,
            defined_in_file: false,
          },
        ])
      )
    );
    return HttpResponse.json({ actions: { GET: fields, PUT: fields } });
  }
);

/** The API's labels for fields whose detail test ids the specs read. */
const fieldLabels: Record<string, string> = {
  AWX_ROLES_ENABLED: 'Enable Role Download',
  LOG_AGGREGATOR_INDIVIDUAL_FACTS: 'Log System Tracking Facts Individually',
  AWX_CLEANUP_PATHS: 'Enable or Disable tmp dir cleanup',
};

/** Defaults for the settings categories the specs read; saved values override them. */
const settingsDefaults: Record<string, Record<string, unknown>> = {
  system: { ACTIVITY_STREAM_ENABLED: true, TOWER_URL_BASE: 'https://controller.example.com' },
  jobs: { AD_HOC_COMMANDS: ['command', 'shell'], DEFAULT_JOB_TIMEOUT: 0, AWX_ROLES_ENABLED: true },
  logging: {
    LOG_AGGREGATOR_ENABLED: false,
    LOG_AGGREGATOR_LEVEL: 'INFO',
    LOG_AGGREGATOR_INDIVIDUAL_FACTS: false,
  },
  debug: { AWX_CLEANUP_PATHS: true, AWX_REQUEST_PROFILE: false },
  policyascode: {
    OPA_HOST: 'opa.example.com',
    OPA_PORT: 8181,
    OPA_SSL: false,
    OPA_AUTH_TYPE: 'None',
    OPA_AUTH_TOKEN: '',
    OPA_AUTH_CLIENT_CERT: '',
    OPA_AUTH_CLIENT_KEY: '',
    OPA_AUTH_CA_CERT: '',
    OPA_AUTH_CUSTOM_HEADERS: {},
    OPA_REQUEST_TIMEOUT: 1.5,
    OPA_REQUEST_RETRIES: 2,
  },
};

/** Secrets the API stores and then returns as `$encrypted$`. */
const encryptedSettings = new Set(['OPA_AUTH_TOKEN', 'OPA_AUTH_CLIENT_KEY']);

const jobPaths: Record<string, string> = {
  job: 'jobs',
  project_update: 'project_updates',
  inventory_update: 'inventory_updates',
  system_job: 'system_jobs',
  ad_hoc_command: 'ad_hoc_commands',
  workflow_job: 'workflow_jobs',
};

/**
 * Controller administration: settings categories, the activity stream,
 * projects, and the jobs list.
 */
export function administrationHandlers(db: MockDb): AnyHandler[] {
  const { controllerSettings, controllerActivityStream, controllerProjects, controllerJobs } =
    administrationCollections;

  const settingsFor = (slug: string): Record<string, unknown> | undefined => {
    // `all` merges every category (the system details page reads it).
    if (slug === 'all') {
      const merged: Record<string, unknown> = {};
      for (const key of Object.keys(settingsDefaults)) Object.assign(merged, settingsFor(key));
      return merged;
    }
    const saved = db.get<MockRecord>(controllerSettings, slug);
    if (!saved && !settingsDefaults[slug]) return undefined;
    const { id: _id, ...values } = saved ?? { id: slug };
    return { ...settingsDefaults[slug], ...values };
  };

  const saveSettings = async ({
    params,
    request,
  }: {
    params: Record<string, unknown>;
    request: Request;
  }) => {
    const slug = String(params.category_slug);
    const changes = (await request.json()) as Record<string, unknown>;
    // Category pages save through `all`; store each key under the category that owns it.
    if (slug === 'all') {
      // The API takes any setting here; the mock only knows the categories in
      // `settingsDefaults`. Fail loudly rather than drop a key a spec saves.
      const unknown = Object.keys(changes).filter(
        (key) => !Object.values(settingsDefaults).some((defaults) => key in defaults)
      );
      if (unknown.length) {
        return HttpResponse.json(
          {
            detail: `The settings mock has no category for ${unknown.join(', ')}; add them to settingsDefaults.`,
          },
          { status: 500 }
        );
      }
      for (const category of Object.keys(settingsDefaults)) {
        const owned = Object.fromEntries(
          Object.entries(changes).filter(([key]) => key in settingsDefaults[category])
        );
        if (Object.keys(owned).length) store(category, owned);
      }
      return HttpResponse.json(settingsFor('all'));
    }
    const current = settingsFor(slug);
    if (!current) return notFound();
    return HttpResponse.json(store(slug, changes));
  };

  const store = (slug: string, changes: Record<string, unknown>) => {
    const current = settingsFor(slug) ?? {};
    const stored = Object.fromEntries(
      Object.entries({ ...current, ...changes }).map(([key, value]) => [
        key,
        encryptedSettings.has(key) && value ? '$encrypted$' : value,
      ])
    );
    if (db.get(controllerSettings, slug)) db.update(controllerSettings, slug, stored);
    else db.insert(controllerSettings, { ...stored, id: slug } as unknown as MockRecord);
    return stored;
  };

  return [
    // Settings categories the system handler does not answer (`controller-infrastructure.ts`).
    http.get('/api/controller/v2/settings/:category_slug/', ({ params }) => {
      const settings = settingsFor(String(params.category_slug));
      return settings ? HttpResponse.json(settings) : undefined;
    }),
    http.patch('/api/controller/v2/settings/:category_slug/', saveSettings),
    http.put('/api/controller/v2/settings/:category_slug/', saveSettings),

    ...restCollection(db, {
      collection: controllerActivityStream,
      path: '/api/controller/v2/activity_stream/',
      methods: ['list', 'retrieve'],
    }),

    controller.post(
      '/api/controller/v2/projects/{id}/copy/',
      async ({ params, request, response }) => {
        const source = db.get(controllerProjects, String(params.id));
        if (!source) return response.untyped(notFound());
        const { name } = (await request.json()) as { name: string };
        const id = db.allocateId();
        const copy = db.insert(controllerProjects, {
          ...source,
          id,
          name,
          url: `/api/controller/v2/projects/${id}/`,
        } as MockRecord);
        return response.untyped(HttpResponse.json(copy, { status: 201 }));
      }
    ),
    controller.get('/api/controller/v2/projects/{id}/playbooks/', ({ params, response }) =>
      db.get(controllerProjects, String(params.id))
        ? response(200).json(['hello_world.yml'] as never)
        : response.untyped(notFound())
    ),
    ...restCollection(db, {
      collection: controllerProjects,
      path: '/api/controller/v2/projects/',
      create: (body, id) => ({ ...buildProject({ id }), ...body, id }),
    }),

    http.get('/api/controller/v2/unified_jobs/', ({ request }) =>
      HttpResponse.json(db.list(controllerJobs, new URL(request.url)))
    ),
    ...Object.entries(jobPaths).map(([type, path]) =>
      http.delete(`/api/controller/v2/${path}/:id/`, ({ params }) => {
        const job = db.get<MockRecord & { type: string }>(controllerJobs, String(params.id));
        if (!job || job.type !== type) return notFound();
        db.remove(controllerJobs, job.id);
        return new HttpResponse(null, { status: 204 });
      })
    ),
  ];
}
