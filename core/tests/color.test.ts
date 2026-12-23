import { describe, expect, it } from "vitest";
import render from "../wp-render.json";
import { inks, legibleInk, normalizeHex } from "../src/color";

describe("colour helpers match the WordPress plugin", () => {
	for (const [hex, expected] of Object.entries(render.fixtures.inks)) {
		it(hex, () => {
			const { legible, ...tokens } = expected;
			expect(legibleInk(hex)).toBe(legible);
			expect(inks(hex)).toEqual({ color: hex, ...tokens });
		});
	}

	it("answers for a value that is not a colour as the PHP does", () => {
		expect(legibleInk("red")).toBe(false);
		expect(inks("red")).toEqual({ color: "red", onColor: "#ffffff", brandInk: "#0e1a2b", focusColor: "#0e1a2b" });
	});
});

describe("normalizeHex", () => {
	it("returns lower-case #rrggbb", () => {
		expect(normalizeHex("#1A66E8")).toBe("#1a66e8");
		expect(normalizeHex("#AbC")).toBe("#aabbcc");
	});

	it("refuses everything else", () => {
		for (const value of ["1a66e8", "#12", "#1234", "#1234567", "#ggg", "red", "", " #fff", "#fff\n", null, 5, ["#fff"]])
			expect(normalizeHex(value)).toBeNull();
	});
});
