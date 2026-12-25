import type { BlockResponse, FormBlock, TabBlock } from "@emdash-cms/blocks";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CATALOG } from "../../core/src/generated/catalog.native";
import { CONFIG_CACHE, TOOLBAR_CACHE } from "../../core/src/handlers";
import { loaderScript } from "../../core/src/loader";
import { PLUGIN_ID, PLUGIN_VERSION } from "../../core/src/version";
import pkg from "../package.json";
import { accessibility, createPlugin } from "../src/index";
import { createHost, EDITOR } from "./host";

let host: Awaited<ReturnType<typeof createHost>>;

beforeEach(async () => {
	host = await createHost(createPlugin());
});
afterEach(async () => {
	vi.restoreAllMocks();
	await host.dispose();
});

const data = async (route: string) => ((await (await host.request(route)).json()) as { data: any }).data;
const tabs = (page: BlockResponse) => page.blocks.find((b): b is TabBlock => b.type === "tab")!.panels;
const field = (page: BlockResponse, id: string) =>
	tabs(page)
		.flatMap((panel) => panel.blocks.filter((b): b is FormBlock => b.type === "form"))
		.flatMap((form) => form.fields)
		.find((f) => f.action_id === id) as { initial_value?: any };
const enable = () => host.submit("save_toolbar", { enabled: true });

it("has one id and one version everywhere", () => {
	expect(accessibility()).toMatchObject({
		id: PLUGIN_ID,
		version: PLUGIN_VERSION,
		format: "native",
		entrypoint: pkg.name,
	});
	expect(createPlugin()).toMatchObject({ id: PLUGIN_ID, version: PLUGIN_VERSION });
	expect(pkg.version).toBe(PLUGIN_VERSION);
});

describe("the script on the pages", () => {
	it.each(["/", "/blog/x"])("is added at the end of %s", async (path) => {
		expect(await host.fragments(path)).toEqual([
			{ kind: "inline-script", placement: "body:end", code: loaderScript(PLUGIN_ID), key: PLUGIN_ID },
		]);
	});

	it("is not added to EmDash's own pages", async () => {
		expect(await host.fragments("/_emdash/admin/")).toEqual([]);
	});

	it("is the loader as it is, which cannot close its own tag", async () => {
		const [fragment] = await host.fragments("/");
		const code = fragment?.kind === "inline-script" ? fragment.code : "";
		expect(code).toBe(loaderScript("rankplus-accessibility"));
		// EmDash rewrites every "</" in it; there is none.
		expect(code).not.toContain("</");
	});

	it("needs the one capability the plugin asks for", async () => {
		const plugin = createPlugin();
		expect(plugin.capabilities).toEqual(["hooks.page-fragments:register"]);
		expect(plugin.allowedHosts).toEqual([]);
		vi.spyOn(console, "warn").mockImplementation(() => {});
		const without = await createHost({ ...plugin, capabilities: [] });
		expect(await without.fragments("/")).toEqual([]);
		await without.dispose();
	});

	it("reads no setting, so the page stays cacheable", async () => {
		const before = await host.fragments("/");
		await enable();
		expect(await host.fragments("/")).toEqual(before);
	});
});

