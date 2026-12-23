/// <reference types="node" />

import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { CATALOG as NATIVE } from "../src/generated/catalog.native";
import { CATALOG as REGISTRY } from "../src/generated/catalog.registry";
import {
	adminLangs,
	isRtl,
	jsStrings,
	LANGS,
	pickLang,
	setCatalog,
	statementLangs,
	t,
	toolbarStrings,
	wp,
	type OwnStringId,
} from "../src/i18n";
import render from "../wp-render.json";

const TRANSLATED = LANGS.filter((lang) => lang !== "en");
const read = (path: string) => readFileSync(resolve(import.meta.dirname, "..", path), "utf8");
const own = Object.fromEntries(
	LANGS.map((lang) => [lang, JSON.parse(read(`strings/${lang}.json`)) as Record<string, string>]),
);
const settings = Object.values(render.settingsMsgids).flatMap((group) => Object.values(group));
const union = [
	...render.msgids,
	...render.statementMsgids,
	...render.statementStructure.map((block) => block.msgid),
	...Object.values(render.regions).flatMap((region) => [region.label, region.sentence]),
	...settings,
];
/** What only the statement tab and its text use. */
const STATEMENT_IDS: OwnStringId[] = [
	"tab_statement",
	"email_invalid",
	"statement_help",
	"statement_lang",
	"copy",
	"copy_help",
	"legal_note",
];
const sentences = [
	...render.statementMsgids,
	...render.statementStructure.map((block) => block.msgid),
	...Object.values(render.regions).map((region) => region.sentence),
];
const { page, statement_org, statement_email, statement_phone, statement_jurisdiction } = render.settingsMsgids.fields;
const statementOnly = [
	...sentences,
	...Object.values(render.regions).map((region) => region.label),
	...[page, statement_org, statement_email, statement_phone, statement_jurisdiction],
];
const slots = (text: string) => text.split("%s").length;

describe("pickLang", () => {
	it.each([
		["he-IL", "he"],
		["AR", "ar"],
		["de_AT", "de"],
		[" ru ", "ru"],
		["pt-BR", "en"],
		["constructor", "en"],
		["", "en"],
		[null, "en"],
		[undefined, "en"],
	])("%s -> %s", (tag, lang) => {
		expect(pickLang(tag)).toBe(lang);
	});
});

describe("isRtl", () => {
	it("is true for Hebrew and Arabic only", () => {
		expect(LANGS.filter(isRtl)).toEqual(["he", "ar"]);
	});
});

describe("before setCatalog", () => {
	it("throws from every string function", async () => {
		vi.resetModules();
		const fresh = await import("../src/i18n");
		for (const call of [
			() => fresh.toolbarStrings("en"),
			() => fresh.jsStrings("en"),
			() => fresh.wp("en", "Close"),
			() => fresh.t("en", "save"),
			() => fresh.statementLangs(),
			() => fresh.adminLangs(),
		])
			expect(call).toThrow(/setCatalog/);
	});
});

describe("WordPress strings (npm package)", () => {
	beforeAll(() => setCatalog(NATIVE));

	it("carries every language", () => {
		expect(statementLangs()).toEqual(LANGS);
		expect(adminLangs()).toEqual(LANGS);
	});

	it("keeps toolbar strings aligned with the template's tokens", () => {
		expect(toolbarStrings("en")).toEqual(render.msgids);
		for (const lang of LANGS)
			expect(toolbarStrings(lang)).toEqual(render.msgids.map((msgid) => wp(lang, msgid)));
	});

	it("has every string in every language, with the same %s", () => {
		for (const lang of LANGS)
			for (const msgid of union) {
				expect(wp(lang, msgid).trim(), `${lang}: ${msgid}`).not.toBe("");
				expect(slots(wp(lang, msgid)), `${lang}: ${msgid}`).toBe(slots(msgid));
			}
	});

	it("translates a string from each group", () => {
		for (const lang of TRANSLATED)
			for (const msgid of [
				"High contrast",
				"Accessibility Statement",
				"This statement was last updated on %s.",
				render.regions.us.sentence,
				"Smart navigation (number keys)",
				"Rank+ credit",
			])
				expect(wp(lang, msgid), `${lang}: ${msgid}`).not.toBe(msgid);
		expect(wp("he", "Accessibility Statement")).toBe("הצהרת נגישות");
	});

	it("returns the English text of a string it does not know", () => {
		expect(wp("he", "No such string")).toBe("No such string");
	});

	it("names the script strings by key", () => {
		for (const lang of LANGS) {
			const strings = jsStrings(lang);
			expect(Object.keys(strings)).toEqual(Object.keys(render.jsStrings));
			for (const [key, n] of Object.entries(render.jsStrings))
				expect(strings[key]).toBe(toolbarStrings(lang)[n]);
		}
	});
});

