/*!
 * Accessibility+ - Accessibility toolbar by Rank+ — front-end toolbar.
 * Self-contained: no external requests; visitor preferences live only in
 * this browser (localStorage + one opt-out cookie).
 */
(function () {
'use strict';

// Runs the toolbar on the page as it is now. Returns { teardown } once it is
// running, or null when the page has no toolbar to run. Everything below
// belongs to one run: a later start() begins from a clean slate.
function boot() {
    // What this run leaves attached outside its own elements, so teardown can
    // take it back. Listeners on elements the script creates itself go away
    // with the element and are added directly.
    var listeners = [];
    var observers = [];
    var timers = {};

    function listenerAt(target, type, handler, options) {
        var capture = options === true;
        for (var i = 0; i < listeners.length; i++) {
            var l = listeners[i];
            if (l.target === target && l.type === type && l.handler === handler && l.capture === capture) return i;
        }
        return -1;
    }
    // Options are `true` (capture) or { passive: true }, as everywhere below.
    function listen(target, type, handler, options) {
        target.addEventListener(type, handler, options);
        // The browser ignores a repeated add, so it is recorded once too.
        if (listenerAt(target, type, handler, options) === -1) {
            listeners.push({ target: target, type: type, handler: handler, capture: options === true });
        }
    }
    function unlisten(target, type, handler, options) {
        target.removeEventListener(type, handler, options);
        var at = listenerAt(target, type, handler, options);
        if (at !== -1) listeners.splice(at, 1);
    }
    function observer(callback) {
        var o = new MutationObserver(callback);
        observers.push(o);
        return o;
    }
    function later(callback, ms) {
        var id = setTimeout(function () {
            delete timers[id];
            callback();
        }, ms);
        timers[id] = true;
        return id;
    }
    function release() {
        listeners.forEach(function (l) { l.target.removeEventListener(l.type, l.handler, l.capture); });
        listeners = [];
        observers.forEach(function (o) { o.disconnect(); });
        observers = [];
        Object.keys(timers).forEach(function (id) { clearTimeout(+id); });
        timers = {};
    }
    // The pill is the element this script made, never one found by its id: page
    // content can carry the same id, and the stylesheet would then pin that
    // element to the screen as if it were the toolbar's own.
    var reenablePill = null;
    function dropReenableLookalikes() {
        document.querySelectorAll('[id="rpwa-reenable"]').forEach(function (el) {
            if (el !== reenablePill) el.removeAttribute('id');
        });
    }
    function removeReenable() {
        if (reenablePill) reenablePill.remove();
        reenablePill = null;
    }

    // A page builder's editing canvas (Elementor's preview frame, the
    // Customizer preview): the toolbar is shown so the owner sees it where
    // visitors will, but it remembers nothing there, and the settings saved
    // in this same browser are not applied to the page being edited. The
    // editor marks its own canvas too, which covers a cached page that
    // predates the flag.
    var BUILDER_PREVIEW = !!RPWACfg.builderPreview
        || /(?:^|[?&])elementor-preview=/.test(location.search)
        || !!(window.elementorFrontend && typeof window.elementorFrontend.isEditMode === 'function' && window.elementorFrontend.isEditMode());

    // === Visitor "disable accessibility" cookie ===
    function setCookie(name, value, days) {
        var maxAge = days * 86400;
        document.cookie = name + '=' + encodeURIComponent(value) + ';path=/;max-age=' + maxAge + ';SameSite=Lax';
    }
    function getCookie(name) {
        return document.cookie.split('; ').reduce(function (acc, c) {
            var parts = c.split('=');
            if (parts[0] !== name) return acc;
            // A malformed value (a lone "%", another script's raw bytes) makes
            // decodeURIComponent throw, and at boot that stopped the widget
            // from rendering at all. Treat it as no cookie.
            try {
                return decodeURIComponent(parts[1] || '');
            } catch (e) {
                return acc;
            }
        }, null);
    }

    // True for a field the visitor types text into. Uses isContentEditable so it
    // also matches contenteditable="" / inherited editing hosts. Checkboxes,
    // buttons, file pickers, date fields and <select> are left out on purpose:
    // the virtual keyboard writes .value, which on those would change what the
    // form submits.
    var NOT_TYPED = /^(?:button|checkbox|color|date|datetime-local|file|hidden|image|month|radio|range|reset|submit|time|week)$/;
    function isTextEntry(el) {
        if (!el || !el.matches) return false;
        if (el.matches('input')) return !NOT_TYPED.test((el.type || 'text').toLowerCase());
        return el.matches('textarea') || el.isContentEditable === true;
    }

    // The toolbar and every helper element it adds to the page.
    var OWN_UI = '#rpwa-widget, [id^="rpwa-"]';

    // Mouse and touch as one position source. Touch listeners are passive, so
    // the page keeps scrolling under the finger.
    function trackPointer(on, handler) {
        var method = on ? listen : unlisten;
        method(document, 'mousemove', handler);
        method(document, 'touchstart', handler, { passive: true });
        method(document, 'touchmove', handler, { passive: true });
    }
    function pointerPosition(e) {
        var t = e.touches && e.touches[0];
        return { x: t ? t.clientX : e.clientX, y: t ? t.clientY : e.clientY, touch: !!t };
    }

    // The page's main content, for the skip link and the "skip to content"
    // voice command. Selectors are tried in order of preference, not document
    // order: a block theme's .wp-site-blocks wraps its header too, so it is
    // only the last resort. Elementor's full-width "Canvas" template has none
    // of the theme landmarks; its page document is the content.
    var MAIN_CONTENT = ['main', '[role="main"]', '#main', '#content', '#primary', '.site-main',
        '[data-elementor-type="wp-page"]', '[data-elementor-type="wp-post"]',
        '[data-elementor-type="single-page"]', '[data-elementor-type="single-post"]',
        '[data-elementor-type="single"]', '[data-elementor-type="product"]',
        '[data-elementor-type="archive"]', '[data-elementor-type="product-archive"]',
        '.wp-site-blocks'];
    function mainContent() {
        for (var i = 0; i < MAIN_CONTENT.length; i++) {
            var list = document.querySelectorAll(MAIN_CONTENT[i]);
            for (var j = 0; j < list.length; j++) {
                if (!list[j].closest('#rpwa-widget, [id^="rpwa-"]')) return list[j];
            }
        }
        return null;
    }

    // Returns the re-enable pill so callers that removed the focused element can
    // move focus onto it — it is the only route back to the toolbar.
    function showReenable() {
        dropReenableLookalikes();
        if (reenablePill && reenablePill.isConnected) return reenablePill;
        var link = document.createElement('a');
        link.id = 'rpwa-reenable';
        link.href = '#';
        link.textContent = RPWACfg.i18n.reenable;
        // Mirror the configured widget side via inline styles, because the
        // pill is appended to <body> (no .rpwa-pos-* ancestor available).
        if (RPWACfg.position === 'right') {
            link.style.right = '8px';
        } else {
            link.style.left = '8px';
        }
        link.addEventListener('click', function (e) {
            e.preventDefault();
            setCookie('rpwa_acc_off', '', -1);
            location.reload();
        });
        document.body.appendChild(link);
        link.classList.add('rpwa-active');
        reenablePill = link;
        return link;
    }

    // Strip every visual mode the widget applied (body/html classes, helper
    // overlays, running speech). Without this, disabling the toolbar while a
    // color-blindness filter is active leaves body classes referencing SVG
    // filter defs — an unresolvable filter makes Firefox stop painting the
    // filtered elements entirely.
    function stripAppliedState() {
        var body = document.body;
        applyFontScale(0);
        clearPageFilter();
        applyMotionPause(false);
        (body.className.match(/\brpwa-[\w-]+/g) || []).forEach(function (c) {
            body.classList.remove(c);
        });
        stopReading();
        if (voiceActive) { voiceActive = false; stopVoice(); }
        // Tear down every transient feature that owns document/window
        // listeners or body-appended elements the id-loop below can't reach:
        // the text reader listens for clicks on document, smart-nav owns the
        // 1-9 keydown plus chips, magnifier/reading-focus track mousemove.
        // (All of these guard-check before acting, so false is always safe.)
        if (textReaderActive) setTextReader(false);
        if (smartNavActive) setSmartNav(false);
        applyImageDescriptions(false);
        applyBionicReading(false);
        if (magnifierActive) setMagnifier(false);
        setReadingFocus(false);
        if (vkActive) { vkActive = false; setVKeyboard(false); }
        document.querySelectorAll('.rpwa-landmark-chip').forEach(function (chip) { chip.remove(); });
        ['rpwa-magnifier', 'rpwa-vkeyboard', 'rpwa-text-reader-bar',
         'rpwa-mic-indicator', 'rpwa-reading-focus', 'rpwa-announcer'].forEach(function (id) {
            var el = document.getElementById(id);
            if (el) el.remove();
        });
    }

    function disableWidget() {
        if (!BUILDER_PREVIEW) setCookie('rpwa_acc_off', '1', 30);
        stripAppliedState();
        var widget = document.getElementById('rpwa-widget');
        if (widget) widget.remove();
        // #rpwaDisableBtn lives inside the widget we just removed, so focus has
        // collapsed to <body>. Move it onto the re-enable pill — the only way
        // back — so keyboard and AT users are told where they landed.
        var reenable = showReenable();
        if (reenable) reenable.focus();
    }

    // A link to #rpwa-accessibility (a menu item, a Gutenberg Buttons or
    // Navigation block, an Elementor button) or any element marked
    // data-rpwa-open opens the toolbar.
    var OPENER = 'a[href$="#rpwa-accessibility"], [data-rpwa-open]';
    function openerFor(target) {
        var el = target && target.closest ? target.closest(OPENER) : null;
        return el && !el.closest('#rpwa-widget') ? el : null;
    }

    dropReenableLookalikes();

    // On boot, honour the cookie — fully dormant if visitor opted out.
    if (!BUILDER_PREVIEW && getCookie('rpwa_acc_off') === '1') {
        var existingWidget = document.getElementById('rpwa-widget');
        if (existingWidget) existingWidget.remove();
        showReenable();
        // The site's own "Accessibility" link is an explicit request for the
        // toolbar, so it brings it back like the re-enable pill does.
        listen(document, 'click', function (e) {
            if (!openerFor(e.target)) return;
            e.preventDefault();
            setCookie('rpwa_acc_off', '', -1);
            location.reload();
        }, true);
        return {
            teardown: function () {
                release();
                removeReenable();
            }
        };
    }

    // Re-parent the widget to be a direct child of <body>.
    // The CSS rules that apply `filter` / `transform` for contrast,
    // colorblind and zoom modes use a `body > *:not(#rpwa-widget):not([id^="rpwa-"])`
    // selector to exclude the widget from filters that would otherwise
    // create a containing block and untether the position:fixed offcanvas
    // from the viewport. That selector only works if the widget is in
    // fact a direct body child — some themes wrap their wp_footer hook in
    // a layout div, which would put the widget inside that wrapper and
    // let the filter cascade reach it. Moving it here makes the CSS
    // selector reliable across themes.
    var widgetRoot = document.getElementById('rpwa-widget');
    if (widgetRoot && widgetRoot.parentNode !== document.body) {
        document.body.appendChild(widgetRoot);
    }

    var toggleBtn = document.getElementById('rpwaToggleBtn');
    var panel = document.getElementById('rpwaPanel');
    var closeBtn = document.getElementById('rpwaCloseBtn');
    var resetBtn = document.getElementById('rpwaResetAll');
    var fontSizeButtons = document.querySelectorAll('.rpwa-btn[data-action="fontSize"]');
    if (!toggleBtn || !panel) return null;

    var STATE_KEY = 'rpwa_acc_state_v1';

    var defaultState = {
        version: 1,
        fontSize: 0,
        pageZoom: 0,
        lineSpacing: 0,
        wordSpacing: 0,
        letterSpacing: 0,
        contrast: null,
        colorBlindness: null,
        cursor: null,
        flags: {
            screenReader: false,
            keyboardNav: false,
            stopAnimations: false,
            readableFont: false,
            imageDescriptions: false,
            highlightLinks: false,
            highlightHeadings: false,
            bionicReading: false,
            readingFocus: false
        }
    };
    var state = JSON.parse(JSON.stringify(defaultState));

    function loadState() {
        if (BUILDER_PREVIEW) return;
        try {
            var saved = localStorage.getItem(STATE_KEY);
            if (!saved) return;
            var parsed = JSON.parse(saved);
            if (!parsed || parsed.version !== 1) return;
            // Merge each field onto a fresh defaults clone with a per-field type
            // check, rather than trusting the payload wholesale. A partial or
            // truncated version-1 value (e.g. a quota-aborted write missing the
            // nested `flags` object) would otherwise leave a required key
            // undefined and throw inside applyState().
            var merged = JSON.parse(JSON.stringify(defaultState));
            // Only values the toolbar itself can produce are accepted: these
            // end up in class names, and a stray space in a stored string makes
            // classList.add() throw during boot.
            var maxLevel = { fontSize: 5, pageZoom: 5, lineSpacing: 3, wordSpacing: 3, letterSpacing: 3 };
            Object.keys(maxLevel).forEach(function (k) {
                var v = parsed[k];
                if (typeof v === 'number' && v === Math.floor(v) && v >= 0 && v <= maxLevel[k]) merged[k] = v;
            });
            var allowed = {
                contrast: ['high', 'dark', 'light', 'monochrome', 'low-sat', 'high-sat'],
                colorBlindness: ['protanopia', 'deuteranopia', 'tritanopia', 'achromatopsia'],
                cursor: ['white', 'black']
            };
            Object.keys(allowed).forEach(function (k) {
                if (allowed[k].indexOf(parsed[k]) !== -1) merged[k] = parsed[k];
            });
            if (parsed.flags && typeof parsed.flags === 'object') {
                Object.keys(defaultState.flags).forEach(function (f) {
                    if (typeof parsed.flags[f] === 'boolean') merged.flags[f] = parsed.flags[f];
                });
            }
            state = merged;
        } catch (e) { /* fall through to defaults */ }
    }

    function saveState() {
        if (BUILDER_PREVIEW) return;
        try { localStorage.setItem(STATE_KEY, JSON.stringify(state)); }
        catch (e) { /* swallow */ }
    }

    function resetState() {
        state = JSON.parse(JSON.stringify(defaultState));
        // The five transient tile features (magnifier, virtual keyboard,
        // read-on-click, voice, smart-nav) live in their own module booleans,
        // NOT in state.flags, so applyState() never turns them off. Tear them
        // down explicitly — same set as stripAppliedState — and clear the tiles
        // whose aria-pressed is set imperatively (applyState only syncs
        // flags-backed tiles).
        if (magnifierActive) { magnifierActive = false; setMagnifier(false); }
        if (smartNavActive) setSmartNav(false);
        if (vkActive) { vkActive = false; setVKeyboard(false); }
        if (textReaderActive) setTextReader(false);
        if (voiceActive) { voiceActive = false; setVoiceCommands(false); }
        ['magnifier', 'smartNav', 'virtualKeyboard', 'textReader', 'voiceCommands'].forEach(function (feature) {
            document.querySelectorAll('.rpwa-toggle[data-feature="' + feature + '"]').forEach(function (b) {
                b.setAttribute('aria-pressed', 'false');
            });
        });
        applyState();
        saveState();
    }

    function ensureAnnouncer() {
        var a = document.getElementById('rpwa-announcer');
        if (a) return a;
        a = document.createElement('div');
        a.id = 'rpwa-announcer';
        a.setAttribute('aria-live', 'polite');
        a.setAttribute('aria-atomic', 'true');
        document.body.appendChild(a);
        return a;
    }
    function announce(msg) {
        // Always announce via the visually-hidden aria-live region. The OS
        // screen reader — not the widget's opt-in "screen reader" toggle — is
        // what reads it, so gating on state.flags.screenReader made the live
        // region dead for real AT users. The rpwa-sr visual overlay stays gated
        // separately via the flagMap, so this does not change that toggle.
        var a = ensureAnnouncer();
        a.textContent = '';
        later(function () { a.textContent = msg; }, 50);
    }

    // Announce the control's visible (already localized) label, not the
    // internal camelCase state key — screen-reader users hear the same text
    // sighted users see on the tile. Falls back to the raw key only when the
    // control isn't rendered (e.g. feature hidden but triggered by voice).
    function flagLabel(name) {
        var el = document.querySelector('.rpwa-toggle[data-feature="' + name + '"] span');
        return el ? el.textContent : name;
    }
    function radioLabel(group, value) {
        var el = document.querySelector('.rpwa-radio[data-group="' + group + '"][data-value="' + value + '"] span');
        return el ? el.textContent : (group + ' ' + value);
    }
    function scaleLabel(name) {
        var btn = name === 'fontSize'
            ? document.querySelector('.rpwa-btn[data-action="fontSize"]')
            : document.querySelector('.rpwa-btn[data-scale="' + name + '"]');
        var row = btn && btn.closest ? btn.closest('.rpwa-scale-row') : null;
        var label = row ? row.querySelector('.rpwa-scale-label') : null;
        return label ? label.textContent : name;
    }

    function setFlag(name, value) {
        state.flags[name] = !!value;
        applyState(); saveState();
        announce(flagLabel(name) + ' ' + (value ? RPWACfg.i18n.on : RPWACfg.i18n.off));
    }
    function setExclusive(group, value) {
        state[group] = value || null;
        applyState(); saveState();
        announce(value ? (radioLabel(group, value) + ' ' + RPWACfg.i18n.on) : RPWACfg.i18n.off);
    }
    function setScale(name, value) {
        state[name] = Math.max(0, Math.min(5, value | 0));
        applyState(); saveState();
        announce(scaleLabel(name) + ' ' + (state[name] > 0 ? (state[name] + ' ' + RPWACfg.i18n.on) : RPWACfg.i18n.off));
    }

    // Text size. The html.rpwa-font-size-N rule scales everything sized in
    // rem / em / %, but a theme or page builder that sets text in px ignores
    // the root size, and the control would do nothing there. So after the class
    // is applied, any text that did not grow by the chosen factor gets an
    // explicit size of its own. Runs only when the level changes.
    var FONT_FACTORS = [1, 1.125, 1.25, 1.5, 1.75, 2];
    var fontScaleLevel = 0;
    var fontScaleTouched = [];

    function clearFontScale() {
        fontScaleTouched.forEach(function (rec) {
            if (rec.value) rec.el.style.setProperty('font-size', rec.value, rec.priority);
            else rec.el.style.removeProperty('font-size');
        });
        fontScaleTouched = [];
    }

    function fontScaleCandidates(scope) {
        var seen = [];
        var marked = new WeakSet();
        function add(el) {
            if (!el || marked.has(el)) return;
            // #wpadminbar: WordPress lays its toolbar out in fixed px; scaling
            // its text breaks it for logged-in users.
            if (el.closest('#rpwa-widget, [id^="rpwa-"], #wpadminbar, script, style, noscript, template, svg')) return;
            marked.add(el);
            seen.push(el);
        }
        var walker = document.createTreeWalker(scope || document.body, NodeFilter.SHOW_TEXT, null);
        var n;
        while ((n = walker.nextNode())) {
            if (n.nodeValue && n.nodeValue.trim()) add(n.parentElement);
        }
        if (scope && scope.matches && scope.matches('input, textarea, select, button')) add(scope);
        (scope || document).querySelectorAll('input, textarea, select, button').forEach(add);
        return seen;
    }

    // Content that arrives after the size was chosen gets the same treatment:
    // an Elementor or Popup Maker popup, a "load more" product grid, the
    // WooCommerce mini-cart and its refreshed fragments, a block-checkout step,
    // a slider's cloned slides. Each batch of added nodes is measured without
    // the size class and with it, in one read-flip-read, before the browser
    // paints.
    var fontScaleObserver = null;
    var fontScalePending = [];
    // Every element already measured at the current level; text that changes
    // inside one (a counter, a ticker, a cart total) is not measured again.
    var fontScaleSeen = new WeakSet();

    function scaleAddedContent() {
        var roots = fontScalePending;
        fontScalePending = [];
        if (!(fontScaleLevel > 0) || !roots.length) return;
        var html = document.documentElement;
        var factor = FONT_FACTORS[fontScaleLevel] || 1;
        var els = [];
        roots.forEach(function (r) {
            if (!r.isConnected) return;
            fontScaleCandidates(r).forEach(function (el) {
                if (!fontScaleSeen.has(el)) { fontScaleSeen.add(el); els.push(el); }
            });
        });
        if (!els.length) return;
        var cls = 'rpwa-font-size-' + fontScaleLevel;
        // Content added inside text this control already enlarged inherits the
        // enlarged size. Put those ancestors back while measuring, or the new
        // text would be enlarged a second time.
        var held = fontScaleTouched.filter(function (rec) {
            return roots.some(function (r) { return rec.el.contains(r); });
        }).map(function (rec) {
            var now = rec.el.style.getPropertyValue('font-size');
            if (rec.value) rec.el.style.setProperty('font-size', rec.value, rec.priority);
            else rec.el.style.removeProperty('font-size');
            return { el: rec.el, value: now };
        });
        html.classList.remove(cls);
        var base = els.map(function (el) { return parseFloat(getComputedStyle(el).fontSize) || 0; });
        html.classList.add(cls);
        var now = els.map(function (el) { return parseFloat(getComputedStyle(el).fontSize) || 0; });
        held.forEach(function (h) { h.el.style.setProperty('font-size', h.value, 'important'); });
        els.forEach(function (el, idx) {
            if (!base[idx] || now[idx] >= base[idx] * factor * 0.97) return;
            // The new element may be one that was put back above.
            if (held.some(function (h) { return h.el === el; })) return;
            fontScaleTouched.push({
                el: el,
                value: el.style.getPropertyValue('font-size'),
                priority: el.style.getPropertyPriority('font-size')
            });
            el.style.setProperty('font-size', (Math.round(base[idx] * factor * 100) / 100) + 'px', 'important');
        });
    }

    function watchAddedContent(on) {
        if (!window.MutationObserver) return;
        if (on && !fontScaleObserver) {
            fontScaleObserver = observer(function (records) {
                records.forEach(function (rec) {
                    Array.prototype.forEach.call(rec.addedNodes, function (node) {
                        var el = node.nodeType === 1 ? node : (node.nodeType === 3 ? node.parentElement : null);
                        if (!el || el === document.body) return;
                        if (el.closest('#rpwa-widget, [id^="rpwa-"], #wpadminbar')) return;
                        fontScalePending.push(el);
                    });
                });
                scaleAddedContent();
            });
            fontScaleObserver.observe(document.body, { childList: true, subtree: true });
        } else if (!on && fontScaleObserver) {
            fontScaleObserver.disconnect();
            fontScaleObserver = null;
            fontScalePending = [];
        }
    }

    function applyFontScale(level) {
        if (level === fontScaleLevel) return;
        var html = document.documentElement;
        clearFontScale();
        for (var i = 0; i <= 5; i++) html.classList.remove('rpwa-font-size-' + i);
        fontScaleLevel = level;
        watchAddedContent(level > 0);
        if (!(level > 0)) return;

        var factor = FONT_FACTORS[level] || 1;
        var els = fontScaleCandidates();
        fontScaleSeen = new WeakSet();
        els.forEach(function (el) { fontScaleSeen.add(el); });
        // Read every base size, flip the class, read again, then write — three
        // batches, so the page is laid out twice rather than once per element.
        var base = els.map(function (el) { return parseFloat(getComputedStyle(el).fontSize) || 0; });
        html.classList.add('rpwa-font-size-' + level);
        var now = els.map(function (el) { return parseFloat(getComputedStyle(el).fontSize) || 0; });
        els.forEach(function (el, idx) {
            if (!base[idx] || now[idx] >= base[idx] * factor * 0.97) return;
            fontScaleTouched.push({
                el: el,
                value: el.style.getPropertyValue('font-size'),
                priority: el.style.getPropertyPriority('font-size')
            });
            el.style.setProperty('font-size', (Math.round(base[idx] * factor * 100) / 100) + 'px', 'important');
        });
    }

    // Page-wide colour filters (the four filter-based contrast modes and the
    // colour-blindness corrections).
    //
    // They are applied to the ROOT element. A filter on any other box makes it
    // the containing block of its position:fixed descendants, so filtering the
    // page's wrapper — what this used to do — tore the site's own sticky
    // header, cookie bar and back-to-top button loose from the viewport the
    // moment a mode was switched on. The root element is the one exception in
    // the specification: a filter there filters the whole canvas and leaves
    // fixed positioning alone. The toolbar is filtered along with the page.
    //
    // A browser that does not honour that exception would unpin the toolbar
    // itself, so the first use measures it and falls back to filtering body's
    // children when a fixed box moves.
    var PAGE_FILTERS = {
        'high': 'contrast(1.4)',
        'monochrome': 'grayscale(1)',
        'low-sat': 'saturate(.5)',
        'high-sat': 'saturate(1.5)'
    };
    var COLOR_FILTERS = ['protanopia', 'deuteranopia', 'tritanopia', 'achromatopsia'];
    var rootFilterOk = null;

    // Call with --rpwa-page-filter already set on the root.
    function rootFilterKeepsFixed() {
        if (rootFilterOk !== null) return rootFilterOk;
        var html = document.documentElement;
        var probe = document.createElement('div');
        probe.id = 'rpwa-fixed-probe';
        probe.setAttribute('aria-hidden', 'true');
        document.body.appendChild(probe);
        html.classList.remove('rpwa-root-filter');
        var plain = probe.getBoundingClientRect();
        html.classList.add('rpwa-root-filter');
        var filtered = probe.getBoundingClientRect();
        html.classList.remove('rpwa-root-filter');
        probe.remove();
        var ok = Math.abs(plain.top - filtered.top) < 1 && Math.abs(plain.height - filtered.height) < 1;
        // A page too short to scroll cannot show the difference, so a pass
        // there is not remembered; a failure always is.
        if (!ok || html.scrollHeight > html.clientHeight + 1) rootFilterOk = ok;
        return ok;
    }

    function clearPageFilter() {
        var html = document.documentElement;
        html.classList.remove('rpwa-root-filter');
        html.classList.remove('rpwa-legacy-filter');
        html.style.removeProperty('--rpwa-page-filter');
    }

    function applyPageFilter() {
        var parts = [];
        if (Object.prototype.hasOwnProperty.call(PAGE_FILTERS, state.contrast)) parts.push(PAGE_FILTERS[state.contrast]);
        if (COLOR_FILTERS.indexOf(state.colorBlindness) !== -1) parts.push('url(#rpwa-cb-' + state.colorBlindness + ')');
        clearPageFilter();
        if (!parts.length) return;
        var html = document.documentElement;
        html.style.setProperty('--rpwa-page-filter', parts.join(' '));
        html.classList.add(rootFilterKeepsFixed() ? 'rpwa-root-filter' : 'rpwa-legacy-filter');
    }

    // Dark and light contrast repaint every background and text colour from the
    // stylesheet. What a stylesheet cannot tell apart is marked here first:
    //   icon   an icon drawn as a background image: keep it
    //   plate  the same, or a multi-colour drawing, with nothing behind it:
    //          keep it and put a mid grey behind, which dark and light artwork
    //          both stand out from
    //   mask   an icon cut out of its background colour: paint it in the text
    //          colour
    //   clear  an empty see-through layer over other content (a stretched
    //          link, a slider's arrow strip): leave it see-through
    // and every shape of a one-colour drawing is marked with what it paints,
    // so an outline icon is not filled into a blob.
    var CONTRAST_KEEP = 'data-rpwa-keep';
    var CONTRAST_PAINT = 'data-rpwa-paint';
    var SVG_SHAPES = 'path, circle, rect, line, polyline, polygon, ellipse, use, text, tspan';
    var ICON_MAX = 96;
    var contrastReady = false;

    function isSeeThrough(color) {
        if (!color || color === 'transparent') return true;
        var m = /^rgba\([^)]*[,/]\s*([\d.]+)(%?)\s*\)$/.exec(color);
        return !!m && parseFloat(m[1]) / (m[2] ? 100 : 1) < 0.5;
    }

    function readSvg(svg) {
        var shapes = [];
        svg.querySelectorAll(SVG_SHAPES).forEach(function (n) {
            if (!n.closest('defs, clipPath, mask, symbol, pattern, marker')) shapes.push(n);
        });
        if (shapes.length > 400) return { svg: svg, multi: true, marks: [] };
        var paints = {};
        var marks = shapes.map(function (n) {
            var cs = getComputedStyle(n);
            var kinds = [];
            ['fill', 'stroke'].forEach(function (kind) {
                var v = cs[kind];
                if (!v || v === 'none' || isSeeThrough(v)) return;
                // A line has no area, so its (default) fill draws nothing.
                if (kind === 'fill' && n.tagName.toLowerCase() === 'line') return;
                paints[v] = true;
                kinds.push(kind);
            });
            return { el: n, kinds: kinds.join(' ') };
        });
        return { svg: svg, multi: Object.keys(paints).length > 1, marks: marks };
    }

    function readKeep(el) {
        var cs = getComputedStyle(el);
        var empty = !(el.textContent || '').trim();
        var small = el.offsetWidth <= ICON_MAX && el.offsetHeight <= ICON_MAX;
        var mask = cs.maskImage || cs.webkitMaskImage;
        if (mask && mask !== 'none' && empty && small && !el.firstElementChild) return 'mask';
        if (cs.backgroundImage.indexOf('url(') !== -1) {
            // A logo or icon drawn as a background, its text pushed out of view.
            var textHidden = parseFloat(cs.textIndent) <= -99 || parseFloat(cs.textIndent) >= 999 || parseFloat(cs.fontSize) === 0;
            if ((empty && small) || textHidden) return isSeeThrough(cs.backgroundColor) ? 'plate' : 'icon';
            return '';
        }
        if (empty && cs.backgroundImage === 'none' && (cs.position === 'absolute' || cs.position === 'fixed')
            && isSeeThrough(cs.backgroundColor)) return 'clear';
        return '';
    }

    function markForContrast(root) {
        var els = [];
        var svgs = [];
        function take(el) {
            var tag = el.tagName.toLowerCase();
            if (tag === 'svg') { if (!el.ownerSVGElement) svgs.push(el); return; }
            if (el.ownerSVGElement || /^(?:script|style|link|meta|noscript|template|img|br|option|source)$/.test(tag)) return;
            els.push(el);
        }
        var tops = root === document.body ? Array.prototype.slice.call(root.children) : [root];
        tops.forEach(function (top) {
            if (!top.isConnected || top.closest(OWN_UI)) return;
            take(top);
            top.querySelectorAll('*').forEach(take);
        });
        // All reads, then all writes.
        var keeps = els.map(readKeep);
        var drawings = svgs.map(readSvg);
        els.forEach(function (el, i) {
            if (keeps[i]) el.setAttribute(CONTRAST_KEEP, keeps[i]);
            else el.removeAttribute(CONTRAST_KEEP);
        });
        drawings.forEach(function (d) {
            if (d.multi) { d.svg.setAttribute(CONTRAST_KEEP, 'plate'); return; }
            d.svg.removeAttribute(CONTRAST_KEEP);
            d.marks.forEach(function (m) { if (m.kinds) m.el.setAttribute(CONTRAST_PAINT, m.kinds); });
        });
    }

    // Runs once, before the first dark or light contrast is applied; after that
    // only content added to the page is read. New content is exempted from the
    // repaint while it is measured, so its own colours are what is read.
    function prepareContrast() {
        if (contrastReady) return;
        contrastReady = true;
        markForContrast(document.body);
        if (!window.MutationObserver) return;
        observer(function (records) {
            var roots = [];
            records.forEach(function (rec) {
                Array.prototype.forEach.call(rec.addedNodes, function (n) {
                    if (n.nodeType === 1 && n.isConnected && !n.closest(OWN_UI) && !n.ownerSVGElement) roots.push(n);
                });
            });
            roots.forEach(function (r) {
                r.setAttribute(CONTRAST_KEEP, 'new');
                r.querySelectorAll('*').forEach(function (n) { if (!n.ownerSVGElement) n.setAttribute(CONTRAST_KEEP, 'new'); });
            });
            roots.forEach(function (r) {
                try { markForContrast(r); } catch (e) { /* left as it is */ }
                [r].concat(Array.prototype.slice.call(r.querySelectorAll('[' + CONTRAST_KEEP + '="new"]'))).forEach(function (n) {
                    if (n.getAttribute(CONTRAST_KEEP) === 'new') n.removeAttribute(CONTRAST_KEEP);
                });
            });
        }).observe(document.body, { childList: true, subtree: true });
    }

    // "Stop animations" beyond CSS. The stylesheet halts CSS animations and
    // transitions; the motion that actually troubles people — a looping
    // background video, an animated GIF, an SMIL-animated SVG, a <marquee> —
    // is none of those, so it is stopped here and put back when the mode is
    // switched off.
    var motionPaused = false;
    var pausedVideos = [];
    var frozenImages = [];
    var pausedSvgs = [];

    function isBackgroundVideo(v) {
        return v.autoplay || v.muted || v.loop;
    }

    function pauseVideo(v) {
        if (pausedVideos.indexOf(v) === -1) pausedVideos.push(v);
        try { v.pause(); } catch (e) { /* not ready yet */ }
    }

    // Media events do not bubble; this listens in the capture phase.
    function onMediaPlay(e) {
        var v = e.target;
        if (!motionPaused || !v || v.tagName !== 'VIDEO') return;
        // A play the visitor asked for — a click on the player — is theirs to
        // keep. Where the browser cannot say whether a gesture started it, only
        // background-style video (autoplay / muted / loop) is held.
        var activation = navigator.userActivation;
        if (activation ? activation.isActive : !isBackgroundVideo(v)) return;
        pauseVideo(v);
    }

    function isAnimatedImage(img) {
        return /\.gif(?:[?#]|$)/i.test(img.currentSrc || img.getAttribute('src') || '');
    }

    function restoreImage(rec) {
        if (rec.srcset !== null) rec.img.setAttribute('srcset', rec.srcset);
        if (rec.src !== null) rec.img.setAttribute('src', rec.src);
    }

    // Swap an animated GIF for a still of the frame it is showing.
    function freezeImage(img) {
        if (!motionPaused || !isAnimatedImage(img) || img.closest('picture, #rpwa-widget, [id^="rpwa-"]')) return;
        if (!img.complete || !img.naturalWidth) {
            // Not loaded yet (lazy-loading): freeze it when it arrives.
            img.addEventListener('load', function () { freezeImage(img); }, { once: true });
            return;
        }
        if (img.naturalWidth > 4096 || img.naturalHeight > 4096) return;
        try {
            var canvas = document.createElement('canvas');
            canvas.width = img.naturalWidth;
            canvas.height = img.naturalHeight;
            canvas.getContext('2d').drawImage(img, 0, 0);
            // Throws for an image from another origin; that one keeps moving.
            var still = canvas.toDataURL('image/png');
            var rec = { img: img, src: img.getAttribute('src'), srcset: img.getAttribute('srcset') };
            frozenImages.push(rec);
            // A site policy that forbids data: images would leave a broken
            // picture behind — put the original straight back.
            img.addEventListener('error', function () {
                var at = frozenImages.indexOf(rec);
                if (at === -1) return;
                frozenImages.splice(at, 1);
                restoreImage(rec);
            }, { once: true });
            if (rec.srcset !== null) img.removeAttribute('srcset');
            img.setAttribute('src', still);
        } catch (e) { /* left as it is */ }
    }

    // Auto-playing sliders and carousels. Each library keeps its instance on
    // or beside its container element; only a slider that is actually
    // auto-playing is stopped, and only a slider this toolbar stopped is
    // started again. Covered: Swiper (Elementor's carousels, slides,
    // testimonials and background slideshows, and many themes), Slick and
    // Owl Carousel (common in WooCommerce product carousels), Flickity, and
    // FlexSlider (MetaSlider, WooCommerce-era themes).
    var pausedSliders = [];

    function jqData(el, key) {
        var $ = window.jQuery;
        try { return ($ && $.data) ? $.data(el, key) : null; } catch (e) { return null; }
    }

    function holdSlider(rec) {
        for (var i = 0; i < pausedSliders.length; i++) {
            if (pausedSliders[i].inst === rec.inst) return;
        }
        pausedSliders.push(rec);
    }

    function pauseSliders() {
        document.querySelectorAll('.swiper, .swiper-container, .elementor-swiper .swiper-container').forEach(function (el) {
            var sw = el.swiper;
            try {
                if (sw && sw.autoplay && sw.autoplay.running && typeof sw.autoplay.stop === 'function') {
                    sw.autoplay.stop();
                    holdSlider({ inst: sw, resume: function () {
                        if (!sw.destroyed && sw.autoplay && typeof sw.autoplay.start === 'function') sw.autoplay.start();
                    } });
                }
            } catch (e) { /* another script's slider */ }
        });
        document.querySelectorAll('.slick-initialized').forEach(function (el) {
            var sl = el.slick;
            try {
                if (sl && sl.options && sl.options.autoplay && !sl.paused && typeof sl.slickPause === 'function') {
                    sl.slickPause();
                    holdSlider({ inst: sl, resume: function () {
                        if (!sl.unslicked && typeof sl.slickPlay === 'function') sl.slickPlay();
                    } });
                }
            } catch (e) { /* another script's slider */ }
        });
        document.querySelectorAll('.owl-carousel').forEach(function (el) {
            var owl = jqData(el, 'owl.carousel');
            try {
                if (owl && owl.settings && owl.settings.autoplay && window.jQuery) {
                    window.jQuery(el).trigger('stop.owl.autoplay');
                    holdSlider({ inst: owl, resume: function () {
                        if (el.isConnected) window.jQuery(el).trigger('play.owl.autoplay');
                    } });
                }
            } catch (e) { /* another script's slider */ }
        });
        document.querySelectorAll('.flickity-enabled').forEach(function (el) {
            var fl = (window.Flickity && typeof window.Flickity.data === 'function') ? window.Flickity.data(el) : jqData(el, 'flickity');
            try {
                if (fl && fl.player && fl.player.state === 'playing' && typeof fl.stopPlayer === 'function') {
                    fl.stopPlayer();
                    holdSlider({ inst: fl, resume: function () {
                        if (fl.isActive && typeof fl.playPlayer === 'function') fl.playPlayer();
                    } });
                }
            } catch (e) { /* another script's slider */ }
        });
        document.querySelectorAll('.flexslider, .woocommerce-product-gallery').forEach(function (el) {
            var fx = jqData(el, 'flexslider');
            try {
                if (fx && fx.playing && typeof fx.pause === 'function') {
                    // manualPause keeps FlexSlider's own hover handler from
                    // starting it again when the pointer leaves the slider.
                    fx.manualPause = true;
                    fx.pause();
                    holdSlider({ inst: fx, resume: function () {
                        fx.manualPause = false;
                        if (typeof fx.play === 'function') fx.play();
                    } });
                }
            } catch (e) { /* another script's slider */ }
        });
    }

    function resumeSliders() {
        pausedSliders.forEach(function (rec) {
            try { rec.resume(); } catch (e) { /* gone */ }
        });
        pausedSliders = [];
    }

    // Sliders a page builder or theme starts later (Elementor initialises its
    // carousels as they scroll into view, product grids load more items).
    var sliderScrollTimer = 0;
    function onSliderScroll() {
        if (sliderScrollTimer) return;
        sliderScrollTimer = later(function () {
            sliderScrollTimer = 0;
            if (motionPaused) pauseSliders();
        }, 400);
    }

    function applyMotionPause(active) {
        active = !!active;
        if (active === motionPaused) return;
        motionPaused = active;
        if (active) {
            listen(document, 'play', onMediaPlay, true);
            document.querySelectorAll('video').forEach(function (v) {
                if (!v.paused && isBackgroundVideo(v)) pauseVideo(v);
            });
            document.querySelectorAll('img').forEach(freezeImage);
            document.querySelectorAll('svg').forEach(function (svg) {
                try {
                    if (svg.pauseAnimations && !svg.animationsPaused()) {
                        svg.pauseAnimations();
                        pausedSvgs.push(svg);
                    }
                } catch (e) { /* no SMIL support */ }
            });
            document.querySelectorAll('marquee').forEach(function (m) { if (m.stop) m.stop(); });
            pauseSliders();
            later(function () { if (motionPaused) pauseSliders(); }, 1500);
            listen(window, 'scroll', onSliderScroll, { passive: true });
        } else {
            unlisten(document, 'play', onMediaPlay, true);
            pausedVideos.forEach(function (v) {
                try {
                    var p = v.paused ? v.play() : null;
                    if (p && p.catch) p.catch(function () { /* autoplay refused */ });
                } catch (e) { /* gone */ }
            });
            pausedVideos = [];
            frozenImages.forEach(restoreImage);
            frozenImages = [];
            pausedSvgs.forEach(function (svg) { try { svg.unpauseAnimations(); } catch (e) { /* gone */ } });
            pausedSvgs = [];
            document.querySelectorAll('marquee').forEach(function (m) { if (m.start) m.start(); });
            resumeSliders();
            unlisten(window, 'scroll', onSliderScroll);
        }
    }

    // Magnifier. The lens holds a copy of the page, scaled up and shifted so the
    // point under the pointer sits in its centre. That only works if the copy
    // is laid out exactly like the page: the same width, the same ids (themes
    // style by id), and pinned elements where the real ones are now.
    var MAGNIFIER_SCALE = 2;
    var magnifierEl = null;
    var magnifierBody = null;
    var magnifierActive = false;
    var magnifierRAF = 0;
    var magnifierPinned = [];
    var magnifierOrigin = { x: 0, y: 0 };
    var magnifierDrift = { x: 0, y: 0 };
    var magnifierObserver = null;
    var magnifierTimer = 0;
    var magnifierCost = 0;
    // Last pointer position, so a scroll without a move keeps the lens right.
    var magnifierAt = { x: 0, y: 0, touch: false };

    function ensureMagnifier() {
        if (magnifierEl) return magnifierEl;
        magnifierEl = document.createElement('div');
        magnifierEl.id = 'rpwa-magnifier';
        magnifierEl.setAttribute('aria-hidden', 'true');
        // `inert` keeps the copy out of the tab order and out of hit-testing;
        // aria-hidden alone only hides it from assistive technology.
        magnifierEl.setAttribute('inert', '');
        magnifierEl.appendChild(document.createElement('div'));
        document.body.appendChild(magnifierEl);
        return magnifierEl;
    }

    function buildMagnifier() {
        var started = Date.now();
        var el = ensureMagnifier();
        var inner = el.firstElementChild;
        var html = document.documentElement;
        // Emptied first, so the old copy is not copied again.
        inner.textContent = '';
        magnifierBody = null;
        // The copy keeps its ids. With the lens last in the page, anything that
        // looks an element up by id (a label, a script, a #link) finds the real
        // one first.
        if (el.nextSibling) document.body.appendChild(el);
        var clone = document.body.cloneNode(true);
        // Paired by position before anything is removed from the copy.
        var real = document.body.querySelectorAll('*');
        var copy = clone.querySelectorAll('*');
        var scrolled = [];
        magnifierPinned = [];
        for (var i = 0; i < real.length; i++) {
            var r = real[i];
            var c = copy[i];
            if (r.ownerSVGElement) continue;
            var tag = r.tagName;
            // The copy must never run the page's inline handlers a second
            // time (an image's onload, a <details> ontoggle).
            for (var a = c.attributes.length - 1; a >= 0; a--) {
                if (c.attributes[a].name.slice(0, 2) === 'on') c.removeAttribute(c.attributes[a].name);
            }
            c.removeAttribute('autofocus');
            // A copied field must not join the real form or the real radio group.
            c.removeAttribute('form');
            if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA' || tag === 'BUTTON') c.removeAttribute('name');
            if (tag === 'SCRIPT' || tag === 'STYLE') {
                // Same place in the tree, nothing to run or to parse twice.
                c.textContent = '';
                c.removeAttribute('src');
                continue;
            }
            if (tag === 'LINK') { c.removeAttribute('href'); c.removeAttribute('rel'); continue; }
            if (tag === 'IFRAME' || tag === 'EMBED' || tag === 'OBJECT') {
                // Same box, but the embedded page or player is not loaded twice.
                ['src', 'srcdoc', 'data'].forEach(function (a) { c.removeAttribute(a); });
            } else if (tag === 'VIDEO' || tag === 'AUDIO') {
                c.removeAttribute('autoplay');
                c.setAttribute('preload', 'none');
                c.muted = true;
            } else if (tag === 'IMG' && r.complete && r.naturalWidth) {
                c.removeAttribute('srcset');
                c.removeAttribute('sizes');
                c.removeAttribute('loading');
                c.src = r.currentSrc || r.src;
            } else if (tag === 'SOURCE' && r.parentNode.tagName === 'PICTURE') {
                c.removeAttribute('srcset');
            } else if (tag === 'CANVAS') {
                try { c.getContext('2d').drawImage(r, 0, 0); } catch (e) { /* stays blank */ }
            } else if (tag === 'SELECT') {
                c.selectedIndex = r.selectedIndex;
            }
            if (r.scrollLeft || r.scrollTop) scrolled.push([c, r.scrollLeft, r.scrollTop]);
            var pos = getComputedStyle(r).position;
            if ((pos === 'fixed' || pos === 'sticky' || pos === '-webkit-sticky') && !r.closest(OWN_UI)) {
                if (pos !== 'fixed') {
                    c.style.setProperty('position', 'relative', 'important');
                    ['top', 'right', 'bottom', 'left'].forEach(function (side) { c.style.setProperty(side, 'auto', 'important'); });
                }
                magnifierPinned.push({ real: r, copy: c, x: 0, y: 0, dx: 0, dy: 0 });
            }
        }
        clone.querySelectorAll(OWN_UI).forEach(function (n) { n.remove(); });
        magnifierBody = clone;
        inner.appendChild(clone);
        inner.style.setProperty('width', html.clientWidth + 'px', 'important');
        inner.style.setProperty('height', html.clientHeight + 'px', 'important');
        // The copy's <body> must inherit what the real one inherits from
        // <html>, not from the real <body> it sits in: a body size in em or %
        // would apply twice.
        inner.style.setProperty('font-size', getComputedStyle(html).fontSize, 'important');
        scrolled.forEach(function (s) { s[0].scrollLeft = s[1]; s[0].scrollTop = s[2]; });
        measureMagnifier();
        magnifierCost = Date.now() - started;
    }

    // Where the copy's body and its pinned elements sit inside the lens.
    function measureMagnifier() {
        if (!magnifierBody) return;
        var box = magnifierEl.firstElementChild.getBoundingClientRect();
        var b = magnifierBody.getBoundingClientRect();
        magnifierOrigin = { x: (b.left - box.left) / MAGNIFIER_SCALE, y: (b.top - box.top) / MAGNIFIER_SCALE };
        magnifierPinned.forEach(function (p) { p.copy.style.removeProperty('translate'); });
        magnifierPinned.forEach(function (p) {
            var c = p.copy.getBoundingClientRect();
            p.x = (c.left - box.left) / MAGNIFIER_SCALE;
            p.y = (c.top - box.top) / MAGNIFIER_SCALE;
            p.parent = null;
            magnifierPinned.forEach(function (q) { if (q !== p && q.copy.contains(p.copy)) p.parent = q; });
        });
        // Inside a zoomed page a move of 100px covers more than 100px. Move
        // each copy by a known amount once and keep how far it really went.
        var probed = magnifierPinned.filter(function (p) { return !p.parent; });
        probed.forEach(function (p) { p.copy.style.setProperty('translate', '100px 0px', 'important'); });
        probed.forEach(function (p) {
            var moved = (p.copy.getBoundingClientRect().left - box.left) / MAGNIFIER_SCALE - p.x;
            p.k = moved > 1 ? moved / 100 : 1;
        });
        magnifierPinned.forEach(function (p) {
            if (p.parent) p.k = (p.parent.parent || p.parent).k || 1;
            p.copy.style.removeProperty('translate');
        });
    }

    function paintMagnifier() {
        if (!magnifierActive || !magnifierBody) return;
        var el = magnifierEl;
        var inner = el.firstElementChild;
        // A finger covers what it points at, so on touch the lens sits above it.
        var lift = magnifierAt.touch ? 130 : 0;
        var wantLeft = magnifierAt.x - el.offsetWidth / 2;
        var wantTop = magnifierAt.y - lift - el.offsetHeight / 2;
        el.style.left = (wantLeft - magnifierDrift.x) + 'px';
        el.style.top = (wantTop - magnifierDrift.y) + 'px';
        var body = document.body.getBoundingClientRect();
        // Sticky headers and other pinned elements follow the scroll in the
        // page; move their copies to where the real ones are now.
        magnifierPinned.forEach(function (p) {
            var r = p.real.getBoundingClientRect();
            p.dx = r.left - body.left + magnifierOrigin.x - p.x;
            p.dy = r.top - body.top + magnifierOrigin.y - p.y;
            p.copy.style.setProperty('translate',
                ((p.dx - (p.parent ? p.parent.dx : 0)) / p.k) + 'px ' + ((p.dy - (p.parent ? p.parent.dy : 0)) / p.k) + 'px', 'important');
        });
        var x = magnifierAt.x - body.left + magnifierOrigin.x;
        var y = magnifierAt.y - body.top + magnifierOrigin.y;
        inner.style.left = (el.clientWidth / 2 - x * MAGNIFIER_SCALE) + 'px';
        inner.style.top = (el.clientHeight / 2 - y * MAGNIFIER_SCALE) + 'px';
        // On a page wider than the screen (and on some themes) a fixed box is
        // not placed from the same corner the pointer is measured from. See
        // where the lens landed and take the difference out.
        var at = el.getBoundingClientRect();
        var offX = at.left - wantLeft;
        var offY = at.top - wantTop;
        if (Math.abs(offX) > 0.5 || Math.abs(offY) > 0.5) {
            magnifierDrift.x += offX;
            magnifierDrift.y += offY;
            el.style.left = (wantLeft - magnifierDrift.x) + 'px';
            el.style.top = (wantTop - magnifierDrift.y) + 'px';
        }
    }

    function scheduleMagnifierPaint() {
        if (!magnifierActive) return;
        cancelAnimationFrame(magnifierRAF);
        magnifierRAF = requestAnimationFrame(paintMagnifier);
    }

    // The page changed (a slider moved on, a menu opened, another mode was
    // switched on): copy it again. On a page that is slow to copy, less often.
    function refreshMagnifier() {
        if (!magnifierActive || magnifierTimer) return;
        magnifierTimer = later(function () {
            magnifierTimer = 0;
            if (!magnifierActive || document.hidden) return;
            buildMagnifier();
            paintMagnifier();
        }, Math.max(500, magnifierCost * 20));
    }

    function onMagnifierMove(e) {
        magnifierAt = pointerPosition(e);
        scheduleMagnifierPaint();
    }

    // Keyboard-only visitors never move a pointer: centre the lens on whatever
    // Tab lands on. The toolbar's own controls are skipped so operating the
    // panel doesn't drag the lens onto it.
    function onMagnifierFocus() {
        var el = document.activeElement;
        if (!el || el === document.body || !el.getBoundingClientRect || el.closest(OWN_UI)) return;
        var rect = el.getBoundingClientRect();
        magnifierAt = { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2, touch: false };
        scheduleMagnifierPaint();
    }

    function setMagnifier(active) {
        active = !!active;
        if (!active && !magnifierEl) { magnifierActive = false; return; }
        magnifierActive = active;
        var el = ensureMagnifier();
        el.classList.toggle('rpwa-active', active);
        trackPointer(active, onMagnifierMove);
        var method = active ? listen : unlisten;
        method(document, 'focusin', onMagnifierFocus);
        method(window, 'scroll', scheduleMagnifierPaint, { passive: true });
        method(window, 'resize', refreshMagnifier);
        if (active) {
            if (!magnifierAt.x && !magnifierAt.y) {
                magnifierAt = { x: window.innerWidth / 2, y: window.innerHeight / 2, touch: false };
            }
            buildMagnifier();
            paintMagnifier();
            if (window.MutationObserver && !magnifierObserver) {
                magnifierObserver = observer(function (records) {
                    var own = function (n) { return n.nodeType === 1 && n.matches(OWN_UI); };
                    var page = records.some(function (rec) {
                        var t = rec.target.nodeType === 1 ? rec.target : rec.target.parentElement;
                        if (!t || t.closest(OWN_UI)) return false;
                        if (rec.type !== 'childList') return true;
                        // The toolbar's own helpers come and go in <body>.
                        return !Array.prototype.every.call(rec.addedNodes, own)
                            || !Array.prototype.every.call(rec.removedNodes, own);
                    });
                    if (page) refreshMagnifier();
                });
                magnifierObserver.observe(document.body, {
                    childList: true, subtree: true, characterData: true,
                    attributes: true, attributeFilter: ['class', 'style', 'src', 'hidden', 'open']
                });
            }
        } else {
            if (magnifierObserver) { magnifierObserver.disconnect(); magnifierObserver = null; }
            clearTimeout(magnifierTimer);
            magnifierTimer = 0;
            el.firstElementChild.textContent = '';
            magnifierBody = null;
            magnifierPinned = [];
        }
    }

    var smartNavActive = false;
    var smartNavTargets = [];
    var smartNavChips = [];
    var smartNavKeyHandler = null;

    function buildSmartNavTargets() {
        var sel = 'main, nav, header, footer, aside, [role="main"], [role="navigation"], [role="banner"], [role="contentinfo"], h1, h2, h3';
        var nodes = Array.prototype.slice.call(document.querySelectorAll(sel));
        return nodes.filter(function (n) {
            if (n.closest(OWN_UI)) return false;
            // A heading inside a closed menu or popup would take a number and
            // lead nowhere.
            var r = n.getBoundingClientRect();
            return r.width > 1 && r.height > 1 && getComputedStyle(n).visibility !== 'hidden';
        }).slice(0, 9);
    }

    function renderSmartNavChips() {
        smartNavChips.forEach(function (c) { c.remove(); });
        smartNavChips = [];
        smartNavTargets.forEach(function (el, idx) {
            var rect = el.getBoundingClientRect();
            var chip = document.createElement('div');
            chip.className = 'rpwa-landmark-chip';
            // The id prefix keeps the page-zoom and contrast rules off the
            // chip; zoomed, it would drift away from what it marks.
            chip.id = 'rpwa-chip-' + (idx + 1);
            chip.textContent = (idx + 1) + '';
            // Purely visual cue — read linearly it is just a run of "1".."9"
            // with no relationship to any landmark. The shortcut is exposed on
            // the target itself via aria-keyshortcuts in setSmartNav() instead.
            chip.setAttribute('aria-hidden', 'true');
            chip.style.left = (rect.left + window.scrollX) + 'px';
            chip.style.top  = (rect.top + window.scrollY) + 'px';
            document.body.appendChild(chip);
            smartNavChips.push(chip);
        });
    }

    // rAF-throttle the chip re-render (remove + layout read + recreate ×9) so
    // momentum scrolling doesn't run it dozens of times per second — same
    // pattern as the magnifier's scroll handler. Keep ONE function reference
    // so setSmartNav's add/removeEventListener pairs stay symmetric.
    var smartNavRAF = null;
    function scheduleSmartNavChips() {
        if (smartNavRAF) return;
        smartNavRAF = requestAnimationFrame(function () {
            smartNavRAF = null;
            if (smartNavActive) renderSmartNavChips();
        });
    }

    function setSmartNav(active) {
        smartNavActive = !!active;
        if (smartNavActive) {
            smartNavTargets = buildSmartNavTargets();
            // Announce the digit shortcut on the landmark itself, so AT users
            // get the mapping the (aria-hidden) chips convey visually.
            smartNavTargets.forEach(function (el, idx) {
                el.setAttribute('aria-keyshortcuts', String(idx + 1));
            });
            renderSmartNavChips();
            smartNavKeyHandler = function (e) {
                if (!/^[1-9]$/.test(e.key)) return;
                // Never steal a chorded key — Alt+1 / Ctrl+1 / Cmd+1 belong to
                // the host page, the browser and the screen reader.
                if (e.ctrlKey || e.altKey || e.metaKey) return;
                // Every form control reads digits itself: text and date fields,
                // and <select>, whose type-ahead jumps to an option.
                if (e.target.matches && (e.target.matches('input, textarea, select') || e.target.isContentEditable)) return;
                // Widgets that own their own keystrokes (comboboxes, grids,
                // AT "application" regions) type-ahead on digits too.
                if (e.target.closest && e.target.closest('[role="textbox"], [role="combobox"], [role="listbox"], [role="grid"], [role="application"]')) return;
                var idx = parseInt(e.key, 10) - 1;
                var t = smartNavTargets[idx];
                if (!t) return;
                t.setAttribute('tabindex', '-1');
                t.focus({ preventScroll: true });
                var still = state.flags.stopAnimations
                    || (window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches);
                t.scrollIntoView({ behavior: still ? 'auto' : 'smooth', block: 'start' });
                e.preventDefault();
            };
            listen(document, 'keydown', smartNavKeyHandler);
            listen(window, 'scroll', scheduleSmartNavChips, { passive: true });
            listen(window, 'resize', scheduleSmartNavChips);
        } else {
            smartNavChips.forEach(function (c) { c.remove(); });
            smartNavChips = [];
            smartNavTargets.forEach(function (el) { el.removeAttribute('aria-keyshortcuts'); });
            smartNavTargets = [];
            if (smartNavKeyHandler) unlisten(document, 'keydown', smartNavKeyHandler);
            unlisten(window, 'scroll', scheduleSmartNavChips);
            unlisten(window, 'resize', scheduleSmartNavChips);
        }
    }

    var readingFocusEl = null;
    var readingFocusActive = false;
    var readingFocusRAF = 0;

    function ensureReadingFocus() {
        if (readingFocusEl) return readingFocusEl;
        readingFocusEl = document.createElement('div');
        readingFocusEl.id = 'rpwa-reading-focus';
        readingFocusEl.setAttribute('aria-hidden', 'true');
        document.body.appendChild(readingFocusEl);
        return readingFocusEl;
    }

    function onReadingFocusMove(e) {
        if (!readingFocusActive) return;
        var y = pointerPosition(e).y;
        cancelAnimationFrame(readingFocusRAF);
        readingFocusRAF = requestAnimationFrame(function () {
            var top = Math.max(0, y - 40);
            ensureReadingFocus().style.setProperty('--rpwa-rf-top', top + 'px');
        });
    }

    // Keyboard-only visitors never fire mousemove, so the clear band would stay
    // frozen at its default while Tab moves focus under the dimming overlay.
    // Track focus as a second position source and slide the band onto it.
    function onReadingFocusFocus() {
        if (!readingFocusActive) return;
        var el = document.activeElement;
        if (!el || el === document.body || !el.getBoundingClientRect) return;
        if (el.closest && el.closest('#rpwa-widget, [id^="rpwa-"]')) return;
        var rect = el.getBoundingClientRect();
        cancelAnimationFrame(readingFocusRAF);
        readingFocusRAF = requestAnimationFrame(function () {
            // Centre the 80px clear band on the focused element the same way
            // the pointer path centres it on the cursor. Anything taller than
            // the band can't be centred without hiding its start, so those
            // anchor to their top edge instead.
            var top = rect.height <= 80 ? (rect.top + rect.height / 2 - 40) : rect.top;
            ensureReadingFocus().style.setProperty('--rpwa-rf-top', Math.max(0, top) + 'px');
        });
    }

    function setReadingFocus(active) {
        readingFocusActive = !!active;
        var el = ensureReadingFocus();
        el.classList.toggle('rpwa-active', readingFocusActive);
        trackPointer(readingFocusActive, onReadingFocusMove);
        if (readingFocusActive) {
            listen(document, 'focusin', onReadingFocusFocus);
        } else {
            unlisten(document, 'focusin', onReadingFocusFocus);
        }
    }

    var vkEl = null;
    var vkActive = false;
    var vkLastInput = null;
    var vkShift = false;
    // On every layout: phone numbers, prices and email addresses.
    var VK_DIGITS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '0'];
    var VK_SIGNS = ['@', '.', '-', '_', '+', '?', '!'];
    var VK_LAYOUTS = {
        en: [
            ['q','w','e','r','t','y','u','i','o','p'],
            ['a','s','d','f','g','h','j','k','l',';'],
            ['z','x','c','v','b','n','m',',','.','/'],
        ],
        he: [
            ['/', '\'', 'ק', 'ר', 'א', 'ט', 'ו', 'ן', 'ם', 'פ'],
            ['ש', 'ד', 'ג', 'כ', 'ע', 'י', 'ח', 'ל', 'ך', 'ף'],
            ['ז', 'ס', 'ב', 'ה', 'נ', 'מ', 'צ', 'ת', 'ץ', ','],
        ],
        ar: [
            ['ض','ص','ث','ق','ف','غ','ع','ه','خ','ح','ج'],
            ['ش','س','ي','ب','ل','ا','ت','ن','م','ك','ط'],
            ['ئ','ء','ؤ','ر','ى','ة','و','ز','ظ','د','ذ'],
        ],
        ru: [
            ['й','ц','у','к','е','н','г','ш','щ','з','х'],
            ['ф','ы','в','а','п','р','о','л','д','ж','э'],
            ['я','ч','с','м','и','т','ь','б','ю','ъ','.'],
        ],
        de: [
            ['q','w','e','r','t','z','u','i','o','p','ü'],
            ['a','s','d','f','g','h','j','k','l','ö','ä'],
            ['y','x','c','v','b','n','m',',','.','ß'],
        ]
    };
    var VK_ORDER = ['en', 'he', 'ar', 'ru', 'de'];
    var pageLang2 = (document.documentElement.lang || 'en').slice(0, 2).toLowerCase();
    var vkLayout = VK_LAYOUTS[pageLang2] ? pageLang2 : 'en';

    function vkNextLayout() {
        var idx = VK_ORDER.indexOf(vkLayout);
        return VK_ORDER[(idx + 1) % VK_ORDER.length];
    }

    function ensureVKeyboard() {
        if (vkEl) return vkEl;
        vkEl = document.createElement('div');
        vkEl.id = 'rpwa-vkeyboard';
        // No role="application": the keys are native <button>s, so suppressing
        // the screen reader's browse mode would only hurt. A labelled region is enough.
        vkEl.setAttribute('role', 'group');
        vkEl.setAttribute('aria-label', RPWACfg.i18n.virtualKeyboard);
        // Keys keep their physical order on a right-to-left page.
        vkEl.setAttribute('dir', 'ltr');
        // A key press must not take the focus, and with it the caret, out of
        // the field being typed into.
        vkEl.addEventListener('mousedown', function (e) { e.preventDefault(); });
        document.body.appendChild(vkEl);
        renderVKeyboard();
        makeVKDraggable();
        return vkEl;
    }

    var vkDrag = { dragging: false, ox: 0, oy: 0 };

    function renderVKeyboard() {
        var rows = VK_LAYOUTS[vkLayout];
        vkEl.innerHTML = '';
        var header = document.createElement('div');
        header.className = 'rpwa-vk-header';
        // Re-bind drag-start on the freshly-built header — renderVKeyboard()
        // rebuilds it on every language switch, so a one-time binding left the
        // keyboard undraggable after switching layout language.
        header.addEventListener('pointerdown', function (e) {
            if (e.target.closest('button')) return;
            // Continue from where it is drawn, or it jumps when picked up.
            var box = vkEl.getBoundingClientRect();
            vkDrag.dragging = true;
            vkDrag.ox = e.clientX - box.left;
            vkDrag.oy = e.clientY - box.top;
            // The keyboard starts out held between both edges; from here on it
            // is placed from the left edge only, also on a right-to-left page.
            vkEl.style.right = 'auto';
            vkEl.style.left = box.left + 'px';
            vkEl.style.top = box.top + 'px';
            vkEl.style.bottom = 'auto';
        });
        var headTitle = document.createElement('span');
        headTitle.textContent = RPWACfg.i18n.virtualKeyboard;
        header.appendChild(headTitle);
        var langBtn = document.createElement('button');
        langBtn.type = 'button';
        langBtn.className = 'rpwa-vk-key';
        langBtn.setAttribute('data-vk', 'lang');
        langBtn.textContent = vkNextLayout().toUpperCase();
        // The bare layout code ('EN'/'HE'/…) is the button's only accessible
        // name — add a translated one describing what the control does.
        langBtn.setAttribute('aria-label', RPWACfg.i18n.switchKeyboardLanguage);
        langBtn.addEventListener('click', function () {
            vkLayout = vkNextLayout();
            vkShift = false;
            renderVKeyboard();
            vkFocusKey('lang');
        });
        var closeBtn = document.createElement('button');
        closeBtn.type = 'button';
        closeBtn.className = 'rpwa-vk-key';
        closeBtn.textContent = '×';
        closeBtn.setAttribute('aria-label', RPWACfg.i18n.close);
        closeBtn.addEventListener('click', function () {
            setVKeyboard(false);
            document.querySelectorAll('.rpwa-toggle[data-feature="virtualKeyboard"]').forEach(function (b) {
                b.setAttribute('aria-pressed', 'false');
            });
        });
        var headRight = document.createElement('div');
        headRight.style.display = 'flex'; headRight.style.gap = '4px';
        headRight.appendChild(langBtn); headRight.appendChild(closeBtn);
        header.appendChild(headRight);
        vkEl.appendChild(header);

        [VK_DIGITS].concat(rows, [VK_SIGNS]).forEach(function (row) {
            var rowEl = document.createElement('div');
            rowEl.className = 'rpwa-vk-row';
            row.forEach(function (ch) {
                var upper = ch.toUpperCase();
                var out = vkShift && upper.length === 1 ? upper : ch;
                var b = document.createElement('button');
                b.type = 'button';
                b.className = 'rpwa-vk-key';
                b.textContent = out;
                b.addEventListener('click', function () { vkInsert(out); });
                rowEl.appendChild(b);
            });
            vkEl.appendChild(rowEl);
        });

        var bottom = document.createElement('div');
        bottom.className = 'rpwa-vk-row';
        // Hebrew and Arabic have no capital letters.
        if (vkLayout !== 'he' && vkLayout !== 'ar') {
            var shift = document.createElement('button');
            shift.type = 'button';
            shift.className = 'rpwa-vk-key rpwa-vk-wide';
            shift.setAttribute('data-vk', 'shift');
            shift.textContent = '⇧';
            shift.setAttribute('aria-label', RPWACfg.i18n.shift);
            shift.setAttribute('aria-pressed', vkShift ? 'true' : 'false');
            shift.addEventListener('click', function () {
                vkShift = !vkShift;
                renderVKeyboard();
                vkFocusKey('shift');
            });
            bottom.appendChild(shift);
        }
        [
            // Space is a worded key, not a glyph — show the translated label so
            // the visible text matches the accessible name (voice control).
            [RPWACfg.i18n.space, ' ', 'rpwa-vk-extra-wide', RPWACfg.i18n.space],
            ['⌫', 'BACKSPACE', 'rpwa-vk-wide', RPWACfg.i18n.backspace],
            ['↵', 'ENTER', 'rpwa-vk-wide', RPWACfg.i18n.enter]
        ].forEach(function (spec) {
            var b = document.createElement('button');
            b.type = 'button';
            b.className = 'rpwa-vk-key ' + spec[2];
            b.textContent = spec[0];
            // Glyph keys ('⌫','↵') have no readable accessible name — add one.
            if (spec[3]) b.setAttribute('aria-label', spec[3]);
            b.addEventListener('click', function () { vkInsert(spec[1]); });
            bottom.appendChild(b);
        });
        vkEl.appendChild(bottom);
    }

    // Redrawing the keys removes the one that was pressed. When it had the
    // focus (a keyboard or switch user), hand the focus to its replacement.
    function vkFocusKey(name) {
        if (document.activeElement && document.activeElement !== document.body) return;
        var key = vkEl.querySelector('[data-vk="' + name + '"]');
        if (key) key.focus();
    }

    // Frameworks watch the element's own value property; write past it so they
    // see the change the way they see typing.
    function vkSetValue(el, value) {
        var proto = el.tagName === 'TEXTAREA' ? window.HTMLTextAreaElement : window.HTMLInputElement;
        var desc = proto && Object.getOwnPropertyDescriptor(proto.prototype, 'value');
        if (desc && desc.set) desc.set.call(el, value);
        else el.value = value;
    }

    function vkInsert(value) {
        var target = isTextEntry(document.activeElement) ? document.activeElement : vkLastInput;
        if (!isTextEntry(target) || !target.isConnected || target.readOnly || target.disabled) return;
        if (target.isContentEditable) {
            if (value === 'BACKSPACE') document.execCommand('delete');
            else document.execCommand('insertText', false, value === 'ENTER' ? '\n' : value);
            return;
        }
        if (value === 'ENTER' && target.tagName !== 'TEXTAREA') {
            if (target.form && target.form.requestSubmit) target.form.requestSubmit();
            return;
        }
        var text = target.value;
        var start = null;
        var end = null;
        // Email and number fields do not report a caret; type at their end.
        try { start = target.selectionStart; end = target.selectionEnd; } catch (e) { /* no caret */ }
        if (typeof start !== 'number' || typeof end !== 'number') start = end = text.length;
        var insert = value === 'ENTER' ? '\n' : value;
        if (value === 'BACKSPACE') {
            insert = '';
            if (start === end && start > 0) start -= /[\uDC00-\uDFFF]/.test(text.charAt(start - 1)) ? 2 : 1;
        } else if (target.maxLength >= 0 && text.length - (end - start) + insert.length > target.maxLength) {
            return;
        }
        if (target.type === 'number' && /[^0-9.,eE+-]/.test(insert)) return;
        var next = text.slice(0, start) + insert + text.slice(end);
        if (next === text) return;
        vkSetValue(target, next);
        // A number field empties itself when given something that is not yet a
        // number; keep what was there.
        if (next && !target.value) { vkSetValue(target, text); return; }
        try { target.setSelectionRange(start + insert.length, start + insert.length); } catch (e) { /* no caret */ }
        target.dispatchEvent(new InputEvent('input', {
            bubbles: true,
            data: insert || null,
            inputType: value === 'BACKSPACE' ? 'deleteContentBackward' : 'insertText'
        }));
        // The browser fires "change" only for its own typing; forms that
        // recalculate on it (a checkout, for one) need it here too.
        if (vkChanged !== target) {
            vkChanged = target;
            target.addEventListener('blur', function () {
                if (vkChanged === target) vkChanged = null;
                target.dispatchEvent(new Event('change', { bubbles: true }));
            }, { once: true });
        }
        if (vkShift) { vkShift = false; renderVKeyboard(); }
    }
    var vkChanged = null;

    function makeVKDraggable() {
        // Document-level listeners bound ONCE; per-header pointerdown lives in
        // renderVKeyboard(). Shared state in vkDrag.
        listen(document, 'pointermove', function (e) {
            if (!vkDrag.dragging) return;
            // Its header stays on screen, so it can always be moved back.
            var maxX = Math.max(0, document.documentElement.clientWidth - vkEl.offsetWidth);
            var maxY = Math.max(0, window.innerHeight - 48);
            vkEl.style.left = Math.min(maxX, Math.max(0, e.clientX - vkDrag.ox)) + 'px';
            vkEl.style.top = Math.min(maxY, Math.max(0, e.clientY - vkDrag.oy)) + 'px';
        });
        listen(document, 'pointerup', function () { vkDrag.dragging = false; });
    }

    function setVKeyboard(active) {
        vkActive = !!active;
        ensureVKeyboard().classList.toggle('rpwa-active', vkActive);
    }

    // Text reader (Web Speech API) — click any text element to hear it read aloud.
    // `textReaderActive` is a transient (non-persisted) flag, not in state.flags.
    // `readElement` is referenced by voice commands (Task 21) via the "read page" handler.
    var textReaderActive = false;
    var readerRun = 0;
    var readerPauseBtn = null;
    var readerHintEl = null;
    var textReaderBar = null;

    function ensureTextReaderBar() {
        if (textReaderBar) return textReaderBar;
        textReaderBar = document.createElement('div');
        textReaderBar.id = 'rpwa-text-reader-bar';
        var hint = document.createElement('span');
        hint.textContent = RPWACfg.i18n.readerHint;
        readerHintEl = hint;
        textReaderBar.appendChild(hint);
        [['pause', RPWACfg.i18n.pause], ['stop', RPWACfg.i18n.stop]].forEach(function (spec) {
            var b = document.createElement('button');
            b.type = 'button';
            b.setAttribute('data-act', spec[0]);
            b.textContent = spec[1];
            textReaderBar.appendChild(b);
        });
        document.body.appendChild(textReaderBar);
        readerPauseBtn = textReaderBar.querySelector('[data-act="pause"]');
        readerPauseBtn.addEventListener('click', function () {
            if (speechSynthesis.paused) {
                speechSynthesis.resume();
                readerPauseBtn.textContent = RPWACfg.i18n.pause;
            } else if (speechSynthesis.speaking) {
                speechSynthesis.pause();
                readerPauseBtn.textContent = RPWACfg.i18n.resume;
            }
        });
        textReaderBar.querySelector('[data-act="stop"]').addEventListener('click', stopReading);
        return textReaderBar;
    }

    var SPEECH_LANG_MAP = {
        he: 'he-IL', en: 'en-US', ar: 'ar-SA', ru: 'ru-RU', de: 'de-DE'
    };

    function getReaderLang() {
        if (SPEECH_LANG_MAP[RPWACfg.speechLang]) return SPEECH_LANG_MAP[RPWACfg.speechLang];
        var pageLang = (document.documentElement.lang || 'en').slice(0, 2).toLowerCase();
        return SPEECH_LANG_MAP[pageLang] || 'en-US';
    }

    // Stops whatever is being read. A paused engine stays paused after
    // cancel(), and then never starts the next text, so resume it first.
    function stopReading() {
        readerRun++;
        if (!('speechSynthesis' in window)) return;
        if (speechSynthesis.paused) speechSynthesis.resume();
        speechSynthesis.cancel();
        if (readerPauseBtn) readerPauseBtn.textContent = RPWACfg.i18n.pause;
    }

    function readerMessage(text) {
        if (readerHintEl) readerHintEl.textContent = text || RPWACfg.i18n.readerHint;
        if (text) announce(text);
    }

    // The language to read a text in. Unless the owner fixed one, it follows
    // the text itself: Hebrew on a page declared English is still Hebrew.
    function textLang(el, text) {
        if (SPEECH_LANG_MAP[RPWACfg.speechLang]) return SPEECH_LANG_MAP[RPWACfg.speechLang];
        var count = function (re) { return (text.match(re) || []).length; };
        var scripts = [
            ['he', count(/[\u0590-\u05FF]/g)],
            ['ar', count(/[\u0600-\u06FF]/g)],
            ['ru', count(/[\u0400-\u04FF]/g)],
            ['', count(/[A-Za-z\u00C0-\u024F]/g)]
        ].sort(function (a, b) { return b[1] - a[1]; });
        var holder = el.closest ? el.closest('[lang]') : null;
        var declared = (holder && holder.getAttribute('lang')) || 'en';
        var base = declared.slice(0, 2).toLowerCase();
        if (!scripts[0][1]) return SPEECH_LANG_MAP[base] || declared;
        if (scripts[0][0]) return scripts[0][0] === base && declared.length > 2 ? declared.replace('_', '-') : SPEECH_LANG_MAP[scripts[0][0]];
        // Latin letters: the declared language, unless it is not written in them.
        if (base === 'he' || base === 'iw' || base === 'ar' || base === 'ru') return 'en-US';
        return declared.length > 2 ? declared.replace('_', '-') : (SPEECH_LANG_MAP[base] || declared);
    }

    // null: the list is not available yet. false: no voice for the language.
    function voiceFor(lang) {
        var voices = speechSynthesis.getVoices();
        if (!voices.length) return null;
        var norm = function (l) { return String(l).replace('_', '-').toLowerCase().replace(/^iw/, 'he'); };
        var want = norm(lang);
        var match = voices.filter(function (v) { return norm(v.lang).slice(0, 2) === want.slice(0, 2); });
        if (!match.length) return false;
        var exact = match.filter(function (v) { return norm(v.lang) === want; });
        var pool = exact.length ? exact : match;
        return pool.filter(function (v) { return v.default; })[0] || pool.filter(function (v) { return v.localService; })[0] || pool[0];
    }

    // Browsers cut a long text off after some seconds, so it is read in
    // sentence-sized pieces.
    function speechPieces(text) {
        var pieces = [];
        text.replace(/([.!?…؟:;])\s+/g, '$1\n').split(/\n+/).forEach(function (sentence) {
            var line = '';
            sentence.split(/\s+/).forEach(function (word) {
                if (line && line.length + word.length > 180) { pieces.push(line); line = ''; }
                line += (line ? ' ' : '') + word;
            });
            if (line.trim()) pieces.push(line);
        });
        return pieces;
    }

    function readElement(el) {
        if (!('speechSynthesis' in window)) return;
        var text = (el.tagName === 'IMG' ? (el.getAttribute('alt') || '') : (el.innerText || '')).trim();
        if (!text) return;
        var busy = speechSynthesis.speaking || speechSynthesis.pending || speechSynthesis.paused;
        stopReading();
        var run = readerRun;
        var lang = textLang(el, text);
        var voice = voiceFor(lang);
        if (voice === false) { readerMessage(RPWACfg.i18n.voiceMissing); return; }
        readerMessage('');
        var speak = function () {
            if (run !== readerRun) return;
            var started = false;
            speechPieces(text).forEach(function (piece) {
                var u = new SpeechSynthesisUtterance(piece);
                u.lang = voice ? voice.lang.replace('_', '-') : lang;
                if (voice) u.voice = voice;
                u.onstart = function () { started = true; if (run === readerRun) readerMessage(''); };
                u.onerror = function (e) {
                    if (run !== readerRun || e.error === 'canceled' || e.error === 'interrupted') return;
                    readerMessage(RPWACfg.i18n.voiceMissing);
                };
                readerUtterances.push(u);
                speechSynthesis.speak(u);
            });
            // Some devices neither speak nor report an error.
            later(function () {
                if (run === readerRun && !started && !speechSynthesis.paused) readerMessage(RPWACfg.i18n.voiceMissing);
            }, 5000);
        };
        // Held until the next text: an utterance the browser has garbage
        // collected goes silent mid-sentence.
        readerUtterances = [];
        // Text sent in the same moment as cancel() is dropped by some engines.
        // The very first one must be sent inside the click to be allowed.
        if (busy) later(speak, 80);
        else speak();
    }
    var readerUtterances = [];

    function onReaderClick(e) {
        if (!textReaderActive) return;
        if (e.target.closest(OWN_UI)) return;
        // The block selector below wraps essentially every control on a page, so
        // without this bail-out enabling the reader makes the host site
        // inoperable by mouse AND keyboard (Enter/Space dispatch a click too).
        // Anything actionable keeps its native behaviour; only inert prose is read.
        if (e.target.closest('a[href], button, input, select, textarea, summary, label, [role="button"], [role="link"], [role="checkbox"], [role="tab"], [role="menuitem"], [contenteditable], [tabindex]:not([tabindex="-1"])')) return;
        var el = e.target.tagName === 'IMG' ? e.target
            : e.target.closest('p, h1, h2, h3, h4, h5, h6, li, blockquote, figcaption, caption, address, pre, dt, dd, td, th');
        if (!el) {
            // Page builders put text straight into a <div>. Read the block the
            // clicked text sits in, never a whole section because its empty
            // margin was clicked.
            var own = Array.prototype.some.call(e.target.childNodes, function (n) {
                return n.nodeType === 3 && n.nodeValue.trim();
            });
            if (!own) return;
            el = e.target;
            while (el.parentElement && el.parentElement !== document.body
                && getComputedStyle(el).display.indexOf('inline') === 0) el = el.parentElement;
        }
        e.preventDefault();
        readElement(el);
    }

    function setTextReader(active) {
        if (!('speechSynthesis' in window)) {
            // Reset the flag the tile handler flipped before calling us, so
            // aria-pressed reads back false and disable-teardown can't
            // re-trigger this alert.
            textReaderActive = false;
            if (active) alert(RPWACfg.i18n.speechUnsupported);
            return;
        }
        textReaderActive = !!active;
        ensureTextReaderBar().classList.toggle('rpwa-active', textReaderActive);
        document.body.classList.toggle('rpwa-reader-cursor', textReaderActive);
        if (textReaderActive) {
            // Bubble phase, not capture: host handlers run first, so a page that
            // stops propagation on its own controls keeps working normally.
            listen(document, 'click', onReaderClick);
            readerMessage('');
            speechSynthesis.getVoices(); // starts loading the list
        } else {
            unlisten(document, 'click', onReaderClick);
            stopReading();
        }
    }

    // Voice commands (Web Speech Recognition).
    // `voiceActive` is a transient (non-persisted) flag, not in state.flags.
    var voiceActive = false;
    var recognition = null;
    var micEl = null;

    var micStatusEl = null;

    function ensureMic() {
        if (micEl) return micEl;
        micEl = document.createElement('div');
        micEl.id = 'rpwa-mic-indicator';
        micEl.innerHTML = '<svg aria-hidden="true" viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="#fff" stroke-width="2"><rect x="9" y="2" width="6" height="12" rx="3"/><path d="M19 10v2a7 7 0 0 1-14 0v-2"/></svg>';
        // Deliberately NOT a live region: #rpwa-mic-indicator is
        // `display: none` unless it also carries .rpwa-active, and the off
        // paths drop that class BEFORE writing the status — a live region
        // inside a display:none subtree is out of the accessibility tree and
        // announces nothing, so "microphone stopped" was silent. Status goes
        // through #rpwa-announcer instead, which is always rendered. The span
        // here keeps the bubble named without owning the announcement.
        micStatusEl = document.createElement('span');
        micStatusEl.className = 'rpwa-visually-hidden';
        micEl.appendChild(micStatusEl);
        // Positioned like the re-enable pill: appended to <body>, so the
        // .rpwa-pos-* ancestor class never applies — mirror the side inline.
        if (RPWACfg.position === 'right') {
            micEl.style.right = '90px';
        } else {
            micEl.style.left = '90px';
        }
        document.body.appendChild(micEl);
        return micEl;
    }

    function setMicStatus(text) {
        ensureMic();
        micStatusEl.textContent = text || '';
        // Announce through the always-rendered polite region — see ensureMic().
        if (text) announce(text);
    }

    function skipToContent() {
        var t = mainContent();
        if (!t) return;
        t.setAttribute('tabindex', '-1');
        t.focus({ preventScroll: true });
        t.scrollIntoView({ block: 'start' });
    }

    var VOICE_COMMANDS = {
        he: {
            'פתח תפריט': 'openPanel',
            'סגור': 'closePanel',
            'הגדל': 'increaseFont',
            'הקטן': 'decreaseFont',
            'ניגודיות גבוהה': function () { setExclusive('contrast', 'high'); },
            'ניגודיות כהה': function () { setExclusive('contrast', 'dark'); },
            'ניגודיות בהירה': function () { setExclusive('contrast', 'light'); },
            'דלג לתוכן': skipToContent,
            'עצור': stopReading,
            'הקרא דף': function () { readElement(mainContent() || document.body); },
            'איפוס': 'reset'
        },
        en: {
            'open menu': 'openPanel',
            'close': 'closePanel',
            'increase': 'increaseFont',
            'decrease': 'decreaseFont',
            'high contrast': function () { setExclusive('contrast', 'high'); },
            'dark mode': function () { setExclusive('contrast', 'dark'); },
            'light mode': function () { setExclusive('contrast', 'light'); },
            'skip to content': skipToContent,
            'stop': stopReading,
            'read page': function () { readElement(mainContent() || document.body); },
            'reset': 'reset'
        },
        ar: {
            'افتح القائمة': 'openPanel',
            'أغلق': 'closePanel',
            'اغلق': 'closePanel',
            'تكبير': 'increaseFont',
            'تصغير': 'decreaseFont',
            'تباين عال': function () { setExclusive('contrast', 'high'); },
            'الوضع الداكن': function () { setExclusive('contrast', 'dark'); },
            'الوضع الفاتح': function () { setExclusive('contrast', 'light'); },
            'انتقل إلى المحتوى': skipToContent,
            'توقف': stopReading,
            'اقرأ الصفحة': function () { readElement(mainContent() || document.body); },
            'إعادة تعيين': 'reset'
        },
        ru: {
            'открыть меню': 'openPanel',
            'закрыть': 'closePanel',
            'увеличить': 'increaseFont',
            'уменьшить': 'decreaseFont',
            'высокая контрастность': function () { setExclusive('contrast', 'high'); },
            'тёмный режим': function () { setExclusive('contrast', 'dark'); },
            'темный режим': function () { setExclusive('contrast', 'dark'); },
            'светлый режим': function () { setExclusive('contrast', 'light'); },
            'к содержимому': skipToContent,
            'стоп': stopReading,
            'читать страницу': function () { readElement(mainContent() || document.body); },
            'сброс': 'reset'
        },
        de: {
            'menü öffnen': 'openPanel',
            'schließen': 'closePanel',
            'vergrößern': 'increaseFont',
            'verkleinern': 'decreaseFont',
            'hoher kontrast': function () { setExclusive('contrast', 'high'); },
            'dunkelmodus': function () { setExclusive('contrast', 'dark'); },
            'hellmodus': function () { setExclusive('contrast', 'light'); },
            'zum inhalt': skipToContent,
            'stopp': stopReading,
            'seite vorlesen': function () { readElement(mainContent() || document.body); },
            'zurücksetzen': 'reset'
        }
    };

    function dispatchVoice(action) {
        if (typeof action === 'function') return action();
        if (action === 'openPanel') return openPanel();
        if (action === 'closePanel') return closePanel();
        if (action === 'increaseFont') return setScale('fontSize', state.fontSize + 1);
        if (action === 'decreaseFont') return setScale('fontSize', state.fontSize - 1);
        if (action === 'reset') return resetState();
    }

    // Speech engines spell the same words differently ("schliessen" for
    // "schließen", "темный" for "тёмный", Arabic with or without the hamza and
    // vowel marks), so both sides are reduced to one spelling before matching.
    function voiceText(text) {
        return String(text).trim().toLowerCase()
            .replace(/ß/g, 'ss')
            .replace(/ё/g, 'е')
            .replace(/[أإآ]/g, 'ا')
            .replace(/[\u0591-\u05C7\u064B-\u0652]/g, '');
    }

    function startVoice() {
        var SR = window.SpeechRecognition || window.webkitSpeechRecognition;
        if (!SR) {
            alert(RPWACfg.i18n.voiceUnsupported);
            return false;
        }
        recognition = new SR();
        recognition.continuous = true;
        recognition.interimResults = false;
        recognition.lang = getReaderLang();
        recognition.onresult = function (e) {
            var lang = recognition.lang.slice(0, 2).toLowerCase();
            var transcript = voiceText(e.results[e.results.length - 1][0].transcript);
            var map = VOICE_COMMANDS[lang] || VOICE_COMMANDS.en;
            for (var phrase in map) {
                if (transcript.indexOf(voiceText(phrase)) !== -1) { dispatchVoice(map[phrase]); return; }
            }
        };
        recognition.onerror = function (e) {
            // Mic permission denied / service blocked: stop cleanly. Without
            // this, onend restarts unconditionally and the start→error→end
            // cycle loops forever, pinning the CPU and re-prompting for the
            // mic until the visitor toggles the feature off.
            var err = e && e.error;
            if (err === 'not-allowed' || err === 'service-not-allowed' || err === 'audio-capture'
                || err === 'network' || err === 'language-not-supported') {
                voiceActive = false;
                stopVoice();
                ensureMic().classList.remove('rpwa-active');
                setMicStatus(RPWACfg.i18n.micOff);
                var toggle = document.querySelector('.rpwa-toggle[data-feature="voiceCommands"]');
                if (toggle) toggle.setAttribute('aria-pressed', 'false');
            }
        };
        recognition.onend = function () {
            if (!voiceActive || !recognition) return;
            try { recognition.start(); } catch (e) { /* already running */ }
        };
        recognition.start();
        return true;
    }

    function stopVoice() {
        if (recognition) { recognition.onend = null; recognition.stop(); recognition = null; }
    }

    function setVoiceCommands(active) {
        if (active && !startVoice()) { voiceActive = false; return; }
        if (!active) stopVoice();
        voiceActive = !!active;
        ensureMic().classList.toggle('rpwa-active', voiceActive);
        setMicStatus(voiceActive ? RPWACfg.i18n.micOn : RPWACfg.i18n.micOff);
    }

    // Transition guard: applyState() re-runs applyBionicReading on EVERY panel
    // interaction (font size, spacing, any toggle). Without this flag each
    // re-run re-walks text that is already split, splitting the remainder
    // nodes again — visibly garbling words and growing the DOM unboundedly.
    var bionicApplied = false;
    // Each wrapper's original text node, put back untouched.
    var bionicOriginals = new WeakMap();

    function bionicWalk(root) {
        var walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
            acceptNode: function (node) {
                if (!node.nodeValue || !node.nodeValue.trim()) return NodeFilter.FILTER_REJECT;
                var p = node.parentElement;
                if (!p) return NodeFilter.FILTER_REJECT;
                // .rpwa-bionic-text: an <article> inside <main> is walked twice.
                if (p.closest('.rpwa-bionic-text, script, style, noscript, template, code, pre, textarea, select, svg, [contenteditable], ' + OWN_UI)) return NodeFilter.FILTER_REJECT;
                return NodeFilter.FILTER_ACCEPT;
            }
        });
        var nodes = [];
        var n;
        while ((n = walker.nextNode())) nodes.push(n);

        nodes.forEach(function (node) {
            // One wrapper per text node: inside a flex or grid box every loose
            // piece becomes an item of its own and the spaces between words
            // disappear.
            var wrap = document.createElement('span');
            wrap.className = 'rpwa-bionic-text';
            node.nodeValue.split(/(\s+)/).forEach(function (token) {
                var letters = Array.from(token);
                if (/^\s*$/.test(token) || letters.length < 3) {
                    wrap.appendChild(document.createTextNode(token));
                    return;
                }
                var half = Math.ceil(letters.length * 0.4);
                // Arabic letters join; keep them joined across the weight change.
                var join = /[\u0620-\u06FF]/.test(token) ? '\u200D' : '';
                var b = document.createElement('b');
                b.className = 'rpwa-bionic-bold';
                b.textContent = letters.slice(0, half).join('') + join;
                wrap.appendChild(b);
                wrap.appendChild(document.createTextNode(join + letters.slice(half).join('')));
            });
            bionicOriginals.set(wrap, node);
            node.parentNode.replaceChild(wrap, node);
        });
    }

    function applyBionicReading(active) {
        if (active) {
            if (bionicApplied) return;
            bionicApplied = true;
            var roots = document.querySelectorAll('main, article, [role="main"]');
            if (!roots.length) roots = [document.body];
            roots.forEach(function (r) { bionicWalk(r); });
        } else {
            bionicApplied = false;
            document.querySelectorAll('.rpwa-bionic-text').forEach(function (wrap) {
                var node = bionicOriginals.get(wrap)
                    || document.createTextNode(wrap.textContent.replace(/\u200D/g, ''));
                wrap.parentNode.replaceChild(node, wrap);
            });
        }
    }

    function applyImageDescriptions(active) {
        if (active) {
            document.querySelectorAll('img:not([data-rpwa-desc-done])').forEach(function (img) {
                var alt = img.getAttribute('alt');
                // alt="" (and role="presentation" / aria-hidden) is how a page
                // marks an image as decorative. That is a correct description,
                // not a missing one — flagging it in red tells the visitor the
                // page is broken where it is not.
                if (alt !== null && !alt.trim()) return;
                var role = (img.getAttribute('role') || '').toLowerCase();
                if (role === 'presentation' || role === 'none' || img.getAttribute('aria-hidden') === 'true') return;
                if (img.closest('#rpwa-widget, [id^="rpwa-"]')) return;
                var label = document.createElement('span');
                label.className = 'rpwa-img-desc' + (alt && alt.trim() ? '' : ' rpwa-img-missing');
                label.textContent = alt && alt.trim()
                    ? alt
                    : RPWACfg.i18n.altMissing;
                img.setAttribute('data-rpwa-desc-done', '1');
                img.insertAdjacentElement('afterend', label);
            });
        } else {
            document.querySelectorAll('img[data-rpwa-desc-done]').forEach(function (img) {
                img.removeAttribute('data-rpwa-desc-done');
                if (img.nextElementSibling && img.nextElementSibling.classList.contains('rpwa-img-desc')) {
                    img.nextElementSibling.remove();
                }
            });
        }
    }

    function applyState() {
        var body = document.body;

        applyFontScale(state.fontSize);

        ['line', 'word', 'letter'].forEach(function (kind) {
            for (var i = 1; i <= 3; i++) body.classList.remove('rpwa-' + kind + '-spacing-' + i);
            var val = state[kind + 'Spacing'];
            if (val > 0) body.classList.add('rpwa-' + kind + '-spacing-' + val);
        });

        for (var z = 1; z <= 5; z++) body.classList.remove('rpwa-page-zoom-' + z);
        if (state.pageZoom > 0) body.classList.add('rpwa-page-zoom-' + state.pageZoom);

        ['high', 'dark', 'light', 'monochrome', 'low-sat', 'high-sat'].forEach(function (m) {
            body.classList.remove('rpwa-contrast-' + m);
        });
        if (state.contrast === 'dark' || state.contrast === 'light') {
            try { prepareContrast(); } catch (e) { /* plain repaint */ }
        }
        if (state.contrast) body.classList.add('rpwa-contrast-' + state.contrast);

        ['protanopia', 'deuteranopia', 'tritanopia', 'achromatopsia'].forEach(function (m) {
            body.classList.remove('rpwa-cb-' + m);
        });
        if (state.colorBlindness) body.classList.add('rpwa-cb-' + state.colorBlindness);
        applyPageFilter();

        ['white', 'black'].forEach(function (m) {
            body.classList.remove('rpwa-cursor-' + m);
        });
        if (state.cursor) body.classList.add('rpwa-cursor-' + state.cursor);

        var flagMap = {
            screenReader: 'rpwa-sr',
            keyboardNav: 'rpwa-kbd-nav',
            stopAnimations: 'rpwa-stop-animations',
            readableFont: 'rpwa-readable-font',
            imageDescriptions: 'rpwa-image-desc',
            highlightLinks: 'rpwa-highlight-links',
            highlightHeadings: 'rpwa-highlight-headings',
            bionicReading: 'rpwa-bionic',
            readingFocus: 'rpwa-reading-focus'
        };
        for (var f in flagMap) {
            if (state.flags[f]) body.classList.add(flagMap[f]);
            else body.classList.remove(flagMap[f]);
        }

        applyMotionPause(state.flags.stopAnimations);
        applyImageDescriptions(state.flags.imageDescriptions);
        applyBionicReading(state.flags.bionicReading);
        setReadingFocus(state.flags.readingFocus);
        readingFocusActive = state.flags.readingFocus;

        document.querySelectorAll('.rpwa-toggle').forEach(function (btn) {
            var feature = btn.getAttribute('data-feature');
            if (feature && feature in state.flags) {
                btn.setAttribute('aria-pressed', state.flags[feature] ? 'true' : 'false');
            }
        });

        refreshRadioPressedStates();
        refreshScaleControls();
        refreshMagnifier();
    }

    // The middle button of each row shows the current value, and the − / +
    // button that has nothing left to do says so.
    function refreshScaleControls() {
        document.querySelectorAll('.rpwa-btn[data-value="reset"]').forEach(function (btn) {
            var name = btn.getAttribute('data-action') === 'fontSize' ? 'fontSize' : btn.getAttribute('data-scale');
            var level = state[name] || 0;
            var max = (name === 'fontSize' || name === 'pageZoom') ? 5 : 3;
            var text = name === 'fontSize' ? Math.round(FONT_FACTORS[level] * 100) + '%'
                : name === 'pageZoom' ? (100 + level * 10) + '%'
                : String(level);
            btn.textContent = text;
            if (!btn.hasAttribute('data-label')) btn.setAttribute('data-label', btn.getAttribute('aria-label') || '');
            btn.setAttribute('aria-label', btn.getAttribute('data-label') + ' (' + text + ')');
            var row = btn.parentNode;
            [['decrease', level <= 0], ['increase', level >= max]].forEach(function (spec) {
                var b = row.querySelector('[data-value="' + spec[0] + '"]');
                if (b) b.setAttribute('aria-disabled', spec[1] ? 'true' : 'false');
            });
        });
    }

    function getPanelFocusables() {
        var sel = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';
        return Array.prototype.slice.call(panel.querySelectorAll(sel)).filter(function (el) {
            return el.offsetParent !== null;
        });
    }
    function trapPanelTab(e) {
        if (e.key !== 'Tab') return;
        var f = getPanelFocusables();
        if (!f.length) return;
        var first = f[0], last = f[f.length - 1];
        if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
        else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    }
    // The control that opened the panel when it was not the launcher (a menu
    // link, a page-builder button): focus goes back to it on close.
    var panelOpener = null;

    function openPanel() {
        // Leaving the panel inert when closed keeps its controls out of the tab
        // order + AT tree (CSS only slides it offscreen). Set aria-modal true only
        // while open, and trap Tab so focus can't escape behind the modal drawer.
        panel.removeAttribute('inert');
        panel.setAttribute('aria-modal', 'true');
        panel.setAttribute('data-open', 'true');
        toggleBtn.setAttribute('aria-expanded', 'true');
        listen(panel, 'keydown', trapPanelTab);
        closeBtn.focus();
    }
    function closePanel() {
        // Only return focus to the launcher when focus was actually inside the
        // panel. closePanel() is also fired by the outside-click listener and by
        // voice commands — yanking focus back out of the host field the visitor
        // just clicked into would be worse than leaving it alone. Read this
        // BEFORE `inert` is set, which itself blurs anything inside the panel.
        var hadFocus = panel.contains(document.activeElement);
        panel.removeAttribute('data-open');
        panel.setAttribute('aria-modal', 'false');
        panel.setAttribute('inert', '');
        unlisten(panel, 'keydown', trapPanelTab);
        toggleBtn.setAttribute('aria-expanded', 'false');
        if (hadFocus) {
            (panelOpener && panelOpener.isConnected ? panelOpener : toggleBtn).focus();
        }
        panelOpener = null;
    }
    function togglePanel() {
        panel.getAttribute('data-open') === 'true' ? closePanel() : openPanel();
    }
    function handleFontSize(action) {
        if (action === 'increase') return setScale('fontSize', state.fontSize + 1);
        if (action === 'decrease') return setScale('fontSize', state.fontSize - 1);
        if (action === 'reset')    return setScale('fontSize', 0);
    }
    listen(toggleBtn, 'click', function () {
        panelOpener = null;
        togglePanel();
    });
    listen(closeBtn, 'click', closePanel);
    listen(resetBtn, 'click', resetState);

    // Visitor-side disable button in the panel footer (Task 22).
    var disableBtn = document.getElementById('rpwaDisableBtn');
    if (disableBtn) listen(disableBtn, 'click', function () {
        if (confirm(RPWACfg.i18n.disableConfirm)) disableWidget();
    });
    function attachToggles() {
        document.querySelectorAll('.rpwa-toggle').forEach(function (btn) {
            if (btn.dataset.bound) return;
            btn.dataset.bound = '1';
            listen(btn, 'click', function () {
                var feature = this.getAttribute('data-feature');
                if (!feature) return;
                if (feature === 'magnifier') {
                    magnifierActive = !magnifierActive;
                    setMagnifier(magnifierActive);
                    this.setAttribute('aria-pressed', magnifierActive ? 'true' : 'false');
                    return;
                }
                if (feature === 'smartNav') {
                    smartNavActive = !smartNavActive;
                    setSmartNav(smartNavActive);
                    this.setAttribute('aria-pressed', smartNavActive ? 'true' : 'false');
                    return;
                }
                if (feature === 'readingFocus') {
                    var next = !state.flags.readingFocus;
                    setFlag(feature, next);
                    setReadingFocus(next);
                    this.setAttribute('aria-pressed', next ? 'true' : 'false');
                    return;
                }
                if (feature === 'virtualKeyboard') {
                    vkActive = !vkActive;
                    setVKeyboard(vkActive);
                    this.setAttribute('aria-pressed', vkActive ? 'true' : 'false');
                    return;
                }
                if (feature === 'textReader') {
                    textReaderActive = !textReaderActive;
                    setTextReader(textReaderActive);
                    this.setAttribute('aria-pressed', textReaderActive ? 'true' : 'false');
                    return;
                }
                if (feature === 'voiceCommands') {
                    voiceActive = !voiceActive;
                    setVoiceCommands(voiceActive);
                    this.setAttribute('aria-pressed', voiceActive ? 'true' : 'false');
                    return;
                }
                if (!(feature in state.flags)) return;
                setFlag(feature, !state.flags[feature]);
                this.setAttribute('aria-pressed', state.flags[feature] ? 'true' : 'false');
            });
        });
    }
    attachToggles();
    document.querySelectorAll('.rpwa-radio').forEach(function (btn) {
        listen(btn, 'click', function () {
            var group = this.getAttribute('data-group');
            var value = this.getAttribute('data-value');
            var current = state[group === 'contrast' ? 'contrast' : group === 'color' ? 'colorBlindness' : group === 'cursor' ? 'cursor' : group];
            // Toggle off if user clicks the active value, otherwise set
            setExclusive(
                group === 'color' ? 'colorBlindness' : group,
                current === value ? null : value
            );
            refreshRadioPressedStates();
        });
    });

    function refreshRadioPressedStates() {
        document.querySelectorAll('.rpwa-radio').forEach(function (btn) {
            var group = btn.getAttribute('data-group');
            var value = btn.getAttribute('data-value');
            var key = group === 'color' ? 'colorBlindness' : group;
            btn.setAttribute('aria-pressed', state[key] === value ? 'true' : 'false');
        });
    }
    fontSizeButtons.forEach(function (btn) {
        listen(btn, 'click', function () { handleFontSize(this.getAttribute('data-value')); });
    });
    var scaleButtons = document.querySelectorAll('.rpwa-btn[data-action="scale"]');
    scaleButtons.forEach(function (btn) {
        listen(btn, 'click', function () {
            var scale = this.getAttribute('data-scale');
            var dir = this.getAttribute('data-value');
            var max = (scale === 'fontSize' || scale === 'pageZoom') ? 5 : 3;
            var current = state[scale] || 0;
            if (dir === 'increase' && current < max) current++;
            else if (dir === 'decrease' && current > 0) current--;
            else if (dir === 'reset') current = 0;
            state[scale] = current;
            applyState(); saveState();
            announce(scaleLabel(scale) + ' ' + (current > 0 ? (current + ' ' + RPWACfg.i18n.on) : RPWACfg.i18n.off));
        });
    });
    listen(document, 'keydown', function (e) {
        if (e.key === 'Escape' && panel.getAttribute('data-open') === 'true') closePanel();
    });
    // Skip-link handler: the static href="#content" target doesn't exist on many
    // themes, so resolve the first real content landmark and move focus there.
    listen(document, 'click', function (e) {
        var a = e.target.closest && e.target.closest('a.rpwa-skip-link');
        if (!a) return;
        var t = mainContent();
        if (t) {
            e.preventDefault();
            t.setAttribute('tabindex', '-1');
            t.focus({ preventScroll: false });
            t.scrollIntoView({ block: 'start' });
        }
    }, true);
    // Toolbar opener links. Delegated, so content a page builder adds later
    // (a popup, a mega menu) works too. Opened after this click has finished,
    // so the outside-click close below does not undo it; a click while the
    // panel is open lets that close stand, like the launcher.
    listen(document, 'click', function (e) {
        var opener = openerFor(e.target);
        if (!opener) return;
        e.preventDefault();
        var wasOpen = panel.getAttribute('data-open') === 'true';
        later(function () {
            if (!wasOpen && panel.getAttribute('data-open') !== 'true') {
                openPanel();
                panelOpener = opener;
            }
        }, 0);
    }, true);
    // Arriving on a page at #rpwa-accessibility (a link from another page)
    // opens the toolbar too.
    if (location.hash === '#rpwa-accessibility') {
        later(function () { if (panel.getAttribute('data-open') !== 'true') openPanel(); }, 0);
    }
    listen(document, 'click', function (e) {
        if (panel.getAttribute('data-open') === 'true' &&
            !panel.contains(e.target) && !toggleBtn.contains(e.target)) closePanel();
    });
    listen(document, 'focusin', function (e) {
        if (isTextEntry(e.target)) {
            vkLastInput = e.target;
        }
    });

    // Stop any in-progress read-aloud when the visitor navigates away, so
    // speech from the old page doesn't carry over onto the next one (Chromium).
    listen(window, 'pagehide', function () {
        if (window.speechSynthesis) speechSynthesis.cancel();
    });

    loadState();
    applyState();
    // A live region has to be in the page before its text changes; one created
    // in the same breath as its first message is often not announced.
    ensureAnnouncer();

    // Leaves the page as if the toolbar had never run. The toolbar's own
    // markup stays, back in its closed, nothing-chosen look; the visitor's
    // saved choices are not touched.
    function teardown() {
        release();
        cancelAnimationFrame(magnifierRAF);
        cancelAnimationFrame(smartNavRAF);
        cancelAnimationFrame(readingFocusRAF);
        // A stopped recogniser still delivers what it had already heard.
        if (recognition) recognition.onresult = recognition.onerror = null;
        stopVoice();
        stripAppliedState();
        removeReenable();
        [CONTRAST_KEEP, CONTRAST_PAINT].forEach(function (name) {
            document.querySelectorAll('[' + name + ']').forEach(function (el) { el.removeAttribute(name); });
        });
        if (panel.getAttribute('data-open') === 'true') closePanel();
        state = JSON.parse(JSON.stringify(defaultState));
        refreshRadioPressedStates();
        refreshScaleControls();
        document.querySelectorAll('.rpwa-toggle').forEach(function (btn) {
            btn.setAttribute('aria-pressed', 'false');
            delete btn.dataset.bound;
        });
    }
    return { teardown: teardown };
}

// A site that swaps page content without loading a new page stops the toolbar
// before the swap and starts it on the new content. With the configuration
// already on the page, as in WordPress, it starts by itself.
var running = null;
window.RPWAToolbar = {
    start: function () {
        if (running || !window.RPWACfg) return;
        running = boot();
    },
    stop: function () {
        if (!running) return;
        var run = running;
        running = null;
        run.teardown();
    }
};
window.RPWAToolbar.start();
})();
