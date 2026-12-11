import { HttpResponse, http, type AnyHandler } from 'msw';
import type { MockDb } from '../db';
import type { HubCollectionImport, HubTask } from '../factories/hub-imports';
import { hubPage } from './hub-namespaces';
import { pulpPage } from './hub-pulp';

export const hubImportCollections = {
  hubCollectionImports: 'hub.collection_imports',
  hubTasks: 'hub.tasks',
} as const;

const { hubCollectionImports, hubTasks } = hubImportCollections;

/**
 * Collection imports (the My imports page and a collection's Import log tab)
 * and the Pulp task list. The list leaves out each import's messages, like the
 * API.
 */
export function hubImportHandlers(db: MockDb): AnyHandler[] {
  return [
    http.get('/api/galaxy/_ui/v1/imports/collections/', ({ request }) => {
      const url = new URL(request.url);
      // The page sends empty `keywords` and `state` when unfiltered.
      for (const [key, value] of [...url.searchParams]) if (!value) url.searchParams.delete(key);
      const sort = url.searchParams.get('sort');
      url.searchParams.delete('sort');
      if (sort) url.searchParams.set('order_by', sort.replace('created', 'created_at'));
      const imports = db
        .all<HubCollectionImport>(hubCollectionImports)
        .map(({ messages: _messages, ...summary }) => summary);
      return HttpResponse.json(hubPage(db, imports, url));
    }),
    http.get('/api/galaxy/_ui/v1/imports/collections/:id/', ({ params }) => {
      const item = db.get<HubCollectionImport>(hubCollectionImports, String(params.id));
      return item
        ? HttpResponse.json(item)
        : HttpResponse.json({ detail: 'Not found.' }, { status: 404 });
    }),
    http.get('/api/galaxy/pulp/api/v3/tasks/', ({ request }) =>
      HttpResponse.json(pulpPage(db, db.all<HubTask>(hubTasks), new URL(request.url)))
    ),
    // Tasks that a test seeded; others fall through to the completed-task handler.
    http.get('/api/galaxy/pulp/api/v3/tasks/:id/', ({ params }) => {
      const task = db.get<HubTask>(hubTasks, String(params.id));
      return task ? HttpResponse.json(task) : undefined;
    }),
  ];
}
