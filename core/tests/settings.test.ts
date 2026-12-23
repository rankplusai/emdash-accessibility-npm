import { describe, expect, it } from "vitest";
import render from "../wp-render.json";
import { DEFAULTS, loadSettings, sanitizeSettings, saveSettings, type Settings, type SettingsStore } from "../src/settings";

const clean = (input: unknown, base: Settings = DEFAULTS) => sanitizeSettings(input, base);
const featureKeys = Object.values(render.featureKeys).flat();

function memoryStore(initial?: unknown): SettingsStore & { data: Map<string, unknown> } {
	const data = new Map<string, unknown>(initial === undefined ? [] : [["rpwa", initial]]);
	return {
		data,
		get: async <T>(key: string) => (data.has(key) ? (structuredClone(data.get(key)) as T) : null),
		set: async (key, value) => void data.set(key, structuredClone(value)),
	};
}

const custom: Settings = {
	enabled: true,
	color: "#b04e00",
	position: "right",
	features: { ...Object.fromEntries(featureKeys.map((key) => [key, true])), magnifier: false },
	speechLang: "he",
	formLabels: false,
	statementUrl: "/accessibility",
	credit: false,
	statement: { org: "Example", email: "a@example.com", phone: "+972 3-555-0100", region: "il", lang: "he" },
};

describe("DEFAULTS", () => {
	it("holds the documented values", () => {
		expect(DEFAULTS).toEqual({
			enabled: false,
			color: render.defaultColor,
			position: "left",
			features: Object.fromEntries(featureKeys.map((key) => [key, true])),
			speechLang: "auto",
			formLabels: true,
			statementUrl: "",
			credit: true,
			statement: { org: "", email: "", phone: "", region: "generic", lang: "en" },
		});
		expect(featureKeys).toHaveLength(31);
	});

	it("is frozen all the way down", () => {
		for (const part of [DEFAULTS, DEFAULTS.features, DEFAULTS.statement]) expect(Object.isFrozen(part)).toBe(true);
	});
});

