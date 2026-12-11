import { HttpResponse, http, type AnyHandler } from 'msw';
import type { MockDb } from '../db';
import { buildHubRemote, type HubRemote } from '../factories/hub-remotes';
import { acceptedTask, pulpPage } from './hub-pulp';

export const hubRemoteCollections = {
  hubRemotes: 'hub.collection_remotes',
} as const;

const { hubRemotes } = hubRemoteCollections;
const remotesPath = '/api/galaxy/pulp/api/v3/remotes/ansible/collection/';

/** Secret fields the API accepts but never returns; it reports whether each is set. */
const secretFields = ['client_key', 'proxy_password', 'password', 'token'] as const;

function withSecrets(remote: HubRemote, body: Record<string, unknown>): Partial<HubRemote> {
  const values: Record<string, unknown> = { ...body };
  for (const field of secretFields) delete values[field];
  return {
    ...values,
    hidden_fields: remote.hidden_fields.map((hidden) =>
      hidden.name in body ? { name: hidden.name, is_set: !!body[hidden.name] } : hidden
    ),
  };
}

/**
 * Collection remotes in Pulp: list (by name), create, retrieve, update and
 * delete (both run as completed tasks), and the empty list of repositories
 * that use a remote.
 */
export function hubRemoteHandlers(db: MockDb): AnyHandler[] {
  return [
    http.get(remotesPath, ({ request }) =>
      HttpResponse.json(pulpPage(db, db.all<HubRemote>(hubRemotes), new URL(request.url)))
    ),
    http.post(remotesPath, async ({ request }) => {
      const body = (await request.json()) as Record<string, unknown> & { name: string };
      const existing = db.all<HubRemote>(hubRemotes);
      if (existing.some((remote) => remote.name === body.name)) {
        return HttpResponse.json({ name: ['This field must be unique.'] }, { status: 400 });
      }
      const base = buildHubRemote({ name: body.name, index: existing.length + 100 });
      const remote = db.insert(hubRemotes, { ...base, ...withSecrets(base, body) });
      return HttpResponse.json(remote, { status: 201 });
    }),
    http.get(`${remotesPath}:id/`, ({ params }) => {
      const remote = db.get<HubRemote>(hubRemotes, String(params.id));
      return remote
        ? HttpResponse.json(remote)
        : HttpResponse.json({ detail: 'Not found.' }, { status: 404 });
    }),
    ...(['put', 'patch'] as const).map((method) =>
      http[method](`${remotesPath}:id/`, async ({ params, request }) => {
        const remote = db.get<HubRemote>(hubRemotes, String(params.id));
        if (!remote) return HttpResponse.json({ detail: 'Not found.' }, { status: 404 });
        const body = (await request.json()) as Record<string, unknown>;
        db.update(hubRemotes, remote.id, withSecrets(remote, body));
        return acceptedTask();
      })
    ),
    http.delete(`${remotesPath}:id/`, ({ params }) => {
      if (!db.remove(hubRemotes, String(params.id))) {
        return HttpResponse.json({ detail: 'Not found.' }, { status: 404 });
      }
      return acceptedTask();
    }),
    http.get('/api/galaxy/pulp/api/v3/repositories/ansible/ansible/', ({ request }) =>
      HttpResponse.json(pulpPage(db, [], new URL(request.url)))
    ),
  ];
}
