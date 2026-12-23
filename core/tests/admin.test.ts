import type { Block, BlockResponse, FormBlock, FormField, TabBlock, TabPanel } from "@emdash-cms/blocks";
import { validateBlockResponse } from "@emdash-cms/blocks/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { adminRoute } from "../src/admin";
import { statementFeature } from "../src/admin-statement";
import { CATALOG as NATIVE } from "../src/generated/catalog.native";
import { CATALOG as REGISTRY } from "../src/generated/catalog.registry";
import { FEATURE_KEYS } from "../src/generated/constants";
import type { Host } from "../src/handlers";
import { LANGS, setCatalog, t, wp } from "../src/i18n";
import { loaderSnippet } from "../src/loader";
import { DEFAULTS, loadSettings, saveSettings, type Settings } from "../src/settings";
import { buildStatement } from "../src/statement";
import render from "../wp-render.json";

const SEEN = "state:loaderSeenAt";
const STAMP = Date.UTC(2026, 11, 23, 14, 5);
const SITE = "Example Site";
const LOAD = { type: "page_load", page: "/settings" };

function memoryHost(variant: Host["variant"] = "native", withStatement = variant === "native") {
	const stored = new Map<string, unknown>();
	const state = new Map<string, unknown>();
	const host: Host = {
		settings: {
			get: async <T>(k: string) => (stored.get(k) ?? null) as T | null,
			set: vi.fn(async (k: string, v: unknown) => void stored.set(k, v)),
		},
		kv: {
			get: async <T>(k: string) => (state.get(k) ?? null) as T | null,
			set: async (k, v) => void state.set(k, v),
		},
		pluginId: "rankplus-accessibility",
		variant,
		...(withStatement && { statement: statementFeature }),
	};
	return { host, state, stored };
}

/** Every answer the tests look at has passed the host's own validator. */
async function open(host: Host, interaction: unknown = LOAD, locale?: string): Promise<BlockResponse> {
	const page = await adminRoute(host, interaction, locale === undefined ? undefined : { locale }, SITE);
	expect(validateBlockResponse(page, { pluginPagePaths: [] })).toEqual({ valid: true, errors: [] });
	expect(JSON.parse(JSON.stringify(page))).toEqual(page);
	return page;
}
const submit = (host: Host, action_id: string, values: unknown, locale?: string) =>
	open(host, { type: "form_submit", action_id, values }, locale);

const tabs = (page: BlockResponse) => page.blocks.find((b): b is TabBlock => b.type === "tab")!;
const panels = (page: BlockResponse) => tabs(page).panels;
const labels = (page: BlockResponse) => panels(page).map((p) => p.label);
const formOf = (panel: TabPanel | undefined) => panel!.blocks.find((b): b is FormBlock => b.type === "form")!;
const setup = (page: BlockResponse) => panels(page).at(-1)!;
const forms = (page: BlockResponse) =>
	panels(page).flatMap((p) => p.blocks.filter((b): b is FormBlock => b.type === "form"));
const field = (page: BlockResponse, id: string) =>
	forms(page).flatMap((f) => f.fields).find((f) => f.action_id === id) as FormField & {
		initial_value?: unknown;
		options?: { label: string; value: string }[];
	};
const value = (page: BlockResponse, id: string) => field(page, id).initial_value;

beforeEach(() => {
	setCatalog(NATIVE);
	vi.useRealTimers();
});

