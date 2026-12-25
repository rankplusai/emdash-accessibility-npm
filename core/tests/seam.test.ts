// @vitest-environment happy-dom
/// <reference types="node" />

// The WordPress toolbar script must be able to stop and start again, because
// an EmDash site can replace the page without loading a new one.

import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { WORDPRESS_FILES } from "../scripts/wordpress-files";

const SCRIPT = readFileSync(resolve(WORDPRESS_FILES, "assets/js/rpwa-widget.js"), "utf8");
const STATE_KEY = "rpwa_acc_state_v1";

interface Toolbar {
	start(): void;
	stop(): void;
}
const page = window as unknown as {
	RPWACfg?: unknown;
	RPWAToolbar: Toolbar;
	SpeechRecognition?: unknown;
};

const toggle = (feature: string) =>
	`<button type="button" class="rpwa-toggle" data-feature="${feature}" aria-pressed="false"><span>${feature}</span></button>`;

const FIXTURE = `
	<a class="rpwa-skip-link" href="#content">Skip</a>
	<svg id="rpwa-filter-defs"></svg>
	<main id="content"><h1>Title</h1><p id="text">Some page text to work with</p><input id="field" type="text"></main>
	<div id="rpwa-widget">
		<button id="rpwaToggleBtn" type="button" aria-expanded="false">Open</button>
		<div id="rpwaPanel" role="dialog" aria-modal="false" inert>
			<button id="rpwaCloseBtn" type="button">Close</button>
			${["highlightLinks", "readingFocus", "stopAnimations", "bionicReading", "magnifier", "smartNav", "virtualKeyboard", "voiceCommands"].map(toggle).join("")}
			<button type="button" class="rpwa-radio" data-group="contrast" data-value="dark" aria-pressed="false"><span>Dark</span></button>
			<div class="rpwa-scale-row">
				<button type="button" class="rpwa-btn" data-action="fontSize" data-value="increase">+</button>
				<button type="button" class="rpwa-btn" data-action="fontSize" data-value="reset" aria-label="Reset">100%</button>
			</div>
			<button id="rpwaResetAll" type="button">Reset</button>
			<button id="rpwaDisableBtn" type="button">Turn off</button>
		</div>
	</div>`;

const $ = (selector: string) => {
	const el = document.querySelector<HTMLElement>(selector);
	if (!el) throw new Error(`missing ${selector}`);
	return el;
};
const tile = (feature: string) => $(`.rpwa-toggle[data-feature="${feature}"]`);
const load = () => (0, eval)(SCRIPT);
const wait = (ms: number) => new Promise((done) => setTimeout(done, ms));
const pageClasses = () =>
	`${document.documentElement.className} ${document.body.className}`;

/** Records what is still attached to `target`, the way the browser counts it. */
function trackListeners(target: Document | Window) {
	const live: { type: string; fn: unknown; capture: boolean }[] = [];
	const captureOf = (o: unknown) =>
		typeof o === "boolean" ? o : !!(o as AddEventListenerOptions)?.capture;
	const find = (type: string, fn: unknown, capture: boolean) =>
		live.findIndex(
			(l) => l.type === type && l.fn === fn && l.capture === capture,
		);
	const add = target.addEventListener.bind(target) as (...a: unknown[]) => void;
	const remove = target.removeEventListener.bind(target) as (
		...a: unknown[]
	) => void;
	let added = 0;
	vi.spyOn(target as Document, "addEventListener").mockImplementation(((
		type: string,
		fn: unknown,
		options: unknown,
	) => {
		added++;
		if (find(type, fn, captureOf(options)) === -1)
			live.push({ type, fn, capture: captureOf(options) });
		add(type, fn, options);
	}) as never);
	vi.spyOn(target as Document, "removeEventListener").mockImplementation(((
		type: string,
		fn: unknown,
		options: unknown,
	) => {
		const at = find(type, fn, captureOf(options));
		if (at !== -1) live.splice(at, 1);
		remove(type, fn, options);
	}) as never);
	return { live, added: () => added };
}

const optOut = (on: boolean) => {
	document.cookie = `rpwa_acc_off=${on ? "1" : ""};path=/;max-age=${on ? 3600 : 0}`;
};

beforeEach(() => {
	localStorage.clear();
	optOut(false);
	document.documentElement.className = "";
	document.body.className = "";
	document.body.innerHTML = FIXTURE;
	page.RPWACfg = { position: "left", speechLang: "auto", i18n: { on: "On", off: "Off", reenable: "Re-enable" } };
});

