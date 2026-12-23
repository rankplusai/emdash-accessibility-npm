// EmDash's own runtime with the plugin in it, as a site has it.
// @emdash-cms/plugin-test runs sandboxed plugins only.

import type { BlockResponse } from "@emdash-cms/blocks";
import { validateBlockResponse } from "@emdash-cms/blocks/server";
import type { ResolvedPlugin } from "emdash";
import { createDialect } from "emdash/db/sqlite";
import { dispatchPluginApiRequest, EmDashRuntime } from "emdash/internal/plugin-test-runtime";
import { createPublicPageContext } from "emdash/page";

const ADMIN = { id: "admin", email: "admin@example.com", name: null, role: 50, createdAt: "2026-01-01T00:00:00.000Z" };
export const EDITOR = { ...ADMIN, id: "editor", role: 40 };
export const PAGE = "/accessibility";

export async function createHost(plugin: ResolvedPlugin, site: { name?: string; url?: string } = {}) {
	const runtime = await EmDashRuntime.create({
		// The name is the key of the database, so every host has its own.
		config: { database: { entrypoint: crypto.randomUUID(), type: "sqlite", config: { url: ":memory:" } } },
		plugins: [plugin],
		createDialect,
		createStorage: null,
		sandboxEnabled: false,
		sandboxedPluginEntries: [],
		createSandboxRunner: null,
		siteInfo: { name: "Example Site", url: "https://www.example.com", ...site },
	});

	/** A request, through the host's own route policy. */
	const request = (route: string, init: RequestInit = {}, user?: typeof ADMIN) =>
		dispatchPluginApiRequest({
			runtime,
			pluginId: plugin.id,
			path: `/${route.split("?")[0]}`,
			request: new Request(`https://www.example.com/_emdash/api/plugins/${plugin.id}/${route}`, init),
			user,
		});

	const admin = async (interaction: object, locale = "en"): Promise<BlockResponse> => {
		const response = await request(
			"admin",
			{
				method: "POST",
				headers: {
					"Content-Type": "application/json",
					"X-EmDash-Request": "1",
					Cookie: `emdash-locale=${locale}`,
				},
				body: JSON.stringify({ page: PAGE, ...interaction }),
			},
			ADMIN,
		);
		if (!response.ok) throw new Error(`${response.status}: ${await response.text()}`);
		const { data } = (await response.json()) as { data: BlockResponse };
		// EmDash checks a sandboxed plugin's blocks, not a native one's.
		const checked = validateBlockResponse(data, { pluginPagePaths: [PAGE] });
		if (!checked.valid) throw new Error(JSON.stringify(checked.errors));
		return data;
	};

	return {
		runtime,
		request,
		loadPage: (locale?: string) => admin({ type: "page_load" }, locale),
		submit: (action_id: string, values: object, locale?: string) =>
			admin({ type: "form_submit", action_id, values }, locale),
		/** What EmDash's three layout components would be given for a page. */
		fragments: (path: string) =>
			runtime.collectPageFragments(
				createPublicPageContext({ url: new URL(path, "https://www.example.com"), kind: "custom" }),
			),
		dispose: () => runtime.shutdown(),
	};
}