describe("the page", () => {
	it("has four tabs, the forms' fields and the stored values", async () => {
		const { host } = memoryHost();
		const page = await open(host);
		expect(page.toast).toBeUndefined();
		expect(page.blocks[0]).toEqual({ type: "header", text: "Accessibility toolbar" });
		expect(labels(page)).toEqual(["Toolbar", "Tools", "Statement", "Setup"]);
		expect(forms(page).map((f) => [f.submit.action_id, f.fields.map((x) => `${x.action_id}:${x.type}`)])).toEqual([
			[
				"save_toolbar",
				[
					"enabled:toggle",
					"color:text_input",
					"position:select",
					"speechLang:select",
					"formLabels:toggle",
					"statementUrl:text_input",
					"credit:toggle",
				],
			],
			["save_tools", ["navigation:checkbox", "contrast:checkbox", "content:checkbox"]],
			[
				"save_statement",
				["org:text_input", "email:text_input", "phone:text_input", "region:select", "lang:select", "copy:text_input"],
			],
		]);
		for (const key of ["enabled", "color", "position", "speechLang", "formLabels", "statementUrl", "credit"] as const)
			expect(value(page, key), key).toBe(DEFAULTS[key]);
		expect(value(page, "navigation")).toEqual(FEATURE_KEYS.navigation);
	});

	it("uses the WordPress plugin's labels, in every language", async () => {
		const { host } = memoryHost();
		const s = render.settingsMsgids;
		const fields: Record<string, string> = {
			enabled: s.fields.enabled,
			color: s.fields.color,
			position: s.fields.position,
			speechLang: s.fields.speech_lang,
			formLabels: s.fields.form_labels_autofix,
			credit: s.fields.attribution,
			navigation: s.sections.navigation,
			contrast: s.sections.contrast,
			content: s.sections.content,
			org: s.fields.statement_org,
			email: s.fields.statement_email,
			phone: s.fields.statement_phone,
			region: s.fields.statement_jurisdiction,
		};
		const features: Record<string, string> = s.features;
		const regions = Object.entries(render.regions).map(([key, region]) => [key, region.label] as const);
		const pick = (keys: readonly string[]) => keys.map((key) => [key, features[key]!] as const);
		const options: Record<string, (readonly [string, string])[]> = {
			position: Object.entries(s.positions),
			speechLang: Object.entries(s.speechLangs),
			navigation: pick(FEATURE_KEYS.navigation),
			contrast: pick(FEATURE_KEYS.contrast),
			content: pick(FEATURE_KEYS.content),
			region: regions,
			lang: LANGS.map((l) => [l, s.speechLangs[l]] as const),
		};
		for (const lang of LANGS) {
			const page = await open(host, LOAD, lang);
			for (const [id, msgid] of Object.entries(fields))
				expect(field(page, id).label.replace("\u200e", ""), id).toBe(wp(lang, msgid));
			for (const [id, list] of Object.entries(options))
				expect(field(page, id).options, id).toEqual(list.map(([v, msgid]) => ({ label: wp(lang, msgid), value: v })));
			expect(field(page, "statementUrl").label).toBe(t(lang, "statement_url"));
			expect(field(page, "lang").label).toBe(t(lang, "statement_lang"));
			expect(field(page, "copy").label).toBe(t(lang, "copy"));
			expect(JSON.stringify(page)).not.toContain("%s");
		}
	});

	it("keeps the plus of Rank+ on its right side in Hebrew and Arabic", async () => {
		const MARK = "\u200e";
		const { host } = memoryHost();
		const texts = (value: unknown): string[] =>
			typeof value === "string" ? [value] : value && typeof value === "object" ? Object.values(value).flatMap(texts) : [];
		for (const lang of LANGS) {
			const page = await open(host, LOAD, lang);
			const credit = wp(lang, "Rank+ credit");
			const rtl = lang === "he" || lang === "ar";
			expect(field(page, "credit").label).toBe(rtl ? credit.replace("Rank+", `Rank+${MARK}`) : credit);
			const named = texts(page).filter((text) => text.includes("Rank+"));
			expect(named).toHaveLength(5);
			// Where English text follows on both sides, the plus is right without a mark.
			for (const text of named) if (rtl && !text.startsWith("Rank+ - Website")) expect(text).toMatch(/Rank\+\u200e/);
			if (!rtl) expect(JSON.stringify(page)).not.toContain(MARK);
		}
	});

	it("says on the Tools tab when voice commands are shown", async () => {
		for (const [lang, text] of [
			["en", "Voice commands are shown only on pages that allow microphone use."],
			["he", "פקודות קוליות מוצגות רק בעמודים שמאפשרים שימוש במיקרופון."],
		] as const)
			for (const [variant, catalog] of [["native", NATIVE], ["registry", REGISTRY]] as const) {
				setCatalog(catalog);
				const page = await open(memoryHost(variant).host, LOAD, lang);
				expect(panels(page)[1]!.blocks).toContainEqual({ type: "context", text });
			}
	});

	it("follows the admin's language", async () => {
		const { host } = memoryHost();
		expect(labels(await open(host, LOAD, "he"))[0]).toBe("סרגל");
		expect(labels(await open(host, LOAD, "de-DE"))[0]).toBe(t("de", "tab_toolbar"));
		expect(labels(await open(host, LOAD, "fr"))[0]).toBe("Toolbar");
	});

	it("is in English or Hebrew in the directory package", async () => {
		setCatalog(REGISTRY);
		const { host } = memoryHost("registry");
		const english = labels(await open(host, LOAD, "en"));
		const german = await open(host, LOAD, "de");
		expect(labels(german)).toEqual(english);
		expect(field(german, "enabled").label).toBe("Enable toolbar");
		expect(field(german, "navigation").options![1]!.label).toBe("Keyboard navigation");
		const hebrew = await open(host, LOAD, "he");
		expect(labels(hebrew)).toEqual(["סרגל", "כלים", "התקנה"]);
		expect(field(hebrew, "enabled").label).toBe(NATIVE.wp.he[NATIVE.msgids.indexOf("Enable toolbar")]);
	});

	it("ends every tab with the name and one link", async () => {
		for (const variant of ["native", "registry"] as const) {
			const page = await open(memoryHost(variant).host);
			for (const { blocks } of panels(page)) {
				expect(blocks.at(-2)).toEqual({ type: "context", text: "Rank+ - Website Accessibility" });
				expect(blocks.at(-1)).toMatchObject({
					type: "actions",
					elements: [{ type: "link", target: { kind: "external", url: "https://www.rankplus.io/" } }],
				});
			}
			expect(JSON.stringify(page).split("rankplus.io/").length - 1).toBe(panels(page).length);
		}
	});

	it("gives each form its own block id, new in every answer that did not save it as it was sent", async () => {
		// The host keeps what was typed for as long as the id stays the same.
		vi.useFakeTimers({ now: STAMP });
		const { host } = memoryHost();
		const before = forms(await open(host)).map((f) => f.block_id);
		vi.advanceTimersByTime(1);
		const after = forms(await submit(host, "save_toolbar", { color: "nope" })).map((f) => f.block_id);
		const ids = [...before, ...after];
		expect(ids.every(Boolean)).toBe(true);
		expect(new Set(ids).size).toBe(6);
	});

	it.each([null, undefined, "x", 7, [], {}, { type: "form_submit" }, { type: "form_submit", action_id: "nope", values: {} },
		{ type: "form_submit", action_id: "constructor", values: {} },
		{ type: "form_submit", action_id: "save_toolbar" },
		{ type: "form_submit", action_id: "save_toolbar", values: null },
		{ type: "form_submit", action_id: "save_toolbar", values: [true] },
		{ type: "form_submit", action_id: ["save_toolbar"], values: { enabled: true } },
		{ type: "block_action", action_id: "save_toolbar", value: true, values: { enabled: true } },
	])("answers %j with the page and saves nothing", async (interaction) => {
		const { host } = memoryHost();
		const page = await open(host, interaction);
		expect(panels(page)).toHaveLength(4);
		expect(page.toast).toBeUndefined();
		expect(host.settings.set).not.toHaveBeenCalled();
	});
});

