import adapter from '@sveltejs/adapter-node';
import tailwindcss from '@tailwindcss/vite';
import { sveltekit } from '@sveltejs/kit/vite';
import { defineConfig } from 'vite';

export default defineConfig({
	server: { watch: { usePolling: process.env.CHOKIDAR_USEPOLLING === 'true' } },
	plugins: [
		tailwindcss(),
		sveltekit({
			compilerOptions: {
				// Keep the restored CMS compatible with legacy Svelte components; new UI uses runes.
				runes: ({ filename }) =>
					filename.split(/[/\\]/).includes('node_modules') || /[/\\](?:routes|lib)[/\\]admin[/\\]/.test(filename) ? undefined : true
			},

			adapter: adapter(),
			// Small stylesheets go in the page itself: each one was a render-blocking
			// request before the first paint (a dozen on a tour page). The shared
			// sheet (about 34 KB) stays a cached file.
			inlineStyleThreshold: 8192
		})
	]
});
