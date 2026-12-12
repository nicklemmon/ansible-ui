import { HttpResponse, http, type AnyHandler } from 'msw';
import type { MockDb } from '../db';
import {
  buildHubExecutionEnvironment,
  type HubEeImage,
  type HubExecutionEnvironment,
} from '../factories/hub-execution-environments';
import { mockDates } from '../factories';
import { hubPage } from './hub-namespaces';
import { acceptedTask } from './hub-pulp';

/** The container signing service that `hubSigningHandler` names in the Hub settings. */
const containerSigningService = {
  pulp_href: '/api/galaxy/pulp/api/v3/signing-services/00000000-0000-4000-8000-0000000000c1/',
  pulp_created: mockDates.created,
  name: 'container-default',
  pubkey_fingerprint: 'A1B2C3D4E5F60718293A4B5C6D7E8F9012345678',
  public_key: '-----BEGIN PGP PUBLIC KEY BLOCK-----',
  script: '/var/lib/pulp/scripts/container_sign.sh',
};

export const hubExecutionEnvironmentCollections = {
  hubExecutionEnvironments: 'hub.execution_environments',
  hubEeImages: 'hub.ee_images',
} as const;

const { hubExecutionEnvironments, hubEeImages } = hubExecutionEnvironmentCollections;
const eePath = '/api/galaxy/v3/plugin/execution-environments/repositories/';
const notFound = () => HttpResponse.json({ detail: 'Not found.' }, { status: 404 });

/**
 * Execution environments. galaxy_ng's `v3/plugin/execution-environments` and
 * `_ui/v1/execution-environments/remotes` views are not in the Hub spec, so
 * `contract.ts` lists them as undocumented. Records are looked up by name, as
 * the UI addresses them.
 */
export function hubExecutionEnvironmentHandlers(db: MockDb): AnyHandler[] {
  const all = () => db.all<HubExecutionEnvironment>(hubExecutionEnvironments);
  const byName = (name: unknown) => all().find((ee) => ee.name === name);
  const summary = ({ readme: _readme, ...ee }: HubExecutionEnvironment) => ee;

  return [
    http.get('/api/galaxy/pulp/api/v3/signing-services/', ({ request }) => {
      const name = new URL(request.url).searchParams.get('name');
      const results = [containerSigningService].filter((svc) => !name || svc.name === name);
      return HttpResponse.json({ count: results.length, next: null, previous: null, results });
    }),
    // Signing applies before the task completes.
    http.post('/api/galaxy/pulp/api/v3/repositories/container/:type/:id/sign/', ({ params }) => {
      const ee = all().find((item) => item.pulp.repository.id === params.id);
      if (!ee) return notFound();
      db.update(hubExecutionEnvironments, ee.id, {
        pulp: { ...ee.pulp, repository: { ...ee.pulp.repository, sign_state: 'signed' } },
      } as Partial<HubExecutionEnvironment>);
      return acceptedTask();
    }),
    http.get(eePath, ({ request }) =>
      HttpResponse.json(hubPage(db, all().map(summary), new URL(request.url)))
    ),
    http.get(`${eePath}:name/`, ({ params }) => {
      const ee = byName(params.name);
      return ee ? HttpResponse.json(summary(ee)) : notFound();
    }),
    http.delete(`${eePath}:name/`, ({ params }) => {
      const ee = byName(params.name);
      if (!ee) return notFound();
      db.remove(hubExecutionEnvironments, ee.id);
      return acceptedTask();
    }),
    http.get(`${eePath}:name/_content/readme/`, ({ params }) => {
      const ee = byName(params.name);
      return ee
        ? HttpResponse.json({
            text: ee.readme,
            created_at: mockDates.created,
            updated_at: ee.updated_at,
          })
        : notFound();
    }),
    http.put(`${eePath}:name/_content/readme/`, async ({ params, request }) => {
      const ee = byName(params.name);
      if (!ee) return notFound();
      const { text } = (await request.json()) as { text: string };
      db.update<HubExecutionEnvironment>(hubExecutionEnvironments, ee.id, { readme: text });
      return HttpResponse.json({
        text,
        created_at: mockDates.created,
        updated_at: mockDates.modified,
      });
    }),
    http.get(`${eePath}:name/_content/images/`, ({ params, request }) => {
      const images = db
        .all<HubEeImage>(hubEeImages)
        .filter((image) => image.repository === params.name)
        .map(({ repository: _repository, ...image }) => image);
      return HttpResponse.json(hubPage(db, images, new URL(request.url)));
    }),
    // One history entry per image: the tags it added.
    http.get(`${eePath}:name/_content/history/`, ({ params, request }) => {
      const history = db
        .all<HubEeImage>(hubEeImages)
        .filter((image) => image.repository === params.name)
        .map((image, index) => ({
          id: `90000000-0000-4000-8000-${String(index + 1).padStart(12, '0')}`,
          pulp_id: `90000000-0000-4000-8000-${String(index + 1).padStart(12, '0')}`,
          number: index + 1,
          created_at: image.created_at,
          added: image.tags.map((tag_name) => ({
            pulp_id: image.digest,
            pulp_type: 'container.tag',
            manifest_digest: image.digest,
            tag_name,
          })),
          removed: [],
        }));
      return HttpResponse.json(hubPage(db, history, new URL(request.url)));
    }),
    http.post('/api/galaxy/_ui/v1/execution-environments/remotes/', async ({ request }) => {
      const body = (await request.json()) as {
        name: string;
        upstream_name: string;
        registry: string;
        include_tags: string[];
        exclude_tags: string[];
      };
      if (byName(body.name)) {
        return HttpResponse.json(
          {
            errors: [
              {
                status: '400',
                code: 'invalid',
                detail: 'Container name already exists.',
                source: { parameter: 'name' },
              },
            ],
          },
          { status: 400 }
        );
      }
      const ee = buildHubExecutionEnvironment({
        name: body.name,
        registry: body.registry,
        upstreamName: body.upstream_name,
        index: all().length + 1,
      });
      db.insert<HubExecutionEnvironment>(hubExecutionEnvironments, ee);
      return HttpResponse.json(ee.pulp.repository.remote, { status: 201 });
    }),
    http.put(
      '/api/galaxy/_ui/v1/execution-environments/remotes/:id/',
      async ({ params, request }) => {
        const ee = all().find((item) => item.pulp.repository.remote.id === params.id);
        if (!ee) return notFound();
        const body = (await request.json()) as {
          upstream_name: string;
          registry: string;
          include_tags: string[];
          exclude_tags: string[];
        };
        const remote = { ...ee.pulp.repository.remote, ...body };
        db.update<HubExecutionEnvironment>(hubExecutionEnvironments, ee.id, {
          pulp: { ...ee.pulp, repository: { ...ee.pulp.repository, remote } },
        });
        return HttpResponse.json(remote);
      }
    ),
    http.patch(
      '/api/galaxy/pulp/api/v3/distributions/container/container/:id/',
      async ({ params, request }) => {
        const ee = all().find((item) => item.pulp.distribution.id === params.id);
        if (!ee) return notFound();
        const { description } = (await request.json()) as { description: string | null };
        db.update<HubExecutionEnvironment>(hubExecutionEnvironments, ee.id, { description });
        return acceptedTask();
      }
    ),
  ];
}
