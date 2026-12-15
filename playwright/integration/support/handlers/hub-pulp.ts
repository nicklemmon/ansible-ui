import { HttpResponse, http, type AnyHandler } from 'msw';
import type { MockDb, MockRecord } from '../db';
import { mockDates } from '../factories';

/**
 * Pages records the way Pulp does: `limit`/`offset` paging, `ordering`, and a
 * `count`/`next`/`previous`/`results` body.
 */
export function pulpPage<T extends MockRecord>(db: MockDb, records: T[], url: URL) {
  const limit = Number(url.searchParams.get('limit') ?? 10) || 10;
  const offset = Number(url.searchParams.get('offset') ?? 0) || 0;
  const query = new URL(url);
  for (const param of ['limit', 'offset', 'fields', 'exclude_fields']) {
    query.searchParams.delete(param);
  }
  query.searchParams.set('page_size', String(limit));
  query.searchParams.set('page', String(Math.floor(offset / limit) + 1));
  const page = db.paginate(records, query);
  const link = (target: number) => {
    const next = new URL(url);
    next.searchParams.set('offset', String(target));
    return next.pathname + next.search;
  };
  return {
    count: page.count,
    next: offset + limit < page.count ? link(offset + limit) : null,
    previous: offset > 0 ? link(Math.max(0, offset - limit)) : null,
    results: page.results,
  };
}

let taskCount = 0;

/**
 * The 202 body of a Pulp operation that runs as a task. The work is applied
 * before responding, and `/tasks/{id}/` reports every task as completed.
 */
export function acceptedTask() {
  taskCount += 1;
  const id = `00000000-0000-4000-8000-${String(taskCount).padStart(12, '0')}`;
  return HttpResponse.json({ task: `/api/galaxy/pulp/api/v3/tasks/${id}/` }, { status: 202 });
}

/** Completed Pulp tasks, polled by `waitForTask` (`hub-api-utils.tsx`). */
export function pulpTaskHandlers(): AnyHandler[] {
  return [
    http.get('/api/galaxy/pulp/api/v3/tasks/:id/', ({ params }) =>
      HttpResponse.json({
        pulp_href: `/api/galaxy/pulp/api/v3/tasks/${String(params.id)}/`,
        pulp_id: String(params.id),
        name: 'pulpcore.app.tasks.base.general_update',
        state: 'completed',
        child_tasks: [],
        created_at: mockDates.created,
        started_at: mockDates.created,
        finished_at: mockDates.created,
        updated_at: mockDates.created,
        error: null,
      })
    ),
  ];
}
