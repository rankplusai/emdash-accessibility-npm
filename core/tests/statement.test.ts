/// <reference types="node" />

import { readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { CATALOG } from "../src/generated/catalog.native";
import { LANGS, setCatalog, wp, type Lang } from "../src/i18n";
import type { Region, Settings } from "../src/settings";
import { buildStatement } from "../src/statement";
import render from "../wp-render.json";

// Midday UTC, so the day is the same in every time zone.
const DATE = new Date("2026-12-23T12:00:00Z");
const SITE = "Example Site";

type Statement = Settings["statement"];
const statement = (over: Partial<Statement> = {}): Statement => ({
	org: "Example Org",
	email: "a11y@example.com",
	phone: "+1 555 0100",
	region: "generic",
	lang: "en",
	...over,
});

const longDate = (lang: Lang, date: Date) => new Intl.DateTimeFormat(lang, { dateStyle: "long" }).format(date);
/** The text's lines without list markers and blank lines, the date masked. */
const lines = (text: string, lang: Lang) =>
	text
		.replace(longDate(lang, DATE), () => "%%date%%")
		.split("\n")
		.filter((line) => line !== "")
		.map((line) => line.replace(/^- /, ""));
const build = (over: Partial<Statement> = {}, site = SITE) => buildStatement(statement(over), site, DATE);

beforeAll(() => setCatalog(CATALOG));
afterEach(() => vi.useRealTimers());

describe("buildStatement", () => {
	it.each(render.fixtures.statement)("says what WordPress says ($lang, $region, $email)", (f) => {
		const { org, email, phone } = f;
		const { text } = build({ org, email, phone, region: f.region as Region, lang: f.lang as Lang });
		expect(lines(text, f.lang as Lang)).toEqual(f.text.split("\n"));
	});

	it("separates blocks with one blank line and keeps a list together", () => {
		const { text } = build();
		const blocks = text.split("\n\n");
		expect(text).toBe(text.trim());
		expect(text).not.toContain("\n\n\n");
		const lists = blocks.filter((block) => block.startsWith("- "));
		expect(lists.map((list) => list.split("\n").length)).toEqual([6, 2]);
		for (const list of lists) for (const item of list.split("\n")) expect(item.startsWith("- ")).toBe(true);
		for (const block of blocks.filter((b) => !b.startsWith("- "))) expect(block).not.toContain("\n");
		expect(blocks).toContain("Conformance standard");
		expect(lists[1]).toBe("- Email: a11y@example.com\n- Phone: +1 555 0100");
	});

	it("lists only the contact details that are set", () => {
		for (const lang of LANGS) {
			const none = build({ lang, email: "", phone: "" }).text;
			expect(none).not.toContain(wp(lang, "Email:"));
			expect(none).not.toContain(wp(lang, "Phone:"));
			expect(none.split("\n\n").filter((b) => b.startsWith("- "))).toHaveLength(1);
		}
		const emailOnly = build({ phone: "" }).text;
		expect(emailOnly).toContain("\n\n- Email: a11y@example.com\n\n");
		expect(emailOnly).not.toContain("Phone:");
		const phoneOnly = build({ email: "" }).text;
		expect(phoneOnly).toContain("\n\n- Phone: +1 555 0100\n\n");
		expect(phoneOnly).not.toContain("Email:");
	});

	it("is written in the chosen language throughout", () => {
		const english = lines(build().text, "en");
		for (const lang of LANGS.filter((l) => l !== "en")) {
			const own = lines(build({ lang }).text, lang);
			expect(own).toHaveLength(english.length);
			// The WordPress catalogue's Russian for "Email:" is "Email:".
			for (const line of own.filter((l) => l !== "Email: a11y@example.com" || lang !== "ru"))
				expect(english).not.toContain(line);
			expect(own.join("\n")).not.toContain("%s");
		}
	});

	it("titles the statement in its language and leaves the title out of the text", () => {
		expect(build().title).toBe("Accessibility Statement");
		const he = build({ lang: "he" });
		expect(he.title).toBe(wp("he", "Accessibility Statement"));
		expect(he.title).not.toBe("Accessibility Statement");
		expect(he.text.split("\n")).not.toContain(he.title);
	});

	it("does not double the full stop after a date that ends in one", () => {
		const date = longDate("ru", DATE);
		expect(date.endsWith(".")).toBe(true);
		expect(build({ lang: "ru" }).text.endsWith(`: ${date}`)).toBe(true);
		for (const lang of LANGS) expect(build({ lang }).text).not.toMatch(/(?<!\.)\.\.$/);
	});

	it("puts values in as plain text", () => {
		const org = "A $& %s <b>x</b>";
		const value = "$1 $' %s <i>y</i>";
		for (const lang of LANGS) {
			const { text } = build({ lang, org, email: value, phone: value });
			expect(text).toContain(org);
			expect(text).toContain(`${wp(lang, "Email:")} ${value}`);
			expect(text).toContain(`${wp(lang, "Phone:")} ${value}`);
		}
		expect(build({ org: "" }, org).text).toContain(org);
	});

	it("uses the site name when there is no organisation", () => {
		for (const org of ["", "   "]) expect(build({ org }).text.startsWith(`${SITE} is committed`)).toBe(true);
	});

	it("falls back for a language or region it does not know", () => {
		expect(build({ lang: "fr" as Lang })).toEqual(build({ lang: "en" }));
		for (const region of ["mars", "constructor"]) expect(build({ region: region as Region })).toEqual(build());
	});

	it("dates an invalid date today", () => {
		vi.useFakeTimers({ now: DATE });
		expect(buildStatement(statement(), SITE, new Date("nonsense"))).toEqual(build());
	});
});

describe("the statement's modules", () => {
	const SRC = resolve(import.meta.dirname, "../src");
	const sources = readdirSync(SRC)
		.filter((name) => name.endsWith(".ts"))
		.map((name) => [name, readFileSync(resolve(SRC, name), "utf8")] as const);

	const importing = (pattern: RegExp) => sources.filter(([, code]) => pattern.test(code)).map(([name]) => name);

	it("are imported by the statement tab only", () => {
		expect(importing(/["']\.\/statement(\.[jt]s)?["']/)).toEqual(["admin-statement.ts"]);
		expect(importing(/generated\/statement-data/)).toEqual(["statement.ts"]);
	});

	it("reach a package only when it imports the statement tab itself", () => {
		const names = sources.map(([name]) => name);
		for (const name of ["admin.ts", "handlers.ts", "loader.ts", "config.ts", "i18n.ts"]) expect(names).toContain(name);
		expect(importing(/["']\.\/admin-statement(\.[jt]s)?["']/)).toEqual([]);
	});

	it("do not import the toolbar, the routes or the settings code", () => {
		const code = sources.find(([name]) => name === "statement.ts")?.[1] ?? "";
		const imports = Array.from(code.matchAll(/^import (?!type ).*from "([^"]+)";$/gm), (m) => m[1]);
		expect(imports).toEqual(["./generated/statement-data", "./i18n"]);
	});
});
