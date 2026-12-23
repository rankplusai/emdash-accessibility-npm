/// <reference types="node" />

// core/wp-render.json is generated from the WordPress plugin (`npm run wp`).
// This fails when the plugin changed and the file was not generated again.

import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { WORDPRESS_FILES } from "../scripts/wordpress-files";

interface Block {
	type: "h" | "p" | "li";
	msgid: string;
	args: string[];
	when: string;
}
interface StatementFixture {
	lang: string;
	region: string;
	org: string;
	email: string;
	phone: string;
	text: string;
}
interface Render {
	sourceHash: string;
	template: string;
	skipLink: string;
	msgids: string[];
	jsStrings: Record<string, number>;
	featureKeys: Record<string, string[]>;
	speechLangs: string[];
	defaultColor: string;
	regions: Record<string, { label: string; sentence: string }>;
	statementMsgids: string[];
	statementStructure: Block[];
	settingsMsgids: Record<string, Record<string, string>>;
	fixtures: {
		markup: Record<string, string>;
		inks: Record<string, Record<string, unknown>>;
		statement: StatementFixture[];
	};
}

const po = (locale: string) =>
	`languages/website-accessibility-by-rankplus-${locale}.po`;
const SOURCES = [
	"includes/rpwa-brand.php",
	"includes/class-rpwa-widget.php",
	"includes/class-rpwa-statement.php",
	"includes/class-rpwa-settings.php",
	"assets/js/rpwa-widget.js",
	"assets/js/rpwa-form-labels.js",
	"assets/css/rpwa-widget.css",
	"assets/images/cursor-black.svg",
	"assets/images/cursor-white.svg",
	po("he_IL"),
	po("ar"),
	po("ru_RU"),
	po("de_DE"),
];

const wp = JSON.parse(
	readFileSync(resolve(import.meta.dirname, "../wp-render.json"), "utf8"),
) as Render;
const features = Object.values(wp.featureKeys).flat();
const tokens = (html: string) =>
	Array.from(html.matchAll(/%%s(\d+)%%/g), (m) => Number(m[1]));

/** What a visitor can read or hear: text nodes, aria-label and title. */
const readable = (html: string) => [
	...html.split(/<[^>]*>/),
	...Array.from(html.matchAll(/ (?:aria-label|title)="([^"]*)"/g), (m) => m[1] ?? ""),
];

