/// <reference types="node" />

// Reads dist/, which this package's `test` script builds first.
import { execFileSync } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { STATEMENT_BLOCKS } from "../../core/src/generated/statement-data";
import { loaderScript } from "../../core/src/loader";
import pkg from "../package.json";
import { createHost } from "./host";

const root = resolve(import.meta.dirname, "..");
const read = (name: string) => readFileSync(resolve(root, name), "utf8");
const files = readdirSync(resolve(root, "dist"), { recursive: true }) as string[];

describe("dist/", () => {
	it("has the code and its types, and no source map", () => {
		expect(files.sort()).toEqual(["index.d.mts", "index.mjs"]);
	});

	it.each(files)("%s imports from emdash alone", (name) => {
		const code = read(`dist/${name}`);
		const imported = [...code.matchAll(/^\s*(?:import|export)\b[^;\n]*?\bfrom\s*["']([^"']+)["']|\b(?:import|require)\s*\(\s*["']([^"']+)["']|^\s*import\s*["']([^"']+)["']/gm)];
		expect([...new Set(imported.map((m) => m[1] ?? m[2] ?? m[3]))]).toEqual(["emdash"]);
		expect(code).not.toContain("wp-render");
	});

	it.each(files)("%s says nothing about the machine it was built on", (name) => {
		const code = read(`dist/${name}`);
		for (const text of ["/Users/", "/home/", "file://", "sourceMappingURL"]) expect(code).not.toContain(text);
	});

	it("has the statement generator", () => {
		expect(read("dist/index.mjs")).toContain(STATEMENT_BLOCKS[0]!.msgid);
	});

	it("works in EmDash under the package's own name", async () => {
		// As the site's configuration and EmDash import it.
		const name: string = pkg.name;
		const built = (await import(name)) as typeof import("../src/index");
		expect(built.accessibility().entrypoint).toBe(name);
		const host = await createHost(built.createPlugin());
		expect(await host.fragments("/")).toMatchObject([{ code: loaderScript("rankplus-accessibility") }]);
		expect((await host.request("config")).status).toBe(200);
		await host.dispose();
	});
});

describe("the npm package", () => {
	it("holds only what a site needs", () => {
		const [packed] = JSON.parse(
			execFileSync("npm", ["pack", "--dry-run", "--json", "--ignore-scripts"], { cwd: root, encoding: "utf8" }),
		) as [{ files: { path: string }[] }];
		expect(packed.files.map((file) => file.path).sort()).toEqual(
			["LICENSE", "README.md", "package.json", ...files.map((name) => `dist/${name}`)].sort(),
		);
	});

	it("runs nothing when it is installed, and brings nothing along", () => {
		for (const script of ["preinstall", "install", "postinstall", "prepare"])
			expect(pkg.scripts).not.toHaveProperty(script);
		expect(pkg).not.toHaveProperty("dependencies");
		expect(pkg.peerDependencies).toEqual({ emdash: ">=1.8.0" });
	});

	it("names its source repository", () => {
		expect(pkg.repository).toEqual({ type: "git", url: "git+https://github.com/rankplusai/emdash-accessibility-npm.git" });
		expect(read("README.md")).toContain("Source: <https://github.com/rankplusai/emdash-accessibility-npm>");
	});

	it("has the whole licence", () => {
		const licence = read("LICENSE");
		expect(licence.trimStart()).toMatch(/^GNU GENERAL PUBLIC LICENSE\s+Version 2, June 1991/);
		expect(licence).toContain("END OF TERMS AND CONDITIONS");
		expect(licence).toContain("How to Apply These Terms to Your New Programs");
	});
});
