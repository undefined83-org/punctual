// SPDX-License-Identifier: AGPL-3.0-or-later
import { paraglideVitePlugin } from '@inlang/paraglide-js';
import adapter from '@sveltejs/adapter-node';
import { sveltekit } from '@sveltejs/kit/vite';
import { vitePreprocess } from '@sveltejs/vite-plugin-svelte';
import { loadEnv, type Plugin } from 'vite';
import { defineConfig } from 'vitest/config';

/**
 * SvelteKit hands the app only the names declared in src/env.ts. `vite dev` and `vite preview`
 * put the rest of .env in the process too, so that a misspelt setting is refused there as well.
 */
const wholeEnvFile: Plugin = {
  name: 'whole-env-file',
  apply: 'serve',
  config(_, { mode }) {
    if (!process.env.VITEST) Object.assign(process.env, loadEnv(mode, '.', 'PUNCTUAL_'));
  }
};

export default defineConfig({
  plugins: [
    wholeEnvFile,
    sveltekit({
      preprocess: vitePreprocess(),
      // hooks.server.ts and /auth/logout check the origin. Kit's own check would refuse a job's
      // check-in: `curl -d` and a bodyless POST carry no Origin.
      csrf: { trustedOrigins: ['*'] },
      // One Node process serves the UI, the REST API (+server.ts routes) and
      // /healthz. The build lands in build/; server.js serves it.
      adapter: adapter({ out: 'build', precompress: false }),
      // Pages run only their own scripts; other answers get a stricter policy in hooks.server.ts.
      csp: {
        mode: 'auto',
        directives: {
          'default-src': ['self'],
          'script-src': ['self'],
          'style-src': ['self', 'unsafe-inline'],
          'img-src': ['self', 'data:'],
          'font-src': ['self'],
          'connect-src': ['self'],
          'object-src': ['none'],
          'base-uri': ['self'],
          'form-action': ['self'],
          'frame-ancestors': ['none']
        }
      }
    }),
    paraglideVitePlugin({
      project: './project.inlang',
      outdir: './src/lib/paraglide',
      emitTsDeclarations: true,
      strategy: ['url', 'cookie', 'preferredLanguage', 'baseLocale']
    })
  ],
  build: {
    // Fonts stay files: the pages' policy refuses data: fonts, and Vite inlines small ones.
    assetsInlineLimit: (file) => (file.endsWith('.woff2') ? false : undefined),
    chunkSizeWarningLimit: 600
  },
  test: {
    // Integration files share one database, so test files run one at a time.
    fileParallelism: false,
    projects: [
      {
        test: {
          name: 'unit',
          // The schedule property runs hundreds of cases; a busy machine needs more than 5 s.
          testTimeout: 30_000,
          include: ['src/**/*.test.ts', 'scripts/**/*.test.ts'],
          environment: 'node'
        }
      },
      {
        // Gating tests: a real Postgres (TEST_DATABASE_URL) and the built
        // server (`vite build` first).
        test: {
          name: 'integration',
          include: ['test/integration/**/*.test.ts'],
          environment: 'node',
          testTimeout: 60_000,
          hookTimeout: 90_000
        }
      },
      {
        // The screen in Chromium: the same needs, and a Playwright browser.
        test: {
          name: 'ui',
          include: ['test/ui/**/*.test.ts'],
          environment: 'node',
          testTimeout: 90_000,
          hookTimeout: 90_000
        }
      }
    ]
  }
});
