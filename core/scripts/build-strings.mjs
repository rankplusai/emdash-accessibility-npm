// Writes core/src/generated/catalog.{native,registry}.ts: the strings each
// EmDash package carries. The WordPress plugin's come from wp-render.json
// (its fixtures must never reach shipped code) and the .po files, the rest
// from core/strings/.

import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { WORDPRESS_FILES } from "./wordpress-files.ts";

// The directory package's size limit is why it has no statement and carries
// only these languages of the settings screen.
const REGISTRY_STATEMENT_LANGS = [];
const REGISTRY_ADMIN_LANGS = ["en", "he"];

const CORE = resolve(import.meta.dirname, "..");
const LANGUAGES = resolve(WORDPRESS_FILES, "languages");
const LOCALES = { he: "he_IL", ar: "ar", ru: "ru_RU", de: "de_DE" };
const LANGS = ["en", ...Object.keys(LOCALES)];

// The settings screen's strings that only its statement tab uses, and the label
// of WordPress's page picker, which EmDash has not. A package without a
// statement does not carry them.
const STATEMENT_FIELDS = ["page", "statement_org", "statement_email", "statement_phone", "statement_jurisdiction"];
const STATEMENT_OWN = [
	"tab_statement",
	"email_invalid",
	"statement_help",
	"statement_lang",
	"copy",
	"copy_help",
	"legal_note",
];

/** msgid → msgstr. Fuzzy entries are left out, as gettext does. */
function readPo(file) {
	const strings = new Map();
	let entry = {};
	let field = "";
	let fuzzy = false;
	const flush = () => {
		if (entry.msgid && !fuzzy) strings.set(entry.msgid, entry.msgstr ?? "");
		entry = {};
		field = "";
		fuzzy = false;
	};
	readFileSync(file, "utf8").split(/\r?\n/).forEach((line, i) => {
		const fail = (why) => {
			throw new Error(`${file}:${i + 1}: ${why}`);
		};
		if (line.trim() === "") return flush();
		if (line.startsWith("#")) {
			if (entry.msgstr !== undefined) flush();
			if (/^#,.*\bfuzzy\b/.test(line)) fuzzy = true;
			return;
		}
		const match = /^(?:(\S+)\s+)?(".*")\s*$/.exec(line);
		if (!match) fail("not a .po line");
		if (match[1]) {
			if (match[1] !== "msgid" && match[1] !== "msgstr") fail(`${match[1]} is not supported`);
			if (match[1] === "msgid" && entry.msgstr !== undefined) flush();
			field = match[1];
			entry[field] = "";
		}
		if (!field) fail("text outside an entry");
		entry[field] += JSON.parse(match[2]);
	});
	flush();
	return strings;
}

const wp = JSON.parse(readFileSync(resolve(CORE, "wp-render.json"), "utf8"));

const statement = new Set([...wp.statementMsgids, ...wp.statementStructure.map((block) => block.msgid)]);
const regionLabels = Object.values(wp.regions).map((region) => region.label);
const settings = Object.values(wp.settingsMsgids).flatMap((group) => Object.values(group));
const admin = new Set([...regionLabels, ...settings]);
const statementForm = new Set([
	...regionLabels,
	...STATEMENT_FIELDS.map((field) => {
		const label = wp.settingsMsgids.fields[field];
		if (!label) throw new Error(`wp-render.json: no settings field ${field}`);
		return label;
	}),
]);
for (const { sentence } of Object.values(wp.regions)) statement.add(sentence);

// The toolbar's strings come first, so its token numbers are also indexes here.
const msgids = [...new Set([...wp.msgids, ...statement, ...admin])];
if (wp.msgids.some((msgid, n) => msgids[n] !== msgid)) throw new Error("wp-render.json: msgids has duplicates");

const slots = (text) => text.split("%s").length;
const translations = {};
for (const [lang, locale] of Object.entries(LOCALES)) {
	const strings = readPo(resolve(LANGUAGES, `website-accessibility-by-rankplus-${locale}.po`));
	translations[lang] = msgids.map((msgid) => {
		const text = strings.get(msgid);
		if (!text?.trim()) throw new Error(`${locale}: no translation for "${msgid}"`);
		if (slots(text) !== slots(msgid)) throw new Error(`${locale}: %s differs in "${msgid}"`);
		return text;
	});
}

const own = {};
for (const lang of LANGS) {
	own[lang] = JSON.parse(readFileSync(resolve(CORE, `strings/${lang}.json`), "utf8"));
	if (Object.keys(own[lang]).join() !== Object.keys(own.en).join())
		throw new Error(`strings/${lang}.json: keys differ from en.json`);
}

for (const id of STATEMENT_OWN) if (!own.en[id]) throw new Error(`strings/en.json: no ${id}`);

/** The translations of one language; "" where the package does not carry one. */
function carried(lang, kept, statementLangs, adminLangs) {
	const texts = kept.map((msgid, n) =>
		n < wp.msgids.length ||
		(statement.has(msgid) && statementLangs.includes(lang)) ||
		(admin.has(msgid) && adminLangs.includes(lang))
			? translations[lang][msgids.indexOf(msgid)]
			: "",
	);
	while (texts.at(-1) === "") texts.pop();
	return texts;
}

function write(name, statementLangs, adminLangs) {
	const hasStatement = statementLangs.length > 0;
	for (const langs of hasStatement ? [statementLangs, adminLangs] : [adminLangs])
		if (!langs.includes("en") || langs.some((lang) => !LANGS.includes(lang)))
			throw new Error(`${name}: languages must include "en" and be among ${LANGS.join(", ")}`);
	const kept = msgids.filter(
		(msgid, n) =>
			hasStatement || n < wp.msgids.length || (admin.has(msgid) && !statement.has(msgid) && !statementForm.has(msgid)),
	);
	const ownIds = Object.keys(own.en).filter((id) => hasStatement || !STATEMENT_OWN.includes(id));
	const catalog = {
		statementLangs: LANGS.filter((lang) => statementLangs.includes(lang)),
		adminLangs: LANGS.filter((lang) => adminLangs.includes(lang)),
		toolbarCount: wp.msgids.length,
		js: wp.jsStrings,
		msgids: kept,
		wp: Object.fromEntries(
			Object.keys(LOCALES).map((lang) => [lang, carried(lang, kept, statementLangs, adminLangs)]),
		),
		own: Object.fromEntries(
			LANGS.filter((lang) => adminLangs.includes(lang)).map((lang) => [
				lang,
				Object.fromEntries(ownIds.map((id) => [id, own[lang][id]])),
			]),
		),
	};
	writeFileSync(
		resolve(CORE, `src/generated/catalog.${name}.ts`),
		`// Generated by core/scripts/build-strings.mjs (npm run gen). Do not edit.
import type { Catalog } from "../i18n";

export const CATALOG: Catalog = ${JSON.stringify(catalog, null, "\t")};
`,
	);
}

mkdirSync(resolve(CORE, "src/generated"), { recursive: true });
write("native", LANGS, LANGS);
write("registry", REGISTRY_STATEMENT_LANGS, REGISTRY_ADMIN_LANGS);
