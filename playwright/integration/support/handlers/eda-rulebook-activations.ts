import jsyaml from 'js-yaml';
import { HttpResponse, type AnyHandler } from 'msw';
import type { MockDb } from '../db';
import {
  buildActivation,
  type EdaActivation,
  type EdaActivationRead,
  type EdaCredential,
  type EdaOrganization,
  type EdaProject,
} from '../factories';
import type {
  EdaDecisionEnvironment,
  EdaEventStream,
  EdaRulebook,
  EdaRulebookSource,
} from '../factories/eda-rulebook-activations';
import { eda, notFound, restCollection } from '../http';

/**
 * Handlers for the rulebook activation form, details page, and actions.
 * Activation records are stored in `eda.activations` in their list shape
 * (`ActivationList`); the detail, create, edit, and copy responses resolve
 * their related objects from the other collections.
 */
export const rulebookActivationsCollections = {
  edaDecisionEnvironments: 'eda.decision_environments',
  edaEventStreams: 'eda.event_streams',
  edaRulebooks: 'eda.rulebooks',
  /** `EdaRulebookSource` records, served by `GET /rulebooks/{id}/sources/`. */
  edaRulebookSources: 'eda.rulebook_sources',
} as const;

const collections = {
  ...rulebookActivationsCollections,
  edaActivations: 'eda.activations',
  edaCredentials: 'eda.credentials',
  edaOrganizations: 'eda.organizations',
  edaProjects: 'eda.projects',
} as const;

const withoutReferences = (credential: EdaCredential) => ({ ...credential, references: null });

/** The writable activation fields the create and edit forms send. */
const writableFields = [
  'name',
  'description',
  'is_enabled',
  'decision_environment_id',
  'rulebook_id',
  'organization_id',
  'restart_policy',
  'log_level',
  'extra_var',
  'eda_credentials',
  'k8s_service_name',
  'source_mappings',
  'skip_audit_events',
  'restart_on_project_update',
  'enable_persistence',
  'rule_engine_credential_id',
] as const;

interface SourceMapping {
  event_stream_id?: number;
}

/** Maps a create or edit body to stored `ActivationList` fields, deriving what the API derives. */
function toActivationFields(db: MockDb, body: Record<string, unknown>): Partial<EdaActivation> {
  // Mutable: `ActivationList` marks derived fields such as `project_id` read-only.
  const fields = Object.fromEntries(
    writableFields.filter((field) => field in body).map((field) => [field, body[field]])
  ) as { -readonly [K in keyof EdaActivation]?: EdaActivation[K] };
  if (typeof fields.rulebook_id === 'number') {
    const rulebook = db.get<EdaRulebook>(collections.edaRulebooks, fields.rulebook_id);
    fields.rulebook_name = rulebook?.name ?? '';
    fields.project_id = rulebook?.project_id ?? null;
  }
  // The API takes credential ids and returns the credentials.
  if (Array.isArray(body.eda_credentials)) {
    fields.eda_credentials = (body.eda_credentials as number[])
      .map((id) => db.get<EdaCredential>(collections.edaCredentials, id))
      .filter((credential): credential is EdaCredential => !!credential)
      .map(withoutReferences);
  }
  // Event streams are derived from the source mappings.
  if (typeof fields.source_mappings === 'string') {
    const mappings = (jsyaml.load(fields.source_mappings) ?? []) as SourceMapping[];
    fields.event_streams = mappings
      .map((mapping) =>
        db.get<EdaEventStream>(collections.edaEventStreams, mapping.event_stream_id ?? '')
      )
      .filter((stream): stream is EdaEventStream => !!stream);
  }
  if (fields.is_enabled !== undefined) {
    fields.status = fields.is_enabled ? 'pending' : 'stopped';
  }
  return fields;
}

/** The detail view of an activation (`ActivationRead`), with related objects resolved. */
export function toActivationDetail(db: MockDb, activation: EdaActivation): EdaActivationRead {
  const project = activation.project_id
    ? db.get<EdaProject>(collections.edaProjects, activation.project_id)
    : undefined;
  const rulebook = activation.rulebook_id
    ? db.get<EdaRulebook>(collections.edaRulebooks, activation.rulebook_id)
    : undefined;
  const decisionEnvironment = activation.decision_environment_id
    ? db.get<EdaDecisionEnvironment>(
        collections.edaDecisionEnvironments,
        activation.decision_environment_id
      )
    : undefined;
  const organization = db.get<EdaOrganization>(
    collections.edaOrganizations,
    activation.organization_id ?? 1
  );
  const ruleEngineCredential = activation.rule_engine_credential_id
    ? db.get<EdaCredential>(collections.edaCredentials, activation.rule_engine_credential_id)
    : undefined;
  const {
    decision_environment_id: _decisionEnvironmentId,
    project_id: _projectId,
    rulebook_id: _rulebookId,
    organization_id: organizationId,
    ...shared
  } = activation;
  return {
    ...shared,
    instances: [],
    organization: {
      id: organizationId ?? 1,
      name: organization?.name ?? 'Default',
      description: organization?.description ?? '',
    },
    project: project
      ? {
          id: project.id,
          name: project.name,
          description: project.description,
          url: project.url,
          scm_type: project.scm_type,
          git_hash: project.git_hash,
          organization_id: project.organization_id,
        }
      : null,
    rulebook: rulebook
      ? {
          id: rulebook.id,
          name: rulebook.name,
          description: rulebook.description,
          organization_id: rulebook.organization_id,
        }
      : null,
    decision_environment: decisionEnvironment
      ? {
          id: decisionEnvironment.id,
          name: decisionEnvironment.name,
          description: decisionEnvironment.description,
          image_url: decisionEnvironment.image_url,
          organization_id: decisionEnvironment.organization_id,
        }
      : null,
    rule_engine_credential: ruleEngineCredential ? withoutReferences(ruleEngineCredential) : null,
  } as EdaActivationRead;
}