describe("save_toolbar", () => {
	it("stores the values and shows them", async () => {
		const { host } = memoryHost();
		const values = {
			enabled: true,
			color: "#0A7D32",
			position: "right",
			speechLang: "he",
			formLabels: false,
			statementUrl: "/accessibility",
			credit: false,
		};
		const page = await submit(host, "save_toolbar", values);
		expect(page.toast).toEqual({ type: "success", message: "Settings saved." });
		const expected = { ...values, color: "#0a7d32" };
		expect(await loadSettings(host.settings)).toEqual({ ...DEFAULTS, ...expected });
		for (const [id, v] of Object.entries(expected)) expect(value(page, id), id).toBe(v);
	});

	it("keeps a refused colour's stored value and saves the rest", async () => {
		const { host } = memoryHost();
		await submit(host, "save_toolbar", { color: "#0a7d32" });
		const page = await submit(host, "save_toolbar", { color: "#777777", position: "right" }, "he");
		expect(page.toast).toEqual({ type: "error", message: t("he", "color_unreadable") });
		expect(await loadSettings(host.settings)).toMatchObject({ color: "#0a7d32", position: "right" });
		expect(value(page, "color")).toBe("#0a7d32");
	});

	it("names every refused field", async () => {
		const { host } = memoryHost();
		const page = await submit(host, "save_toolbar", { color: "red", statementUrl: "javascript:alert(1)" });
		expect(page.toast).toEqual({ type: "error", message: `${t("en", "color_invalid")} ${t("en", "url_invalid")}` });
	});

	it("takes real booleans and its own fields only", async () => {
		const { host, stored } = memoryHost();
		await submit(
			host,
			"save_toolbar",
			JSON.parse(
				'{"enabled":"true","credit":0,"formLabels":null,"position":"up","features":{"magnifier":false},"statement":{"org":"X"},"__proto__":{"enabled":true},"extra":1}',
			),
		);
		expect(stored.get("rpwa")).toEqual(DEFAULTS);
		expect(Object.keys(stored.get("rpwa") as object).sort()).toEqual(Object.keys(DEFAULTS).sort());
	});
});

