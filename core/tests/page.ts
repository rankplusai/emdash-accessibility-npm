// A page with the plugin's snippet on it: happy-dom, and a stubbed fetch that
// serves what the real routes answer. Used by the loader's tests and by those
// of the released snippets.

import { swapHeadElements } from "@astrojs/runtime/_internal/transitions/swap-functions.js";
import { afterEach, beforeEach, expect, vi } from "vitest";
import { CATALOG } from "../src/generated/catalog.native";
import { configRoute, type Host, toolbarRoute } from "../src/handlers";
import { type Lang, setCatalog, toolbarStrings } from "../src/i18n";
import { DEFAULTS, type Settings } from "../src/settings";

setCatalog(CATALOG);

export const page = window as unknown as {
	__rpwaLoader?: unknown;
	RPWAEmdash?: { start(answer: unknown, get: unknown): void; mount(cfg: unknown): void; unmount(): void };
	RPWAToolbar?: { start(): void; stop(): void };
	RPWACfg?: unknown;
};

/** The site: its settings, and what it was asked. */
export const site = { settings: { ...DEFAULTS, enabled: true } as Settings };
const host: Host = {
	settings: { get: async <T>() => site.settings as T, set: async () => {} },
	kv: { get: async () => null, set: async () => {} },
	pluginId: "any",
	variant: "native",
};

export const answer = (data: unknown, status = 200) => new Response(JSON.stringify({ data }), { status });
export const routes = async (url: string) =>
	answer(url.includes("/config?") ? await configRoute(host, url) : toolbarRoute(url));

export const fetched = vi.fn<(url: string, init?: RequestInit) => Promise<Response>>();
export const urls = () => fetched.mock.calls.map(([url]) => url);

/** Holds back the answers to matching requests until released. */
export function delay(match: string) {
	const waiting: (() => void)[] = [];
	fetched.mockImplementation(async (url) => {
		if (url.includes(match)) await new Promise<void>((done) => waiting.push(done));
		return routes(url);
	});
	return async () => {
		for (const done of waiting.splice(0)) done();
		await settle();
	};
}

/** Lets matching requests fail, as on a lost connection. */
export const fail = (match: string) =>
	fetched.mockImplementation((url) => (url.includes(match) ? Promise.reject(new Error("offline")) : routes(url)));

export const run = (script: string) => void new Function(script)();
export const settle = async () => {
	for (let i = 0; i < 5; i++) await new Promise((done) => setTimeout(done, 0));
};

/** An Astro client-side navigation: its own head swap, a new body, a new language. */
export const navigate = (lang: string) => {
	document.dispatchEvent(new Event("astro:before-swap"));
	document.documentElement.lang = lang;
	swapHeadElements(new DOMParser().parseFromString("<!doctype html><head></head><body></body>", "text/html"));
	document.body.innerHTML = "<main></main>";
	document.dispatchEvent(new Event("astro:after-swap"));
};

export const widget = () => document.querySelector("#rpwa-widget");
export const widgets = () => document.querySelectorAll("#rpwa-widget").length;
/** The first tool's name on the page, and what it is in a language. */
export const firstLabel = () => document.querySelector("#rpwa-widget .rpwa-toggle span")?.textContent;
export const label = (lang: Lang) => toolbarStrings(lang)[CATALOG.msgids.indexOf("Keyboard navigation")];
export const openPanel = () => {
	document.querySelector<HTMLElement>("#rpwaToggleBtn")!.click();
	expect(panelIsOpen()).toBe(true);
};
export const panelIsOpen = () => document.querySelector("#rpwaPanel")?.getAttribute("data-open") === "true";

/** Scripts the page ran: happy-dom does not run them, so this does. */
export const ran: string[] = [];
/** What was added to the head, also when it was taken out again. */
export const added: Node[] = [];
export const listeners: [string, EventListenerOrEventListenerObject][] = [];
const unhandled = vi.fn();
const consoleCalls = vi.fn();
const pageErrors = vi.fn();

/** A new page for every test, on which nothing may be thrown, rejected or logged. */
export function usePage() {
	beforeEach(() => {
		site.settings = { ...DEFAULTS, enabled: true };
		for (const seen of [unhandled, consoleCalls, pageErrors]) seen.mockClear();
		fetched.mockReset().mockImplementation(routes);
		vi.stubGlobal("fetch", fetched);
		ran.length = 0;
		added.length = 0;
		const append = document.head.appendChild.bind(document.head);
		vi.spyOn(document.head, "appendChild").mockImplementation(<T extends Node>(node: T): T => {
			append(node);
			added.push(node);
			if (node instanceof HTMLScriptElement) {
				ran.push(node.text);
				try {
					(0, eval)(node.text);
				} catch {
					// A browser reports it; appendChild() does not throw it.
				}
			}
			return node;
		});
		const listen = document.addEventListener.bind(document);
		vi.spyOn(document, "addEventListener").mockImplementation((type: string, listener: EventListenerOrEventListenerObject) => {
			listeners.push([type, listener]);
			listen(type, listener);
		});
		for (const method of ["log", "info", "warn", "error", "debug"] as const) {
			vi.spyOn(console, method).mockImplementation(consoleCalls);
		}
		process.on("unhandledRejection", unhandled);
		window.addEventListener("error", pageErrors);
		document.documentElement.lang = "en";
		document.head.innerHTML = "";
		document.body.innerHTML = '<main id="content"><p>Page</p></main>';
	});

	afterEach(async () => {
		await settle();
		expect(unhandled).not.toHaveBeenCalled();
		expect(consoleCalls).not.toHaveBeenCalled();
		expect(pageErrors).not.toHaveBeenCalled();
		process.off("unhandledRejection", unhandled);
		window.removeEventListener("error", pageErrors);
		if (typeof page.RPWAEmdash?.unmount === "function") page.RPWAEmdash.unmount();
		for (const [type, listener] of listeners.splice(0)) document.removeEventListener(type, listener);
		delete page.__rpwaLoader;
		delete page.RPWAEmdash;
		delete page.RPWAToolbar;
		delete page.RPWACfg;
		document.documentElement.removeAttribute("style");
		vi.restoreAllMocks();
		vi.unstubAllGlobals();
	});
}
