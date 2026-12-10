import { mockDates } from './index';

const userSummary = { id: 1, username: 'admin', first_name: 'Admin', last_name: 'User' };

/** An activity stream entry: `operation` on `object1`, summarized in `summary_fields`. */
export interface ControllerActivityStream {
  id: number;
  type: 'activity_stream';
  url: string;
  timestamp: string;
  operation: 'create' | 'update' | 'delete' | 'associate' | 'disassociate';
  object1: string;
  object2: string | null;
  object_association: string;
  action_node: string;
  object_type: string;
  changes: Record<string, unknown>;
  related: Record<string, unknown>;
  summary_fields: Record<string, unknown>;
}

/** The activity entry the API records when a resource is created. */
export function buildCreatedActivity(
  id: number,
  object1: string,
  resource: { id: number; name: string } & Record<string, unknown>
): ControllerActivityStream {
  return {
    id,
    type: 'activity_stream',
    url: `/api/controller/v2/activity_stream/${id}/`,
    timestamp: mockDates.modified,
    operation: 'create',
    object1,
    object2: null,
    object_association: '',
    action_node: 'awx',
    object_type: '',
    changes: { id: resource.id, name: resource.name },
    related: {},
    summary_fields: { actor: userSummary, [object1]: [resource] },
  };
}

/** A finished playbook run, as listed by `/unified_jobs/`. */
export function buildJob(overrides: Record<string, unknown> & { id: number; name: string }) {
  const { id } = overrides;
  return {
    type: 'job',
    url: `/api/controller/v2/jobs/${id}/`,
    created: mockDates.created,
    modified: mockDates.modified,
    description: '',
    unified_job_template: 1,
    launch_type: 'manual',
    status: 'successful',
    failed: false,
    started: mockDates.created,
    finished: mockDates.modified,
    canceled_on: null,
    elapsed: 12.5,
    job_explanation: '',
    execution_node: 'awx-1',
    controller_node: '',
    launched_by: { id: 1, name: 'admin', type: 'user', url: '/api/controller/v2/users/1/' },
    work_unit_id: null,
    job_type: 'run',
    inventory: 1,
    project: 1,
    playbook: 'hello_world.yml',
    related: {},
    summary_fields: {
      inventory: { id: 1, name: 'Demo Inventory' },
      project: { id: 1, name: 'Demo Project', status: 'successful' },
      job_template: { id: 1, name: overrides.name },
      unified_job_template: { id: 1, name: overrides.name, unified_job_type: 'job' },
      created_by: userSummary,
      user_capabilities: { delete: true, start: true },
    },
    ...overrides,
  };
}
