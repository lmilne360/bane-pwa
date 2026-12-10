import { sveltekit } from '@sveltejs/kit/vite';
import { defineConfig } from 'vitest/config';

// Kept separate from vite.config.ts so tests don't load the PWA plugin. The
// SvelteKit plugin compiles `.svelte.ts` runes and resolves `$lib`.
export default defineConfig({
	plugins: [sveltekit()],
	resolve: {
		// Use Svelte's client runtime so runes behave as they do in the browser.
		conditions: ['browser']
	},
	test: {
		include: ['src/**/*.test.ts'],
		environment: 'node'
	}
});
