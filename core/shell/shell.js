/**
 * Builds the accessibility toolbar in the visitor's browser and starts the
 * toolbar script on it. (The WordPress plugin prints the same markup in PHP.)
 *
 * core/scripts/build-bundle.mjs puts this file in one function together with:
 *   TEMPLATE           the toolbar's markup, a constant made at build time
 *   TEMPLATE_FRAGMENTS repeated pieces of that markup, by name
 *   startFormLabels()  the form-label script
 *   window.RPWAToolbar the toolbar script, { start, stop }
 *
 * The configuration arrives over the network. Its values reach the page only
 * as text, as attribute values or as checked colours, never as HTML or code.
 *
 * window.RPWAEmdash.start(answer, get) is what snippets pasted into sites'
 * layouts call, whatever version they came from: never change what it takes.
 */
(function () {
	'use strict';

	var OPENERS = 'a[href$="#rpwa-accessibility"], [data-rpwa-open]';
	var COLORS = {
		'--rpwa-color': 'color',
		'--rpwa-on-color': 'onColor',
		'--rpwa-brand-ink': 'brandInk',
		'--rpwa-focus-color': 'focusColor'
	};

	// Decides whether to ask for another language and which `lang` may be set;
	// the server decides what it answers.
	var LANGS = ['en', 'he', 'ar', 'ru', 'de'];

	var mounted = false;
	var inserted = [];
	var lastCfg = null;
	var waitingCfg = null; // mount() came before the page had a <body>
	var formLabelsStarted = false;

	function each(root, selector, callback) {
		Array.prototype.forEach.call(root.querySelectorAll(selector), callback);
	}

	// === Building the markup ===

	/** The toolbar's elements, with their %%…%% tokens still in place. */
	function parseTemplate() {
		var box = document.createElement('template');
		box.innerHTML = TEMPLATE.replace(/\{\{(\w+)\}\}/g, function (placeholder, name) {
			return TEMPLATE_FRAGMENTS[name];
		});
		return box.content;
	}

	/**
	 * Puts the strings in place of the %%sN%% tokens of one text. A string with
	 * a %s takes in what follows its token: "%%s31%%%%s28%%" with "Decrease %s"
	 * and "Line spacing" gives "Decrease Line spacing". Only the template's own
	 * tokens are replaced, never something that looks like one inside a string.
	 */
	function fillText(text, strings) {
		var token = /%%s(\d+)%%/.exec(text);
		if (!token) return text;
		var string = strings[token[1]];
		if (typeof string !== 'string') string = '';
		var rest = fillText(text.slice(token.index + token[0].length), strings);
		var slot = string.indexOf('%s');
		return text.slice(0, token.index)
			+ (slot === -1 ? string + rest : string.slice(0, slot) + rest + string.slice(slot + 2));
	}

	/**
	 * The same for a text node. When its token is the last thing before an
	 * element, as in '%%s52%%<strong><bdi dir="ltr">Rank+</bdi></strong>', that element is what
	 * fills the %s, so the string continues after it.
	 */
	function fillTextNode(node, strings) {
		var last = /%%s(\d+)%%\s*$/.exec(node.nodeValue);
		var string = last && strings[last[1]];
		var slot = typeof string === 'string' && node.nextElementSibling === node.nextSibling && node.nextSibling
			? string.indexOf('%s')
			: -1;
		if (slot === -1) {
			node.nodeValue = fillText(node.nodeValue, strings);
			return;
		}
		var after = document.createTextNode(string.slice(slot + 2));
		node.parentNode.insertBefore(after, node.nextSibling.nextSibling);
		node.nodeValue = fillText(node.nodeValue.slice(0, last.index), strings) + string.slice(0, slot);
	}

	function fillStrings(parent, strings) {
		// A copy of the list: filling can add a text node, which is not a
		// template text and must not be filled again.
		Array.prototype.slice.call(parent.childNodes).forEach(function (node) {
			if (node.nodeType === 3) {
				fillTextNode(node, strings);
			} else if (node.nodeType === 1) {
				Array.prototype.slice.call(node.attributes).forEach(function (attribute) {
					if (attribute.value.indexOf('%%s') !== -1) {
						node.setAttribute(attribute.name, fillText(attribute.value, strings));
					}
				});
				fillStrings(node, strings);
			}
		});
	}

	/** The settings' name for a control: "lineSpacing" is "line_spacing". */
	function featureKey(control) {
		var data = control.dataset;
		if (data.group) return data.group + '_' + data.value.replace(/-/g, '_');
		return (data.feature || data.scale || data.action).replace(/[A-Z]/g, function (letter) {
			return '_' + letter.toLowerCase();
		});
	}

	function removeFeatures(root, off) {
		each(root, '.rpwa-toggle, .rpwa-radio, .rpwa-btn', function (control) {
			if (off.indexOf(featureKey(control)) === -1) return;
			// Text size, spacing and zoom are a row of three buttons and a label.
			(control.closest('.rpwa-scale-row') || control).remove();
		});
		each(root, '.rpwa-section', function (section) {
			if (!section.querySelector('button')) section.remove();
		});
	}

	/** A path on this site or a web address; not "//host", which leaves the site. */
	function isPageAddress(url) {
		return typeof url === 'string'
			&& /^(?:\/(?![\/\\])|https?:\/\/)/i.test(url)
			// Browsers drop these, which would turn "/<tab>/host" into "//host".
			&& !/[\t\n\r]/.test(url);
	}

	/** False only where the browser says that the page's policy forbids the microphone. */
	function microphoneAllowed() {
		try {
			var policy = document.permissionsPolicy || document.featurePolicy;
			return !policy || policy.allowsFeature('microphone');
		} catch (error) {
			return true;
		}
	}

	function build(cfg, position) {
		var root = parseTemplate();
		var widget = root.querySelector('#rpwa-widget');
		var statementLink = root.querySelector('.rpwa-footer-links > a');

		var off = Array.isArray(cfg.off) ? cfg.off : [];
		// EmDash's own page headers forbid it, and the tool cannot work without it.
		if (!microphoneAllowed()) off = off.concat('voice_commands');

		fillStrings(root, cfg.strings);
		removeFeatures(root, off);
		widget.setAttribute('dir', cfg.dir === 'rtl' ? 'rtl' : 'ltr');
		// Of the texts, which on a page in another language is not the page's:
		// screen readers choose the voice by it.
		if (LANGS.indexOf(cfg.lang) !== -1) {
			widget.setAttribute('lang', cfg.lang);
			root.querySelector('.rpwa-skip-link').setAttribute('lang', cfg.lang);
		}
		widget.setAttribute('class', 'rpwa-pos-' + position);
		// The colours are set on <html> instead: helpers the toolbar adds
		// outside its own element use them too.
		widget.removeAttribute('style');
		if (isPageAddress(cfg.statementUrl)) statementLink.setAttribute('href', cfg.statementUrl);
		else statementLink.remove();
		if (!cfg.credit) root.querySelector('.rpwa-attribution').remove();
		return root;
	}

	// === Putting it on the page and taking it off ===

	function setColors(cfg) {
		Object.keys(COLORS).forEach(function (property) {
			var value = cfg[COLORS[property]];
			if (typeof value === 'string' && /^#[0-9a-f]{6}$/.test(value)) {
				document.documentElement.style.setProperty(property, value);
			}
		});
	}

	function removeInserted() {
		inserted.forEach(function (element) { element.remove(); });
		inserted = [];
	}

	/**
	 * The toolbar script removes the toolbar, and nothing else, when the visitor
	 * has turned it off. Its "turn on again" pill is then all that should stay.
	 */
	function tidyWhenTurnedOff() {
		if (!document.getElementById('rpwa-widget')) removeInserted();
	}

	/** The toolbar script's own texts: only what really is text. */
	function scriptTexts(i18n) {
		var texts = {};
		if (!i18n || typeof i18n !== 'object') return texts;
		Object.keys(i18n).forEach(function (key) {
			if (typeof i18n[key] === 'string') texts[key] = i18n[key];
		});
		return texts;
	}

	function putOn(cfg) {
		var position = cfg.position === 'right' ? 'right' : 'left';
		var root = build(cfg, position);
		// The first toolbar can come after before-swap, which then saw no <style>.
		style = document.getElementById('rpwa-style') || style;
		inserted = Array.prototype.slice.call(root.children);
		document.body.insertBefore(root.querySelector('.rpwa-skip-link'), document.body.firstChild);
		document.body.appendChild(root);
		setColors(cfg);

		window.RPWACfg = {
			color: cfg.color,
			position: position,
			speechLang: typeof cfg.speechLang === 'string' ? cfg.speechLang : 'auto',
			// EmDash's own bar on a page that an editor is editing in place: the
			// toolbar shows there, but remembers and restores nothing.
			builderPreview: !!document.querySelector('#emdash-toolbar[data-edit-mode="true"]'),
			i18n: scriptTexts(cfg.i18n)
		};
		window.RPWAToolbar.start();
		tidyWhenTurnedOff();
		// Added after start(), so it runs after the toolbar script's own handler.
		var turnOff = document.getElementById('rpwaDisableBtn');
		if (turnOff) turnOff.addEventListener('click', tidyWhenTurnedOff);

		// It keeps watching the document for new fields, so one start is enough.
		if (cfg.formLabels === true && !formLabelsStarted) {
			formLabelsStarted = true;
			try {
				startFormLabels();
			} catch (error) { /* An extra: the toolbar works without it. */ }
		}
	}

	function isConfig(cfg) {
		return !!cfg && typeof cfg === 'object' && Array.isArray(cfg.strings);
	}

	/**
	 * Never throws: a failure here must not reach the site's own scripts. It
	 * leaves the page without a toolbar, and a later mount() can still succeed.
	 */
	function mount(cfg) {
		if (mounted || !isConfig(cfg)) return;
		if (!document.body) {
			if (!waitingCfg) document.addEventListener('DOMContentLoaded', mountWaiting, { once: true });
			waitingCfg = cfg;
			return;
		}
		waitingCfg = null;
		mounted = true;
		lastCfg = cfg;
		try {
			putOn(cfg);
		} catch (error) {
			takeOff();
		}
	}

	function mountWaiting() {
		var cfg = waitingCfg;
		waitingCfg = null;
		mount(cfg);
	}

	function takeOff() {
		if (!mounted) return;
		mounted = false;
		try {
			window.RPWAToolbar.stop();
		} catch (error) { /* Our own elements still have to go. */ }
		removeInserted();
		Object.keys(COLORS).forEach(function (property) {
			document.documentElement.style.removeProperty(property);
		});
	}

	function unmount() {
		takeOff();
		lastCfg = null;
		waitingCfg = null;
		source = null;
	}

	/** Puts another configuration in place of the mounted one; the same one stays untouched. */
	function replace(cfg) {
		if (mounted && JSON.stringify(cfg) === JSON.stringify(lastCfg)) return;
		takeOff();
		mount(cfg);
	}

	// === Starting, and following the page's language ===

	/**
	 * What the last start() brought: its get(), the version every answer must
	 * have, the configurations by the language asked for, the languages being
	 * asked for now, and the language of the one in use.
	 */
	var source = null;

	/**
	 * Called by the loader. `answer` is the config route's, for the language the
	 * page had when it asked; `get(route)` promises another answer of the
	 * plugin's, or undefined when the site refused. The last call wins.
	 */
	function start(answer, get) {
		try {
			if (!answer || answer.enabled !== true || !isConfig(answer.cfg) || typeof get !== 'function') return;
			source = { get: get, v: answer.v, cfgs: {}, asking: {}, lang: answer.cfg.lang };
			if (LANGS.indexOf(source.lang) !== -1) source.cfgs[source.lang] = answer.cfg;
			replace(answer.cfg);
			followLanguage();
		} catch (error) { /* Nothing may reach the site's own scripts. */ }
	}

	/** The language the page needs and the toolbar does not have, or ''. */
	function missingLang() {
		var page = document.documentElement.lang.split(/[-_]/)[0].trim().toLowerCase();
		if (page === source.lang) return '';
		// The same rule as pickLang() in i18n.ts.
		var lang = LANGS.indexOf(page) === -1 ? 'en' : page;
		return lang === source.lang ? '' : lang;
	}

	/**
	 * Gives the toolbar the language of the page, from memory or else from the
	 * site. Until an answer comes, and when none does, the toolbar stays as it is.
	 */
	function followLanguage() {
		var from = source;
		var lang = from && missingLang();
		if (!lang) return;
		if (from.cfgs[lang]) {
			from.lang = lang;
			replace(from.cfgs[lang]);
			return;
		}
		if (from.asking[lang]) return;
		from.asking[lang] = true;
		new Promise(function (done) { done(from.get('config?lang=' + lang)); }).then(function (answer) {
			from.asking[lang] = false;
			// Another start(), or unmount(), since.
			if (source !== from || !answer || typeof answer !== 'object') return;
			if (answer.enabled !== true || answer.v !== from.v) {
				// Switched off, or the site has another version by now. A page that
				// has its right toolbar keeps it.
				if (missingLang() === lang) unmount();
			} else if (isConfig(answer.cfg)) {
				from.cfgs[lang] = answer.cfg;
				// The page may be in yet another language by now.
				followLanguage();
			}
		}).catch(function () { from.asking[lang] = false; });
	}

	// === Turning the toolbar on again ===

	// The toolbar script forgets the visitor's choice and reloads the page,
	// because in WordPress the server prints the toolbar. Here it can be built
	// again on the spot, so this listener gets the click first: on window, in
	// the capture phase.
	window.addEventListener('click', function (event) {
		var pill = mounted && document.getElementById('rpwa-reenable');
		var target = event.target;
		if (!pill || !target || !target.closest) return;
		if (!pill.contains(target) && !target.closest(OPENERS)) return;
		event.preventDefault();
		event.stopImmediatePropagation();
		document.cookie = 'rpwa_acc_off=;path=/;max-age=0;SameSite=Lax';
		takeOff();
		mount(lastCfg);
		// The pill that had the focus is gone.
		var launcher = document.getElementById('rpwaToggleBtn');
		if (launcher) launcher.focus();
	}, true);

	// === Astro's client-side navigation ===

	// The loader's <style>. A swap drops what the new page's <head> lacks.
	var style = null;

	// Astro replaces <head>, <body> and the attributes of <html> between these events.
	document.addEventListener('astro:before-swap', function () {
		style = document.getElementById('rpwa-style');
		takeOff();
	});
	document.addEventListener('astro:after-swap', function () {
		try {
			if (style && !style.isConnected) document.head.appendChild(style);
		} catch (error) { /* The toolbar still comes back. */ }
		// An answer that came between the two events put it into the old page.
		takeOff();
		if (!lastCfg) return;
		// First, so that a configuration that is in memory is mounted at once.
		followLanguage();
		mount(lastCfg);
	});

	window.RPWAEmdash = { start: start, mount: mount, unmount: unmount };
})();
