import type en from "../strings/en.json";

export const LANGS = ["en", "he", "ar", "ru", "de"] as const;
export type Lang = (typeof LANGS)[number];

/** Keys of core/strings/en.json. */
export type OwnStringId = keyof typeof en;

/** Without the statement tab's when the package has no statement. */
type OwnStrings = Readonly<Partial<Record<OwnStringId, string>>>;

/** The strings one package carries; written by core/scripts/build-strings.mjs. */
export interface Catalog {
	/** Languages of the statement's texts, English included; empty when the package has no statement. */
	statementLangs: readonly Lang[];
	/** Languages of the settings screen: `own` and the WordPress labels. */
	adminLangs: readonly Lang[];
	/** The first `toolbarCount` msgids are the toolbar's, in token order. */
	toolbarCount: number;
	/** Script string key → index in `msgids`. */
	js: Readonly<Record<string, number>>;
	/** The WordPress plugin's English texts. */
	msgids: readonly string[];
	/** Aligned with `msgids`; "" or past the end: not carried in this language. */
	wp: Readonly<Record<Exclude<Lang, "en">, readonly string[]>>;
	/** The EmDash-only strings. */
	own: { readonly en: OwnStrings } & Readonly<Partial<Record<Lang, OwnStrings>>>;
}

let current: { catalog: Catalog; index: Map<string, number> } | undefined;

/** Each package's entry calls this once, when it loads. */
export function setCatalog(c: Catalog): void {
	current = { catalog: c, index: new Map(c.msgids.map((msgid, n) => [msgid, n])) };
}

function loaded() {
	if (!current) throw new Error("Rank+ accessibility: setCatalog() must run before any string is read");
	return current;
}

/** The language of a tag such as "he-IL"; English when it is not one of ours. */
export function pickLang(tag: string | null | undefined): Lang {
	const first = (tag ?? "").split(/[-_]/, 1)[0]?.trim().toLowerCase();
	return LANGS.find((lang) => lang === first) ?? "en";
}

export function isRtl(lang: Lang): boolean {
	return lang === "he" || lang === "ar";
}

/** The languages the statement can be written in; none in a package without one. */
export function statementLangs(): Lang[] {
	return [...loaded().catalog.statementLangs];
}

/** The languages the settings screen can be shown in. */
export function adminLangs(): Lang[] {
	return [...loaded().catalog.adminLangs];
}

/** The toolbar's texts; index N fills the template's %%sN%% token. */
export function toolbarStrings(lang: Lang): string[] {
	const { msgids, toolbarCount, wp: texts } = loaded().catalog;
	return (lang === "en" ? msgids : texts[lang]).slice(0, toolbarCount);
}

/** The toolbar script's texts by key. */
export function jsStrings(lang: Lang): Record<string, string> {
	const texts = toolbarStrings(lang);
	return Object.fromEntries(Object.entries(loaded().catalog.js).map(([key, n]) => [key, texts[n] ?? ""]));
}

/** A WordPress string by its English text; that text when no translation is carried. */
export function wp(lang: Lang, msgid: string): string {
	const { catalog, index } = loaded();
	if (lang === "en") return msgid;
	return catalog.wp[lang][index.get(msgid) ?? -1] || msgid;
}

/** A string that exists only in the EmDash packages; else its English text, else "". */
export function t(lang: Lang, id: OwnStringId): string {
	const { own } = loaded().catalog;
	return own[lang]?.[id] ?? own.en[id] ?? "";
}
