// @vitest-environment happy-dom
/// <reference types="node" />

// The shell builds in the browser the markup the WordPress plugin prints in
// PHP. The fixtures are that plugin's own output.

import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { buildConfig, type ToolbarConfig } from "../src/config";
import { TOOLBAR_JS } from "../src/generated/bundle";
import { CATALOG } from "../src/generated/catalog.native";
import { FEATURE_KEYS } from "../src/generated/constants";
import { type Lang, setCatalog, toolbarStrings } from "../src/i18n";
import { DEFAULTS } from "../src/settings";

const render = JSON.parse(
	readFileSync(resolve(import.meta.dirname, "../wp-render.json"), "utf8"),
) as { template: string; skipLink: string; msgids: string[]; fixtures: { markup: Record<string, string> } };
const MARKUP = render.fixtures.markup;
const STATEMENT = "https://example.com/accessibility-statement/";

setCatalog(CATALOG);

const page = window as unknown as {
	RPWAEmdash?: { start(answer: unknown, get: unknown): void; mount(cfg: unknown): void; unmount(): void };
	RPWAToolbar?: { start(): void; stop(): void };
	RPWACfg?: Record<string, unknown>;
};
const evaluate = () => (0, eval)(TOOLBAR_JS);
const mount = (cfg: unknown) => page.RPWAEmdash!.mount(cfg);
const unmount = () => page.RPWAEmdash!.unmount();

const config = (changes: Partial<ToolbarConfig> = {}, lang: Lang = "en"): ToolbarConfig => ({
	...buildConfig({ ...DEFAULTS, statementUrl: STATEMENT }, lang),
	...changes,
});
const all = (selector: string) => [...document.querySelectorAll<HTMLElement>(selector)];
const one = (selector: string) => {
	const found = all(selector);
	expect(found, selector).toHaveLength(1);
	return found[0]!;
};
const token = (msgid: string) => {
	const n = render.msgids.indexOf(msgid);
	if (n < 0) throw new Error(`no msgid ${msgid}`);
	return n;
};
const withString = (msgid: string, text: string) => {
	const strings = toolbarStrings("en");
	strings[token(msgid)] = text;
	return config({ strings });
};
const optOut = (on: boolean) => {
	document.cookie = `rpwa_acc_off=${on ? "1" : ""};path=/;max-age=${on ? 3600 : 0}`;
};
/** What Astro's client router does to the document, between its two events. */
const swap = (lang = "en") => {
	document.dispatchEvent(new Event("astro:before-swap"));
	const between = all('[id^="rpwa"], .rpwa-skip-link').length;
	document.documentElement.removeAttribute("style");
	document.documentElement.lang = lang;
	document.body.innerHTML = '<main id="content"><p>Next page</p></main>';
	document.dispatchEvent(new Event("astro:after-swap"));
	return between;
};

/** One line per element: tag#id.classes[attributes]{own text}. */
function outline(el: Element, depth = 0): string[] {
	const attrs = [...el.attributes]
		.filter((a) => /^(data-|aria-)|^(href|title|dir|role|type|target|rel|inert|open|d|values|viewBox)$/.test(a.name))
		.map((a) => `${a.name}=${a.value}`)
		.sort();
	const text = [...el.childNodes].map((n) => (n.nodeType === 3 ? n.nodeValue : n.nodeType === 1 ? "|" : "")).join("");
	const classes = [...el.classList].map((c) => `.${c}`).join("");
	const line = `${"  ".repeat(depth)}${el.tagName.toLowerCase()}#${el.id}${classes}[${attrs.join(" ")}]{${text.replace(/\s+/g, " ").replace(/ ?\| ?/g, "|").trim()}}`;
	return [line, ...[...el.children].flatMap((child) => outline(child, depth + 1))];
}
const mounted = () => [...outline(one("#rpwa-filter-defs")), ...outline(one("#rpwa-widget"))];
function expected(name: string) {
	const box = document.createElement("template");
	box.innerHTML = MARKUP[name]!;
	return [...box.content.children].flatMap((el) => outline(el));
}
/** Mounts without running the toolbar script, which adds states to the markup it finds. */
const mountMarkup = (cfg: unknown) => {
	vi.spyOn(page.RPWAToolbar!, "start").mockImplementation(() => {});
	mount(cfg);
};

beforeEach(() => {
	optOut(false);
	localStorage.clear();
	document.documentElement.removeAttribute("style");
	document.documentElement.lang = "en";
	document.body.innerHTML = '<main id="content"><p>Page</p></main>';
	if (!page.RPWAEmdash) evaluate();
});
afterEach(() => {
	page.RPWAEmdash?.unmount();
	vi.restoreAllMocks();
});

