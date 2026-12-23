import { defineConfig } from "vitest/config";

// Core tests only; each workspace has its own config. A test that needs a DOM
// starts with `// @vitest-environment happy-dom`.
export default defineConfig({
	test: {
		include: ["core/tests/**/*.test.ts"],
		// Astro's page swap reads import.meta.env, which only Vite provides.
		server: { deps: { inline: ["@astrojs/runtime"] } },
	},
});
