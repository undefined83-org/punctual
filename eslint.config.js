// SPDX-License-Identifier: AGPL-3.0-or-later
//
// ESLint flat config. Wiring notes:
//   - .ts/.js parsed by @typescript-eslint/parser.
//   - .svelte handled by eslint-plugin-svelte's flat/recommended, with the
//     TS parser threaded into <script lang="ts"> via parserOptions.parser.
//   - eslint-config-prettier (+ svelte flat/prettier) come last to switch off
//     stylistic rules that would fight Prettier — formatting is Prettier's job.
//   - Unused identifiers prefixed with `_` are treated as intentional.

import tsParser from '@typescript-eslint/parser';
import tsPlugin from '@typescript-eslint/eslint-plugin';
import svelte from 'eslint-plugin-svelte';
import intlifySvelte from '@intlify/eslint-plugin-svelte';
import prettier from 'eslint-config-prettier';

const noUnusedUnderscore = [
  'error',
  { argsIgnorePattern: '^_', varsIgnorePattern: '^_', caughtErrorsIgnorePattern: '^_' }
];

export default [
  {
    // docs/ is its own Astro project, checked by its own build (CI job docs).
    ignores: ['.svelte-kit/', 'build/', 'src/lib/paraglide/', 'node_modules/', 'docs/']
  },

  {
    files: ['**/*.{js,ts}'],
    languageOptions: {
      parser: tsParser,
      parserOptions: { ecmaVersion: 2022, sourceType: 'module' }
    },
    plugins: { '@typescript-eslint': tsPlugin },
    rules: {
      ...tsPlugin.configs.recommended.rules,
      '@typescript-eslint/no-unused-vars': noUnusedUnderscore,
      'no-restricted-syntax': [
        'error',
        {
          selector:
            "CallExpression[callee.property.name='slice'][callee.object.callee.property.name='toISOString']",
          message: "A UTC date is not the user's day. Use src/lib/dates.ts."
        },
        {
          selector: 'Literal[value=86400000]',
          message: 'Count days with Temporal (src/lib/dates.ts), not milliseconds.'
        }
      ]
    }
  },

  {
    // Checks cron spacing over fixed windows of UTC time; no person's calendar day is involved.
    files: ['src/lib/server/cron-gap.ts'],
    rules: { 'no-restricted-syntax': 'off' }
  },

  ...svelte.configs['flat/recommended'],

  {
    // The date is replaced on every tick, never changed in place.
    files: ['src/lib/clock.svelte.ts'],
    rules: { 'svelte/prefer-svelte-reactivity': 'off' }
  },

  {
    files: ['**/*.svelte', '**/*.svelte.ts'],
    languageOptions: {
      parserOptions: { parser: tsParser }
    },
    // Every text a person sees comes from messages/ (localization skill).
    plugins: { '@intlify/svelte': intlifySvelte },
    rules: {
      // Links are built in src/lib/jobs/links.ts; the app has no base path.
      'svelte/no-navigation-without-resolve': 'off',
      '@intlify/svelte/no-raw-text': [
        'error',
        {
          ignorePattern: '^[-#:()&/.,!?·•|+×*0-9\\s]+$',
          attributes: { '/.+/': ['aria-label', 'title', 'alt', 'placeholder'] }
        }
      ]
    }
  },

  prettier,
  ...svelte.configs['flat/prettier']
];