afterEach(() => {
	page.RPWAToolbar?.stop();
	vi.restoreAllMocks();
	delete (window as Partial<typeof page>).RPWAToolbar;
	delete page.SpeechRecognition;
});

describe("toolbar script start/stop", () => {
	it("starts itself when the configuration is there as it loads", () => {
		load();
		expect(typeof page.RPWAToolbar.start).toBe("function");
		expect(typeof page.RPWAToolbar.stop).toBe("function");
		tile("highlightLinks").click();
		expect(document.body.classList.contains("rpwa-highlight-links")).toBe(true);
	});

	it("leaves a page without the configuration alone until start()", () => {
		const cfg = page.RPWACfg;
		delete page.RPWACfg;
		const doc = trackListeners(document);
		const win = trackListeners(window);
		const before = document.body.innerHTML;
		load();
		page.RPWAToolbar.start();
		page.RPWAToolbar.stop();
		expect(document.body.innerHTML).toBe(before);
		expect(doc.added() + win.added()).toBe(0);

		page.RPWACfg = cfg;
		page.RPWAToolbar.start();
		tile("highlightLinks").click();
		expect(document.body.classList.contains("rpwa-highlight-links")).toBe(true);
	});

	it("does nothing when the toolbar markup is missing, and can start later", () => {
		document.body.innerHTML = "<main></main>";
		const doc = trackListeners(document);
		load();
		expect(() => page.RPWAToolbar.start()).not.toThrow();
		expect(document.body.innerHTML).toBe("<main></main>");
		expect(doc.added()).toBe(0);

		document.body.innerHTML = FIXTURE;
		page.RPWAToolbar.start();
		$("#rpwaToggleBtn").click();
		expect($("#rpwaPanel").getAttribute("data-open")).toBe("true");
	});

	it("stop() clears the page and keeps the saved choices", () => {
		load();
		tile("highlightLinks").click();
		page.RPWAToolbar.stop();
		expect(pageClasses()).not.toContain("rpwa-");
		const saved = JSON.parse(localStorage.getItem(STATE_KEY) ?? "{}");
		expect(saved.flags.highlightLinks).toBe(true);
		expect(document.cookie).not.toContain("rpwa_acc_off=1");
	});

	it("stop() shuts every running tool down and removes what the script added", async () => {
		const recognition = { start: vi.fn(), stop: vi.fn(), onresult: null as unknown };
		page.SpeechRecognition = function () {
			return recognition;
		};
		const observing = vi.spyOn(MutationObserver.prototype, "observe");
		const disconnected = vi.spyOn(MutationObserver.prototype, "disconnect");
		const doc = trackListeners(document);
		const win = trackListeners(window);
		const text = $("main").innerHTML;
		load();
		for (const f of ["highlightLinks", "readingFocus", "stopAnimations", "bionicReading", "magnifier", "smartNav", "virtualKeyboard", "voiceCommands"])
			tile(f).click();
		$('.rpwa-radio[data-value="dark"]').click();
		$('.rpwa-btn[data-action="fontSize"][data-value="increase"]').click();
		$("#rpwaToggleBtn").click();
		await wait(80);
		expect(new Set(observing.mock.contexts).size).toBe(3);
		expect(recognition.start).toHaveBeenCalled();
		expect(document.querySelector("#rpwa-magnifier")).not.toBeNull();
		expect(doc.live.length).toBeGreaterThan(5);
		expect(win.live.length).toBeGreaterThan(1);

		page.RPWAToolbar.stop();

		expect(doc.live).toEqual([]);
		expect(win.live).toEqual([]);
		for (const observer of observing.mock.contexts)
			expect(disconnected.mock.contexts).toContain(observer);
		expect(recognition.stop).toHaveBeenCalled();
		expect(recognition.onresult).toBeNull();
		expect(pageClasses()).not.toContain("rpwa-");
		expect($("main").innerHTML).toBe(text);
		expect(
			Array.from(document.body.children, (el) => el.id || el.className),
		).toEqual(["rpwa-skip-link", "rpwa-filter-defs", "content", "rpwa-widget"]);
		expect($("#rpwaPanel").hasAttribute("data-open")).toBe(false);
		expect($("#rpwaPanel").hasAttribute("inert")).toBe(true);
		expect(document.querySelectorAll('[aria-pressed="true"]')).toHaveLength(0);
	});

	it("stop() cancels what was waiting to run", async () => {
		load();
		const opener = document.createElement("a");
		opener.href = "#rpwa-accessibility";
		$("main").append(opener);
		tile("magnifier").click();
		opener.click();
		page.RPWAToolbar.stop();
		const after = document.body.innerHTML;
		await wait(80);
		expect($("#rpwaPanel").hasAttribute("data-open")).toBe(false);
		expect(document.body.innerHTML).toBe(after);
	});

	it("start() works again on a replaced page", () => {
		load();
		tile("highlightLinks").click();
		page.RPWAToolbar.stop();
		document.body.innerHTML = FIXTURE;
		page.RPWAToolbar.start();
		expect(tile("highlightLinks").getAttribute("aria-pressed")).toBe("true");
		expect(document.body.classList.contains("rpwa-highlight-links")).toBe(true);
		tile("highlightLinks").click();
		expect(document.body.classList.contains("rpwa-highlight-links")).toBe(false);
	});

	it("start() works again on the same page, one action per click", () => {
		load();
		page.RPWAToolbar.stop();
		$("#rpwaToggleBtn").click();
		expect($("#rpwaPanel").hasAttribute("data-open")).toBe(false);
		page.RPWAToolbar.start();
		$("#rpwaToggleBtn").click();
		expect($("#rpwaPanel").getAttribute("data-open")).toBe("true");
		tile("highlightLinks").click();
		expect(document.body.classList.contains("rpwa-highlight-links")).toBe(true);
	});

	it("start() while started, and stop() while stopped, do nothing", () => {
		const doc = trackListeners(document);
		const win = trackListeners(window);
		load();
		const count = doc.added() + win.added();
		expect(count).toBeGreaterThan(0);
		page.RPWAToolbar.start();
		expect(doc.added() + win.added()).toBe(count);
		page.RPWAToolbar.stop();
		expect(() => page.RPWAToolbar.stop()).not.toThrow();
	});

	it("opted-out visitor: stop() removes the pill and its listener, not the cookie", () => {
		optOut(true);
		const doc = trackListeners(document);
		load();
		expect(document.querySelector("#rpwa-widget")).toBeNull();
		expect($("#rpwa-reenable").textContent).toBe("Re-enable");
		expect(doc.live).toHaveLength(1);

		page.RPWAToolbar.stop();
		expect(document.querySelector("#rpwa-reenable")).toBeNull();
		expect(doc.live).toEqual([]);
		expect(document.cookie).toContain("rpwa_acc_off=1");

		document.body.innerHTML = FIXTURE;
		page.RPWAToolbar.start();
		expect(document.querySelector("#rpwa-widget")).toBeNull();
		expect(document.querySelectorAll("#rpwa-reenable")).toHaveLength(1);
	});

	it("never takes page content for the pill", () => {
		const planted = () => document.querySelector('a[href="https://elsewhere.example/"]')!;
		const plant = '<a id="rpwa-reenable" class="rpwa-active" href="https://elsewhere.example/">Re-enable</a>';
		const onlyOurs = () => {
			expect(document.querySelectorAll("#rpwa-reenable")).toHaveLength(1);
			expect($("#rpwa-reenable")).not.toBe(planted());
			expect($("#rpwa-reenable").getAttribute("href")).toBe("#");
		};
		vi.stubGlobal("confirm", () => true);
		document.body.insertAdjacentHTML("afterbegin", plant);
		load();
		// Not while the toolbar is on either: the stylesheet goes by the id.
		expect(document.querySelector("#rpwa-reenable")).toBeNull();
		planted().id = "rpwa-reenable";
		$("#rpwaDisableBtn").click();
		onlyOurs();
		page.RPWAToolbar.stop();
		expect(document.querySelector("#rpwa-reenable")).toBeNull();
		expect(planted()).not.toBeNull();
		vi.unstubAllGlobals();

		// A visitor who turned it off on an earlier page.
		planted().id = "rpwa-reenable";
		page.RPWAToolbar.start();
		onlyOurs();
	});

	it("turned off by the visitor: stop() removes the pill too", () => {
		vi.stubGlobal("confirm", () => true);
		const doc = trackListeners(document);
		load();
		$("#rpwaDisableBtn").click();
		expect(document.cookie).toContain("rpwa_acc_off=1");
		expect(document.querySelector("#rpwa-reenable")).not.toBeNull();
		page.RPWAToolbar.stop();
		expect(document.querySelector("#rpwa-reenable")).toBeNull();
		expect(doc.live).toEqual([]);
		vi.unstubAllGlobals();
	});
});
