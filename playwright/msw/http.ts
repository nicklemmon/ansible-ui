import { http, HttpResponse, type HttpHandler } from 'msw';
import { createOpenApiHttp } from 'openapi-msw';
import type { MockDb, MockRecord } from './db';
import type { paths as ControllerPaths } from './openapi/generated/controller';
import type { paths as EdaPaths } from './openapi/generated/eda';
import type { paths as HubPaths } from './openapi/generated/hub';

/**
 * Typed MSW `http` objects. Paths, params, request bodies, and response bodies
 * are checked against the generated OpenAPI types at compile time.
 */
export const controller = createOpenApiHttp<ControllerPaths>();
export const eda = createOpenApiHttp<EdaPaths>();
export const hub = createOpenApiHttp<HubPaths>();

/** Gateway has no committed OpenAPI spec yet; handlers use `platform/interfaces` types. */
export const gateway = http;

export const notFound = () => HttpResponse.json({ detail: 'Not found.' }, { status: 404 });

export interface RestCollectionOptions {
  /** Collection name in `MockDb`, e.g. `controller.job_templates`. */
  collection: string;
  /** App-absolute list URL ending in a slash, e.g. `/api/controller/v2/job_templates/`. */
  path: string;
  /** Builds a full record from a POST body and the new id (defaults to the body plus the id). */
  create?: (body: Record<string, unknown>, id: number) => MockRecord;
  /** Which REST verbs to register. Defaults to all. */
  methods?: ('list' | 'create' | 'retrieve' | 'update' | 'destroy')[];
}

/**
 * List, create, retrieve, update (PATCH/PUT), and destroy handlers for a
 * Django REST Framework style resource backed by `MockDb`. Responses still pass
 * through OpenAPI contract validation, so the records must match the spec.
 */
export function restCollection(db: MockDb, options: RestCollectionOptions): HttpHandler[] {
  const { collection, path } = options;
  const detail = `${path}:id/`;
  const methods = new Set(options.methods ?? ['list', 'create', 'retrieve', 'update', 'destroy']);
  const handlers: HttpHandler[] = [];

  if (methods.has('list')) {
    handlers.push(
      http.get(path, ({ request }) => HttpResponse.json(db.list(collection, new URL(request.url))))
    );
  }
  if (methods.has('create')) {
    handlers.push(
      http.post(path, async ({ request }) => {
        const body = (await request.json()) as Record<string, unknown>;
        const id = db.allocateId();
        const record = db.insert(
          collection,
          options.create ? options.create(body, id) : { ...body, id }
        );
        return HttpResponse.json(record, { status: 201 });
      })
    );
  }
  if (methods.has('retrieve')) {
    handlers.push(
      http.get(detail, ({ params }) => {
        const record = db.get(collection, params.id as string);
        return record ? HttpResponse.json(record) : notFound();
      })
    );
  }
  if (methods.has('update')) {
    const update = async ({
      request,
      params,
    }: {
      request: Request;
      params: Record<string, unknown>;
    }) => {
      const changes = (await request.json()) as Partial<MockRecord>;
      const record = db.update(collection, params.id as string, changes);
      return record ? HttpResponse.json(record) : notFound();
    };
    handlers.push(http.patch(detail, update), http.put(detail, update));
  }
  if (methods.has('destroy')) {
    handlers.push(
      http.delete(detail, ({ params }) =>
        db.remove(collection, params.id as string)
          ? new HttpResponse(null, { status: 204 })
          : notFound()
      )
    );
  }
  return handlers;
}
