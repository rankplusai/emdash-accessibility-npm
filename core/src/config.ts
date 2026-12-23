// What the browser needs to build the toolbar: settings and texts, as JSON.

import { inks } from "./color";
import { FEATURE_KEYS } from "./generated/constants";
import { isRtl, jsStrings, type Lang, toolbarStrings } from "./i18n";
import type { Settings } from "./settings";

export interface ToolbarConfig {
	lang: Lang;
	dir: "ltr" | "rtl";
	position: "left" | "right";
	color: string;
	onColor: string;
	brandInk: string;
	focusColor: string;
	speechLang: "auto" | Lang;
	/** Feature keys switched off. */
	off: string[];
	formLabels: boolean;
	/** "" hides the link. */
	statementUrl: string;
	credit: boolean;
	/** Index N fills the template's %%sN%% token. */
	strings: string[];
	/** The toolbar script's own texts. */
	i18n: Record<string, string>;
}

/** Needs a registered catalogue (`setCatalog`) and settings from `loadSettings`. */
export function buildConfig(s: Settings, lang: Lang): ToolbarConfig {
	return {
		lang,
		dir: isRtl(lang) ? "rtl" : "ltr",
		position: s.position,
		...inks(s.color),
		speechLang: s.speechLang,
		off: Object.values(FEATURE_KEYS)
			.flat()
			.filter((key) => s.features[key] === false),
		formLabels: s.formLabels,
		statementUrl: s.statementUrl,
		credit: s.credit,
		strings: toolbarStrings(lang),
		i18n: jsStrings(lang),
	};
}
