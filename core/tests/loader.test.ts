// @vitest-environment happy-dom

// The script on every public page. The first half looks at it alone, with a
// stand-in for the toolbar; the second at what it gives with the real one.

import { describe, expect, it, vi } from "vitest";
import { BUNDLE_VERSION, TOOLBAR_CSS, TOOLBAR_JS } from "../src/generated/bundle";
import { loaderScript, loaderSnippet } from "../src/loader";
import {
	added, answer, delay, fail, fetched, firstLabel, label, listeners, navigate, openPanel, page, panelIsOpen, ran, routes, run,
	settle, site, urls, usePage, widget, widgets,
} from "./page";

const ID = "rankplus-accessibility";
const API = `/_emdash/api/plugins/${ID}/`;
// What EmDash calls the plugin when it is installed from its directory.
const DIRECTORY_ID = "r_rmfdxemgftgxikcq";
const INIT = { credentials: "omit", mode: "same-origin" };

const load = (id = ID) => run(loaderScript(id));
const start = async (id = ID) => {
	load(id);
	await settle();
};
const snapshot = () => document.documentElement.outerHTML;

usePage();

const good = { v: "1", enabled: true, cfg: { lang: "en" } };
/** A toolbar that only notes how it was started. */
const started = vi.fn();
const bundle = { v: "1", css: "a{}", js: "window.RPWAEmdash = { start: window.__started }" };
const both = (config: unknown, toolbar: unknown) => async (url: string) =>
	answer(url.includes("/config") ? config : toolbar);
const standIn = (config: unknown = good) => {
	started.mockReset();
	vi.stubGlobal("__started", started);
	fetched.mockImplementation(both(config, bundle));
};

describe("the five steps", () => {
	it("asks for the settings, loads the toolbar and hands over the first answer", async () => {
		standIn();
		document.documentElement.lang = 'he&x="1"';
		await start();
		expect(fetched.mock.calls).toEqual([
			[`${API}config?lang=he%26x%3D%221%22`, INIT],
			[`${API}toolbar?v=1`, INIT],
		]);
		expect(document.head.innerHTML).toBe('<style id="rpwa-style">a{}</style>');
		expect(ran).toEqual([bundle.js]);
		expect(started).toHaveBeenCalledExactlyOnceWith(good, expect.any(Function));
		expect(listeners).toEqual([]);
	});

	it("asks with an empty language on a page that names none", async () => {
		standIn();
		document.documentElement.removeAttribute("lang");
		await start();
		expect(urls()[0]).toBe(`${API}config?lang=`);
	});

	it("hands over whatever else a later version answers, as it came", async () => {
		const later = { ...good, cfg: { lang: "fr", more: [1] }, extra: { a: 1 } };
		standIn(later);
		document.documentElement.lang = "fr";
		await start();
		expect(started).toHaveBeenCalledExactlyOnceWith(later, expect.any(Function));
		expect(fetched).toHaveBeenCalledTimes(2);
	});

	it("gives a get() that asks this plugin's own address and no other way", async () => {
		standIn();
		await start();
		const get = started.mock.calls[0]![1] as (route: string) => Promise<unknown>;
		fetched.mockClear().mockImplementation(async () => answer({ a: 1 }));
		expect(await get("config?lang=he")).toEqual({ a: 1 });
		expect(fetched.mock.calls).toEqual([[`${API}config?lang=he`, INIT]]);
		fetched.mockImplementation(async () => answer({ a: 1 }, 500));
		expect(await get("x")).toBeUndefined();
		fetched.mockImplementation(() => Promise.reject(new Error("offline")));
		await expect(get("x")).rejects.toThrow("offline");
		vi.stubGlobal("fetch", undefined);
		await expect(get("x")).rejects.toThrow();
	});

	it("does nothing when evaluated again", async () => {
		standIn();
		await start();
		await start();
		expect(fetched).toHaveBeenCalledTimes(2);
		expect(started).toHaveBeenCalledTimes(1);
	});

	it("uses a toolbar that is already on the page", async () => {
		standIn();
		page.RPWAEmdash = { start: started, mount: vi.fn(), unmount: vi.fn() };
		await start();
		expect(urls()).toEqual([`${API}config?lang=en`]);
		expect(started).toHaveBeenCalledExactlyOnceWith(good, expect.any(Function));
		expect(ran).toEqual([]);
		expect(document.getElementById("rpwa-style")).toBeNull();
	});

	it("leaves a style that is already there", async () => {
		standIn();
		document.head.innerHTML = '<style id="rpwa-style">b{}</style>';
		await start();
		expect(document.head.innerHTML).toBe('<style id="rpwa-style">b{}</style>');
		expect(started).toHaveBeenCalledTimes(1);
	});

	it.each([1, true, "x", null])("makes an object of a page mark that is none: %j", async (mark) => {
		standIn();
		page.__rpwaLoader = mark;
		await start();
		expect(started).toHaveBeenCalledTimes(1);
		expect(page.__rpwaLoader).toBeTypeOf("object");
		expect(page.__rpwaLoader).toHaveProperty([ID], 1);
	});
});