describe("the public routes", () => {
	it("are declared so, and the settings screen is not", () => {
		const { routes } = createPlugin();
		expect(Object.keys(routes)).toEqual(["config", "toolbar", "admin"]);
		expect(routes.config).toMatchObject({ public: true, methods: ["GET"], cacheControl: CONFIG_CACHE });
		expect(routes.toolbar).toMatchObject({ public: true, methods: ["GET"], cacheControl: TOOLBAR_CACHE });
		expect(routes.admin).toMatchObject({ permission: "plugins:manage" });
		expect(routes.admin).not.toHaveProperty("public");
	});

	it("say the toolbar is off on a fresh install", async () => {
		expect(await data("config")).toEqual({ v: expect.stringMatching(/^1\.0\.2-[0-9a-f]{8}$/), enabled: false });
	});

	it("give the toolbar's texts in the language asked for, once it is on", async () => {
		await enable();
		expect(await data("config")).toMatchObject({ enabled: true, cfg: { lang: "en" } });
		const { cfg } = await data("config?lang=he");
		expect(cfg.lang).toBe("he");
		const hebrew = CATALOG.wp.he[CATALOG.msgids.indexOf("High contrast")]!;
		expect(hebrew).toMatch(/[א-ת]/);
		expect(JSON.stringify(cfg)).toContain(hebrew);
	});

	it("wrap the answer in data, as the loader reads it, and may be cached", async () => {
		for (const [route, cache] of [
			["config", CONFIG_CACHE],
			["toolbar", TOOLBAR_CACHE],
		] as const) {
			const response = await host.request(route);
			expect(response.status).toBe(200);
			expect(response.headers.get("cache-control")).toBe(cache);
			expect(await response.json()).toMatchObject({ data: { v: expect.any(String) } });
		}
		expect(await data("toolbar")).toMatchObject({
			css: expect.stringContaining("rpwa-"),
			js: expect.stringMatching(/window\.RPWAEmdash=\{start:/),
		});
	});

	it("give the toolbar under its own version's address alone, so that no cache keeps it under another", async () => {
		vi.spyOn(console, "error").mockImplementation(() => {});
		const { v } = await data("config");
		const right = await host.request(`toolbar?v=${v}`);
		expect(right.status).toBe(200);
		expect(right.headers.get("cache-control")).toBe(TOOLBAR_CACHE);
		const other = await host.request("toolbar?v=1.0.2-00000000");
		expect(other.ok).toBe(false);
		expect(other.headers.get("cache-control")).toBe("private, no-store");
		expect(await other.text()).not.toContain("RPWAEmdash");
	});

	it.each(["config", "toolbar"])("refuse a POST: %s", async (route) => {
		const response = await host.request(route, { method: "POST" });
		expect(response.status).toBe(405);
		expect(response.headers.get("allow")).toBe("GET");
	});

	it("are the only ones", async () => {
		expect((await host.request("ping")).status).toBe(404);
	});
});

describe("the settings screen", () => {
	it("is a page of the admin, drawn by EmDash", async () => {
		const { plugins } = await host.runtime.getManifest();
		expect(plugins[PLUGIN_ID]).toMatchObject({
			adminMode: "blocks",
			adminPages: [{ path: "/accessibility", label: "Accessibility", icon: "person-arms-spread" }],
		});
	});

	it.each(["en", "he", "ar", "ru", "de"] as const)("has four tabs in %s", async (locale) => {
		const own = CATALOG.own[locale]!;
		expect(tabs(await host.loadPage(locale)).map((panel) => panel.label)).toEqual([
			own.tab_toolbar,
			own.tab_tools,
			own.tab_statement,
			own.tab_setup,
		]);
	});

	it("names the layout components, and has no snippet to paste", async () => {
		const setup = JSON.stringify(tabs(await host.loadPage()).at(-1));
		for (const name of ["EmDashHead", "EmDashBodyStart", "EmDashBodyEnd"]) expect(setup).toContain(name);
		expect(setup).not.toContain("__rpwaLoader");
		expect(setup).not.toContain('"type":"code"');
	});

	it("writes the statement for the organisation that was saved", async () => {
		const page = await host.submit("save_statement", { org: "Example Org" });
		expect(page.toast).toEqual({ type: "success", message: "Settings saved." });
		expect(field(page, "copy").initial_value).toContain("Example Org is committed");
		expect(field(await host.loadPage(), "copy").initial_value).toContain("Example Org is committed");
	});

	it("uses the site's name without one, or else its host name", async () => {
		expect(field(await host.loadPage(), "copy").initial_value).toMatch(/^Example Site is committed/);
		for (const [url, start] of [
			["https://www.example.com", /^www\.example\.com is committed/],
			["", /^ is committed/],
		] as const) {
			const nameless = await createHost(createPlugin(), { name: " ", url });
			expect(field(await nameless.loadPage(), "copy").initial_value).toMatch(start);
			await nameless.dispose();
		}
	});

	it("is for signed-in people who may manage plugins", async () => {
		const init = { method: "POST", headers: { "X-EmDash-Request": "1" }, body: "{}" };
		expect((await host.request("admin", init)).status).toBe(401);
		expect((await host.request("admin", init, EDITOR)).status).toBe(403);
	});
});

it("contacts nothing", async () => {
	const fetch = vi.spyOn(globalThis, "fetch");
	await enable();
	await data("config");
	await data("toolbar");
	await host.fragments("/");
	expect(fetch).not.toHaveBeenCalled();
});
