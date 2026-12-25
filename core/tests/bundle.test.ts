/// <reference types="node" />

// The two strings a page loads: what they may contain and how big they are.

import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { BUNDLE_VERSION, TOOLBAR_CSS, TOOLBAR_JS } from "../src/generated/bundle";
import { LANGS } from "../src/i18n";

const CORE = resolve(import.meta.dirname, "..");
// A tripwire, not a limit: it is there so that growth is noticed. The limit is
// the directory package's, which carries both strings.
const BUDGET = 97_500;
const js = Buffer.byteLength(TOOLBAR_JS);
const css = Buffer.byteLength(TOOLBAR_CSS);

describe("toolbar bundle", () => {
	it(`fits its budget: script ${js} + style ${css} = ${js + css} of ${BUDGET} bytes`, () => {
		expect(js + css).toBeLessThanOrEqual(BUDGET);
	});

	it("carries the two cursor drawings inside the stylesheet", () => {
		expect(TOOLBAR_CSS).not.toContain("../images/");
		const cursors = TOOLBAR_CSS.match(/cursor:\s*url\(["']?data:image\/svg\+xml/g);
		expect(cursors).toHaveLength(2);
		expect(TOOLBAR_CSS).not.toMatch(/@import/);
	});

	it("names no other address", () => {
		for (const text of [TOOLBAR_JS, TOOLBAR_CSS]) {
			const rest = text
				.replaceAll("https://www.rankplus.io/", "")
				.replaceAll("http://www.w3.org/", "");
			expect(rest).not.toMatch(/https?:\/\/[^/"'`|)\s]/i);
		}
	});

	it("is a script that parses", () => {
		expect(() => new Function(TOOLBAR_JS)).not.toThrow();
	});

	it("has a version that changes with either string", () => {
		expect(BUNDLE_VERSION).toMatch(/^1\.0\.1-[0-9a-f]{8}$/);
		const hash = createHash("sha256").update(`${TOOLBAR_JS}\n${TOOLBAR_CSS}`).digest("hex");
		expect(BUNDLE_VERSION).toBe(`1.0.1-${hash.slice(0, 8)}`);
	});

	it("is the same every time it is generated", () => {
		const dir = mkdtempSync(resolve(tmpdir(), "rpwa-bundle-"));
		try {
			execFileSync(process.execPath, [resolve(CORE, "scripts/build-bundle.mjs"), resolve(dir, "bundle.ts")]);
			expect(readFileSync(resolve(dir, "bundle.ts"), "utf8")).toBe(
				readFileSync(resolve(CORE, "src/generated/bundle.ts"), "utf8"),
			);
		} finally {
			rmSync(dir, { recursive: true });
		}
	});
});

describe("shell source", () => {
	it("knows the languages the server knows", () => {
		const shell = readFileSync(resolve(CORE, "shell/shell.js"), "utf8");
		expect(shell).toContain(`var LANGS = [${LANGS.map((lang) => `'${lang}'`).join(", ")}];`);
	});

	it("parses HTML once, from the build-time constant, and never builds code", () => {
		const shell = readFileSync(resolve(CORE, "shell/shell.js"), "utf8");
		expect(shell.match(/innerHTML/g)).toHaveLength(1);
		expect(shell).not.toMatch(/insertAdjacentHTML|outerHTML|document\.write|\beval\b|new Function/);
	});
});