describe("the nonce of its own tag", () => {
	/** As in a browser: there is a current script only until the first wait. */
	const startAs = async (current: unknown) => {
		standIn();
		const own = vi.spyOn(document, "currentScript", "get").mockReturnValue(current as HTMLScriptElement);
		load();
		own.mockReturnValue(null);
		await settle();
	};
	const nonces = () => added.map((node) => [node.nodeName, (node as HTMLElement).nonce || ""]);

	it("goes on the style and the script it adds", async () => {
		await startAs({ nonce: "r4nd0m+/=" });
		expect(nonces()).toEqual([["STYLE", "r4nd0m+/="], ["SCRIPT", "r4nd0m+/="]]);
		expect(ran).toEqual([bundle.js]);
		expect(started).toHaveBeenCalledExactlyOnceWith(good, expect.any(Function));
	});

	it.each<[string, unknown]>([
		["there is no current script", null],
		["it has no nonce", {}],
		["it is empty", { nonce: "" }],
		["it is no text", { nonce: { a: 1 } }],
		["it is a number", { nonce: 1 }],
	])("is left out when %s, and all else is as ever", async (_, current) => {
		await startAs(current);
		expect(nonces()).toEqual([["STYLE", ""], ["SCRIPT", ""]]);
		for (const node of added) expect((node as Element).hasAttribute("nonce")).toBe(false);
		expect(document.head.innerHTML).toBe('<style id="rpwa-style">a{}</style>');
		expect(urls()).toEqual([`${API}config?lang=en`, `${API}toolbar?v=1`]);
		expect(ran).toEqual([bundle.js]);
		expect(started).toHaveBeenCalledExactlyOnceWith(good, expect.any(Function));
	});
});

describe("a failure leaves the page as it was", () => {
	it.each<[string, (url: string) => Promise<Response>, number]>([
		["fetch rejects", () => Promise.reject(new Error("offline")), 1],
		["a 404 with an HTML body", async () => new Response("<!doctype html>", { status: 404 }), 1],
		["a 200 with an HTML body", async () => new Response("<!doctype html>"), 1],
		["a 500 with a usable body", async () => answer(good, 500), 1],
		["an empty object", async () => new Response("{}"), 1],
		["null", async () => new Response("null"), 1],
		["null data", both(null, bundle), 1],
		["text", both("enabled", bundle), 1],
		["a list", both([good], bundle), 1],
		["a disabled toolbar", both({ v: "1", enabled: false }, bundle), 1],
		["enabled as text", both({ ...good, enabled: "true" }, bundle), 1],
		["no v", both({ enabled: true, cfg: {} }, bundle), 1],
		["a v that is a number", both({ ...good, v: 1 }, { ...bundle, v: 1 }), 1],
		["a v that is a list", both({ ...good, v: ["1"] }, { ...bundle, v: ["1"] }), 1],
		["a v that is a path", both({ ...good, v: "../x" }, bundle), 1],
		["a v with more of an address", both({ ...good, v: "1&x=1" }, bundle), 1],
		["an empty v", both({ ...good, v: "" }, { ...bundle, v: "" }), 1],
		["a v that is too long", both({ ...good, v: "a".repeat(41) }, bundle), 1],
		["a toolbar that is refused", async (url) => (url.includes("/config") ? answer(good) : answer(bundle, 500)), 2],
		["no toolbar", both(good, null), 2],
		["a toolbar of another version", both(good, { ...bundle, v: "2" }), 2],
		["a toolbar without css", both(good, { v: "1", js: bundle.js }), 2],
		["a toolbar without js", both(good, { v: "1", css: "a{}" }), 2],
		["a toolbar whose js is no text", both(good, { ...bundle, js: { a: 1 } }), 2],
	])("%s", async (_, respond, requests) => {
		standIn();
		fetched.mockImplementation(respond);
		const before = snapshot();
		await start();
		expect(fetched).toHaveBeenCalledTimes(requests);
		expect(snapshot()).toBe(before);
		expect(ran).toEqual([]);
		expect(started).not.toHaveBeenCalled();
	});

	it.each([
		["does not run", ""],
		["has no start()", "window.RPWAEmdash = {}"],
		["throws", "throw new Error('broken')"],
		["throws in start()", "window.RPWAEmdash = { start() { throw new Error('broken') } }"],
		["has a start() whose promise is rejected", "window.RPWAEmdash = { start: async () => { throw new Error('broken') } }"],
		["has a start() whose promise is rejected later", "window.RPWAEmdash = { start: () => new Promise((_, fail) => setTimeout(fail, 0)) }"],
	])("and only the style stays when the toolbar's script %s", async (_, js) => {
		fetched.mockImplementation(both(good, { ...bundle, js }));
		await start();
		expect(document.head.innerHTML).toBe('<style id="rpwa-style">a{}</style>');
	});

	it("when fetch itself is missing or throws", async () => {
		const before = snapshot();
		vi.stubGlobal("fetch", undefined);
		expect(load).not.toThrow();
		vi.stubGlobal("fetch", () => {
			throw new Error("wrapped");
		});
		expect(() => load(DIRECTORY_ID)).not.toThrow();
		await settle();
		expect(snapshot()).toBe(before);
	});

	it("when the page's language cannot be put into an address", async () => {
		document.documentElement.lang = "\ud800";
		expect(load).not.toThrow();
		await settle();
		expect(widgets()).toBe(0);
	});
});