describe("evaluation", () => {
	it("adds only its own names to window and mounts nothing", () => {
		page.RPWAEmdash!.unmount();
		delete page.RPWAEmdash;
		delete page.RPWAToolbar;
		delete page.RPWACfg;
		const before = Object.keys(window);
		const added = () => Object.keys(window).filter((key) => !before.includes(key)).sort();
		evaluate();
		expect(added()).toEqual(["RPWAEmdash", "RPWAToolbar"]);
		expect(all('[id^="rpwa"]')).toHaveLength(0);
		mount(config());
		expect(added()).toEqual(["RPWACfg", "RPWAEmdash", "RPWAToolbar"]);
	});

	it("does nothing the second time", () => {
		const { RPWAEmdash, RPWAToolbar } = page;
		mount(config());
		evaluate();
		expect(page.RPWAEmdash).toBe(RPWAEmdash);
		expect(page.RPWAToolbar).toBe(RPWAToolbar);
		mount(config());
		one("#rpwa-widget");
	});
});

describe("markup", () => {
	it("parses exactly the WordPress template, whitespace between tags aside", () => {
		const parsed: string[] = [];
		const create = document.createElement.bind(document);
		vi.spyOn(document, "createElement").mockImplementation(((tag: string) => {
			const el = create(tag);
			if (tag !== "template") return el;
			const proxy = { content: (el as HTMLTemplateElement).content };
			Object.defineProperty(proxy, "innerHTML", {
				set(html: string) {
					parsed.push(html);
					(el as HTMLTemplateElement).innerHTML = html;
				},
			});
			return proxy;
		}) as never);
		mount(config());
		expect(parsed).toEqual([render.skipLink + render.template.trim().replace(/>\s+</g, "><")]);
	});

	const features = Object.values(FEATURE_KEYS).flat() as string[];
	const changes: Record<string, Partial<ToolbarConfig>> = {
		all: {},
		nocredit: { credit: false },
		nostatement: { statementUrl: "" },
		right: { position: "right" },
	};
	for (const key of features) changes[`off:${key}`] = { off: [key] };

	it("covers every fixture", () => {
		expect(Object.keys(changes).sort()).toEqual(Object.keys(MARKUP).sort());
		expect(Object.keys(MARKUP)).toHaveLength(35);
	});

	it.each(Object.keys(MARKUP))("equals the WordPress plugin's: %s", (name) => {
		mountMarkup(config(changes[name]));
		expect(mounted()).toEqual(expected(name));
		expect(document.body.innerHTML).not.toMatch(/%%|\{\{/);
	});

	it("puts the skip link first in body and the toolbar last", () => {
		mount(config());
		expect(document.body.firstElementChild!.outerHTML).toBe(
			`<a class="rpwa-skip-link" href="#content" lang="en">${toolbarStrings("en")[token("Skip to content")]}</a>`,
		);
		const ids = [...document.body.children].map((el) => el.id);
		expect(ids.indexOf("rpwa-filter-defs")).toBeGreaterThan(ids.indexOf("content"));
		expect(ids.indexOf("rpwa-widget")).toBeGreaterThan(ids.indexOf("content"));
	});

	it("drops a section left with no control", () => {
		mount(config({ off: [...FEATURE_KEYS.navigation] }));
		expect(all("#rpwaSectionNavigation")).toHaveLength(0);
		expect(all(".rpwa-section")).toHaveLength(2);
	});

	it("leaves out what the settings switch off", () => {
		const s = { ...DEFAULTS, credit: false, features: { ...DEFAULTS.features, magnifier: false, contrast_low_sat: false } };
		expect(buildConfig(s, "en").off).toEqual(["contrast_low_sat", "magnifier"]);
		mount(buildConfig(s, "en"));
		expect(all('[data-feature="magnifier"], [data-value="low-sat"], .rpwa-attribution')).toHaveLength(0);
		expect(all(".rpwa-footer-links > a")).toHaveLength(0);
	});
});

describe("voice commands and the page's microphone policy", () => {
	const VOICE = '[data-feature="voiceCommands"]';
	const doc = document as unknown as Record<string, unknown>;
	const policy = (allowsFeature: (name: string) => boolean) => ({ allowsFeature });
	afterEach(() => {
		delete doc.permissionsPolicy;
		delete doc.featurePolicy;
	});

	it.each(["permissionsPolicy", "featurePolicy"])("leaves the control out where %s forbids the microphone", (name) => {
		doc[name] = policy((feature) => feature !== "microphone");
		mount(config());
		one("#rpwa-widget");
		expect(all(VOICE)).toHaveLength(0);
		one('.rpwa-toggle[data-feature="textReader"]');
	});

	it("asks again on every mount", () => {
		doc.featurePolicy = policy(() => false);
		mount(config());
		expect(all(VOICE)).toHaveLength(0);
		doc.featurePolicy = policy(() => true);
		swap();
		one(VOICE);
	});

	it.each<[string, unknown]>([
		["allows it", policy(() => true)],
		["cannot be asked", undefined],
		["is another object", {}],
		["throws", policy(() => { throw new Error("no"); })],
	])("shows it where the policy %s, unless the owner switched it off", (_, value) => {
		doc.featurePolicy = value;
		mount(config());
		one(VOICE);
		unmount();
		mount(config({ off: ["voice_commands"] }));
		expect(all(VOICE)).toHaveLength(0);
	});
});

describe("the toolbar's own language", () => {
	it.each([
		["fr", "en"],
		["he", "he"],
		["en", "en"],
		["ar", "ar"],
	] as const)("on a page in %s the toolbar and the skip link say lang=%s", (pageLang, lang) => {
		document.documentElement.lang = pageLang;
		mount(config({}, lang));
		expect(one("#rpwa-widget").getAttribute("lang")).toBe(lang);
		expect(one(".rpwa-skip-link").getAttribute("lang")).toBe(lang);
	});

	it.each(["fr", "", 'x" onclick="', undefined])("they say none for %j", (lang) => {
		mount(config({ lang: lang as never }));
		expect(one("#rpwa-widget").hasAttribute("lang")).toBe(false);
		expect(one(".rpwa-skip-link").hasAttribute("lang")).toBe(false);
	});
});

describe("texts", () => {
	it("is right to left in Hebrew, with the Hebrew texts", () => {
		mount(config({}, "he"));
		expect(one("#rpwa-widget").getAttribute("dir")).toBe("rtl");
		expect(all(".rpwa-toggle")[0]!.textContent).toBe(toolbarStrings("he")[token("Keyboard navigation")]);
	});

	it.each(["he", "ar"] as const)("fills the slot of a string wherever it stands (%s)", (lang) => {
		mountMarkup(config({}, lang));
		const strings = toolbarStrings(lang);
		const spacing = strings[token("Line spacing")]!;
		for (const [value, msgid] of [["decrease", "Decrease %s"], ["reset", "Reset %s"], ["increase", "Increase %s"]] as const) {
			expect(one(`[data-scale="lineSpacing"][data-value="${value}"]`).getAttribute("aria-label")).toBe(
				strings[token(msgid)]!.replace("%s", spacing),
			);
		}
		const credit = strings.find((s, n) => /^Powered by %s/.test(render.msgids[n]!))!;
		expect(one(".rpwa-attribution").textContent!.trim()).toBe(credit.replace("%s", "Rank+"));
	});

	it("fills a %s in the middle of a string, in an attribute and before an element", () => {
		const strings = toolbarStrings("en");
		strings[token("Decrease %s")] = "הקטנת %s בעמוד $&";
		strings[strings.findIndex((s) => s.startsWith("Powered by %s"))] = "بدعم من %s للمواقع";
		mount(config({ strings }));
		expect(one('[data-scale="wordSpacing"][data-value="decrease"]').getAttribute("aria-label")).toBe(
			"הקטנת Word spacing בעמוד $&",
		);
		const link = one(".rpwa-attribution");
		expect([...link.childNodes].map((n) => n.textContent!.trim())).toEqual(["بدعم من", "Rank+", "للمواقع"]);
		expect(link.querySelectorAll("strong")).toHaveLength(1);
	});

	it("shows markup in a string as text", () => {
		const attack = "<img src=x onerror=alert(1)>";
		mount(withString("Keyboard navigation", attack));
		expect(all("img")).toHaveLength(0);
		expect(all(".rpwa-toggle")[0]!.textContent).toBe(attack);
	});

	it("does not expand a token that a string contains", () => {
		mount(withString("Keyboard navigation", "%%dir%% {{labelEnd}}"));
		expect(all(".rpwa-toggle")[0]!.textContent).toBe("%%dir%% {{labelEnd}}");
		unmount();
		mount(withString("Keyboard navigation", "%%s4%%"));
		expect(all(".rpwa-toggle")[0]!.textContent).not.toContain("Navigation");
	});
});

describe("mount and unmount", () => {
	it("keeps one toolbar when mounted twice", () => {
		mount(config());
		mount(config({ position: "right" }));
		expect(one("#rpwa-widget").className).toBe("rpwa-pos-left");
		one(".rpwa-skip-link");
	});

	it("leaves nothing behind", () => {
		const before = document.body.innerHTML;
		mount(config());
		one('.rpwa-toggle[data-feature="readingFocus"]').click();
		unmount();
		expect(all('[id^="rpwa"], .rpwa-skip-link')).toHaveLength(0);
		expect(document.body.innerHTML).toBe(before);
		expect(document.documentElement.style.getPropertyValue("--rpwa-color")).toBe("");
		unmount();
		mount(config());
		one("#rpwa-widget");
	});

	it("runs the toolbar script with the configuration", () => {
		const cfg = config({ speechLang: "he", position: "right" });
		mount(cfg);
		expect(page.RPWACfg).toEqual({
			color: cfg.color,
			position: "right",
			speechLang: "he",
			builderPreview: false,
			i18n: cfg.i18n,
		});
		one('.rpwa-toggle[data-feature="highlightLinks"]').click();
		expect(document.body.classList.contains("rpwa-highlight-links")).toBe(true);
	});

	it("remembers nothing on a page an editor is editing in place", () => {
		const STATE = "rpwa_acc_state_v1";
		const editing = (on: boolean) => {
			document.body.innerHTML = `<main id="content"></main><div id="emdash-toolbar" data-edit-mode="${on}"></div>`;
		};
		const links = '.rpwa-toggle[data-feature="highlightLinks"]';
		editing(false);
		mount(config());
		expect(page.RPWACfg).toMatchObject({ builderPreview: false });
		one(links).click();
		const saved = localStorage.getItem(STATE);
		expect(saved).toContain('"highlightLinks":true');
		unmount();

		editing(true);
		mount(config());
		expect(page.RPWACfg).toMatchObject({ builderPreview: true });
		expect(one(links).getAttribute("aria-pressed")).toBe("false");
		one('.rpwa-toggle[data-feature="highlightHeadings"]').click();
		expect(localStorage.getItem(STATE)).toBe(saved);
	});

	it("starts the form-label script once per page load", async () => {
		// A fresh evaluation: another test may have started it already.
		delete page.RPWAEmdash;
		evaluate();
		const starts = () => observe.mock.calls.filter(([target]) => target === document.documentElement).length;
		const observe = vi.spyOn(MutationObserver.prototype, "observe");
		document.body.innerHTML = '<input name="first_name">';
		mount(config({ formLabels: false }));
		expect(one("input").hasAttribute("aria-label")).toBe(false);
		expect(starts()).toBe(0);
		unmount();
		mount(config({ formLabels: true }));
		expect(one("input").getAttribute("aria-label")).toBe("First name");
		expect(starts()).toBe(1);
		unmount();
		mount(config({ formLabels: true }));
		expect(starts()).toBe(1);
	});
});

describe("a configuration that is not what it should be", () => {
	it.each([[undefined], [null], ["text"], [7], [[]], [{}], [{ strings: "no" }], [{ strings: { 0: "a" } }]])(
		"is ignored: %j",
		(cfg) => {
			const before = document.body.innerHTML;
			expect(() => mount(cfg)).not.toThrow();
			expect(document.body.innerHTML).toBe(before);
			mount(config());
			one("#rpwa-widget");
		},
	);

	it("mounts with nothing but strings", () => {
		expect(() => mount({ strings: [] })).not.toThrow();
		const widget = one("#rpwa-widget");
		expect(widget.getAttribute("dir")).toBe("ltr");
		expect(widget.className).toBe("rpwa-pos-left");
		expect(widget.textContent).not.toMatch(/undefined|null/);
	});

	it("applies only six-digit lower-case hex colours", () => {
		mount(config({ color: "#1a66e8", onColor: "red;background:url(//x)", brandInk: "#FFFFFF", focusColor: "#abc" }));
		const style = document.documentElement.style;
		expect(style.getPropertyValue("--rpwa-color")).toBe("#1a66e8");
		for (const name of ["--rpwa-on-color", "--rpwa-brand-ink", "--rpwa-focus-color"])
			expect(style.getPropertyValue(name)).toBe("");
		expect(one("#rpwa-widget").hasAttribute("style")).toBe(false);
	});

	it("applies all four colours of a real configuration", () => {
		const cfg = config();
		mount(cfg);
		const style = document.documentElement.style;
		expect(
			["--rpwa-color", "--rpwa-on-color", "--rpwa-brand-ink", "--rpwa-focus-color"].map((n) => style.getPropertyValue(n)),
		).toEqual([cfg.color, cfg.onColor, cfg.brandInk, cfg.focusColor]);
	});

	it("falls back to left and left to right", () => {
		mount(config({ position: "right x" as never, dir: "auto" as never }));
		expect(one("#rpwa-widget").className).toBe("rpwa-pos-left");
		expect(one("#rpwa-widget").getAttribute("dir")).toBe("ltr");
		expect(page.RPWACfg!.position).toBe("left");
	});

	it.each(["/accessibility", "/", "http://example.com/a", "HTTPS://example.com/a"])("links to %s", (url) => {
		mount(config({ statementUrl: url }));
		expect(one(".rpwa-footer-links > a").getAttribute("href")).toBe(url);
	});

	it.each(["", "//evil.example", "/\\evil.example", "javascript:alert(1)", " javascript:alert(1)", "data:text/html,x", "page", "/\t/evil.example", 5, null])(
		"does not link to %j",
		(url) => {
			mount(config({ statementUrl: url as never }));
			expect(all(".rpwa-footer-links > a")).toHaveLength(0);
		},
	);
});

describe("when something fails", () => {
	const nothingLeft = () => {
		expect(all('[id^="rpwa"], .rpwa-skip-link')).toHaveLength(0);
		expect(document.documentElement.style.getPropertyValue("--rpwa-color")).toBe("");
	};
	const failOnce = () =>
		vi.spyOn(page.RPWAToolbar!, "start").mockImplementationOnce(() => {
			throw new Error("no start");
		});
	const errors: unknown[] = [];
	const onError = (e: Event) => errors.push(e);
	let log: ReturnType<typeof vi.spyOn>;
	beforeEach(() => {
		errors.length = 0;
		window.addEventListener("error", onError);
		log = vi.spyOn(console, "error").mockImplementation(() => {});
	});
	afterEach(() => {
		window.removeEventListener("error", onError);
		expect(errors).toEqual([]);
		expect(log).not.toHaveBeenCalled();
	});

	describe("before the page has a body", () => {
		const body = document.body;
		beforeEach(() => body.remove());
		afterEach(() => {
			if (!document.body) document.documentElement.appendChild(body);
		});
		const parsed = () => {
			document.documentElement.appendChild(body);
			document.dispatchEvent(new Event("DOMContentLoaded"));
		};

		it("waits for it, and uses the last configuration", () => {
			expect(document.body).toBeNull();
			expect(() => mount(config())).not.toThrow();
			mount(config({ position: "right" }));
			parsed();
			expect(one("#rpwa-widget").className).toBe("rpwa-pos-right");
			unmount();
			document.dispatchEvent(new Event("DOMContentLoaded"));
			nothingLeft();
		});

		it("does not mount what was unmounted meanwhile", () => {
			mount(config());
			unmount();
			parsed();
			nothingLeft();
			mount(config());
			one("#rpwa-widget");
		});

		it("keeps one toolbar when it was mounted before the event", () => {
			mount(config());
			document.documentElement.appendChild(body);
			mount(config());
			document.dispatchEvent(new Event("DOMContentLoaded"));
			one("#rpwa-widget");
		});
	});

	it("passes on only the script texts that are text", () => {
		optOut(true);
		expect(() => mount(config({ i18n: { reenable: { toString: 1 }, on: "On", off: 5 } as never }))).not.toThrow();
		expect(page.RPWACfg!.i18n).toEqual({ on: "On" });
		unmount();
		optOut(false);
		mount(config());
		one("#rpwa-widget");
	});

	it("takes everything off after a failed start, and can be mounted again", () => {
		const before = document.body.innerHTML;
		failOnce();
		expect(() => mount(config())).not.toThrow();
		nothingLeft();
		expect(document.body.innerHTML).toBe(before);
		mount(config());
		one("#rpwa-widget");
	});

	it("keeps the toolbar when the form-label script fails", () => {
		// A fresh evaluation: another test may have started that script already.
		delete page.RPWAEmdash;
		evaluate();
		const observe = MutationObserver.prototype.observe;
		vi.spyOn(MutationObserver.prototype, "observe").mockImplementation(function (this: MutationObserver, target, options) {
			if (target === document.documentElement) throw new Error("no labels");
			observe.call(this, target, options);
		});
		expect(() => mount(config({ formLabels: true }))).not.toThrow();
		one("#rpwa-widget");
	});

	it("takes everything off when the toolbar script fails to stop", () => {
		mount(config());
		const { stop } = page.RPWAToolbar!;
		vi.spyOn(page.RPWAToolbar!, "stop").mockImplementationOnce(() => {
			stop();
			throw new Error("no stop");
		});
		expect(() => unmount()).not.toThrow();
		nothingLeft();
	});

	it("survives a failure after a page swap", () => {
		mount(config());
		failOnce();
		expect(() => swap()).not.toThrow();
		nothingLeft();
		swap();
		one("#rpwa-widget");
	});

	it("survives a failure when the visitor turns the toolbar on again", () => {
		optOut(true);
		mount(config());
		failOnce();
		expect(() => one("#rpwa-reenable").click()).not.toThrow();
		nothingLeft();
		mount(config());
		one("#rpwa-widget");
	});
});

describe("page swaps", () => {
	it("takes the toolbar out before the swap and builds it again after", () => {
		mount(config());
		expect(swap()).toBe(0);
		one("#rpwa-widget");
		one("#rpwa-filter-defs");
		one(".rpwa-skip-link");
		expect(document.documentElement.style.getPropertyValue("--rpwa-color")).toBe("#1a66e8");
		one('.rpwa-toggle[data-feature="highlightLinks"]').click();
		expect(document.body.classList.contains("rpwa-highlight-links")).toBe(true);
	});

	it("puts the loader's stylesheet back when the swap empties <head>", () => {
		const style = document.head.appendChild(document.createElement("style"));
		style.id = "rpwa-style";
		style.textContent = ".rpwa-test{color:red}";
		mount(config());
		for (let i = 0; i < 2; i++) {
			document.dispatchEvent(new Event("astro:before-swap"));
			document.head.replaceChildren();
			document.dispatchEvent(new Event("astro:after-swap"));
			expect(one("#rpwa-style")).toBe(style);
			expect(style.parentElement).toBe(document.head);
			expect(style.textContent).toBe(".rpwa-test{color:red}");
		}
		style.remove();
	});

	/** The page is replaced after something happened between Astro's two events. */
	const swapWith = (between: () => void) => {
		document.dispatchEvent(new Event("astro:before-swap"));
		between();
		document.documentElement.removeAttribute("style");
		document.head.replaceChildren();
		document.body.replaceWith(document.createElement("body"));
		document.dispatchEvent(new Event("astro:after-swap"));
	};
	/** One whole toolbar in the page's body, and it answers. */
	const expectOne = () => {
		for (const selector of ["#rpwa-widget", "#rpwa-filter-defs", ".rpwa-skip-link"])
			expect(one(selector).closest("body")).toBe(document.body);
		one("#rpwaToggleBtn").click();
		expect(one("#rpwaPanel").getAttribute("data-open")).toBe("true");
	};

	it.each([
		["mount()", () => mount(config())],
		["start()", () => page.RPWAEmdash!.start({ v: "1", enabled: true, cfg: config() }, async () => undefined)],
	])("shows one toolbar on the new page when %s comes between the two events", (_, act) => {
		swapWith(act);
		expectOne();
		// And when the old page had one already.
		swapWith(act);
		expectOne();
	});

	it("keeps the stylesheet when the first toolbar comes between the two events", () => {
		const style = document.createElement("style");
		style.id = "rpwa-style";
		swapWith(() => {
			document.head.append(style);
			mount(config());
		});
		expect(one("#rpwa-style")).toBe(style);
		style.remove();
	});

	it("does not bring back a toolbar that was not there", () => {
		swap();
		expect(all("#rpwa-widget")).toHaveLength(0);
		mount(config());
		unmount();
		swap();
		expect(all("#rpwa-widget")).toHaveLength(0);
	});
});

describe("start(answer, get)", () => {
	const V = "1.0.0-abc";
	const reply = (lang: Lang, changes: Partial<ToolbarConfig> = {}) => ({ v: V, enabled: true, cfg: config(changes, lang) });
	/** Answers by language, given only when released. */
	const asked: { route: string; answer(data: unknown): void; fail(): void }[] = [];
	const get = vi.fn((route: string) => new Promise<unknown>((answer, reject) =>
		void asked.push({ route, answer, fail: () => reject(new Error("offline")) })));
	const routes = () => asked.map(({ route }) => route);
	const settle = () => new Promise((done) => setTimeout(done, 0));
	const give = async (data: unknown, n = asked.length - 1) => {
		asked[n]!.answer(data);
		await settle();
	};
	const start = (answer: unknown, by: unknown = get) => page.RPWAEmdash!.start(answer, by);
	const lang = () => one("#rpwa-widget").lang;
	const go = async (to: string) => {
		swap(to);
		await settle();
	};
	const open = () => {
		one("#rpwaToggleBtn").click();
		expect(isOpen()).toBe(true);
	};
	const isOpen = () => one("#rpwaPanel").getAttribute("data-open") === "true";

	const unhandled = vi.fn();
	const consoleCalls = vi.fn();
	beforeEach(() => {
		asked.length = 0;
		get.mockClear();
		process.on("unhandledRejection", unhandled);
		for (const method of ["log", "info", "warn", "error", "debug"] as const)
			vi.spyOn(console, method).mockImplementation(consoleCalls);
	});
	afterEach(async () => {
		await settle();
		process.off("unhandledRejection", unhandled);
		expect(unhandled).not.toHaveBeenCalled();
		expect(consoleCalls).not.toHaveBeenCalled();
	});

	it("mounts at once, and asks nothing when the language is right", async () => {
		expect(start(reply("en"))).toBeUndefined();
		one("#rpwa-widget");
		await settle();
		expect(get).not.toHaveBeenCalled();
	});

	it("mounts what it has on a page whose language changed meanwhile, then asks once and corrects it", async () => {
		document.documentElement.lang = "he-IL";
		start(reply("en"));
		expect(lang()).toBe("en");
		await settle();
		expect(routes()).toEqual(["config?lang=he"]);
		await give(reply("he"));
		expect(lang()).toBe("he");
		await settle();
		expect(get).toHaveBeenCalledTimes(1);
	});

	it.each([
		["", []],
		["pt-BR", []],
		["en-GB", []],
		["he-IL", ["config?lang=he"]],
		["HE", ["config?lang=he"]],
		[" de_AT", ["config?lang=de"]],
	])("after a swap from English to lang=%j asks for %j", async (to, expected) => {
		start(reply("en"));
		await go(to);
		one("#rpwa-widget");
		expect(routes()).toEqual(expected);
	});

	it("goes back to English on a page in a language it does not have", async () => {
		document.documentElement.lang = "he";
		start(reply("he"));
		await go("fr");
		expect(routes()).toEqual(["config?lang=en"]);
	});

	it("keeps the server's choice of a language this script does not list", async () => {
		document.documentElement.lang = "fr";
		start({ v: V, enabled: true, cfg: { ...config(), lang: "fr" } });
		await go("fr-CA");
		one("#rpwa-widget");
		expect(get).not.toHaveBeenCalled();
	});

	it("asks for a language once, and remembers the answer", async () => {
		start(reply("en"));
		await go("he");
		await go("he");
		expect(routes()).toEqual(["config?lang=he"]);
		await give(reply("he"));
		expect(lang()).toBe("he");
		await go("en");
		expect(lang()).toBe("en");
		swap("he");
		expect(lang()).toBe("he");
		await settle();
		expect(get).toHaveBeenCalledTimes(1);
	});

	it("does not touch the toolbar when a late answer is for a page the visitor has left", async () => {
		start(reply("en"));
		await go("he");
		await go("en");
		open();
		const before = one("#rpwa-widget");
		await give(reply("he"));
		expect(one("#rpwa-widget")).toBe(before);
		expect(isOpen()).toBe(true);
		// The answer was kept.
		swap("he");
		expect(lang()).toBe("he");
		expect(get).toHaveBeenCalledTimes(1);
	});

	it.each<[string, unknown]>([
		["says it is off", { v: V, enabled: false }],
		["is of another version", { ...reply("he"), v: "2" }],
		["is broken", { v: V, enabled: true }],
	])("leaves the right toolbar alone when a late answer %s", async (_, data) => {
		start(reply("en"));
		await go("he");
		await go("en");
		const before = one("#rpwa-widget");
		await give(data);
		expect(one("#rpwa-widget")).toBe(before);
	});

	it("shows the last page's language, whatever the order of the answers", async () => {
		start(reply("en"));
		await go("he");
		await go("ru");
		await go("de");
		expect(routes()).toEqual(["config?lang=he", "config?lang=ru", "config?lang=de"]);
		await give(reply("de"), 2);
		await give(reply("he"), 0);
		await give(reply("ru"), 1);
		expect(lang()).toBe("de");
		expect(get).toHaveBeenCalledTimes(3);
	});

	it("does not remount when the answer is what is on the page already", async () => {
		start(reply("en"));
		document.documentElement.lang = "de";
		swap("de");
		await settle();
		open();
		const before = one("#rpwa-widget");
		await give(reply("en"));
		expect(one("#rpwa-widget")).toBe(before);
		expect(isOpen()).toBe(true);
		// Asked for German, and that was the answer: it is not asked again.
		await go("de");
		expect(get).toHaveBeenCalledTimes(1);
	});

	it.each<[string, unknown]>([
		["says it is off", { v: V, enabled: false }],
		["says it is on in other words", { ...reply("he"), enabled: "true" }],
		["is of another version", { ...reply("he"), v: "2" }],
	])("takes the toolbar off, until the next page load, when the answer %s", async (_, data) => {
		start(reply("en"));
		await go("he");
		await give(data);
		expect(all('[id^="rpwa"], .rpwa-skip-link')).toHaveLength(0);
		await go("en");
		expect(all("#rpwa-widget")).toHaveLength(0);
	});

	it.each<[string, () => Promise<void>]>([
		["fails", async () => (asked[0]!.fail(), settle() as Promise<void>)],
		["is refused", () => give(undefined)],
		["is null", () => give(null)],
		["is text", () => give("enabled")],
		["has no cfg", () => give({ v: V, enabled: true })],
		["has a cfg without texts", () => give({ v: V, enabled: true, cfg: { lang: "he" } })],
	])("keeps the toolbar when the request %s, and asks again after the next swap", async (_, respond) => {
		start(reply("en"));
		await go("he");
		const before = one("#rpwa-widget");
		await respond();
		expect(one("#rpwa-widget")).toBe(before);
		expect(get).toHaveBeenCalledTimes(1);
		await go("he");
		expect(get).toHaveBeenCalledTimes(2);
		await give(reply("he"));
		expect(lang()).toBe("he");
	});

	it("survives a get() that throws at once", async () => {
		const throws = vi.fn(() => {
			throw new Error("wrapped");
		});
		document.documentElement.lang = "he";
		expect(() => start(reply("en"), throws)).not.toThrow();
		await settle();
		await go("he");
		expect(throws).toHaveBeenCalledTimes(2);
		expect(lang()).toBe("en");
	});

	it.each<[string, unknown, unknown?]>([
		["nothing", undefined],
		["null", null],
		["text", "x"],
		["a list", []],
		["switched off", { v: V, enabled: false }],
		["on in other words", { ...reply("en"), enabled: 1 }],
		["no cfg", { v: V, enabled: true }],
		["cfg as text", { v: V, enabled: true, cfg: "x" }],
		["cfg without texts", { v: V, enabled: true, cfg: {} }],
		["no get()", reply("en"), null],
	])("ignores an answer that is not one: %s", async (_, answer, by = get) => {
		const before = document.body.innerHTML;
		expect(() => start(answer, by)).not.toThrow();
		await settle();
		expect(document.body.innerHTML).toBe(before);
		start(reply("en"));
		const widget = one("#rpwa-widget");
		expect(() => start(answer, by)).not.toThrow();
		expect(one("#rpwa-widget")).toBe(widget);
	});

	it.each([[{ toString: 1 }], ["__proto__"], [7], [undefined]])("takes no harm from cfg.lang %j", async (value) => {
		expect(() => start({ v: V, enabled: true, cfg: { ...config(), lang: value } })).not.toThrow();
		one("#rpwa-widget");
		expect(one("#rpwa-widget").hasAttribute("lang")).toBe(false);
		await settle();
		expect(routes()).toEqual(["config?lang=en"]);
		await give(reply("en"));
		expect(lang()).toBe("en");
	});

	it("a second start() wins, with its own get()", async () => {
		const other = vi.fn(async () => reply("he", { position: "right" }));
		start(reply("en"));
		await go("he");
		start(reply("en", { position: "right" }), other);
		await settle();
		expect(other).toHaveBeenCalledExactlyOnceWith("config?lang=he");
		expect(one("#rpwa-widget").className).toBe("rpwa-pos-right");
		expect(lang()).toBe("he");
		// The first one's answer comes too late to count.
		await give(reply("he"));
		expect(one("#rpwa-widget").className).toBe("rpwa-pos-right");
		expect(get).toHaveBeenCalledTimes(1);
	});

	it("a second start() with the same configuration does not disturb an open panel", () => {
		start(reply("en"));
		open();
		const before = one("#rpwa-widget");
		start(reply("en"));
		expect(one("#rpwa-widget")).toBe(before);
		expect(isOpen()).toBe(true);
	});

	it("unmount() ends it: no late answer and no swap brings the toolbar back", async () => {
		start(reply("en"));
		await go("he");
		unmount();
		await give(reply("he"));
		await go("en");
		expect(all('[id^="rpwa"], .rpwa-skip-link')).toHaveLength(0);
	});

	it("can start again after a failed start of the toolbar script", () => {
		vi.spyOn(page.RPWAToolbar!, "start").mockImplementationOnce(() => {
			throw new Error("no start");
		});
		start(reply("en"));
		expect(all('[id^="rpwa"]')).toHaveLength(0);
		start(reply("en"));
		one("#rpwa-widget");
	});
});

describe("a visitor who turned the toolbar off", () => {
	const onlyPill = () => {
		one("#rpwa-reenable");
		expect(all('[id^="rpwa"], .rpwa-skip-link')).toHaveLength(1);
	};
	const fullToolbar = () => {
		expect(all("#rpwa-reenable")).toHaveLength(0);
		for (const selector of ["#rpwa-widget", "#rpwa-filter-defs", ".rpwa-skip-link"]) one(selector);
		expect(document.cookie).not.toContain("rpwa_acc_off=1");
		// The choice itself is remembered from one run to the next.
		const on = document.body.classList.contains("rpwa-highlight-links");
		one('.rpwa-toggle[data-feature="highlightLinks"]').click();
		expect(document.body.classList.contains("rpwa-highlight-links")).toBe(!on);
	};
	let reload: ReturnType<typeof vi.spyOn>;
	beforeEach(() => {
		reload = vi.spyOn(window.location, "reload").mockImplementation(() => {});
	});

	it("sees one pill, also after a swap", () => {
		optOut(true);
		mount(config());
		onlyPill();
		expect(one("#rpwa-reenable").textContent).toBe(config().i18n.reenable);
		expect(swap()).toBe(0);
		onlyPill();
		unmount();
		expect(all('[id^="rpwa"]')).toHaveLength(0);
	});

	it("gets the toolbar back from the pill without a page load", () => {
		optOut(true);
		mount(config());
		one("#rpwa-reenable").click();
		fullToolbar();
		expect(document.activeElement).toBe(one("#rpwaToggleBtn"));
		expect(reload).not.toHaveBeenCalled();
	});

	it("gets it back from the site's own link too", () => {
		document.body.innerHTML = '<a id="own" href="#rpwa-accessibility"><b>Accessibility</b></a>';
		optOut(true);
		mount(config());
		one("#own b").click();
		fullToolbar();
		expect(reload).not.toHaveBeenCalled();
	});

	it("can turn it off, change page and turn it on again", () => {
		window.confirm = () => true;
		mount(config());
		one("#rpwaDisableBtn").click();
		onlyPill();
		expect(document.activeElement).toBe(one("#rpwa-reenable"));
		expect(document.cookie).toContain("rpwa_acc_off=1");
		expect(swap()).toBe(0);
		onlyPill();
		one("#rpwa-reenable").click();
		fullToolbar();
		one("#rpwaDisableBtn").click();
		one("#rpwa-reenable").click();
		fullToolbar();
		expect(reload).not.toHaveBeenCalled();
	});

	it("keeps it when the question is answered with no", () => {
		window.confirm = () => false;
		mount(config());
		one("#rpwaDisableBtn").click();
		fullToolbar();
	});
});