describe("save_tools", () => {
	it("switches off the tools that are not in the list", async () => {
		const { host } = memoryHost();
		const page = await submit(host, "save_tools", { navigation: ["keyboard_nav"] });
		const { features } = await loadSettings(host.settings);
		expect(features).toMatchObject({ keyboard_nav: true, text_reader: false, magnifier: true, contrast_high: true });
		expect(value(page, "navigation")).toEqual(["keyboard_nav"]);
		await submit(host, "save_tools", { navigation: ["text_reader"], contrast: [] });
		const next = (await loadSettings(host.settings)).features;
		expect(next).toMatchObject({ keyboard_nav: false, text_reader: true, contrast_high: false, magnifier: true });
	});

	it("ignores unknown keys, another section's keys and anything but arrays", async () => {
		const { host, stored } = memoryHost();
		await submit(
			host,
			"save_tools",
			JSON.parse(
				'{"navigation":["keyboard_nav","magnifier","__proto__","nope",7,["text_reader"]],"contrast":"contrast_high","content":{"0":"magnifier"},"__proto__":{"content":[]},"enabled":true}',
			),
		);
		const saved = stored.get("rpwa") as Settings;
		const off = FEATURE_KEYS.navigation.filter((key) => key !== "keyboard_nav");
		expect(saved).toEqual({
			...DEFAULTS,
			features: { ...DEFAULTS.features, ...Object.fromEntries(off.map((key) => [key, false])) },
		});
		expect(Object.keys(saved.features).sort()).toEqual(Object.keys(DEFAULTS.features).sort());
	});
});

