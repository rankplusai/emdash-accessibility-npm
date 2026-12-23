// @vitest-environment happy-dom
/// <reference types="node" />

// A snippet that was pasted into a layout stays there, whatever version of the
// plugin the site runs later. released-snippets/ holds every one that was
// released; each must work with today's routes and toolbar.

import { readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { loaderSnippet } from "../src/loader";
import {
	answer, fail, fetched, firstLabel, label, navigate, routes, run, settle, urls, usePage, widgets,
} from "./page";

const FOLDER = resolve(import.meta.dirname, "released-snippets");
const DIRECTORY_ID = "r_rmfdxemgftgxikcq";
// Anything that is no text file, such as .DS_Store, is no snippet. A text file
// with another name than a version's fails below: it may be one, or a stray copy.
const texts = readdirSync(FOLDER).filter((file) => file.endsWith(".txt"));
const isVersion = (file: string) => /^\d+\.\d+\.\d+\.txt$/.test(file);
const files = texts.filter(isVersion).sort((a, b) => a.localeCompare(b, "en", { numeric: true }));
const read = (file: string) => readFileSync(resolve(FOLDER, file), "utf8");
const scriptOf = (file: string) => /^<script is:inline>\n([\s\S]*)\n<\/script>$/.exec(read(file))![1]!;

usePage();

it("every text file is named after a version", () => {
	const strays = texts.filter((file) => !isVersion(file));
	expect(strays, `not <version>.txt, delete or rename in core/tests/released-snippets/: ${strays.join(", ")}`).toEqual([]);
});

it("the newest is today's: a changed loader needs a new file here, next to the old ones", () => {
	expect(files).not.toEqual([]);
	expect(read(files.at(-1)!)).toBe(loaderSnippet(DIRECTORY_ID));
});

describe.each(files)("the snippet of %s", (file) => {
	const start = async () => {
		expect(() => run(scriptOf(file))).not.toThrow();
		await settle();
	};

	it("shows the toolbar in the page's language", async () => {
		document.documentElement.lang = "he";
		await start();
		expect(widgets()).toBe(1);
		expect(firstLabel()).toBe(label("he"));
		for (const url of urls()) expect(url).toMatch(new RegExp(`^/_emdash/api/plugins/${DIRECTORY_ID}/(config|toolbar)\\?`));
	});

	it("follows a client-side move to a page in another language, and back", async () => {
		await start();
		expect(firstLabel()).toBe(label("en"));
		navigate("he");
		await settle();
		expect(firstLabel()).toBe(label("he"));
		navigate("en");
		await settle();
		expect(firstLabel()).toBe(label("en"));
		expect(widgets()).toBe(1);
	});

	it.each(["/config", "/toolbar"])("leaves the page alone when %s fails", async (route) => {
		for (const failing of [
			() => fail(route),
			() => fetched.mockImplementation(async (url) => (url.includes(route) ? answer(null, 500) : routes(url))),
		]) {
			delete (window as { __rpwaLoader?: unknown }).__rpwaLoader;
			failing();
			await start();
			expect(widgets()).toBe(0);
		}
	});

	it("keeps the toolbar when the request for another language fails", async () => {
		await start();
		fail("/config");
		navigate("he");
		await settle();
		expect(firstLabel()).toBe(label("en"));
	});
});
