// The settings screen, as Block Kit data: EmDash's admin draws it. Text that
// people typed goes into field values only, never into a label or a sentence.

import type { Block, BlockResponse, FormField } from "@emdash-cms/blocks";
import { FEATURE_KEYS } from "./generated/constants";
import { type Host, SEEN_KEY } from "./handlers";
import { adminLangs, isRtl, type Lang, type OwnStringId, pickLang, t, wp } from "./i18n";
import { loaderSnippet } from "./loader";
import { loadSettings, sanitizeSettings, saveSettings, type Settings } from "./settings";

// The WordPress plugin's English labels; wp() translates them.
const POSITIONS: Record<Settings["position"], string> = { left: "Left", right: "Right" };
export const VOICES: Record<Settings["speechLang"], string> = {
	auto: "Automatic (page language)",
	he: "Hebrew",
	en: "English",
	ar: "Arabic",
	ru: "Russian",
	de: "German",
};
type Section = keyof typeof FEATURE_KEYS;
const SECTIONS: Record<Section, string> = {
	navigation: "Navigation",
	contrast: "Contrast & color",
	content: "Content",
};
const TOOLS: Record<(typeof FEATURE_KEYS)[Section][number], string> = {
	screen_reader: "Highlight hidden elements",
	keyboard_nav: "Keyboard navigation",
	smart_nav: "Smart navigation (number keys)",
	text_reader: "Text reader",
	voice_commands: "Voice commands",
	contrast_high: "High contrast",
	contrast_dark: "Dark contrast",
	contrast_light: "Light contrast",
	contrast_monochrome: "Monochrome",
	contrast_low_sat: "Low saturation",
	contrast_high_sat: "High saturation",
	color_protanopia: "Protanopia",
	color_deuteranopia: "Deuteranopia",
	color_tritanopia: "Tritanopia",
	color_achromatopsia: "Achromatopsia",
	font_size: "Text size",
	line_spacing: "Line spacing",
	word_spacing: "Word spacing",
	letter_spacing: "Letter spacing",
	cursor_white: "White cursor",
	cursor_black: "Black cursor",
	stop_animations: "Stop animations",
	page_zoom: "Page zoom",
	readable_font: "Readable font",
	image_descriptions: "Image descriptions",
	highlight_links: "Highlight links",
	highlight_headings: "Highlight headings",
	bionic_reading: "Bionic reading",
	magnifier: "Magnifier",
	reading_focus: "Reading focus",
	virtual_keyboard: "Virtual keyboard",
};
const COLOR = "Main color";

const sections = Object.keys(SECTIONS) as Section[];

export const context = (text: string): Block => ({ type: "context", text });
const section = (text: string): Block => ({ type: "section", text });

/** The plugin's name, as its listing has it; Hebrew has its own. */
const NAME = "Accessibility+ - Accessibility toolbar by Rank+";
const HEBREW_NAME = "נגישות+ - תוסף נגישות מבית Rank+";

const footer = (lang: Lang): Block[] => [
	context(wholeBrand(lang, lang === "he" ? HEBREW_NAME : NAME)),
	{
		type: "actions",
		elements: [
			{ type: "link", label: "www.rankplus.io", target: { kind: "external", url: "https://www.rankplus.io/" } },
		],
	},
];

type Values = Record<string, unknown>;

const isRecord = (v: unknown): v is Values => typeof v === "object" && v !== null && !Array.isArray(v);

/** The named values of a form, its own properties only. */
export const only = (values: Values, keys: readonly string[]): Values =>
	Object.fromEntries(keys.filter((key) => Object.hasOwn(values, key)).map((key) => [key, values[key]]));

/** The tools of each section the form sent: on when listed, off when not. */
function toolChoices(values: Values): Record<string, boolean> {
	const features: Record<string, boolean> = {};
	for (const [name, chosen] of Object.entries(only(values, sections)))
		if (Array.isArray(chosen))
			for (const key of FEATURE_KEYS[name as Section]) features[key] = chosen.includes(key);
	return features;
}

