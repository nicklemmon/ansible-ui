import { HttpResponse, http, type AnyHandler } from 'msw';

const emptyPage = { count: 0, next: null, previous: null, results: [] };
const counts = { total: 0, failed: 0 };

/** The overview dashboard's counts and charts, and the versions the About modal shows. */
export function overviewHandlers(): AnyHandler[] {
  return [
    http.get('/api/controller/v2/dashboard/', () =>
      HttpResponse.json({
        related: { jobs_graph: '/api/controller/v2/dashboard/graphs/jobs/' },
        hosts: { url: '/api/controller/v2/hosts/', total: 0, failed: 0 },
        inventories: { ...counts, url: '/api/controller/v2/inventories/', inventory_failed: 0 },
        projects: { ...counts, url: '/api/controller/v2/projects/' },
        job_templates: { ...counts, url: '/api/controller/v2/job_templates/' },
        users: { url: '/api/controller/v2/users/', total: 1 },
        organizations: { url: '/api/controller/v2/organizations/', total: 1 },
        teams: { url: '/api/controller/v2/teams/', total: 0 },
        credentials: { url: '/api/controller/v2/credentials/', total: 0 },
        inventory_sources: {},
        groups: { url: '/api/controller/v2/groups/', total: 0 },
      })
    ),
    http.get('/api/controller/v2/dashboard/graphs/jobs/', () =>
      HttpResponse.json({ jobs: { successful: [], failed: [] } })
    ),
    http.get('/api/controller/v2/ping/', () =>
      HttpResponse.json({
        ha: false,
        version: '4.6.0',
        active_node: 'controller-1',
        install_uuid: '00000000-0000-4000-8000-000000000001',
        instances: [],
        instance_groups: [],
      })
    ),
    http.get('/api/galaxy/', () =>
      HttpResponse.json({
        available_versions: { v3: 'v3/' },
        server_version: '4.10.0',
        galaxy_ng_version: '4.10.0',
        galaxy_ng_commit: '',
        galaxy_importer_version: '0.4.0',
        pulp_core_version: '3.49.0',
        pulp_ansible_version: '0.21.0',
        pulp_container_version: '2.19.0',
      })
    ),
    http.get('/api/eda/v1/audit-rules/', () => HttpResponse.json(emptyPage)),
  ];
}