describe("save_statement", () => {
	it("stores the details and shows the text to copy", async () => {
		const { host } = memoryHost();
		const values = { org: "Example Org", email: "a@example.com", phone: "123", region: "us", lang: "he" };
		const page = await submit(host, "save_statement", { ...values, copy: "ignored", enabled: true });
		expect(page.toast?.type).toBe("success");
		expect(await loadSettings(host.settings)).toEqual({ ...DEFAULTS, statement: values });
		const text = buildStatement(values as Settings["statement"], SITE, new Date()).text;
		for (const p of [page, await open(host)]) {
			expect(field(p, "copy")).toMatchObject({ multiline: true, initial_value: text });
			expect(value(p, "copy")).toContain("Example Org");
		}
		expect(JSON.stringify(panels(page)[2])).toContain(t("en", "legal_note"));
	});

	it("keeps the stored email when the new one is refused", async () => {
		const { host } = memoryHost();
		await submit(host, "save_statement", { email: "a@example.com" });
		const page = await submit(host, "save_statement", { email: "nope", org: "New" });
		expect(page.toast).toEqual({ type: "error", message: t("en", "email_invalid") });
		expect((await loadSettings(host.settings)).statement).toMatchObject({ email: "a@example.com", org: "New" });
	});

	it("puts people's text in field values only", async () => {
		const { host } = memoryHost();
		const org = "[x](javascript:alert(1)) *b* <b>";
		const site = "[site](https://evil.example) _s_";
		await submit(host, "save_statement", { org, phone: "*phone*", email: "*m*@example.com" });
		await submit(host, "save_toolbar", { statementUrl: "/*page*" });
		const strip = (page: BlockResponse) =>
			JSON.stringify(page, (key, v: unknown) => (key === "initial_value" ? undefined : v));
		const page = await open(host);
		expect(value(page, "org")).toBe(org);
		expect(value(page, "copy")).toContain(org);
		for (const text of [org, "*phone*", "*m*@", "/*page*", "javascript:"]) expect(strip(page)).not.toContain(text);

		await submit(host, "save_statement", { org: "" });
		const unnamed = await adminRoute(host, LOAD, undefined, site);
		expect(value(unnamed, "copy")).toContain(site);
		expect(strip(unnamed)).not.toContain("evil.example");
	});

	it("offers the languages the package carries, whatever is stored", async () => {
		setCatalog({ ...NATIVE, statementLangs: ["en", "he"] });
		const { host } = memoryHost();
		await saveSettings(host.settings, { ...DEFAULTS, statement: { ...DEFAULTS.statement, lang: "ru" } });
		const page = await open(host);
		expect(field(page, "lang").options!.map((o) => o.value)).toEqual(["en", "he"]);
		expect(value(page, "lang")).toBe("en");
	});

	it("does not exist without a statement generator", async () => {
		const { host } = memoryHost("registry");
		for (const locale of ["en", "he"] as const) {
			const page = await submit(host, "save_statement", { org: "X" }, locale);
			expect(page.toast).toBeUndefined();
			expect(labels(page)).toEqual([t(locale, "tab_toolbar"), t(locale, "tab_tools"), t(locale, "tab_setup")]);
			const json = JSON.stringify(page);
			for (const id of ["statement_help", "legal_note", "copy", "copy_help", "statement_lang"] as const)
				expect(json).not.toContain(t(locale, id));
			for (const { msgid } of render.statementStructure) expect(json).not.toContain(wp(locale, msgid));
			expect(field(page, "statementUrl").label).toBe(t(locale, "statement_url"));
		}
		expect(host.settings.set).not.toHaveBeenCalled();
	});
});

