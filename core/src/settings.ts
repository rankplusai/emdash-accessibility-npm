// The owner's settings. The checks are those of the WordPress plugin's
// settings screen: a refused value keeps the previous one.

import { legibleInk, normalizeHex } from "./color";
import { DEFAULT_COLOR, FEATURE_KEYS, REGION_KEYS, SPEECH_LANGS } from "./generated/constants";
import { LANGS, type Lang } from "./i18n";

export type Region = "generic" | "us" | "eu" | "de" | "uk" | "au" | "il";

export interface Settings {
	enabled: boolean;
	color: string;
	position: "left" | "right";
	features: Record<string, boolean>;
	speechLang: "auto" | Lang;
	formLabels: boolean;
	statementUrl: string;
	credit: boolean;
	statement: { org: string; email: string; phone: string; region: Region; lang: Lang };
}

export type FieldError = "color_invalid" | "color_unreadable" | "url_invalid" | "email_invalid";

export interface SettingsStore {
	get<T>(key: string): Promise<T | null>;
	set(key: string, value: unknown): Promise<void>;
}

const STORE_KEY = "rpwa";
const FEATURES: readonly string[] = Object.values(FEATURE_KEYS).flat();
const POSITIONS = ["left", "right"] as const;
const REGIONS: readonly Region[] = REGION_KEYS;
const VOICES: readonly Settings["speechLang"][] = SPEECH_LANGS;

export const DEFAULTS: Settings = Object.freeze<Settings>({
	enabled: false,
	color: DEFAULT_COLOR,
	position: "left",
	features: Object.freeze(Object.fromEntries(FEATURES.map((key) => [key, true]))),
	speechLang: "auto",
	formLabels: true,
	statementUrl: "",
	credit: true,
	statement: Object.freeze<Settings["statement"]>({ org: "", email: "", phone: "", region: "generic", lang: "en" }),
});

/** An own property of a plain object; inherited keys never count. */
function read(source: unknown, key: string): unknown {
	if (typeof source !== "object" || source === null || Array.isArray(source)) return undefined;
	return Object.hasOwn(source, key) ? (source as Record<string, unknown>)[key] : undefined;
}

const flag = (v: unknown, base: boolean): boolean => (typeof v === "boolean" ? v : base);

const pick = <T extends string>(v: unknown, list: readonly T[], base: T): T =>
	list.find((item) => item === v) ?? base;

/** Trimmed and cut to `max` characters, never through a surrogate pair. */
const cap = (v: string, max: number): string => Array.from(v.trim()).slice(0, max).join("").trimEnd();

/** A local path or an http(s) address, with no backslash, space or control character. */
const isStatementUrl = (v: string): boolean =>
	v === "" || (!/[\\\s\p{Cc}]/u.test(v) && /^(?:\/(?!\/)|https?:\/\/[^/?#])/i.test(v));

const isEmail = (v: string): boolean =>
	v === "" || /^[^@\s\p{Cc}]+@[^@\s\p{Cc}]+\.[^@\s\p{Cc}]+$/u.test(v);

/** `input` is untrusted. A field that is missing, mistyped or refused takes `base`'s value. */
export function sanitizeSettings(
	input: unknown,
	base: Settings,
): { settings: Settings; errors: Partial<Record<"color" | "statementUrl" | "email", FieldError>> } {
	const errors: Partial<Record<"color" | "statementUrl" | "email", FieldError>> = {};
	const features = read(input, "features");
	const statement = read(input, "statement");

	let color = base.color;
	const rawColor = read(input, "color");
	if (typeof rawColor === "string" && rawColor.trim() !== "") {
		const hex = normalizeHex(rawColor.trim());
		if (hex === null) errors.color = "color_invalid";
		else if (!legibleInk(hex)) errors.color = "color_unreadable";
		else color = hex;
	}

	let statementUrl = base.statementUrl;
	const rawUrl = read(input, "statementUrl");
	if (typeof rawUrl === "string") {
		const url = cap(rawUrl, 500);
		if (isStatementUrl(url)) statementUrl = url;
		else errors.statementUrl = "url_invalid";
	}

	let email = base.statement.email;
	const rawEmail = read(statement, "email");
	if (typeof rawEmail === "string") {
		const address = cap(rawEmail, 254);
		if (isEmail(address)) email = address;
		else errors.email = "email_invalid";
	}

	const org = read(statement, "org");
	const phone = read(statement, "phone");

	return {
		settings: {
			enabled: flag(read(input, "enabled"), base.enabled),
			color,
			position: pick(read(input, "position"), POSITIONS, base.position),
			features: Object.fromEntries(
				FEATURES.map((key) => [key, flag(read(features, key), base.features[key] ?? true)]),
			),
			speechLang: pick(read(input, "speechLang"), VOICES, base.speechLang),
			formLabels: flag(read(input, "formLabels"), base.formLabels),
			statementUrl,
			credit: flag(read(input, "credit"), base.credit),
			statement: {
				org: typeof org === "string" ? cap(org.replace(/\p{Cc}+/gu, " "), 200) : base.statement.org,
				email,
				phone: typeof phone === "string" ? cap(phone.replace(/\p{Cc}/gu, ""), 40) : base.statement.phone,
				region: pick(read(statement, "region"), REGIONS, base.statement.region),
				lang: pick(read(statement, "lang"), LANGS, base.statement.lang),
			},
		},
		errors,
	};
}

/** What is stored may be old or edited by hand, so it is checked like any input. */
export async function loadSettings(store: SettingsStore): Promise<Settings> {
	return sanitizeSettings(await store.get<unknown>(STORE_KEY), DEFAULTS).settings;
}

export async function saveSettings(store: SettingsStore, s: Settings): Promise<void> {
	await store.set(STORE_KEY, s);
}
