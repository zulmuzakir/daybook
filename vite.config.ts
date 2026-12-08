import tailwindcss from '@tailwindcss/vite';
import adapter from '@sveltejs/adapter-cloudflare';
import { sveltekit } from '@sveltejs/kit/vite';
import { paraglideVitePlugin } from '@inlang/paraglide-js';
import { loadEnv } from 'vite';
import { defineConfig } from 'vitest/config';

function resolveDevPort(): number {
	const env = loadEnv(
		process.env.NODE_ENV === 'production' ? 'production' : 'development',
		process.cwd(),
		''
	);
	const explicit = Number(process.env.PORT || env.PORT);
	if (Number.isInteger(explicit) && explicit > 0) return explicit;
	try {
		const fromOrigin = Number(new URL(process.env.ORIGIN || env.ORIGIN || '').port);
		if (Number.isInteger(fromOrigin) && fromOrigin > 0) return fromOrigin;
	} catch {
		// Fall back to Vite's default port when ORIGIN is unset or invalid.
	}
	return 5173;
}

export default defineConfig({
	server: { port: resolveDevPort() },
	optimizeDeps: { include: ['read-excel-file/browser'] },
	plugins: [
		tailwindcss(),
		sveltekit({
			compilerOptions: {
				// Force runes mode for the project, except for libraries. Can be removed in svelte 6.
				runes: ({ filename }) =>
					filename.split(/[/\\]/).includes('node_modules') ? undefined : true
			},
			// SvelteKit adds the header per page with a nonce (dynamic) or hash (prerendered), so this
			// cannot live in _headers: that file only covers static assets, not Worker-rendered HTML.
			csp: {
				mode: 'auto',
				directives: {
					'script-src': ['self'],
					// Tailwind and mode-watcher emit inline styles.
					'style-src': ['self', 'unsafe-inline'],
					// Google avatars are served from lh3.googleusercontent.com.
					'img-src': ['self', 'data:', 'https:'],
					'font-src': ['self'],
					'connect-src': ['self'],
					// read-excel-file parses in a Web Worker created from a blob: URL.
					'worker-src': ['self', 'blob:'],
					'frame-ancestors': ['none'],
					'object-src': ['none'],
					'base-uri': ['self'],
					'form-action': ['self', 'https://accounts.google.com']
				}
			},
			adapter: adapter()
		}),
		paraglideVitePlugin({
			project: './project.inlang',
			outdir: './src/lib/paraglide',
			strategy: ['cookie', 'baseLocale'],
			emitTsDeclarations: true
		})
	],
	test: {
		expect: { requireAssertions: true },
		passWithNoTests: true,
		projects: [
			{
				extends: './vite.config.ts',
				test: {
					name: 'server',
					environment: 'node',
					include: ['src/**/*.{test,spec}.{js,ts}'],
					exclude: ['src/**/*.svelte.{test,spec}.{js,ts}']
				}
			}
		]
	}
});
