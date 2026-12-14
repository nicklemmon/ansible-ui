import eslint from '@eslint/js';
import i18next from 'eslint-plugin-i18next';
import jsxA11y from 'eslint-plugin-jsx-a11y';
import noOnlyTests from 'eslint-plugin-no-only-tests';
import prettier from 'eslint-plugin-prettier';
import react from 'eslint-plugin-react';
import reactHooks from 'eslint-plugin-react-hooks';
import tseslint from 'typescript-eslint';

const files = ['**/*.{js,mjs,cjs,jsx,mjsx,cjsx,ts,tsx,mtsx}'];

export default [
  {
    ignores: [
      '**/*.cjs',
      '**/publish/**',
      '**/dist/**',
      '**/build/**',
      '**/node_modules/**',
      '**/coverage/**',
      '**/eslint.config.mjs',
      '**/insights-tests/**',
      '**/insights/fec.config.js',
      '**/insights/monaco-languages.js',
      'playwright/integration/support/openapi/generated/**',
    ],
  },
  {
    linterOptions: {
      reportUnusedDisableDirectives: 'off',
    },
  },
  eslint.configs.recommended,
  ...tseslint.configs.recommendedTypeChecked,
  jsxA11y.flatConfigs.recommended,
  react.configs.flat.recommended,
  ...reactHooks.configs['flat/recommended'],
  i18next.configs['flat/recommended'],
  {
    files,
    languageOptions: {
      parser: tseslint.parser,
      parserOptions: {
        ecmaVersion: 'latest',
        sourceType: 'module',
        project: ['./tsconfig.json'],
      },
    },
    plugins: {
      '@typescript-eslint': tseslint.plugin,
      'no-only-tests': noOnlyTests,
      prettier,
    },
    rules: {
      eqeqeq: ['error', 'always'],
      semi: ['error', 'always'],
      'prettier/prettier': 'error',
      'no-only-tests/no-only-tests': 'error',
      'react/react-in-jsx-scope': 'off',
      'no-console': 'error',
      'jsx-a11y/no-autofocus': 'off',
      '@typescript-eslint/no-unused-vars': [
        'error',
        {
          varsIgnorePattern: '^_',
          argsIgnorePattern: '^_',
          ignoreRestSiblings: true,
          destructuredArrayIgnorePattern: '^_',
          caughtErrors: 'none',
        },
      ],
      'i18next/no-literal-string': [
        'error',
        {
          mode: 'jsx-only',
          'jsx-attributes': {
            include: [
              'label',
              'placeholderText',
              'placeholder',
              'helperText',
              'description',
              'title',
              'subtitle',
              'errorStateTitle',
              'emptyStateTitle',
              'emptyStateDescription',
              'emptyStateButtonText',
            ],
          },
        },
      ],
      'no-restricted-exports': ['error', { restrictDefaultExports: { direct: true } }],
      // Preserve the ESLint 8/typescript-eslint 7 lint policy while moving to
      // typescript-eslint 8. These rules changed their recommended behavior in
      // the interim migration and need a dedicated cleanup rather than broad
      // source suppressions.
      '@typescript-eslint/no-base-to-string': 'off',
      '@typescript-eslint/no-duplicate-type-constituents': 'off',
      '@typescript-eslint/no-unsafe-enum-comparison': 'off',
      '@typescript-eslint/no-empty-object-type': 'off',
      '@typescript-eslint/no-unnecessary-type-assertion': 'off',
      '@typescript-eslint/no-unused-expressions': 'off',
      '@typescript-eslint/no-require-imports': 'off',
      '@typescript-eslint/only-throw-error': 'off',
    },
    settings: {
      react: {
        version: 'detect',
      },
    },
  },
  {
    files: ['scripts/**/*.ts', 'scripts/**/*.js'],
    rules: {
      'no-console': 'off',
    },
  },
  {
    // Playwright loads its config from a default export.
    files: ['playwright/playwright.integration.config.ts', 'playwright/integration/vite.config.ts'],
    rules: {
      'no-restricted-exports': 'off',
    },
  },
  {
    // Playwright fixtures without dependencies must still destructure: `async ({}, provide) => …`.
    files: ['playwright/integration/**/*.ts'],
    rules: {
      'no-empty-pattern': ['error', { allowObjectPatternsAsParameters: true }],
      'no-restricted-syntax': [
        'error',
        {
          selector: "MemberExpression[object.name='HttpResponse'][property.name='redirect']",
          message:
            'Do not mock redirects: WebKit cannot fulfill them. Answer with the final response instead.',
        },
        {
          selector:
            "CallExpression[callee.object.name='test'][callee.property.name=/^(skip|fixme)$/][arguments.length<2]",
          message:
            'Give test.skip and test.fixme a condition and a reason, e.g. test.skip(cond, "why").',
        },
        {
          selector:
            "CallExpression[callee.object.name='test'][callee.property.name=/^(skip|fixme)$/][arguments.0.type=/^(Literal|TemplateLiteral)$/]",
          message:
            'Do not declare skipped tests; use test.skip(condition, reason) inside the test.',
        },
        {
          selector:
            "CallExpression[callee.object.object.name='test'][callee.object.property.name='describe'][callee.property.name=/^(skip|fixme)$/]",
          message:
            'Do not declare skipped describe blocks; skip with a condition and a reason instead.',
        },
      ],
    },
  },
  {
    files: ['**/*.test.tsx'],
    rules: {
      'i18next/no-literal-string': 'off',
    },
  },
  {
    files: ['frontend/**/*.ts', 'frontend/**/*.tsx', 'platform/**/*.ts', 'platform/**/*.tsx'],
    ignores: [
      '**/*.test.*',
      '**/*.cy.*',
      '**/*.fixture.*',
      '**/generated/**',
      '**/vite.config.*',
      '**/awx-utils.tsx',
      '**/eda-utils.tsx',
      '**/formatPath.tsx',
      '**/gateway-api-utils.tsx',
    ],
    rules: {
      'no-restricted-syntax': [
        'error',
        {
          // A request URL without its trailing slash relies on Django's APPEND_SLASH
          // redirect; the integration mocks (and WebKit) do not follow one.
          selector:
            'CallExpression[callee.name=/^(requestGet|requestPost|postRequest|patchRequest|putRequest|deleteRequest|requestPut|requestPatch|requestDelete|getRequest|getHubRequest|postHubRequest|putHubRequest|patchHubRequest|deleteHubRequest|useGet|useAwxGetAllPages|useSWR|fetch)$/] > TaggedTemplateExpression.arguments:first-child[tag.name=/^(awxAPI|edaAPI|hubAPI|pulpAPI|gatewayAPI|metricsAPI)$/]:not(:has(TemplateElement[value.raw=/\\?/])) > TemplateLiteral > TemplateElement[tail=true]:not([value.raw=/\\x2F$/])',
          message:
            'End API request paths with a trailing slash, e.g. awxAPI`/projects/${id}/`. Without it the API answers with a redirect.',
        },
        {
          selector: 'Literal[value=/\\x2Fapi\\x2Feda\\x2Fv1\\x2F?/]',
          message:
            "Don't hardcode '/api/eda/v1' paths. Use the edaAPI`/path/` tagged template helper instead.",
        },
        {
          selector: 'TemplateElement[value.raw=/\\x2Fapi\\x2Feda\\x2Fv1\\x2F?/]',
          message:
            "Don't hardcode '/api/eda/v1' paths. Use the edaAPI`/path/` tagged template helper instead.",
        },
        {
          selector: 'Literal[value=/\\x2Fapi\\x2Fgateway\\x2Fv1\\x2F?/]',
          message:
            "Don't hardcode '/api/gateway/v1' paths. Use the gatewayAPI`/path/` tagged template helper instead.",
        },
        {
          selector: 'TemplateElement[value.raw=/\\x2Fapi\\x2Fgateway\\x2Fv1\\x2F?/]',
          message:
            "Don't hardcode '/api/gateway/v1' paths. Use the gatewayAPI`/path/` tagged template helper instead.",
        },
        {
          selector: 'Literal[value=/\\x2Fapi\\x2Fcontroller\\x2Fv2\\x2F?/]',
          message:
            "Don't hardcode '/api/controller/v2' paths. Use the awxAPI`/path/` tagged template helper instead.",
        },
        {
          selector: 'TemplateElement[value.raw=/\\x2Fapi\\x2Fcontroller\\x2Fv2\\x2F?/]',
          message:
            "Don't hardcode '/api/controller/v2' paths. Use the awxAPI`/path/` tagged template helper instead.",
        },
        {
          selector: 'Literal[value=/\\x2Fapi\\x2Fgalaxy\\x2F?/]',
          message:
            "Don't hardcode '/api/galaxy' paths. Use the hubAPI`/path/` tagged template helper instead.",
        },
        {
          selector: 'TemplateElement[value.raw=/\\x2Fapi\\x2Fgalaxy\\x2F?/]',
          message:
            "Don't hardcode '/api/galaxy' paths. Use the hubAPI`/path/` tagged template helper instead.",
        },
      ],
    },
  },
];
