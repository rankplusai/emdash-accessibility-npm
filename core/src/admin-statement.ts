// The settings screen's Statement tab. Only a package with the statement
// generator imports this file and passes it as Host.statement.

import { context, only, options, select, textInput, VOICES } from "./admin";
import type { StatementFeature } from "./handlers";
import { statementLangs, t, wp } from "./i18n";
import type { Region } from "./settings";
import { buildStatement } from "./statement";

// The WordPress plugin's English labels; wp() translates them.
const REGIONS: Record<Region, string> = {
	generic: "General (WCAG 2.1 AA)",
	us: "United States (ADA / Section 508)",
	eu: "European Union (EN 301 549 / Web Accessibility Directive)",
	de: "Germany (BITV 2.0 / BFSG)",
	uk: "United Kingdom (Equality Act 2010)",
	au: "Australia (Disability Discrimination Act)",
	il: "Israel (IS 5568)",
};

export const statementFeature: StatementFeature = {
	action: "save_statement",
	panel({ lang, statement, siteName, form }) {
		const { org, email, phone, region, lang: written } = statement;
		const langs = statementLangs();
		return {
			label: t(lang, "tab_statement"),
			blocks: [
				context(t(lang, "statement_help")),
				form([
					textInput("org", wp(lang, "Organization / website name"), org),
					textInput("email", wp(lang, "Contact email"), email),
					textInput("phone", wp(lang, "Contact phone (optional)"), phone),
					select("region", wp(lang, "Applicable standard"), options(lang, REGIONS), region),
					select(
						"lang",
						t(lang, "statement_lang"),
						options(lang, VOICES, langs),
						langs.includes(written) ? written : "en",
					),
					{
						type: "text_input",
						action_id: "copy",
						label: t(lang, "copy"),
						initial_value: buildStatement(statement, siteName, new Date()).text,
						multiline: true,
					},
				]),
				context(`${t(lang, "copy")}: ${t(lang, "copy_help")}`),
				context(t(lang, "legal_note")),
			],
		};
	},
	change: (values) => ({ statement: only(values, ["org", "email", "phone", "region", "lang"]) }),
};
