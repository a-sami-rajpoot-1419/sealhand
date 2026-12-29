import js from '@eslint/js';
import jsxA11y from 'eslint-plugin-jsx-a11y';
import reactHooks from 'eslint-plugin-react-hooks';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  {
    ignores: [
      'bench/.cache/',
      '**/dist/**',
      '**/dist-test/**',
      '**/.wrangler/**',
      '**/worker-configuration.d.ts',
      '**/node_modules/**',
      '**/test-results/**',
    ],
  },
  js.configs.recommended,
  {
    // These are served as written, so they are plain JavaScript.
    files: ['apps/web/public/*.js', 'apps/web/src/*.inline.js'],
    languageOptions: {
      globals: {
        self: 'readonly',
        URL: 'readonly',
        Response: 'readonly',
        ReadableStream: 'readonly',
        setTimeout: 'readonly',
        fetch: 'readonly',
        caches: 'readonly',
        document: 'readonly',
        localStorage: 'readonly',
        matchMedia: 'readonly',
      },
    },
  },
  {
    files: ['**/*.{ts,tsx}'],
    extends: [tseslint.configs.strictTypeChecked],
    languageOptions: {
      parserOptions: {
        projectService: {
          allowDefaultProject: ['apps/api/*.config.ts', 'scripts/*.ts'],
          defaultProject: 'tsconfig.node.json',
        },
        tsconfigRootDir: import.meta.dirname,
      },
    },
    rules: {
      'no-console': 'error',
      '@typescript-eslint/restrict-template-expressions': ['error', { allowNumber: true }],
    },
  },
  {
    files: ['apps/{web,extension}/**/*.tsx'],
    extends: [jsxA11y.flatConfigs.strict, reactHooks.configs.flat.recommended],
    rules: {
      'no-restricted-syntax': [
        'error',
        {
          selector: 'JSXAttribute[name.name="dangerouslySetInnerHTML"]',
          message: 'User content must render as text.',
        },
      ],
    },
  },
);
