import type { components as ControllerComponents } from '../openapi/generated/controller';
import { buildJobTemplate, mockDates, type ControllerJobTemplate } from './index';

type ControllerSchema<T extends keyof ControllerComponents['schemas']> =
  ControllerComponents['schemas'][T];

/** Free-form JSON fields (`extra_data`, `notification_configuration`) are typed `Record<string, never>` in the generated schema. */
export const asJsonObject = (value: object) => value as Record<string, never>;

const userSummary = { id: 1, username: 'admin', first_name: 'Admin', last_name: 'User' };

// Schedules

export type ControllerSchedule = ControllerSchema<'Schedule'> & {
  id: number;
  rrule: string;
  name: string;
};

/** The parent template a schedule belongs to, as `summary_fields.unified_job_template`. */
export interface ScheduleTemplateRef {
  id: number;
  name: string;
  description?: string;
  /** `job` for job templates, `system_job` for management jobs. */
  unified_job_type: 'job' | 'workflow_job' | 'system_job';
}

export const defaultRrule =
  'DTSTART;TZID=America/New_York:20250120T100000 RRULE:FREQ=DAILY;INTERVAL=1';

/** The parts of a schedule the API derives from its rrule (`timezone`, `until`). */
export function rruleFields(rrule: string) {
  return {
    timezone: /TZID=([^:;\s]+)/.exec(rrule)?.[1] ?? 'UTC',
    until: /UNTIL=(\d{8}T\d{6}Z?)/.exec(rrule)?.[1] ?? '',
  };
}

export function toScheduleTemplateRef(
  template: Pick<ControllerJobTemplate, 'id' | 'name' | 'description'>,
  unifiedJobType: ScheduleTemplateRef['unified_job_type'] = 'job'
): ScheduleTemplateRef {
  return {
    id: template.id,
    name: template.name ?? '',
    description: template.description ?? '',
    unified_job_type: unifiedJobType,
  };
}

/** A schedule, by default a daily schedule of job template 1. */
export function buildSchedule(
  overrides: Partial<ControllerSchedule> = {},
  template: ScheduleTemplateRef = toScheduleTemplateRef(buildJobTemplate({ id: 1 }))
): ControllerSchedule {
  const id = overrides.id ?? 1;
  const rrule = overrides.rrule ?? defaultRrule;
  return {
    id,
    type: 'schedule',
    url: `/api/controller/v2/schedules/${id}/`,
    name: `Schedule ${id}`,
    description: '',
    created: mockDates.created,
    modified: mockDates.modified,
    rrule,
    ...rruleFields(rrule),
    dtstart: '2025-01-20T15:00:00Z',
    dtend: null,
    next_run: '2025-01-21T15:00:00Z',
    enabled: true,
    unified_job_template: template.id,
    extra_data: {},
    inventory: null,
    scm_branch: null,
    job_type: null,
    job_tags: null,
    skip_tags: null,
    limit: null,
    diff_mode: null,
    verbosity: null,
    execution_environment: null,
    forks: null,
    job_slice_count: null,
    timeout: null,
    related: {
      unified_job_template: templateUrl(template),
      credentials: `/api/controller/v2/schedules/${id}/credentials/`,
      labels: `/api/controller/v2/schedules/${id}/labels/`,
      instance_groups: `/api/controller/v2/schedules/${id}/instance_groups/`,
    },
    summary_fields: {
      unified_job_template: { description: '', ...template },
      created_by: userSummary,
      modified_by: userSummary,
      user_capabilities: { edit: true, delete: true },
    },
    ...overrides,
  } as ControllerSchedule;
}

function templateUrl(template: ScheduleTemplateRef) {
  const path = {
    job: 'job_templates',
    workflow_job: 'workflow_job_templates',
    system_job: 'system_job_templates',
  }[template.unified_job_type];
  return `/api/controller/v2/${path}/${template.id}/`;
}

/** `GET /job_templates/{id}/launch/`: what the template prompts for, and its defaults. */
export function buildJobLaunchConfig(
  template: ControllerJobTemplate
): ControllerSchema<'JobLaunch'> {
  const summary = template.summary_fields as
    | { inventory?: { id: number; name: string } }
    | undefined;
  return {
    ask_scm_branch_on_launch: template.ask_scm_branch_on_launch ?? false,
    ask_variables_on_launch: template.ask_variables_on_launch ?? false,
    ask_tags_on_launch: template.ask_tags_on_launch ?? false,
    ask_diff_mode_on_launch: template.ask_diff_mode_on_launch ?? false,
    ask_skip_tags_on_launch: template.ask_skip_tags_on_launch ?? false,
    ask_job_type_on_launch: template.ask_job_type_on_launch ?? false,
    ask_limit_on_launch: template.ask_limit_on_launch ?? false,
    ask_verbosity_on_launch: template.ask_verbosity_on_launch ?? false,
    ask_inventory_on_launch: template.ask_inventory_on_launch ?? false,
    ask_credential_on_launch: template.ask_credential_on_launch ?? false,
    ask_execution_environment_on_launch: template.ask_execution_environment_on_launch ?? false,
    ask_labels_on_launch: template.ask_labels_on_launch ?? false,
    ask_forks_on_launch: template.ask_forks_on_launch ?? false,
    ask_job_slice_count_on_launch: template.ask_job_slice_count_on_launch ?? false,
    ask_timeout_on_launch: template.ask_timeout_on_launch ?? false,
    ask_instance_groups_on_launch: template.ask_instance_groups_on_launch ?? false,
    survey_enabled: template.survey_enabled ?? false,
    variables_needed_to_start: [],
    credential_needed_to_start: false,
    inventory_needed_to_start: false,
    passwords_needed_to_start: [],
    can_start_without_user_input: true,
    job_template_data: {
      name: template.name,
      id: template.id,
      description: template.description ?? '',
    },
    defaults: {
      extra_vars: template.extra_vars ?? '---',
      diff_mode: false,
      limit: '',
      job_tags: '',
      skip_tags: '',
      job_type: 'run',
      verbosity: 0,
      inventory: summary?.inventory ?? { id: null, name: null },
      scm_branch: '',
      credentials: [],
      execution_environment: {},
      labels: [],
      forks: 0,
      job_slice_count: 1,
      timeout: 0,
      instance_groups: [],
    },
  };
}

