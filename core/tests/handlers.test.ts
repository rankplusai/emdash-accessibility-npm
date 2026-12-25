import { beforeEach, describe, expect, it, vi } from "vitest";
import { BUNDLE_VERSION, TOOLBAR_CSS, TOOLBAR_JS } from "../src/generated/bundle";
import { CATALOG } from "../src/generated/catalog.native";
import { CONFIG_CACHE, configRoute, type Host, TOOLBAR_CACHE, toolbarRoute } from "../src/handlers";
import { setCatalog } from "../src/i18n";
import { DEFAULTS, saveSettings, type Settings } from "../src/settings";

setCatalog(CATALOG);

const MINUTE = 60_000;
const SEEN = "state:loaderSeenAt";

function memoryHost() {
	const stored = new Map<string, unknown>();
	const state = new Map<string, unknown>();
	const writes: [string, unknown][] = [];
	const host: Host = {
		settings: {
			get: async <T>(k: string) => (stored.get(k) ?? null) as T | null,
			set: async (k, v) => void stored.set(k, v),
		},
		kv: {
			get: async <T>(k: string) => (state.get(k) ?? null) as T | null,
			set: async (k, v) => {
				writes.push([k, v]);
				state.set(k, v);
			},
		},
		pluginId: "rankplus-accessibility",
		variant: "native",
	};
	return { host, state, writes };
}

const save = (host: Host, changes: Partial<Settings>) => saveSettings(host.settings, { ...DEFAULTS, ...changes });

async function enabledConfig(url: string) {
	const { host } = memoryHost();
	await save(host, { enabled: true });
	const answer = await configRoute(host, url);
	if (!answer.enabled) throw new Error("expected an enabled answer");
	return answer.cfg;
}

beforeEach(() => vi.useRealTimers());

describe("configRoute", () => {
	it("answers a disabled toolbar without a configuration", async () => {
		const { host } = memoryHost();
		expect(await configRoute(host, "/x")).toEqual({ v: BUNDLE_VERSION, enabled: false });
	});

	it("answers the configuration once enabled", async () => {
		const { host } = memoryHost();
		await save(host, { enabled: true });
		const answer = await configRoute(host, "/_emdash/api/plugins/rankplus-accessibility/config");
		expect(answer).toMatchObject({ v: BUNDLE_VERSION, enabled: true, cfg: { lang: "en", dir: "ltr" } });
	});

	it.each([
		["/config?lang=he-IL", "he", "rtl"],
		["https://site.example/config?lang=AR", "ar", "rtl"],
		["/config?lang=ru", "ru", "ltr"],
		["config?lang=de_AT", "de", "ltr"],
		["?lang=zz", "en", "ltr"],
		["/config", "en", "ltr"],
		["/config?other=he", "en", "ltr"],
		["/config?lang=%E0%A4%A", "en", "ltr"],
		["http://[?lang=he", "en", "ltr"],
		["", "en", "ltr"],
	])("reads the language of %j as %s", async (url, lang, dir) => {
		expect(await enabledConfig(url)).toMatchObject({ lang, dir });
	});

	it("never carries the toolbar's code", async () => {
		const answer = JSON.stringify(await enabledConfig("/config"));
		expect(answer).not.toContain(JSON.stringify(TOOLBAR_JS).slice(1, -1));
		expect(answer).not.toContain(TOOLBAR_JS.slice(0, 40));
	});

	it("keeps the statement's details on the server", async () => {
		const { host } = memoryHost();
		await save(host, {
			enabled: true,
			statement: { org: "Zebra Org 71", email: "zebra71@example.com", phone: "071-7171717", region: "il", lang: "he" },
		});
		const answer = JSON.stringify(await configRoute(host, "/config"));
		expect(answer).not.toMatch(/Zebra|zebra71|7171717|"region"|"statement"/);
	});

	it("notes that the loader was seen, enabled or not, at most once per ten minutes", async () => {
		vi.useFakeTimers({ now: 1_800_000_000_000 });
		const { host, writes } = memoryHost();
		await configRoute(host, "/config");
		vi.advanceTimersByTime(MINUTE);
		await configRoute(host, "/config");
		expect(writes).toEqual([[SEEN, 1_800_000_000_000]]);
		vi.advanceTimersByTime(9 * MINUTE);
		await configRoute(host, "/config");
		expect(writes).toEqual([[SEEN, 1_800_000_000_000], [SEEN, 1_800_000_000_000 + 10 * MINUTE]]);
	});

	it.each(["yesterday", Number.NaN, Number.POSITIVE_INFINITY, {}])("counts a stored %j as never seen", async (junk) => {
		const { host, state, writes } = memoryHost();
		state.set(SEEN, junk);
		await configRoute(host, "/config");
		expect(writes).toHaveLength(1);
	});

	it.each(["get", "set"] as const)("answers normally when kv.%s fails", async (method) => {
		const { host } = memoryHost();
		await save(host, { enabled: true });
		host.kv[method] = () => Promise.reject(new Error("kv is down"));
		expect(await configRoute(host, "/config")).toMatchObject({ enabled: true });
	});

	it("keeps the storage's own error out of the answer", async () => {
		const { host } = memoryHost();
		const cause = new Error("no such table: _options at db.internal:5432");
		host.settings.get = () => Promise.reject(cause);
		const error = await configRoute(host, "/config").then(() => null, (e: unknown) => e as Error);
		expect(error?.message).toBe("Rank+ accessibility: the settings could not be read");
		expect(error?.cause).toBe(cause);
	});
});

describe("toolbarRoute", () => {
	const built = { v: BUNDLE_VERSION, css: TOOLBAR_CSS, js: TOOLBAR_JS };

	it.each([
		`/_emdash/api/plugins/rankplus-accessibility/toolbar?v=${BUNDLE_VERSION}`,
		`https://site.example/toolbar?v=${BUNDLE_VERSION}`,
		"/toolbar",
		"/toolbar?other=1",
		"",
		"http://[?v=x",
	])("returns the built strings for %j", (url) => {
		expect(toolbarRoute(url)).toEqual(built);
	});

	it.each(["/toolbar?v=x", "/toolbar?v=", "/toolbar?v=1.0.0-00000000", `/toolbar?v=${BUNDLE_VERSION}x`, "/toolbar?v=%E0%A4%A"])(
		"refuses another version's address, which must never hold this one: %j",
		(url) => {
			expect(() => toolbarRoute(url)).toThrow(/version/);
		},
	);

	it("does not change with the settings", async () => {
		const { host } = memoryHost();
		await save(host, { enabled: true, statement: { ...DEFAULTS.statement, org: "</script><b>" } });
		await configRoute(host, "/config");
		expect(toolbarRoute("/toolbar")).toEqual(built);
	});

	it("comes with its cache headers", () => {
		expect(CONFIG_CACHE).toBe("public, max-age=60");
		expect(TOOLBAR_CACHE).toBe("public, max-age=86400");
	});
});
