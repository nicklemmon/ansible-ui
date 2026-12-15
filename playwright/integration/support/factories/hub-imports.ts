import { mockDates } from './index';

/** A collection import, as returned by `/_ui/v1/imports/collections/{id}/`. */
export interface HubCollectionImport {
  id: string;
  pulp_id: string;
  namespace: string;
  name: string;
  version: string;
  state: 'completed' | 'failed' | 'running' | 'waiting';
  created_at: string;
  updated_at: string;
  started_at: string;
  finished_at: string;
  error: { code: string; description: string; traceback: string } | null;
  messages: { level: string; message: string; time: number }[];
}

export function buildHubCollectionImport(
  overrides: Partial<HubCollectionImport> &
    Pick<HubCollectionImport, 'namespace' | 'name'> & { index?: number }
): HubCollectionImport {
  const { index = 1, ...rest } = overrides;
  const id = `60000000-0000-4000-8000-${String(index).padStart(12, '0')}`;
  return {
    id,
    pulp_id: id,
    version: '1.0.0',
    state: 'completed',
    created_at: mockDates.created,
    updated_at: mockDates.modified,
    started_at: mockDates.created,
    finished_at: mockDates.modified,
    error: null,
    messages: [
      { level: 'INFO', message: 'Importing with galaxy-importer 0.4.27', time: 1736935200 },
      { level: 'INFO', message: 'Collection loading complete', time: 1736935201 },
    ],
    ...rest,
  };
}

/** A Pulp task, as returned by `/pulp/api/v3/tasks/{id}/`. */
export interface HubTask {
  id: string;
  pulp_href: string;
  pulp_id: string;
  pulp_created: string;
  name: string;
  state: string;
  logging_cid: string;
  created_at: string;
  started_at: string;
  finished_at: string;
  updated_at: string;
  error: null;
  worker: null;
  parent_task: null;
  child_tasks: string[];
  task_group: null;
  progress_reports: unknown[];
  created_resources: string[];
  reserved_resources_record: string[];
}

export function buildHubTask(
  overrides: Partial<HubTask> & Pick<HubTask, 'name'> & { index?: number }
): HubTask {
  const { index = 1, ...rest } = overrides;
  const id = `70000000-0000-4000-8000-${String(index).padStart(12, '0')}`;
  return {
    id,
    pulp_href: `/api/galaxy/pulp/api/v3/tasks/${id}/`,
    pulp_id: id,
    pulp_created: mockDates.created,
    state: 'completed',
    logging_cid: `cid-${index}`,
    created_at: mockDates.created,
    started_at: mockDates.created,
    finished_at: mockDates.modified,
    updated_at: mockDates.modified,
    error: null,
    worker: null,
    parent_task: null,
    child_tasks: [],
    task_group: null,
    progress_reports: [],
    created_resources: [],
    reserved_resources_record: ['/api/galaxy/pulp/api/v3/repositories/ansible/ansible/'],
    ...rest,
  };
}
