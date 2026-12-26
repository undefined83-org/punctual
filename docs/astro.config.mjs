// @ts-check
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'astro/config';
import starlight from '@astrojs/starlight';
import mermaid from 'astro-mermaid';
import starlightLinksValidator from 'starlight-links-validator';
import baseLinks from './src/plugins/base-links.mjs';

// ─── Product block ──────────────────────────────────────────────────────────
// The only block a product has to edit. Everything else can stay as it is.
const product = {
	// The visible name, also in src/content/docs/index.mdx.
	title: 'Punctual',
	description: 'Tells you when a cron job or backup is late, missed or failed.',
	// Replace src/assets/logo.svg with your logo. Set replacesTitle to true
	// when the logo already contains the product name.
	logo: { src: './src/assets/logo.svg', replacesTitle: false },
};
// ────────────────────────────────────────────────────────────────────────────

// GitLab Pages serves a project under a path, e.g.
// https://pages.example.com/<group>/<project>/. CI passes that URL in
// CI_PAGES_URL; `site` and `base` are derived from it so every link resolves
// under the Pages path. Locally both fall back to the root.
const pagesUrl = process.env.CI_PAGES_URL ? new URL(process.env.CI_PAGES_URL) : undefined;
const base = pagesUrl ? pagesUrl.pathname.replace(/\/$/, '') || '/' : '/';

export default defineConfig({
	site: pagesUrl?.origin,
	base,
	trailingSlash: 'always',
	// Use this folder's tsconfig for every file. Without it, files that the
	// tsconfig leaves out (node_modules) look for one in the parent folder,
	// which belongs to the app and may not be generated yet.
	vite: { tsconfig: fileURLToPath(new URL('./tsconfig.json', import.meta.url)) },
	integrations: [
		// Must come before starlight: base-links has to rewrite links before the
		// links validator reads them, and astro-mermaid has to claim ```mermaid
		// blocks before Starlight's code highlighter does.
		baseLinks({ base }),
		mermaid({ theme: 'neutral', autoTheme: true, enableLog: false }),
		starlight({
			title: product.title,
			description: product.description,
			logo: product.logo,
			favicon: '/favicon.svg',
			lastUpdated: false,
			customCss: ['./src/styles/docs.css'],
			routeMiddleware: './src/route-middleware.ts',
			plugins: [starlightLinksValidator({ errorOnFallbackPages: false })],
			sidebar: [
				{ label: 'Getting started', items: [{ autogenerate: { directory: 'getting-started' } }] },
				{ label: 'Using the product', items: [{ autogenerate: { directory: 'using' } }] },
				{ label: 'Features', items: [{ autogenerate: { directory: 'features' } }] },
				{ label: 'Operations', items: [{ autogenerate: { directory: 'operations' } }] },
				{ label: 'Reference', items: [{ autogenerate: { directory: 'reference' } }] },
			],
		}),
	],
});