/** What each form may change, in the order of the tabs. */
const formsOf = ({ statement }: Host): [action: string, change: (values: Values) => unknown][] => [
	[
		"save_toolbar",
		(v: Values) => only(v, ["enabled", "color", "position", "speechLang", "formLabels", "statementUrl", "credit"]),
	],
	["save_tools", (v: Values) => ({ features: toolChoices(v) })],
	...(statement ? [[statement.action, statement.change] as [string, (values: Values) => unknown]] : []),
];

export const textInput = (action_id: string, label: string, initial_value: string, placeholder?: string): FormField => ({
	type: "text_input",
	action_id,
	label,
	initial_value,
	...(placeholder && { placeholder }),
});

type Options = { label: string; value: string }[];

/** A field's choices, from the WordPress plugin's English labels. */
export const options = (lang: Lang, names: Record<string, string>, keys: readonly string[] = Object.keys(names)): Options =>
	keys.map((value) => ({ label: wp(lang, names[value] ?? value), value }));

export const select = (action_id: string, label: string, choices: Options, initial_value: string): FormField => ({
	type: "select",
	action_id,
	label,
	options: choices,
	initial_value,
});

/**
 * In right-to-left text the plus at the end of "Rank+" is drawn before the
 * word. An invisible left-to-right mark after it keeps it in its place. Only
 * there: in the other languages it would be a hidden character for nothing.
 */
const wholeBrand = (lang: Lang, text: string): string => (isRtl(lang) ? text.replaceAll("Rank+", "Rank+\u200e") : text);

/** When the site's pages last asked for the toolbar; undefined when they never did. */
async function lastSeen(host: Host, lang: Lang): Promise<string | undefined> {
	try {
		const seen = await host.kv.get<unknown>(SEEN_KEY);
		if (typeof seen !== "number") return;
		// Throws when the number is no date, which is no stamp either.
		return new Intl.DateTimeFormat(lang, { dateStyle: "medium", timeStyle: "short", timeZone: "UTC" }).format(seen);
	} catch {
		return;
	}
}

/** A form that was saved with no field refused: its id and the values it sent, both untrusted. */
interface Saved {
	blockId: unknown;
	values: Values;
}

/** The form's `block_id` when it is one this file made for that action; nothing else is ever repeated. */
const ownBlockId = (id: unknown, action: string): string | undefined =>
	typeof id === "string" && /^(\w+)-\d{1,16}$/.exec(id)?.[1] === action ? id : undefined;

/** Whether a field shows what is stored already. The order of ticked boxes does not matter. */
const same = (stored: unknown, sent: unknown): boolean =>
	Array.isArray(stored) && Array.isArray(sent)
		? stored.length === sent.length && stored.every((item) => sent.includes(item))
		: stored === sent;

