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
			// Every stylesheet goes in the page itself: each file was a render-blocking
			// request before the first paint (five on the home page, the shared one
			// ~21 KB compressed), which is what held back the phone speed score.
			inlineStyleThreshold: 200_000
		})
	]
});