describe("with the real toolbar", () => {
	it("mounts one toolbar in the page's language", async () => {
		document.documentElement.lang = "he";
		await start();
		expect(widgets()).toBe(1);
		expect(label("he")).not.toBe(label("en"));
		expect(firstLabel()).toBe(label("he"));
		expect(document.head.querySelector("style#rpwa-style")?.textContent).toBe(TOOLBAR_CSS);
		expect(ran).toEqual([TOOLBAR_JS]);
		expect(document.querySelector("script")).toBeNull();
		expect(urls()).toEqual([`${API}config?lang=he`, `${API}toolbar?v=${BUNDLE_VERSION}`]);
	});

	it("works under the id of a directory install", async () => {
		await start(DIRECTORY_ID);
		expect(urls()).toEqual([
			`/_emdash/api/plugins/${DIRECTORY_ID}/config?lang=en`,
			`/_emdash/api/plugins/${DIRECTORY_ID}/toolbar?v=${BUNDLE_VERSION}`,
		]);
		expect(widgets()).toBe(1);
	});

	it.each([
		["no cfg", {}],
		["a cfg that is text", { cfg: "x" }],
		["a cfg without texts", { cfg: { lang: "en" } }],
	])("shows nothing for %s", async (_, change) => {
		fetched.mockImplementation(async (url) =>
			url.includes("/config") ? answer({ v: BUNDLE_VERSION, enabled: true, ...change }) : routes(url),
		);
		await start();
		expect(widgets()).toBe(0);
	});

	it("keeps one toolbar and its stylesheet through client-side navigations", async () => {
		await start();
		navigate("en");
		navigate("en");
		await settle();
		expect(widgets()).toBe(1);
		const styles = document.querySelectorAll("#rpwa-style");
		expect(styles).toHaveLength(1);
		expect(styles[0]!.parentElement).toBe(document.head);
		expect(styles[0]!.textContent).toBe(TOOLBAR_CSS);
	});

	it("sends every request to this origin only and without credentials, the language change included", async () => {
		await start();
		navigate("he-IL");
		await settle();
		expect(firstLabel()).toBe(label("he"));
		expect(urls()).toEqual([`${API}config?lang=en`, `${API}toolbar?v=${BUNDLE_VERSION}`, `${API}config?lang=he`]);
		for (const [, init] of fetched.mock.calls) expect(init).toEqual(INIT);
	});

	it.each(["config?lang=en", "toolbar?"])(
		"ends in the new language when the page changes during the first load (held back: %s)",
		async (held) => {
			const release = delay(held);
			await start();
			document.documentElement.lang = "he-IL";
			await release();
			expect(widgets()).toBe(1);
			expect(firstLabel()).toBe(label("he"));
			expect(urls().filter((url) => url.endsWith("config?lang=he"))).toHaveLength(1);
		},
	);

	it("shows the toolbar it has when the page's new language cannot be fetched, and gets it later", async () => {
		const release = delay("config?lang=en");
		await start();
		document.documentElement.lang = "he";
		fail("lang=he");
		await release();
		expect(firstLabel()).toBe(label("en"));
		navigate("he");
		await settle();
		expect(firstLabel()).toBe(label("en"));
		fetched.mockImplementation(routes);
		navigate("he");
		await settle();
		expect(firstLabel()).toBe(label("he"));
	});

	it("does not touch a toolbar that is right when a late answer for another language comes", async () => {
		await start();
		const release = delay("config?lang=he");
		navigate("he");
		await settle();
		navigate("en");
		await settle();
		openPanel();
		const before = widget();
		await release();
		expect(widget()).toBe(before);
		expect(panelIsOpen()).toBe(true);
		expect(firstLabel()).toBe(label("en"));
	});

	it("survives a failed language request, and asks again after the next swap", async () => {
		await start();
		fail("lang=he");
		navigate("he");
		await settle();
		expect(firstLabel()).toBe(label("en"));
		fetched.mockClear().mockImplementation(routes);
		navigate("he");
		await settle();
		expect(urls()).toEqual([`${API}config?lang=he`]);
		expect(firstLabel()).toBe(label("he"));
	});
});