describe("a form's block id after a save", () => {
	// The host draws a form anew when its id changes, and the keyboard focus on
	// its Save button is lost with the old one.
	const TOOLBAR = {
		enabled: true,
		color: "#0a7d32",
		position: "right",
		speechLang: "he",
		formLabels: false,
		statementUrl: "/accessibility",
		credit: false,
	};
	const TOOLS = { navigation: ["text_reader", "keyboard_nav"], contrast: [], content: [...FEATURE_KEYS.content] };
	const STATEMENT = { org: "Example Org", email: "a@example.com", phone: "123", region: "us", lang: "he" };
	const save = async (action: string, values: unknown, block_id: unknown = `${action}-1700000000000`) => {
		vi.useFakeTimers({ now: STAMP });
		const { host } = memoryHost();
		const page = await open(host, { type: "form_submit", action_id: action, block_id, values });
		return { page, ids: Object.fromEntries(forms(page).map((f) => [f.submit.action_id, f.block_id])) };
	};
	const fresh = (action: string) => `${action}-${STAMP}`;

	it.each([
		["save_toolbar", TOOLBAR],
		["save_tools", TOOLS],
	])("%s keeps the id when what was sent is what is stored, and only its own", async (action, values) => {
		const { page, ids } = await save(action, values);
		expect(page.toast?.type).toBe("success");
		for (const [other, id] of Object.entries(ids))
			expect(id).toBe(other === action ? `${action}-1700000000000` : fresh(other));
	});

	it.each<[string, string, unknown]>([
		["a refused color", "save_toolbar", { ...TOOLBAR, color: "#777777" }],
		["a color written another way", "save_toolbar", { ...TOOLBAR, color: "#0A7D32" }],
		["a short color", "save_toolbar", { ...TOOLBAR, color: "#00a" }],
		["an empty color", "save_toolbar", { ...TOOLBAR, color: "" }],
		["spaces around an address", "save_toolbar", { ...TOOLBAR, statementUrl: " /accessibility " }],
		["a missing field", "save_toolbar", { enabled: true }],
		["a value of another type", "save_toolbar", { ...TOOLBAR, enabled: "true" }],
		["an unknown tool", "save_tools", { ...TOOLS, navigation: ["keyboard_nav", "nope"] }],
		["a tool listed twice", "save_tools", { ...TOOLS, navigation: ["keyboard_nav", "keyboard_nav"] }],
		["tools that are no list", "save_tools", { ...TOOLS, contrast: "contrast_high" }],
		["a refused email", "save_statement", { ...STATEMENT, email: "nope" }],
		["spaces around a name", "save_statement", { ...STATEMENT, org: " Example Org" }],
	])("gives a new id after %s", async (_, action, values) => {
		const { ids } = await save(action, values);
		expect(ids[action]).toBe(fresh(action));
	});

	it.each<[unknown]>([
		["save_tools-1700000000000"],
		["save_toolbar"],
		["save_toolbar-"],
		["save_toolbar-12x"],
		["save_toolbar-1 "],
		["save_toolbar-1\n"],
		["save_toolbar-1-2"],
		[" save_toolbar-1"],
		["x-save_toolbar-1"],
		["<b>save_toolbar-1</b>"],
		[`save_toolbar-${"1".repeat(500)}`],
		[["save_toolbar-1"]],
		[{ toString: "save_toolbar-1" }],
		[7],
		[null],
	])("never takes over an id that is not its own: %j", async (block_id) => {
		const { page, ids } = await save("save_toolbar", TOOLBAR, block_id);
		expect(page.toast?.type).toBe("success");
		expect(ids.save_toolbar).toBe(fresh("save_toolbar"));
	});

	it("is always new for the statement, whose text changes with a save", async () => {
		const { page, ids } = await save("save_statement", STATEMENT);
		expect(page.toast?.type).toBe("success");
		expect(ids.save_statement).toBe(fresh("save_statement"));
		expect(value(page, "copy")).toContain("Example Org");
		// Also when nothing changed: the form is sent back just as it was shown.
		vi.useFakeTimers({ now: STAMP });
		const { host } = memoryHost();
		const values = Object.fromEntries(
			formOf(panels(await open(host))[2]).fields.map((f) => [f.action_id, value(page, f.action_id)]),
		);
		await submit(host, "save_statement", values);
		const again = await open(host, {
			type: "form_submit",
			action_id: "save_statement",
			block_id: "save_statement-1700000000000",
			values,
		});
		expect(formOf(panels(again)[2]).block_id).toBe(fresh("save_statement"));
	});

	it("leaves the organization in its own field and in the statement's text, nowhere else", async () => {
		const { page } = await save("save_statement", STATEMENT);
		const holders: string[] = [];
		JSON.stringify(page, function (this: Record<string, unknown>, key, v: unknown) {
			if (typeof v === "string" && v.includes("Example Org")) holders.push(`${this.action_id}.${key}`);
			return v;
		});
		expect(holders).toEqual(["org.initial_value", "copy.initial_value"]);
	});
});