async function screen(
	host: Host,
	lang: Lang,
	siteName: string,
	s: Settings,
	tab: number,
	saved?: Saved,
): Promise<Block[]> {
	const own = (id: OwnStringId) => t(lang, id);
	const toggle = (action_id: string, msgid: string, initial_value: boolean): FormField => ({
		type: "toggle",
		action_id,
		label: wholeBrand(lang, wp(lang, msgid)),
		initial_value,
	});
	// The host keeps a form, with its typed values and the keyboard focus, while
	// its block_id stays the same. A new id makes it show the stored values, and
	// keeps one tab's values out of another tab's form. Only the form that was
	// just saved, and already shows what is stored, keeps its id.
	const now = Date.now();
	const keeps = (action_id: string, fields: FormField[]) =>
		fields.every((f) => "initial_value" in f && same(f.initial_value, saved?.values[f.action_id])) &&
		ownBlockId(saved?.blockId, action_id);
	const form = (action_id: string, fields: FormField[]): Block => ({
		type: "form",
		block_id: keeps(action_id, fields) || `${action_id}-${now}`,
		fields,
		submit: { label: own("save"), action_id },
	});

	const panels: { label: string; blocks: Block[] }[] = [
		{
			label: own("tab_toolbar"),
			blocks: [
				context(own("toolbar_lang_note")),
				context(`${wp(lang, COLOR)}: ${own("color_help")}`),
				context(`${own("statement_url")}: ${own("statement_url_help")}`),
				form("save_toolbar", [
					toggle("enabled", "Enable toolbar", s.enabled),
					textInput("color", wp(lang, COLOR), s.color, "#1a66e8"),
					select("position", wp(lang, "Button position"), options(lang, POSITIONS), s.position),
					select("speechLang", wp(lang, "Reading & voice-command language"), options(lang, VOICES), s.speechLang),
					toggle("formLabels", "Automatic form-field labels", s.formLabels),
					textInput("statementUrl", own("statement_url"), s.statementUrl, "/accessibility"),
					toggle("credit", "Rank+ credit", s.credit),
				]),
			],
		},
		{
			label: own("tab_tools"),
			blocks: [
				context(own("tools_help")),
				context(own("voice_note")),
				form(
					"save_tools",
					sections.map((name) => ({
						type: "checkbox",
						action_id: name,
						label: wp(lang, SECTIONS[name]),
						options: options(lang, TOOLS, FEATURE_KEYS[name]),
						initial_value: FEATURE_KEYS[name].filter((key) => s.features[key]),
					})),
				),
			],
		},
	];

	const { statement } = host;
	if (statement)
		panels.push(
			statement.panel({ lang, statement: s.statement, siteName, form: (fields) => form(statement.action, fields) }),
		);

	const seen = await lastSeen(host, lang);
	panels.push({
		label: own("tab_setup"),
		blocks: [
			{
				type: "banner",
				...(!seen && { variant: "alert" }),
				title: seen ? own("setup_seen").split("%s").join(`${seen} UTC`) : own("setup_unseen"),
				...(!s.enabled && { description: own("setup_off_note") }),
			},
			...(host.variant === "native"
				? [section(own("setup_components"))]
				: [
						section(own("setup_paste")),
						{ type: "code", code: loaderSnippet(host.pluginId) } satisfies Block,
						section(own("setup_send")),
					]),
		],
	});

	return [
		{ type: "header", text: own("page_title") },
		{
			type: "tab",
			panels: panels.map(({ label, blocks }) => ({ label, blocks: [...blocks, ...footer(lang)] })),
			default_tab: tab,
		},
	];
}

/** Draws the screen; `interaction` is untrusted, and only a known form saves. */
export async function adminRoute(
	host: Host,
	interaction: unknown,
	ui: { locale?: string } | undefined,
	siteName: string,
): Promise<BlockResponse> {
	const wanted = pickLang(ui?.locale);
	const lang = adminLangs().includes(wanted) ? wanted : "en";
	let settings = await loadSettings(host.settings);

	const sent = isRecord(interaction) && interaction.type === "form_submit" ? interaction : {};
	const forms = formsOf(host);
	const tab = forms.findIndex(([action]) => action === sent.action_id);
	const change = forms[tab]?.[1];
	if (!change || !isRecord(sent.values))
		return { blocks: await screen(host, lang, siteName, settings, 0) };

	const result = sanitizeSettings(change(sent.values), settings);
	settings = result.settings;
	await saveSettings(host.settings, settings);
	const refused = Object.values(result.errors);
	// The statement's text is a field of its form and changes with a save, so that form is always drawn anew.
	const redraw = refused.length > 0 || sent.action_id === host.statement?.action;
	const saved = redraw ? undefined : { blockId: sent.block_id, values: sent.values };
	return {
		blocks: await screen(host, lang, siteName, settings, tab, saved),
		toast: refused.length
			? { type: "error", message: refused.map((error) => t(lang, error)).join(" ") }
			: { type: "success", message: t(lang, "saved") },
	};
}