describe("sanitizeSettings", () => {
	it("returns DEFAULTS for an empty object", () => {
		expect(clean({})).toEqual({ settings: DEFAULTS, errors: {} });
	});

	it("returns DEFAULTS without throwing for input that is not an object", () => {
		for (const input of [null, undefined, "x", [], 42, true]) expect(clean(input)).toEqual({ settings: DEFAULTS, errors: {} });
	});

	it("takes a whole valid object", () => {
		expect(clean(custom)).toEqual({ settings: custom, errors: {} });
	});

	it("keeps base for wrong-typed fields", () => {
		const input = {
			enabled: "yes", color: 5, position: ["right"], features: [false], speechLang: {},
			formLabels: 0, statementUrl: null, credit: "false",
			statement: { org: 1, email: [], phone: {}, region: "mars", lang: "fr" },
		};
		expect(clean(input)).toEqual({ settings: DEFAULTS, errors: {} });
		expect(clean(input, custom)).toEqual({ settings: custom, errors: {} });
		expect(clean({ statement: "x" }).settings.statement).toEqual(DEFAULTS.statement);
		expect(clean({ features: { magnifier: "false" } }).settings.features.magnifier).toBe(true);
	});

	it("refuses a colour no ink reads on", () => {
		const { settings, errors } = clean({ color: "#777777" }, custom);
		expect(errors).toEqual({ color: "color_unreadable" });
		expect(settings.color).toBe(custom.color);
	});

	it("refuses a value that is not a colour", () => {
		const { settings, errors } = clean({ color: "red" });
		expect(errors).toEqual({ color: "color_invalid" });
		expect(settings.color).toBe(DEFAULTS.color);
	});

	it("normalises a colour and leaves it alone when empty", () => {
		expect(clean({ color: "  #FD0 " }).settings.color).toBe("#ffdd00");
		expect(clean({ color: "" }, custom)).toEqual({ settings: custom, errors: {} });
	});

	it("refuses statement addresses that are not a local path or http(s)", () => {
		for (const statementUrl of [
			"javascript:alert(1)", "//evil.example/x", "/\\evil", "/a b", "https://exa mple.com",
			"accessibility", "https://", "https:///x", "https://a.example\\@b.example", "/a\nb", "/a\u0000b",
			"data:text/html,x", "ftp://example.com",
		]) {
			const { settings, errors } = clean({ statementUrl }, custom);
			expect(errors, statementUrl).toEqual({ statementUrl: "url_invalid" });
			expect(settings.statementUrl).toBe(custom.statementUrl);
		}
	});

	it("accepts a path, a full address and an empty one", () => {
		for (const statementUrl of ["/", "/accessibility", "https://example.com/a", "http://example.com", "HTTPS://EXAMPLE.COM/x", ""]) {
			expect(clean({ statementUrl }, custom)).toEqual({ settings: { ...custom, statementUrl }, errors: {} });
		}
		expect(clean({ statementUrl: "  /a  " }).settings.statementUrl).toBe("/a");
	});

	it("caps texts by characters", () => {
		expect(clean({ statement: { org: "x".repeat(5000) } }).settings.statement.org).toHaveLength(200);
		expect(clean({ statement: { org: "\u{1F600}".repeat(300) } }).settings.statement.org).toBe("\u{1F600}".repeat(200));
		expect(clean({ statement: { phone: "1".repeat(100) } }).settings.statement.phone).toHaveLength(40);
		expect(clean({ statementUrl: "/" + "a".repeat(900) }).settings.statementUrl).toHaveLength(500);
		expect(clean({ statement: { email: "a@b.co" + "o".repeat(400) } }).settings.statement.email).toHaveLength(254);
	});

	it("gives a capped text that does not change when sanitized again", () => {
		const once = clean({ statement: { org: "x".repeat(199) + " y" } }).settings;
		expect(once.statement.org).toBe("x".repeat(199));
		expect(clean(once).settings).toEqual(once);
	});

	it("trims texts and strips control characters", () => {
		const { statement } = clean({ statement: { org: " Example\r\n\tLtd ", phone: " +1 (555)\u0007 010 ext. 2\n" } }).settings;
		expect(statement.org).toBe("Example Ltd");
		expect(statement.phone).toBe("+1 (555) 010 ext. 2");
	});

	it("checks the email address", () => {
		for (const email of ["a@b", "a", "@b.co", "a@.co", "a@b.", "a@b@c.co", "a b@c.co", "a@c .co", "a\u0000@c.co"]) {
			const { settings, errors } = clean({ statement: { email } }, custom);
			expect(errors, email).toEqual({ email: "email_invalid" });
			expect(settings.statement.email).toBe(custom.statement.email);
		}
		expect(clean({ statement: { email: " a@b.co " } }).settings.statement.email).toBe("a@b.co");
		expect(clean({ statement: { email: "" } }, custom).settings.statement.email).toBe("");
	});

	it("accepts every language and region", () => {
		for (const lang of ["en", "he", "ar", "ru", "de"]) expect(clean({ statement: { lang } }).settings.statement.lang).toBe(lang);
		for (const region of Object.keys(render.regions)) expect(clean({ statement: { region } }, custom).settings.statement.region).toBe(region);
		for (const speechLang of render.speechLangs) expect(clean({ speechLang }, custom).settings.speechLang).toBe(speechLang);
	});

	it("keeps position and speech language inside their lists", () => {
		expect(clean({ position: "top" }).settings.position).toBe("left");
		expect(clean({ speechLang: "fr" }).settings.speechLang).toBe("auto");
	});

	it("drops unknown keys and takes missing features from base", () => {
		const { settings } = clean({ nope: 1, features: { nope: true, magnifier: false }, statement: { nope: 1 } });
		expect(settings).toEqual({ ...DEFAULTS, features: { ...DEFAULTS.features, magnifier: false } });
		expect(Object.keys(settings.features)).toEqual(featureKeys);
	});

	it("is not polluted by __proto__ or constructor keys", () => {
		const input = JSON.parse(
			'{"__proto__":{"enabled":true},"constructor":{"x":1},"features":{"__proto__":{"magnifier":false,"polluted":true},"constructor":false},"statement":{"__proto__":{"org":"x"}}}',
		);
		expect(clean(input)).toEqual({ settings: DEFAULTS, errors: {} });
		expect(Object.getPrototypeOf(clean(input).settings.features)).toBe(Object.prototype);
		expect("polluted" in {}).toBe(false);
	});

	it("does not mutate base and shares no object with it", () => {
		const base = structuredClone(custom);
		const { settings } = clean({ color: "#000", features: { magnifier: true }, statement: { org: "Other" } }, base);
		expect(base).toEqual(custom);
		expect(settings.features).not.toBe(base.features);
		expect(settings.statement).not.toBe(base.statement);
		const fresh = clean({}).settings;
		fresh.features.magnifier = false;
		fresh.statement.org = "x";
		expect(DEFAULTS.features.magnifier).toBe(true);
		expect(DEFAULTS.statement.org).toBe("");
	});
});

describe("loadSettings and saveSettings", () => {
	it("returns DEFAULTS for an empty store", async () => {
		expect(await loadSettings(memoryStore())).toEqual(DEFAULTS);
	});

	it("does not trust what was stored", async () => {
		expect((await loadSettings(memoryStore({ color: "<script>" }))).color).toBe(DEFAULTS.color);
		expect((await loadSettings(memoryStore({ color: "#777777", enabled: true }))).color).toBe(DEFAULTS.color);
		expect(await loadSettings(memoryStore("broken"))).toEqual(DEFAULTS);
	});

	it("round-trips under the key rpwa", async () => {
		const store = memoryStore();
		await saveSettings(store, custom);
		expect([...store.data.keys()]).toEqual(["rpwa"]);
		expect(await loadSettings(store)).toEqual(custom);
	});
});
