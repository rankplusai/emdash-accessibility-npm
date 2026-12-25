import { definePlugin } from "emdash";
import type { PluginContext, PluginDescriptor } from "emdash";

import { statementFeature } from "../../core/src/admin-statement.ts";
import { adminRoute } from "../../core/src/admin.ts";
import { CATALOG } from "../../core/src/generated/catalog.native.ts";
import { CONFIG_CACHE, configRoute, type Host, TOOLBAR_CACHE, toolbarRoute } from "../../core/src/handlers.ts";
import { setCatalog } from "../../core/src/i18n.ts";
import { loaderScript } from "../../core/src/loader.ts";
import { PLUGIN_ID, PLUGIN_VERSION } from "../../core/src/version.ts";

setCatalog(CATALOG);

const hostOf = (ctx: PluginContext): Host => ({
	settings: ctx.settings,
	kv: ctx.kv,
	pluginId: ctx.plugin.id,
	variant: "native",
	statement: statementFeature,
});

/** The site's name for the statement: its title, else its host name. */
const siteName = ({ site }: PluginContext): string =>
	site.name.trim() || (URL.canParse(site.url) ? new URL(site.url).hostname : "");

/** For `plugins` in the site's astro.config.mjs. */
export function accessibility(): PluginDescriptor {
	return {
		id: PLUGIN_ID,
		version: PLUGIN_VERSION,
		format: "native",
		entrypoint: "@rankplus/emdash-accessibility",
		options: {},
	};
}

/** EmDash calls this by name when the site starts. */
export function createPlugin() {
	return definePlugin({
		id: PLUGIN_ID,
		displayName: "Accessibility+ - Accessibility toolbar by Rank+",
		description: "An accessibility toolbar for the site's visitors, and an accessibility statement generator.",
		version: PLUGIN_VERSION,
		// For page:fragments, the only thing this plugin asks for.
		capabilities: ["hooks.page-fragments:register"],
		hooks: {
			// Reads no setting, so pages stay cacheable: the script asks the config
			// route whether the toolbar is on.
			"page:fragments": ({ page }) =>
				page.path.startsWith("/_emdash/")
					? null
					: { kind: "inline-script", placement: "body:end", code: loaderScript(PLUGIN_ID), key: PLUGIN_ID },
		},
		routes: {
			// Public, because every visitor's page asks for them: the toolbar's
			// settings, and its script and stylesheet.
			config: {
				public: true,
				methods: ["GET"],
				request: { body: "none" },
				cacheControl: CONFIG_CACHE,
				handler: async (ctx) => configRoute(hostOf(ctx), ctx.request.url),
			},
			toolbar: {
				public: true,
				methods: ["GET"],
				request: { body: "none" },
				cacheControl: TOOLBAR_CACHE,
				handler: async (ctx) => toolbarRoute(ctx.request.url),
			},
			// The settings screen.
			admin: {
				permission: "plugins:manage",
				handler: async (ctx) => adminRoute(hostOf(ctx), ctx.input, ctx.ui, siteName(ctx)),
			},
		},
		admin: { pages: [{ path: "/accessibility", label: "Accessibility", icon: "person-arms-spread" }] },
	});
}

export default createPlugin;