describe("EmDash-only strings (npm package)", () => {
	beforeAll(() => setCatalog(NATIVE));

	it("has the same keys in the five files and no empty value", () => {
		for (const lang of LANGS) {
			expect(Object.keys(own[lang]!)).toEqual(Object.keys(own.en!));
			for (const [id, text] of Object.entries(own[lang]!)) {
				expect(text.trim(), `${lang}: ${id}`).not.toBe("");
				expect(t(lang, id as OwnStringId)).toBe(text);
			}
		}
	});

	it("has one place for a value, in setup_seen", () => {
		expect(own.en!.setup_seen).toBe("Your site's pages last asked for the toolbar: %s");
		for (const lang of LANGS)
			for (const [id, text] of Object.entries(own[lang]!))
				expect(slots(text), `${lang}: ${id}`).toBe(id === "setup_seen" ? 2 : 1);
	});

	it("does not repeat a WordPress string the build already carries", () => {
		for (const text of Object.values(own.en!)) expect(union).not.toContain(text);
	});

	it("says next to the statement that changes made in its box are not saved", () => {
		for (const lang of LANGS) expect(own[lang]!.copy_help!.match(/[.!]/g), lang).toHaveLength(2);
		expect(own.en!.copy_help).toBe("Copy this text into a page on your site. Changes you make in this box are not saved.");
	});
});

describe("directory package's catalogue", () => {
	beforeAll(() => setCatalog(REGISTRY));

	it("has the toolbar in five languages", () => {
		for (const lang of LANGS) {
			expect(toolbarStrings(lang)).toHaveLength(render.msgids.length);
			for (const text of toolbarStrings(lang)) expect(text.trim()).not.toBe("");
			expect(Object.keys(jsStrings(lang))).toEqual(Object.keys(render.jsStrings));
		}
		expect(toolbarStrings("ru")).toEqual(NATIVE.wp.ru.slice(0, render.msgids.length));
		expect(wp("de", "High contrast")).toBe("Hoher Kontrast");
	});

	it("has the settings screen in English and Hebrew", () => {
		expect(adminLangs()).toEqual(["en", "he"]);
		for (const msgid of settings.filter((text) => !statementOnly.includes(text))) {
			expect(REGISTRY.msgids).toContain(msgid);
			expect(wp("en", msgid)).toBe(msgid);
			expect(wp("he", msgid)).toBe(NATIVE.wp.he[NATIVE.msgids.indexOf(msgid)]);
		}
		expect(wp("de", "Rank+ credit")).toBe("Rank+ credit");
		for (const id of Object.keys(own.en!) as OwnStringId[]) {
			if (STATEMENT_IDS.includes(id)) continue;
			expect(t("ar", id)).toBe(own.en![id]);
			expect(t("he", id)).toBe(own.he![id]);
		}
	});

	it("has no statement: not its texts, its form's labels or its tab", () => {
		expect(statementLangs()).toEqual([]);
		const carried = [REGISTRY.msgids, ...Object.values(REGISTRY.wp)].flat();
		for (const msgid of statementOnly) {
			expect(carried).not.toContain(msgid);
			// The toolbar's "Accessibility statement" link has the title's Hebrew.
			const hebrew = NATIVE.wp.he[NATIVE.msgids.indexOf(msgid)]!;
			if (!toolbarStrings("he").includes(hebrew)) expect(carried).not.toContain(hebrew);
		}
		for (const texts of Object.values(REGISTRY.own))
			for (const id of STATEMENT_IDS) expect(texts).not.toHaveProperty(id);
		const statementTexts = ["Applicable standard", own.en!.legal_note!, ...sentences];
		for (const text of statementTexts) {
			expect(JSON.stringify(REGISTRY)).not.toContain(JSON.stringify(text).slice(1, -1));
			expect(JSON.stringify(NATIVE)).toContain(JSON.stringify(text).slice(1, -1));
		}
	});

	it("never throws for a string it does not carry", () => {
		for (const lang of LANGS) {
			for (const id of STATEMENT_IDS) expect(t(lang, id)).toBe("");
			for (const msgid of statementOnly) expect(wp(lang, msgid)).toBe(msgid);
		}
	});
});

describe("generated modules", () => {
	it("are smaller for the directory package", () => {
		const bytes = (name: string) => Buffer.byteLength(read(`src/generated/catalog.${name}.ts`));
		console.log(`catalog bytes: native ${bytes("native")}, registry ${bytes("registry")}`);
		expect(bytes("registry")).toBeLessThan(bytes("native"));
	});

	it("keep data out of i18n.ts, and each other and the fixtures out of shipped code", () => {
		const imports = (file: string) => read(file).match(/^(?:import|export)\b.*\bfrom\b.*$/gm) ?? [];
		expect(imports("src/i18n.ts")).toEqual(['import type en from "../strings/en.json";']);
		for (const name of ["native", "registry"])
			expect(imports(`src/generated/catalog.${name}.ts`)).toEqual(['import type { Catalog } from "../i18n";']);
	});
});
