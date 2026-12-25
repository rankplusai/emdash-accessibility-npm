// The two JSON routes both packages serve. The host supplies the storage.

import type { Block, FormField } from "@emdash-cms/blocks";
import { buildConfig, type ToolbarConfig } from "./config";
import { BUNDLE_VERSION, TOOLBAR_CSS, TOOLBAR_JS } from "./generated/bundle";
import { type Lang, pickLang } from "./i18n";
import { loadSettings, type Settings, type SettingsStore } from "./settings";

/** The accessibility statement, for a package that has one (core/src/admin-statement.ts). */
export interface StatementFeature {
	/** The `action_id` of its form. */
	action: string;
	/** The Statement tab of the settings screen: its label and blocks. */
	panel(ctx: {
		lang: Lang;
		statement: Settings["statement"];
		siteName: string;
		/** Makes the form's block: its id and its save button. */
		form: (fields: FormField[]) => Block;
	}): { label: string; blocks: Block[] };
	/** The form's submitted values, untrusted, as a partial Settings for sanitizeSettings(). */
	change(values: Record<string, unknown>): unknown;
}

export interface Host {
	settings: SettingsStore;
	kv: { get<T>(k: string): Promise<T | null>; set(k: string, v: unknown): Promise<void> };
	pluginId: string;
	variant: "registry" | "native";
	statement?: StatementFeature;
}

export const CONFIG_CACHE = "public, max-age=60";
export const TOOLBAR_CACHE = "public, max-age=86400";

/** Where the time of the pages' last request is kept; the settings screen shows it. */
export const SEEN_KEY = "state:loaderSeenAt";
const SEEN_EVERY = 10 * 60 * 1000;

/** Tells the owner the snippet is in place. Never fails the request. */
async function noteLoader(kv: Host["kv"]): Promise<void> {
	try {
		const seen = await kv.get<unknown>(SEEN_KEY);
		const now = Date.now();
		if (typeof seen === "number" && Number.isFinite(seen) && now - seen < SEEN_EVERY) return;
		await kv.set(SEEN_KEY, now);
	} catch {
		// Only a note.
	}
}

/** One value of a request address, which may be relative or malformed. */
function asked(url: string, name: string): string | null {
	try {
		return new URL(url, "http://localhost").searchParams.get(name);
	} catch {
		return null;
	}
}

/**
 * The directory build's host shows visitors the message of a failed route, so
 * the storage's own words stay out of it. The cause is for the server's log.
 */
async function storedSettings(host: Host): Promise<Settings> {
	try {
		return await loadSettings(host.settings);
	} catch (cause) {
		throw new Error("Rank+ accessibility: the settings could not be read", { cause });
	}
}

export async function configRoute(
	host: Host,
	url: string,
): Promise<{ v: string; enabled: false } | { v: string; enabled: true; cfg: ToolbarConfig }> {
	await noteLoader(host.kv);
	const settings = await storedSettings(host);
	if (!settings.enabled) return { v: BUNDLE_VERSION, enabled: false };
	return { v: BUNDLE_VERSION, enabled: true, cfg: buildConfig(settings, pickLang(asked(url, "lang"))) };
}

/**
 * Constants only: nothing the owner or a visitor types ever becomes code.
 *
 * Throws for the address of another version. Caches keep the answer for a day,
 * so during an update this version must not be stored under the next one's
 * address. EmDash marks a failed route no-store, and the loader then does nothing.
 */
export function toolbarRoute(url: string): { v: string; css: string; js: string } {
	const v = asked(url, "v");
	if (v !== null && v !== BUNDLE_VERSION) throw new Error("Rank+ accessibility: the toolbar of another version was asked for");
	return { v: BUNDLE_VERSION, css: TOOLBAR_CSS, js: TOOLBAR_JS };
}