// Management jobs

export type ControllerSystemJobTemplate = ControllerSchema<'SystemJobTemplate'> & {
  id: number;
  name: string;
};

/** The management jobs a Controller install creates. */
export const managementJobs = {
  cleanupJobs: { id: 1, name: 'Cleanup Job Details', job_type: 'cleanup_jobs' },
  cleanupActivityStream: {
    id: 2,
    name: 'Cleanup Activity Stream',
    job_type: 'cleanup_activitystream',
  },
  cleanupSessions: { id: 3, name: 'Cleanup Expired Sessions', job_type: 'cleanup_sessions' },
} as const;

/** The schedule the API creates for each management job at install. */
export const managementJobScheduleNames: Record<keyof typeof managementJobs, string> = {
  cleanupJobs: 'Cleanup Job Schedule',
  cleanupActivityStream: 'Cleanup Activity Schedule',
  cleanupSessions: 'Cleanup Expired Sessions',
};

const managementJobDescriptions: Record<string, string> = {
  cleanup_jobs: 'Remove job history',
  cleanup_activitystream: 'Remove activity stream history',
  cleanup_sessions: 'Removes expired browser sessions from the database',
};

export function buildSystemJobTemplate(
  job: (typeof managementJobs)[keyof typeof managementJobs]
): ControllerSystemJobTemplate {
  const { id } = job;
  return {
    id,
    type: 'system_job_template',
    url: `/api/controller/v2/system_job_templates/${id}/`,
    name: job.name,
    description: managementJobDescriptions[job.job_type],
    job_type: job.job_type,
    created: mockDates.created,
    modified: mockDates.modified,
    last_job_run: mockDates.modified,
    last_job_failed: false,
    next_job_run: '2025-01-26T00:00:00Z',
    status: 'successful',
    execution_environment: null,
    related: {
      schedules: `/api/controller/v2/system_job_templates/${id}/schedules/`,
      launch: `/api/controller/v2/system_job_templates/${id}/launch/`,
      jobs: `/api/controller/v2/system_job_templates/${id}/jobs/`,
    },
    summary_fields: {},
  };
}

/** A management job's install-time weekly schedule. */
export function buildManagementJobSchedule(
  key: keyof typeof managementJobs,
  overrides: Partial<ControllerSchedule> = {}
): ControllerSchedule {
  const job = managementJobs[key];
  return buildSchedule(
    {
      name: managementJobScheduleNames[key],
      description: 'Automatically Generated Schedule',
      rrule: 'DTSTART:20250115T100000Z RRULE:FREQ=WEEKLY;INTERVAL=1;BYDAY=SU',
      extra_data: key === 'cleanupSessions' ? {} : asJsonObject({ days: 90 }),
      ...overrides,
    },
    { id: job.id, name: job.name, description: '', unified_job_type: 'system_job' }
  );
}

// Notifiers

export type ControllerNotificationTemplate = ControllerSchema<'NotificationTemplate'> & {
  id: number;
  name: string;
};

/** A Slack notifier in the Default organization. */
export function buildNotificationTemplate(
  overrides: Partial<ControllerNotificationTemplate> = {}
): ControllerNotificationTemplate {
  const id = overrides.id ?? 1;
  return {
    id,
    type: 'notification_template',
    url: `/api/controller/v2/notification_templates/${id}/`,
    name: `Notifier ${id}`,
    description: '',
    created: mockDates.created,
    modified: mockDates.modified,
    organization: 1,
    notification_type: 'slack',
    notification_configuration: asJsonObject({
      token: '$encrypted$',
      channels: ['#alerts'],
      hex_color: '',
    }),
    messages: asJsonObject({ started: null, success: null, error: null, workflow_approval: null }),
    related: {
      test: `/api/controller/v2/notification_templates/${id}/test/`,
      notifications: `/api/controller/v2/notification_templates/${id}/notifications/`,
      copy: `/api/controller/v2/notification_templates/${id}/copy/`,
      organization: '/api/controller/v2/organizations/1/',
    },
    summary_fields: {
      organization: { id: 1, name: 'Default', description: '' },
      created_by: userSummary,
      modified_by: userSummary,
      user_capabilities: { edit: true, delete: true, copy: true },
      recent_notifications: [],
    },
    ...overrides,
  } as ControllerNotificationTemplate;
}
