/*!
 * Wheel of Heaven linker. CC0-1.0.
 *
 * Turns passage addresses (GEN-WOH-1:26, TBWTT-2:58) and, optionally, Bible
 * citations (Genesis 6:2, 1 Kings 8:27) in a page into links to their
 * Wheel of Heaven passage pages, with a preview of the passage on hover or
 * focus.
 *
 *   <script src="https://www.wheelofheaven.world/linker.js" defer></script>
 *
 * Options, as attributes on the script tag:
 *   data-scope=".post-body"   only link inside elements matching this selector
 *                             (default: the whole <body>)
 *   data-citations="false"    link only passage addresses, not "Genesis 6:2"
 *   data-preview="false"      links only, no preview popups
 *   data-lang="de"            preview language, when the passage has it
 *                             (default: the page's <html lang>, then English)
 *
 * The script reads the public, CORS-enabled API (api.wheelofheaven.world):
 * /v1/refs/index.json once, and one chapter file per previewed passage. It
 * sets no cookies and stores nothing.
 */
(function () {
    'use strict';

    if (window.__wohLinker) return;
    window.__wohLinker = true;

    const script = document.currentScript;
    const opt = (name, fallback) => {
        const v = script && script.getAttribute('data-' + name);
        return v == null || v === '' ? fallback : v;
    };
    const SITE = opt('site', 'https://www.wheelofheaven.world').replace(/\/$/, '');
    const API = opt('api', 'https://api.wheelofheaven.world').replace(/\/$/, '');
    const SCOPE = opt('scope', 'body');
    const CITATIONS = opt('citations', 'true') !== 'false';
    const PREVIEW = opt('preview', 'true') !== 'false';
    const LANG = opt('lang', (document.documentElement.lang || 'en').split('-')[0]);
    const SKIP = new Set(['A', 'BUTTON', 'CODE', 'INPUT', 'KBD', 'NOSCRIPT', 'PRE', 'SCRIPT', 'SELECT', 'STYLE', 'SVG', 'TEXTAREA']);

    const escRe = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

    let index = null;
    const shards = new Map();

    function fetchJson(url) {
        return fetch(url, { credentials: 'omit' }).then(r => (r.ok ? r.json() : null)).catch(() => null);
    }

    function locate(ref) {
        let code = null;
        for (const c of Object.keys(index.codes)) {
            if (ref.startsWith(c + '-') && (!code || c.length > code.length)) code = c;
        }
        if (!code) return null;
        const loc = ref.slice(code.length + 1);
        const i = loc.lastIndexOf(':');
        const anchor = (index.anchors[code] || {})[ref] || (i > 0 ? `c${loc.slice(0, i)}p${loc.slice(i + 1)}` : null);
        const m = anchor && /^c(\d+)p/.exec(anchor);
        if (!m) return null;
        // A chapter the site does not publish (LWTE 1 and 4) stays a plain
        // reference: no link, no preview.
        const published = index.codes[code].chapters;
        if (published && !published.map(String).includes(m[1])) return null;
        return { code, loc, anchor, slug: index.codes[code].slug, chapter: m[1] };
    }

    function citationRef(name, chapter, verse) {
        const codes = index.aliases[name.toLowerCase().replace(/\.$/, '').replace(/\s+/g, ' ')] || [];
        for (const code of codes) {
            if ((index.codes[code].chapters || []).map(String).includes(chapter)) return `${code}-${chapter}:${verse}`;
        }
        return null;
    }

    function buildPattern() {
        const codes = Object.keys(index.codes).sort((a, b) => b.length - a.length).map(escRe);
        const parts = [`\\b(?<code>${codes.join('|')})-(?<loc>[0-9A-Za-z](?:[0-9A-Za-z.:-]*[0-9A-Za-z])?)(?![\\w-])`];
        if (CITATIONS) {
            const names = Object.keys(index.aliases).sort((a, b) => b.length - a.length)
                .map(n => escRe(n).replace(/ /g, '\\s+'));
            parts.push(`\\b(?<name>${names.join('|')})\\.?\\s+(?<ch>\\d{1,3}):(?<vs>\\d{1,3})(?:\\s*[-–]\\s*\\d{1,3})?(?!\\d)`);
        }
        return new RegExp(parts.join('|'), 'gi');
    }

    function linkNode(node, re) {
        const text = node.nodeValue;
        re.lastIndex = 0;
        let m;
        let last = 0;
        let frag = null;
        while ((m = re.exec(text))) {
            let ref = null;
            if (m.groups.code) {
                // Codes are upper case; the flag is for citation names only.
                if (m.groups.code !== m.groups.code.toUpperCase()) continue;
                ref = `${m.groups.code}-${m.groups.loc}`;
                if (!locate(ref)) continue;
            } else {
                // Book names start with a capital or a number ("1 Kings").
                if (!/^[0-9A-Z]/.test(m.groups.name)) continue;
                ref = citationRef(m.groups.name, m.groups.ch, m.groups.vs);
                if (!ref) continue;
            }
            frag = frag || document.createDocumentFragment();
            frag.appendChild(document.createTextNode(text.slice(last, m.index)));
            const a = document.createElement('a');
            a.href = `${SITE}/ref/${ref}`;
            a.textContent = m[0];
            a.className = 'woh-ref';
            a.dataset.wohRef = ref;
            a.rel = 'noopener';
            frag.appendChild(a);
            last = m.index + m[0].length;
        }
        if (!frag) return;
        frag.appendChild(document.createTextNode(text.slice(last)));
        node.parentNode.replaceChild(frag, node);
    }

    function scan(root, re) {
        const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
            acceptNode(n) {
                if (!n.nodeValue || !/\d/.test(n.nodeValue)) return NodeFilter.FILTER_REJECT;
                for (let el = n.parentElement; el && el !== root.parentElement; el = el.parentElement) {
                    if (SKIP.has(el.tagName) || el.isContentEditable || el.classList.contains('woh-no-link')) return NodeFilter.FILTER_REJECT;
                }
                return NodeFilter.FILTER_ACCEPT;
            }
        });
        const nodes = [];
        while (walker.nextNode()) nodes.push(walker.currentNode);
        nodes.forEach(n => linkNode(n, re));
    }

    // ---- Preview ---------------------------------------------------------

    let host = null;
    let box = null;
    let hideTimer = null;
    let current = null;

    function ensureBox() {
        if (box) return box;
        host = document.createElement('div');
        host.style.cssText = 'position:absolute;top:0;left:0;z-index:2147483000;';
        const shadow = host.attachShadow({ mode: 'open' });
        shadow.innerHTML = `<style>
            .box{position:absolute;width:min(22rem,calc(100vw - 1rem));box-sizing:border-box;padding:.85rem 1rem;border-radius:.6rem;
                 background:#fff;color:#1d1d24;border:1px solid rgba(0,0,0,.12);box-shadow:0 8px 28px rgba(0,0,0,.18);
                 font:14px/1.5 system-ui,-apple-system,"Segoe UI",sans-serif;text-align:left}
            @media (prefers-color-scheme:dark){.box{background:#1d1d24;color:#ececf1;border-color:rgba(255,255,255,.14)}
                 .muted{color:#a4a4b4!important} a{color:#c9a7ff!important}}
            .title{font-weight:600;margin:0 0 .15rem}
            .addr{font:11px/1.4 ui-monospace,SFMono-Regular,Menlo,monospace;letter-spacing:.03em;margin:0 0 .5rem}
            .text{margin:0;max-height:10.5em;overflow:hidden}
            .orig{margin:.45rem 0 0;font-size:13px;max-height:4.5em;overflow:hidden}
            .muted{color:#62627a}
            .foot{margin:.6rem 0 0;font-size:12px;display:flex;justify-content:space-between;gap:.5rem}
            a{color:#6b3fd1;text-decoration:none} a:hover{text-decoration:underline}
        </style><div class="box" role="tooltip" hidden></div>`;
        box = shadow.querySelector('.box');
        box.addEventListener('mouseenter', () => clearTimeout(hideTimer));
        box.addEventListener('mouseleave', scheduleHide);
        document.body.appendChild(host);
        return box;
    }

    function place(link) {
        const r = link.getBoundingClientRect();
        const w = Math.min(352, window.innerWidth - 16);
        box.style.left = `${Math.max(8, Math.min(r.left, window.innerWidth - w - 8)) + window.scrollX}px`;
        const below = r.bottom + 240 < window.innerHeight || r.top < 240;
        box.style.top = `${(below ? r.bottom + 6 : r.top - 6) + window.scrollY}px`;
        box.style.transform = below ? '' : 'translateY(-100%)';
    }

    async function show(link) {
        clearTimeout(hideTimer);
        const ref = link.dataset.wohRef;
        const b = ensureBox();
        current = link;
        const where = locate(ref);
        if (!where) return;
        const title = t => (t && (t[LANG] || t.en)) || where.slug;
        b.innerHTML = `<p class="title">${esc(title(index.codes[where.code].titles))} ${esc(where.loc)}</p><p class="addr muted">${esc(ref)}</p><p class="text muted">…</p>`;
        b.hidden = false;
        place(link);
        const key = `${where.slug}/${where.chapter}`;
        if (!shards.has(key)) shards.set(key, fetchJson(`${API}/v1/passages/${key}.json`));
        const shard = await shards.get(key);
        if (current !== link) return;
        const unit = shard && shard.units.find(u => u.refId === ref);
        if (!unit) {
            b.querySelector('.text').textContent = 'Passage not found.';
            return;
        }
        const i18n = unit.i18n || {};
        const text = i18n[LANG] || i18n.en || Object.values(i18n)[0] || '';
        const rtl = ['he', 'hbo', 'arc', 'ar', 'syr', 'fa'].includes(shard.originalLang);
        b.innerHTML = `<p class="title">${esc(title(shard.titles))} ${esc(where.loc)}</p>
            <p class="addr muted">${esc(ref)}</p>
            <p class="text">${esc(text)}</p>
            ${unit.original ? `<p class="orig muted" lang="${esc(shard.originalLang)}"${rtl ? ' dir="rtl"' : ''}>${esc(unit.original)}</p>` : ''}
            <p class="foot"><a href="${esc(link.href)}">Passage page</a><a href="${esc(`${SITE}/library/${shard.book}/#${unit.anchor}`)}">Read in context</a></p>`;
        place(link);
    }

    function scheduleHide() {
        clearTimeout(hideTimer);
        hideTimer = setTimeout(() => { if (box) box.hidden = true; current = null; }, 250);
    }

    function wirePreview() {
        const isRef = e => e.target instanceof Element && e.target.closest('a.woh-ref');
        document.addEventListener('mouseover', e => { const a = isRef(e); if (a) show(a); });
        document.addEventListener('mouseout', e => { if (isRef(e)) scheduleHide(); });
        document.addEventListener('focusin', e => { const a = isRef(e); if (a) show(a); });
        document.addEventListener('focusout', e => { if (isRef(e)) scheduleHide(); });
        document.addEventListener('keydown', e => { if (e.key === 'Escape' && box) box.hidden = true; });
    }

    async function init() {
        index = await fetchJson(`${API}/v1/refs/index.json`);
        if (!index || !index.codes) return;
        const re = buildPattern();
        document.querySelectorAll(SCOPE).forEach(root => scan(root, re));
        if (PREVIEW) wirePreview();
    }

    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
    else init();
})();
