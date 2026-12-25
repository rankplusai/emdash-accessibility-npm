/**
 * Accessibility+ - Accessibility toolbar by Rank+ — form-label autofix.
 *
 * Adds an aria-label to every input/select/textarea on the page that has
 * neither a <label for=id>, a wrapping <label>, an aria-label, nor an
 * aria-labelledby. We derive the label from (in order):
 *   1) the text of a <label for="<this-id>"> elsewhere in the DOM
 *   2) a label element that already wraps this control
 *   3) the placeholder attribute
 *   4) the title attribute
 *   5) the name attribute, humanized ("user_email" → "User email")
 * The element is marked with data-rpwa-autolabel="1" so a second pass is a
 * no-op. We also watch the DOM with a MutationObserver so dynamically added
 * forms (Gutenberg blocks, AJAX'd modals, checkout swaps) get labeled too.
 */
(function () {
    'use strict';

    var SKIP_TYPES = {
        hidden: 1, submit: 1, button: 1, image: 1, reset: 1, file: 1
    };

    function humanizeName(name) {
        if (!name) return '';
        // Strip array brackets: "user[email][addr]" → "user email addr"
        var cleaned = String(name)
            .replace(/[\[\]\.\-_]+/g, ' ')
            .replace(/\s+/g, ' ')
            .trim()
            .toLowerCase();
        if (!cleaned) return '';
        return cleaned.charAt(0).toUpperCase() + cleaned.slice(1);
    }

    function findExternalLabel(el) {
        if (!el.id) return '';
        try {
            // CSS.escape isn't universal; fall back to a getElementById +
            // verify-attr-matches loop if absent.
            var sel;
            if (typeof window.CSS !== 'undefined' && typeof window.CSS.escape === 'function') {
                sel = 'label[for="' + window.CSS.escape(el.id) + '"]';
            } else {
                sel = 'label[for="' + el.id.replace(/"/g, '\\"') + '"]';
            }
            var match = document.querySelector(sel);
            if (match && match.textContent) {
                return match.textContent.replace(/\s+/g, ' ').trim();
            }
        } catch (e) { /* malformed id, fall through */ }
        return '';
    }

    function findWrappingLabel(el) {
        var node = el.parentElement;
        while (node && node !== document.body) {
            if (node.tagName === 'LABEL') {
                // Clone and strip the input itself so we only get the label's text.
                var clone = node.cloneNode(true);
                var inner = clone.querySelectorAll('input, select, textarea');
                for (var i = 0; i < inner.length; i++) {
                    inner[i].parentNode && inner[i].parentNode.removeChild(inner[i]);
                }
                var t = (clone.textContent || '').replace(/\s+/g, ' ').trim();
                if (t) return t;
                return '';
            }
            node = node.parentElement;
        }
        return '';
    }

    function derive(el) {
        var fromExternal = findExternalLabel(el);
        if (fromExternal) return fromExternal;
        // Note: needsLabel() already returns false (skips) controls wrapped in a
        // <label>, so in practice this branch is only reached for non-wrapped
        // controls and findWrappingLabel() returns '' for them — it's kept as a
        // defensive fallback, not a primary path.
        var fromWrap = findWrappingLabel(el);
        if (fromWrap) return fromWrap;
        var placeholder = el.getAttribute('placeholder');
        if (placeholder && placeholder.trim()) return placeholder.trim();
        var title = el.getAttribute('title');
        if (title && title.trim()) return title.trim();
        return humanizeName(el.getAttribute('name'));
    }

    function needsLabel(el) {
        if (!el || !el.tagName) return false;
        if (el.dataset && el.dataset.rpwaAutolabel === '1') return false;
        if (el.getAttribute('aria-label')) return false;
        if (el.getAttribute('aria-labelledby')) return false;
        var type = (el.getAttribute('type') || '').toLowerCase();
        if (type && SKIP_TYPES[type]) return false;
        if (el.id) {
            // Guarded like findExternalLabel(): a malformed id in the no-
            // CSS.escape fallback can make querySelector throw, and an
            // exception here would kill the whole MutationObserver pass.
            try {
                var sel = 'label[for="' + (window.CSS && window.CSS.escape ? window.CSS.escape(el.id) : el.id.replace(/"/g, '\\"')) + '"]';
                if (document.querySelector(sel)) {
                    // Already has an associated label. Mark and skip.
                    el.dataset.rpwaAutolabel = '1';
                    return false;
                }
            } catch (e) { /* malformed id — treat as unlabeled and continue */ }
        }
        // Wrapping label counts too.
        var p = el.parentElement;
        while (p && p !== document.body) {
            if (p.tagName === 'LABEL') {
                el.dataset.rpwaAutolabel = '1';
                return false;
            }
            p = p.parentElement;
        }
        return true;
    }

    function processRoot(root) {
        var scope = (root && root.querySelectorAll) ? root : document;
        var fields = scope.querySelectorAll('input, select, textarea');
        for (var i = 0; i < fields.length; i++) {
            var el = fields[i];
            if (!needsLabel(el)) continue;
            var label = derive(el);
            if (label) {
                el.setAttribute('aria-label', label);
            }
            // Mark even if we couldn't derive — avoids re-checking on every mutation.
            el.dataset.rpwaAutolabel = '1';
        }
    }

    function labelNode(node) {
        if (!node || (node.isConnected === false)) return;
        try {
            // Either the added node itself is a field, or it contains some.
            if (/^(INPUT|SELECT|TEXTAREA)$/.test(node.tagName)) {
                if (needsLabel(node)) {
                    var label = derive(node);
                    if (label) node.setAttribute('aria-label', label);
                    node.dataset.rpwaAutolabel = '1';
                }
            } else if (node.querySelectorAll) {
                processRoot(node);
            }
        } catch (e) { /* best effort per node */ }
    }

    function init() {
        try { processRoot(document); } catch (e) { /* best effort */ }

        if (typeof MutationObserver === 'undefined') return;

        // Coalesce mutation bursts into a single rAF pass. On streaming /
        // infinite-scroll / live-feed pages the observer can fire many times a
        // second; batching keeps the querySelectorAll work bounded per frame
        // instead of running it synchronously for every inserted node.
        var pending = [];
        var scheduled = false;
        function flush() {
            scheduled = false;
            var roots = pending;
            pending = [];
            for (var i = 0; i < roots.length; i++) labelNode(roots[i]);
        }
        function schedule() {
            if (scheduled) return;
            scheduled = true;
            if (window.requestAnimationFrame) window.requestAnimationFrame(flush);
            else window.setTimeout(flush, 16);
        }

        var observer = new MutationObserver(function (mutations) {
            for (var i = 0; i < mutations.length; i++) {
                var m = mutations[i];
                if (m.type !== 'childList') continue;
                for (var j = 0; j < m.addedNodes.length; j++) {
                    var node = m.addedNodes[j];
                    if (!node || node.nodeType !== 1) continue;
                    pending.push(node);
                }
            }
            if (pending.length) schedule();
        });
        observer.observe(document.documentElement, { childList: true, subtree: true });
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', init);
    } else {
        init();
    }
})();