describe("the scripts of both packages on one page", () => {
	const from = (id: string) => (url: string) => url.includes(`/plugins/${id}/`);

	it("a leftover one, whose plugin is gone, does not stop the other", async () => {
		fetched.mockImplementation(async (url) =>
			from(DIRECTORY_ID)(url) ? new Response("{}", { status: 404 }) : routes(url),
		);
		await start(DIRECTORY_ID);
		expect(widgets()).toBe(0);
		await start();
		expect(widgets()).toBe(1);
		expect(urls().filter(from(ID))).toHaveLength(2);
	});

	it.each([
		["at the same time", async () => {}],
		["one after the other", settle],
	])("show one toolbar, loaded %s, and the last one follows the language", async (_, between) => {
		load(DIRECTORY_ID);
		await between();
		await start();
		expect(widgets()).toBe(1);
		expect(document.querySelectorAll("#rpwa-style")).toHaveLength(1);
		for (const id of [ID, DIRECTORY_ID]) expect(urls().filter(from(id))[0]).toContain("/config?");
		fetched.mockClear();
		navigate("he");
		await settle();
		expect(urls()).toEqual([`${API}config?lang=he`]);
		expect(widgets()).toBe(1);
		expect(firstLabel()).toBe(label("he"));
	});

	it("show the answer that arrives last", async () => {
		const release = delay(`/${DIRECTORY_ID}/config`);
		load(DIRECTORY_ID);
		await start();
		expect(widget()!.className).toBe("rpwa-pos-left");
		site.settings = { ...site.settings, position: "right" };
		await release();
		expect(widget()!.className).toBe("rpwa-pos-right");
		expect(widgets()).toBe(1);
	});
});

describe("the text", () => {
	it("is a snippet that names this plugin's address and no other", () => {
		const snippet = loaderSnippet(ID);
		expect(snippet).toContain(`"/_emdash/api/plugins/${ID}/"`);
		expect(snippet).not.toContain("http");
		expect(snippet).toBe(`<script is:inline>\n// Accessibility+ - Accessibility toolbar by Rank+\n${loaderScript(ID)}\n</script>`);
		expect(snippet.match(/<\/script/gi)).toHaveLength(1);
	});

	it("holds nothing that a later version may want to change", () => {
		const script = loaderScript(ID);
		expect(script).not.toMatch(/addEventListener|dispatchEvent|astro|\bcfg\b|mount|strings/);
		expect(script).not.toMatch(/["'](en|he|ar|ru|de)["']/);
	});

	it("is small", () => {
		// A tripwire, not a limit: it is there so that growth is noticed.
		expect(new TextEncoder().encode(loaderScript(ID)).length).toBeLessThanOrEqual(1900);
	});

	it.each(["", "A", "aB", "1a", "-a", "_a", "a.b", "a/b", "a\"b", "a'b", 'a"+alert(1)+"', "</script>", "a b", "a\n"])("refuses the id %j", (id) => {
		expect(() => loaderScript(id)).toThrow();
		expect(() => loaderSnippet(id)).toThrow();
	});
});