describe("the open tab", () => {
	it("stays on the one that was saved", async () => {
		const { host } = memoryHost();
		expect(tabs(await open(host)).default_tab ?? 0).toBe(0);
		for (const [n, action] of ["save_toolbar", "save_tools", "save_statement"].entries())
			expect(tabs(await submit(host, action, {})).default_tab).toBe(n);
	});
});

describe("setup", () => {
	const banner = (page: BlockResponse) => setup(page).blocks.filter((b) => b.type === "banner");
	const texts = (blocks: Block[]) => JSON.stringify(blocks);

	it("gives the directory plugin's owner the snippet", async () => {
		const { host } = memoryHost("registry");
		const { blocks } = setup(await open(host));
		expect(blocks).toContainEqual({ type: "code", code: loaderSnippet(host.pluginId) });
		expect(texts(blocks)).toContain("/_emdash/api/plugins/rankplus-accessibility/");
		expect(texts(blocks)).toContain(t("en", "setup_paste"));
		expect(texts(blocks)).toContain(t("en", "setup_send"));
		expect(texts(blocks)).not.toContain("EmDashHead");
	});

	it("gives the snippet the id of a directory install", async () => {
		const { host } = memoryHost("registry");
		const { blocks } = setup(await open({ ...host, pluginId: "r_rmfdxemgftgxikcq" }));
		expect(texts(blocks)).toContain("/plugins/r_rmfdxemgftgxikcq/");
	});

	it("gives the npm plugin's owner the components", async () => {
		const { blocks } = setup(await open(memoryHost("native").host));
		expect(texts(blocks)).toContain(t("en", "setup_components"));
		expect(texts(blocks)).not.toContain("/_emdash/");
		expect(texts(blocks)).not.toContain(t("en", "setup_paste"));
	});

	it("says when the pages last asked for the toolbar", async () => {
		const { host, state } = memoryHost();
		await submit(host, "save_toolbar", { enabled: true });
		expect(banner(await open(host))).toEqual([{ type: "banner", variant: "alert", title: t("en", "setup_unseen") }]);
		state.set(SEEN, STAMP);
		expect(banner(await open(host))).toEqual([
			{ type: "banner", title: "Your site's pages last asked for the toolbar: Dec 23, 2026, 2:05 PM UTC" },
		]);
		for (const lang of LANGS) {
			const [only] = banner(await open(host, LOAD, lang));
			const when = new Intl.DateTimeFormat(lang, { dateStyle: "medium", timeStyle: "short", timeZone: "UTC" });
			expect(only).toMatchObject({ title: t(lang, "setup_seen").replace("%s", `${when.format(STAMP)} UTC`) });
		}
	});

	it("says when the toolbar is off, loaded or not", async () => {
		const { host, state } = memoryHost();
		expect(texts(banner(await open(host)))).toContain(t("en", "setup_off_note"));
		state.set(SEEN, STAMP);
		const seen = texts(banner(await open(host)));
		expect(seen).toContain("Dec 23, 2026");
		expect(seen).toContain(t("en", "setup_off_note"));
	});

	it.each(["yesterday", NaN, Infinity, 1e300, {}, true])("treats a stamp of %s as none", async (stamp) => {
		const { host, state } = memoryHost();
		state.set(SEEN, stamp);
		expect(texts(banner(await open(host)))).toContain(t("en", "setup_unseen"));
	});

	it("survives a failing store", async () => {
		const { host } = memoryHost();
		for (const get of [
			() => Promise.reject(new Error("down")),
			() => {
				throw new Error("down");
			},
		]) {
			host.kv.get = get;
			expect(texts(banner(await open(host)))).toContain(t("en", "setup_unseen"));
		}
	});
});