export function rulebookActivationsHandlers(db: MockDb): AnyHandler[] {
  const getActivation = (id: number | string) =>
    db.get<EdaActivation>(collections.edaActivations, id);

  return [
    // Every activation runs on podman here, so the form never shows the
    // k8s-only `k8s_service_name` input; a spec that needs it overrides this.
    eda.get('/api/eda/v1/config/', ({ response }) =>
      response(200).json({ time_zone: 'UTC', version: '1.2.0', deployment_type: 'podman' })
    ),

    // Activations
    eda.get('/api/eda/v1/activations/{id}/', ({ params, response }) => {
      const activation = getActivation(params.id);
      return activation
        ? response(200).json(toActivationDetail(db, activation))
        : response.untyped(notFound());
    }),
    eda.post('/api/eda/v1/activations/', async ({ request, response }) => {
      const body = ((await request.json()) ?? {}) as Record<string, unknown>;
      const id = db.allocateId();
      const activation = db.insert<EdaActivation>(collections.edaActivations, {
        ...buildActivation({ id }),
        enable_persistence: false,
        rule_engine_credential_id: null,
        ...toActivationFields(db, body),
        id,
      });
      return response(201).json(toActivationDetail(db, activation));
    }),
    eda.patch('/api/eda/v1/activations/{id}/', async ({ params, request, response }) => {
      const existing = getActivation(params.id);
      if (!existing) return response.untyped(notFound());
      // The API only edits disabled activations; the UI disables the edit action otherwise.
      if (existing.is_enabled) {
        return response.untyped(
          HttpResponse.json(
            { detail: 'Activation must be disabled before it can be edited.' },
            { status: 400 }
          )
        );
      }
      const body = ((await request.json()) ?? {}) as Record<string, unknown>;
      const activation = db.update<EdaActivation>(
        collections.edaActivations,
        params.id,
        toActivationFields(db, body)
      );
      return response(200).json(toActivationDetail(db, activation!));
    }),
    // A copy is created disabled under the name the UI sends.
    eda.post('/api/eda/v1/activations/{id}/copy/', async ({ params, request, response }) => {
      const source = getActivation(params.id);
      if (!source) return response.untyped(notFound());
      const body = await request.json();
      const copy = db.insert<EdaActivation>(collections.edaActivations, {
        ...source,
        id: db.allocateId(),
        name: body?.name ?? source.name,
        is_enabled: false,
        status: 'stopped',
        restart_count: 0,
        rules_fired_count: 0,
      });
      return response(201).json(toActivationDetail(db, copy));
    }),
    eda.post('/api/eda/v1/activations/{id}/restart/', ({ params, response }) => {
      const activation = getActivation(params.id);
      if (!activation) return response.untyped(notFound());
      if (!activation.is_enabled) {
        return response.untyped(
          HttpResponse.json({ detail: 'Activation not enabled.' }, { status: 400 })
        );
      }
      db.update<EdaActivation>(collections.edaActivations, params.id, {
        restart_count: (activation.restart_count ?? 0) + 1,
      });
      return response(204).empty();
    }),

    // Form selects. Decision environments and event streams are served by their
    // own handlers (eda-decision-environments.ts, eda-event-streams.ts).
    ...restCollection(db, {
      collection: collections.edaRulebooks,
      path: '/api/eda/v1/rulebooks/',
      methods: ['list', 'retrieve'],
      filterLookups: { name: 'name__istartswith' },
    }),
    eda.get('/api/eda/v1/rulebooks/{id}/sources/', ({ params, request, response }) => {
      const page = db.paginate(
        db
          .all<EdaRulebookSource>(collections.edaRulebookSources)
          .filter((source) => String(source.rulebook_id) === String(params.id)),
        new URL(request.url)
      );
      return response(200).json({
        ...page,
        results: page.results.map(({ name, source_info, rulebook_hash }) => ({
          name,
          source_info,
          rulebook_hash,
        })),
      });
    }),
  ];
}
