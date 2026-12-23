// The accessibility statement the owner pastes into a page, as plain text. The
// sentences and their order are the WordPress plugin's. Only the npm package
// ships this module: the directory package has no room for it.

import { REGION_SENTENCES, STATEMENT_BLOCKS, STATEMENT_TITLE } from "./generated/statement-data";
import { statementLangs, wp } from "./i18n";
import type { Settings } from "./settings";

/**
 * Each value fills the next %s; one with no %s left goes after a space. A value
 * ending in a full stop takes the sentence's own, as a Russian date ("г.") does.
 */
function fill(sentence: string, values: readonly string[]): string {
	const [first = "", ...rest] = sentence.split("%s");
	let text = first;
	// Never String.replace: it would read "$&" in a value, and find a "%s" in it.
	for (const value of values) {
		if (!rest.length) {
			text += ` ${value}`;
			continue;
		}
		const after = rest.shift() ?? "";
		text += value + (value.endsWith(".") && after.startsWith(".") ? after.slice(1) : after);
	}
	return [text, ...rest].join("%s");
}

export function buildStatement(
	s: Settings["statement"],
	siteName: string,
	date: Date,
): { title: string; text: string } {
	const lang = statementLangs().includes(s.lang) ? s.lang : "en";
	const day = Number.isNaN(date.getTime()) ? new Date() : date;
	const sentence = REGION_SENTENCES[Object.hasOwn(REGION_SENTENCES, s.region) ? s.region : "generic"] ?? "";
	const values = {
		org: s.org.trim() ? s.org : siteName,
		date: new Intl.DateTimeFormat(lang, { dateStyle: "long" }).format(day),
		regionSentence: wp(lang, sentence),
		email: s.email,
		phone: s.phone,
	};
	const email = s.email.trim() !== "";
	const phone = s.phone.trim() !== "";
	const shown = {
		always: true,
		email,
		phone,
		emailOrPhone: email || phone,
		noEmailOrPhone: !email && !phone,
	};

	let text = "";
	let inList = false;
	for (const block of STATEMENT_BLOCKS) {
		if (!shown[block.when]) continue;
		const item = block.type === "li";
		if (text) text += item && inList ? "\n" : "\n\n";
		text += (item ? "- " : "") + fill(wp(lang, block.msgid), block.args.map((arg) => values[arg]));
		inList = item;
	}
	return { title: wp(lang, STATEMENT_TITLE), text };
}
