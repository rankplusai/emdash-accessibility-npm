/// <reference types="node" />

import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import { findWordPressFiles } from "../scripts/wordpress-files";

const NAME = "website-accessibility-by-rankplus";
let top: string;
const workspace = () => join(top, "workspace");

beforeEach(() => {
	top = mkdtempSync(join(tmpdir(), "wordpress-files-"));
	mkdirSync(workspace());
});
afterEach(() => rmSync(top, { recursive: true }));

it("finds the folder next to the workspace", () => {
	mkdirSync(join(top, NAME));
	expect(findWordPressFiles(workspace())).toBe(join(top, NAME));
});

it("finds the folder inside the workspace, and that one first", () => {
	mkdirSync(join(top, NAME));
	mkdirSync(join(workspace(), NAME));
	expect(findWordPressFiles(workspace())).toBe(join(workspace(), NAME));
});

it("says where it looked when there is none", () => {
	expect(() => findWordPressFiles(workspace())).toThrow(join(workspace(), NAME));
});
