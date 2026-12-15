import { HttpResponse, http, type AnyHandler } from 'msw';
import type { MockDb } from '../db';
import { mockDates } from '../factories';
import { restCollection } from '../http';

export const authenticatorCollections = {
  gatewayAuthenticators: 'gateway.authenticators',
  gatewayAuthenticatorMaps: 'gateway.authenticator_maps',
} as const;

const pluginType = (name: string) => `ansible_base.authentication.authenticator_plugins.${name}`;

interface Field {
  name: string;
  type: string;
  label: string;
  required?: boolean;
  choices?: Record<string, string>;
}

const field = ({ name, type, label, required = true, choices }: Field) => ({
  name,
  help_text: label,
  required,
  default: null,
  type,
  ui_field_label: label,
  ...(choices ? { choices } : {}),
});

const extra = field({
  name: 'ADDITIONAL_UNVERIFIED_ARGS',
  type: 'JSONField',
  label: 'Additional Authenticator Fields',
  required: false,
});

/** The plugins the create form offers, with the fields each one asks for. */
export const authenticatorPlugins = {
  authenticators: [
    { type: pluginType('local'), configuration_schema: [extra] },
    {
      type: pluginType('ldap'),
      configuration_schema: [
        field({ name: 'SERVER_URI', type: 'URLListField', label: 'LDAP Server URI' }),
        field({
          name: 'GROUP_TYPE',
          type: 'ChoiceField',
          label: 'LDAP Group Type',
          choices: { MemberDNGroupType: 'MemberDNGroupType', PosixGroupType: 'PosixGroupType' },
        }),
        field({
          name: 'GROUP_TYPE_PARAMS',
          type: 'DictField',
          label: 'LDAP Group Type Parameters',
        }),
        field({ name: 'USER_ATTR_MAP', type: 'UserAttrMap', label: 'LDAP User Attribute Map' }),
        extra,
      ],
    },
    {
      type: pluginType('azuread'),
      configuration_schema: [
        {
          ...field({ name: 'KEY', type: 'CharField', label: 'Client ID' }),
          pattern: '^[A-Za-z0-9-]+$',
          pattern_description: 'Client ID can only contain letters, numbers and dashes.',
        },
        field({ name: 'SECRET', type: 'CharField', label: 'Client Secret' }),
        extra,
      ],
    },
    {
      type: pluginType('github'),
      configuration_schema: [
        field({ name: 'KEY', type: 'CharField', label: 'GitHub OAuth2 Key' }),
        field({ name: 'SECRET', type: 'CharField', label: 'GitHub OAuth2 Secret' }),
        extra,
      ],
    },
    {
      type: pluginType('google_oauth2'),
      configuration_schema: [
        field({ name: 'KEY', type: 'CharField', label: 'Google OAuth2 Key' }),
        field({ name: 'SECRET', type: 'CharField', label: 'Google OAuth2 Secret' }),
        extra,
      ],
    },
    {
      type: pluginType('tacacs'),
      configuration_schema: [
        field({ name: 'HOST', type: 'CharField', label: 'Hostname of TACACS+ Server' }),
        field({
          name: 'SECRET',
          type: 'CharField',
          label: 'Shared secret for authenticating to TACACS+ server.',
        }),
        extra,
      ],
    },
  ].map((plugin) => ({ ...plugin, documentation_url: 'https://example.com/docs' })),
};

export interface GatewayAuthenticator {
  id: number;
  name: string;
  type: string;
  enabled: boolean;
  order: number;
  configuration: Record<string, unknown>;
  [key: string]: unknown;
}

export function buildGatewayAuthenticator(
  overrides: Partial<GatewayAuthenticator> & { id: number }
): GatewayAuthenticator {
  const { id } = overrides;
  return {
    name: `Authenticator ${id}`,
    type: pluginType('local'),
    enabled: false,
    order: id,
    configuration: {},
    create_objects: true,
    remove_users: true,
    auto_migrate_users_to: null,
    slug: `authenticator-${id}`,
    url: `/api/gateway/v1/authenticators/${id}/`,
    related: { authenticator_maps: `/api/gateway/v1/authenticators/${id}/authenticator_maps/` },
    summary_fields: {},
    created: mockDates.created,
    modified: mockDates.modified,
    ...overrides,
  };
}

/** Secret fields come back masked, as the gateway returns them. */
const secretFields = ['SECRET', 'BIND_PASSWORD'];
const maskSecrets = (configuration: Record<string, unknown> = {}) =>
  Object.fromEntries(
    Object.entries(configuration).map(([key, value]) => [
      key,
      secretFields.includes(key) && value ? '$encrypted$' : value,
    ])
  );

export const cleanTextError =
  "This field can't include HTML tags, script markup, or unsafe URI schemes.";

const unsafe = (text: string) => /[<>]|\{\{|javascript:/i.test(text);

/**
 * The gateway rejects unsafe attribute names and values in map triggers, keyed
 * `attributes.<name>` and `attributes.<name>.<comparison>`.
 */
async function validateTriggers(request: Request) {
  const body = (await request.clone().json()) as {
    triggers?: { attributes?: Record<string, unknown> };
  };
  const errors: Record<string, string[]> = {};
  for (const [name, condition] of Object.entries(body.triggers?.attributes ?? {})) {
    if (name === 'join_condition' || !condition || typeof condition !== 'object') continue;
    if (unsafe(name)) errors[`attributes.${name}`] = [cleanTextError];
    for (const [comparison, value] of Object.entries(condition)) {
      const values = Array.isArray(value) ? value : [value];
      if (values.some((entry) => unsafe(String(entry)))) {
        errors[`attributes.${name}.${comparison}`] = [cleanTextError];
      }
    }
  }
  return Object.keys(errors).length
    ? HttpResponse.json({ triggers: errors }, { status: 400 })
    : undefined;
}

/** Gateway authentication methods: plugins, authenticator CRUD and their maps. */
export function authenticatorHandlers(db: MockDb): AnyHandler[] {
  return [
    http.get('/api/gateway/v1/authenticator_plugins/', () =>
      HttpResponse.json(authenticatorPlugins)
    ),
    http.get('/api/gateway/v1/authenticators/:id/authenticator_maps/', ({ params, request }) =>
      HttpResponse.json(
        db.paginate(
          db
            .all<{
              id: number;
              authenticator: number;
            }>(authenticatorCollections.gatewayAuthenticatorMaps)
            .filter((map) => String(map.authenticator) === params.id),
          new URL(request.url)
        )
      )
    ),
    ...restCollection(db, {
      collection: authenticatorCollections.gatewayAuthenticators,
      path: '/api/gateway/v1/authenticators/',
      create: (body, id) => {
        const authenticator = {
          ...buildGatewayAuthenticator({ id }),
          ...(body as Partial<GatewayAuthenticator>),
        };
        return {
          ...authenticator,
          configuration: maskSecrets(authenticator.configuration),
        };
      },
    }),
    http.post('/api/gateway/v1/authenticator_maps/', ({ request }) => validateTriggers(request)),
    http.patch('/api/gateway/v1/authenticator_maps/:id/', ({ request }) =>
      validateTriggers(request)
    ),
    ...restCollection(db, {
      collection: authenticatorCollections.gatewayAuthenticatorMaps,
      path: '/api/gateway/v1/authenticator_maps/',
    }),
  ];
}