describe("wp-render.json", () => {
	it("matches the WordPress plugin's files (else run `npm run wp`)", () => {
		const hash = createHash("sha256");
		for (const file of SOURCES) hash.update(readFileSync(resolve(WORDPRESS_FILES, file)));
		expect(wp.sourceHash).toBe(hash.digest("hex"));
	});

	it("lists the 31 features in three groups", () => {
		expect(Object.keys(wp.featureKeys)).toEqual(["navigation", "contrast", "content"]);
		expect(new Set(features).size).toBe(31);
		expect(features).toHaveLength(31);
	});

	it("keeps every translated string out of the template", () => {
		expect(wp.msgids.length).toBeGreaterThan(60);
		expect(new Set(wp.msgids).size).toBe(wp.msgids.length);
		expect(wp.template).toContain('id="rpwa-widget"');
		expect(wp.template).toContain('id="rpwa-filter-defs"');
		for (const word of (wp.msgids[0] ?? "").split(" "))
			expect(wp.template).not.toContain(word);
		for (const html of [wp.template, wp.skipLink]) {
			expect(tokens(html).length).toBeGreaterThan(0);
			for (const n of tokens(html)) expect(n).toBeLessThan(wp.msgids.length);
			for (const text of readable(html))
				expect(text.replace(/%%s\d+%%/g, "").replace("Rank+", "")).not.toMatch(/\p{L}/u);
		}
	});

	it("puts every other value into the template as a placeholder", () => {
		const names = Array.from(wp.template.matchAll(/%%([a-zA-Z]+)%%/g), (m) => m[1]);
		expect(names).toEqual([
			"dir", "position", "color", "onColor", "brandInk", "focusColor", "statementUrl",
		]);
	});

	it("follows a token whose text has %s with what fills it", () => {
		const filled = Array.from(wp.template.matchAll(/%%s(\d+)%%(?=%%s\d+%%|<strong>)/g), (m) => Number(m[1]));
		expect(filled).toHaveLength(10);
		expect(new Set(filled)).toEqual(
			new Set(tokens(wp.template).filter((n) => wp.msgids[n]?.includes("%s"))),
		);
	});

	it("points every script string at a token", () => {
		expect(Object.keys(wp.jsStrings)).toHaveLength(21);
		for (const n of Object.values(wp.jsStrings)) expect(wp.msgids[n]).toBeTruthy();
	});

	it("has a markup fixture for every variant", () => {
		const { markup } = wp.fixtures;
		expect(Object.keys(markup).sort()).toEqual(
			["all", "nocredit", "nostatement", "right", ...features.map((k) => `off:${k}`)].sort(),
		);
		for (const [name, html] of Object.entries(markup)) {
			expect(html).not.toContain("%%");
			if (name !== "all") expect(html).not.toBe(markup.all);
		}
		expect(new Set(Object.values(markup)).size).toBe(35);
	});

	it("has the colour fixtures", () => {
		expect(Object.keys(wp.fixtures.inks)).toEqual([
			"#1a66e8", "#000000", "#ffffff", "#777777", "#b04e00", "#ffd400",
		]);
		for (const ink of Object.values(wp.fixtures.inks))
			expect(Object.keys(ink)).toEqual(["legible", "onColor", "brandInk", "focusColor"]);
	});

	it("names the settings screen's texts", () => {
		const s = wp.settingsMsgids;
		expect(Object.keys(s.features ?? {}).sort()).toEqual([...features].sort());
		expect(Object.keys(s.sections ?? {})).toEqual(Object.keys(wp.featureKeys));
		expect(Object.keys(s.speechLangs ?? {})).toEqual(wp.speechLangs);
		expect(s.positions).toEqual({ left: "Left", right: "Right" });
		expect(Object.keys(s.fields ?? {})).toEqual([
			"enabled", "color", "position", "page", "speech_lang", "form_labels_autofix",
			"attribution", "statement_org", "statement_email", "statement_phone",
			"statement_jurisdiction",
		]);
	});

	it("has the four statement fixtures", () => {
		expect(
			wp.fixtures.statement.map((f) => [f.lang, f.region, f.email !== "", f.phone !== ""]),
		).toEqual([
			["en", "generic", true, true],
			["he", "il", true, true],
			["de", "de", true, true],
			["en", "us", false, false],
		]);
		for (const f of wp.fixtures.statement) expect(f.text).toContain("%%date%%");
	});

	it("describes the statement well enough to rebuild the English fixtures", () => {
		for (const f of wp.fixtures.statement.filter((s) => s.lang === "en")) {
			const values: Record<string, string> = {
				org: f.org, email: f.email, phone: f.phone, date: "%%date%%",
				regionSentence: wp.regions[f.region]?.sentence ?? "",
			};
			const shown: Record<string, boolean> = {
				always: true,
				email: f.email !== "",
				phone: f.phone !== "",
				emailOrPhone: f.email !== "" || f.phone !== "",
				noEmailOrPhone: f.email === "" && f.phone === "",
			};
			const lines = wp.statementStructure
				.filter((b) => {
					expect(shown).toHaveProperty(b.when);
					return shown[b.when];
				})
				.map((b) =>
					b.args.reduce(
						(text, arg) =>
							text.includes("%s")
								? text.replace("%s", () => values[arg] ?? "")
								: `${text} ${values[arg]}`,
						b.msgid,
					),
				);
			expect(lines).toEqual(f.text.split("\n"));
		}
		for (const b of wp.statementStructure) expect(wp.statementMsgids).toContain(b.msgid);
	});
});
