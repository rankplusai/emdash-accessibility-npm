import { defineConfig } from "vitest/config";

// The modules EmDash's Astro integration generates; the runtime imports them.
// Same values as emdashPluginTest() gives a sandboxed plugin's tests.
const generated: Record<string, string> = {
	"virtual:emdash/wait-until": "export const waitUntil = undefined;",
	"virtual:emdash/scheduler": "export const createScheduler = null;",
	"virtual:emdash/rooms": "export const createRoomHost = null;",
	"virtual:emdash/config": "export default {};",
	"virtual:emdash/dialect": 'export { createDialect } from "emdash/db/sqlite"; export const createRequestScopedDb = undefined;',
	"virtual:emdash/env": "export const env = undefined;",
	"virtual:emdash/build": "export const devServer = false;",
	"virtual:emdash/build-time": "export const buildTime = 0;",
	"virtual:emdash/object-cache": "export const createObjectCacheBackend = null;",
};

// This file also stops Vitest from walking up to the workspace config (core tests).
export default defineConfig({
	plugins: [
		{
			name: "emdash-generated-modules",
			resolveId: (id) => (Object.hasOwn(generated, id) ? `\0${id}` : null),
			load: (id) => generated[id.slice(1)] ?? null,
		},
	],
	test: { server: { deps: { inline: [/node_modules\/emdash\//] } } },
});
