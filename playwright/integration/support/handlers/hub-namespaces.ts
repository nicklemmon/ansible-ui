import { HttpResponse, http, type AnyHandler } from 'msw';
import type { MockDb, MockRecord } from '../db';
import { buildHubNamespace, type HubNamespace } from '../factories/hub-namespaces';

export const hubNamespaceCollections = {
  hubNamespaces: 'hub.namespaces',
} as const;

const { hubNamespaces } = hubNamespaceCollections;

/** Query parameters the Hub UI sends that are not record filters. */
const hubReservedParams = ['limit', 'offset', 'sort', 'include_related', 'keywords'];

/**
 * Pages records the way galaxy_ng does: `limit`/`offset` paging, `sort`
 * ordering, `keywords` search on the name, and a `meta`/`links`/`data` body.
 */
export function hubPage<T extends MockRecord>(db: MockDb, records: T[], url: URL) {
  const limit = Number(url.searchParams.get('limit') ?? 10) || 10;
  const offset = Number(url.searchParams.get('offset') ?? 0) || 0;
  const keywords = url.searchParams.get('keywords')?.toLowerCase();
  const query = new URL(url);
  for (const param of hubReservedParams) query.searchParams.delete(param);
  query.searchParams.set('page_size', String(limit));
  query.searchParams.set('page', String(Math.floor(offset / limit) + 1));
  const sort = url.searchParams.get('sort');
  if (sort) query.searchParams.set('order_by', sort);
  const searched = keywords
    ? records.filter((record) =>
        String((record as { name?: unknown }).name ?? '')
          .toLowerCase()
          .includes(keywords)
      )
    : records;
  const page = db.paginate(searched, query);
  const link = (target: number | null) => {
    if (target === null) return null;
    const next = new URL(url);
    next.searchParams.set('offset', String(target));
    return next.pathname + next.search;
  };
  return {
    meta: { count: page.count },
    links: {
      first: link(0),
      previous: offset > 0 ? link(Math.max(0, offset - limit)) : null,
      next: offset + limit < page.count ? link(offset + limit) : null,
      last: link(Math.max(0, Math.floor((page.count - 1) / limit) * limit)),
    },
    data: page.results,
  };
}

const notFound = () => HttpResponse.json({ detail: 'Not found.' }, { status: 404 });

/**
 * Collection namespaces: the namespace list (`namespaces` and the editable
 * `my-namespaces`), create, edit, delete, and the empty collection list on
 * the namespace Collections tab.
 */
export function hubNamespaceHandlers(db: MockDb): AnyHandler[] {
  const byName = (name: unknown) =>
    db.all<HubNamespace & MockRecord>(hubNamespaces).find((namespace) => namespace.name === name);

  const handlers: AnyHandler[] = [];
  for (const base of ['namespaces', 'my-namespaces']) {
    const path = `/api/galaxy/_ui/v1/${base}/`;
    handlers.push(
      http.get(path, ({ request }) =>
        HttpResponse.json(
          hubPage(db, db.all<HubNamespace & MockRecord>(hubNamespaces), new URL(request.url))
        )
      ),
      http.get(`${path}:name/`, ({ params }) => {
        const namespace = byName(params.name);
        return namespace ? HttpResponse.json(namespace) : notFound();
      }),
      http.put(`${path}:name/`, async ({ params, request }) => {
        const namespace = byName(params.name);
        if (!namespace) return notFound();
        const body = (await request.json()) as Partial<HubNamespace>;
        return HttpResponse.json(
          db.update(hubNamespaces, namespace.id, { ...body, name: namespace.name })
        );
      }),
      http.delete(`${path}:name/`, ({ params }) => {
        const namespace = byName(params.name);
        if (!namespace) return notFound();
        db.remove(hubNamespaces, namespace.id);
        return new HttpResponse(null, { status: 204 });
      })
    );
  }
  handlers.unshift(
    http.post('/api/galaxy/_ui/v1/namespaces/', async ({ request }) => {
      const body = (await request.json()) as Partial<HubNamespace> & { name: string };
      if (byName(body.name)) {
        return HttpResponse.json(
          {
            errors: [
              {
                status: '400',
                code: 'invalid',
                title: 'A namespace named ' + body.name + ' already exists.',
                source: { parameter: 'name' },
              },
            ],
          },
          { status: 400 }
        );
      }
      const namespace = db.insert(
        hubNamespaces,
        buildHubNamespace({ ...body, id: db.allocateId(), groups: [] })
      );
      return HttpResponse.json(namespace, { status: 201 });
    })
  );
  handlers.push(
    http.get('/api/galaxy/v3/plugin/ansible/search/collection-versions/', ({ request }) =>
      HttpResponse.json(hubPage(db, [], new URL(request.url)))
    )
  );
  return handlers;
}
