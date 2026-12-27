/**
 * Passage addresses and connections — shared by the library reader
 * (library-connections.js) and the /ref/ passage page (ref-page.js).
 *
 * A passage address is {catalog code}-{chapter}:{n}: GEN-WOH-1:26,
 * ENUM-WOH-I:81, BHC-WOH-2:V1, TBWTT-2:58. The API resolves it:
 *   /v1/refs/index.json                code -> book, anchors, citation aliases
 *   /v1/passages/{slug}/{chapter}.json one shard per chapter
 * Connections come from this site: /data/connections/{slug}.json
 * (scripts/build_connections.py in www).
 */
(function () {
    'use strict';

    // Translated on the book pages (library-labels.js); English elsewhere.
    const L = (text, n) => (window.wohLabel ? window.wohLabel(text, n) : text.replace('{n}', n));

    const API = (document.documentElement.dataset.wohApi || 'https://api.wheelofheaven.world').replace(/\/$/, '');
    const cache = new Map();

    function getJSON(url) {
        if (!cache.has(url)) {
            // Share requests, but allow a retry after a temporary network failure.
            const priority = url.startsWith(API + '/v1/passages/') ? 'high' : 'auto';
            // Consume the head request only for its exact chapter. The shared
            // cache takes over for subsequent verses, including retry on error.
            const opening = window.wohOpeningPassage;
            const reuse = opening?.url === url;
            if (reuse) delete window.wohOpeningPassage;
            const response = reuse ? opening.response : fetch(url, { credentials: 'omit', priority });
            const pending = response
                .then(r => (r?.ok ? r.json() : null))
                .catch(() => null);
            cache.set(url, pending);
            pending.then(result => { if (!result) cache.delete(url); });
        }
        return cache.get(url);
    }

    const ADDRESS_RE = /^([1-9]?[A-Z][A-Z0-9]*(?:-WOH)?)-(\S+)$/;

    /**
     * Split an address into code and locator. With the refs index, the
     * longest matching catalog code wins (BCY-WOH-1.1-ii:1 is BCY-WOH +
     * 1.1-ii:1); without it, the code is the leading CODE or CODE-WOH.
     */
    function parse(ref, idx) {
        ref = String(ref || '').trim();
        let code = null;
        if (idx && idx.codes) {
            for (const c of Object.keys(idx.codes)) {
                if (ref.startsWith(c + '-') && (!code || c.length > code.length)) code = c;
            }
        }
        if (!code) {
            const m = ADDRESS_RE.exec(ref);
            if (!m) return null;
            code = m[1];
        }
        const suffix = ref.slice(code.length + 1);
        const i = suffix.lastIndexOf(':');
        return { code, suffix, chapter: i >= 0 ? suffix.slice(0, i) : null, n: i >= 0 ? suffix.slice(i + 1) : suffix };
    }

    /**
     * Canonical address for a stored refId: the catalog code plus the stored
     * locator (the stored prefix may be shorter: ISA-6:1 in isaiah-woh). A
     * locator without a chapter gets the chapter number in books with more
     * than one chapter. Mirrors unit_address() in the build scripts.
     */
    function canonical(code, storedRefId, chapterN, multiChapter) {
        const stored = String(storedRefId || '');
        let loc;
        if (stored.startsWith(code + '-')) loc = stored.slice(code.length + 1);
        else {
            const m = ADDRESS_RE.exec(stored);
            loc = m ? m[2] : stored;
        }
        if (!loc.includes(':') && multiChapter && chapterN != null) loc = `${chapterN}:${loc}`;
        return `${code}-${loc}`;
    }

    const index = () => getJSON(`${API}/v1/refs/index.json`);

    /** Book, anchor and shard chapter for an address, or null. */
    async function resolve(ref, catalogue) {
        const idx = catalogue || await index();
        const p = parse(ref, idx);
        if (!idx || !p || !idx.codes[p.code]) return null;
        const book = idx.codes[p.code];
        const anchor = (idx.anchors[p.code] || {})[ref] || `c${p.chapter}p${p.n}`;
        const ch = /^c(\d+)p/.exec(anchor);
        return { ref, code: p.code, suffix: p.suffix, slug: book.slug, book, anchor, chapter: ch ? Number(ch[1]) : null };
    }

    const fold = text => String(text || '').normalize('NFD').replace(/[\u0300-\u036f\u0591-\u05c7]/g, '').toLowerCase()
        .replace(/[.’']/g, '').replace(/^(the|das|le|la|el) (book of |buch )?/, '').replace(/\s+/g, ' ').trim();

    /**
     * Name of a book -> its codes: the abbreviations of the index and the
     * titles in every language, so that "Genèse 1:26" and "創世記 1:26" work.
     */
    let names = null;
    function bookCodes(idx, name) {
        if (!names) {
            names = new Map();
            const add = (key, codes) => {
                key = fold(key);
                if (key) names.set(key, [...new Set([...(names.get(key) || []), ...codes])]);
            };
            Object.entries(idx.aliases || {}).forEach(([key, codes]) => add(key, codes));
            ['genesis', 'exodus', 'leviticus', 'numbers', 'deuteronomy'].forEach((key, i) => add(`${i + 1} Mose`, idx.aliases[key] || []));
            // our own translations first
            Object.entries(idx.codes).sort((a, b) => (b[1].kind === 'woh') - (a[1].kind === 'woh')).forEach(([code, book]) => {
                Object.values(book.titles || {}).forEach(title => {
                    add(title, [code]);
                    add(title.replace(/\s*\(.*\)\s*$/, ''), [code]);
                });
                add(code, [code]);
            });
        }
        return names.get(fold(name)) || [];
    }

    const CITATION_RE = /^\s*((?:[1-5]\.?\s*)?[\p{L}\p{M}ʾ'’\- .]*[\p{L}\p{M}.])\s*(\d+)(?:\s*[:.,]\s*(\d+))?\s*$/u;

    // `has(slug)`: is there a page of the book in the reader's language? Such an
    // edition is preferred to one that is not there.
    async function cited(text, has) {
        const idx = await index();
        const m = CITATION_RE.exec(text || '');
        if (!idx || !m) return null;
        const codes = bookCodes(idx, m[1]).filter(c => (idx.codes[c].chapters || []).map(String).includes(m[2]));
        const code = (has && codes.find(c => has(idx.codes[c].slug))) || codes[0];
        return code ? { code, book: idx.codes[code], chapter: m[2], n: m[3] || null } : null;
    }

    /** A citation such as "Genesis 6:2" or "1 Kings 18:38" to an address. */
    async function fromCitation(text, has) {
        const c = await cited(text, has);
        return c && c.n ? `${c.code}-${c.chapter}:${c.n}` : null;
    }

    /** "Ezekiel 1": the chapter, with its first unit, or null. */
    async function chapter(text, has) {
        const c = await cited(text, has);
        if (!c || c.n) return null;
        const shard = await getJSON(`${API}/v1/passages/${c.book.slug}/${c.chapter}.json`);
        if (!shard || !shard.units || !shard.units.length) return null;
        return { ref: `${c.code}-${c.chapter}`, code: c.code, suffix: c.chapter, slug: c.book.slug, book: c.book, anchor: `chapter-${c.chapter}`, chapter: Number(c.chapter), shard, unit: shard.units[0] };
    }

    async function passage(ref, catalogue) {
        const r = await resolve(ref, catalogue);
        if (!r || r.chapter == null || !r.book.chapters.some(c => Number(c) === r.chapter)) return null;
        const shard = await getJSON(`${API}/v1/passages/${r.slug}/${r.chapter}.json`);
        if (!Array.isArray(shard?.units)) return null;
        // a merged quotation answers for the addresses it absorbed too
        const i = shard.units.findIndex(u => u.refId === ref || (u.aliases || []).includes(ref));
        if (i < 0) return null;
        return { ...r, shard, unit: shard.units[i], prev: shard.units[i - 1] || null, next: shard.units[i + 1] || null };
    }

    const connections = slug => getJSON(`/data/connections/${slug}.json`);

    function title(titles, lang) {
        return (titles && (titles[lang] || titles.en)) || '';
    }

    function lang() {
        return (document.documentElement.lang || 'en').replace('_', '-');
    }

    function langPrefix(l) {
        return l && l !== 'en' ? `/${l}` : '';
    }

    function refUrl(ref, absolute) {
        return `${absolute ? location.origin : ''}/ref/${ref}`;
    }

    function localRefUrl(ref) {
        const prefix = langPrefix(lang());
        if (!prefix) return refUrl(ref);
        return prefix + '/ref/?r=' + encodeURIComponent(ref).replace(/%3A/g, ':');
    }

    function esc(s) {
        return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    }

    /** A translation line: *word* marks a word kept in the original language;
        a lone asterisk is a footnote mark and stays (as formatted_text in
        macros/library.html). */
    function line(s) {
        return esc(s).replace(/\*([^*\s](?:[^*\n]*[^*\s])?)\*/g, '<em>$1</em>');
    }

    /** Enough markdown for the notes: emphasis, strong, code, links, lists, paragraphs. */
    function inline(s) {
        return s
            .replace(/`([^`]+)`/g, '<code>$1</code>')
            .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
            .replace(/(^|[^*])\*([^*\n]+)\*/g, '$1<em>$2</em>')
            .replace(/\[([^\]]+)\]\((https?:\/\/[^)\s]+|\/[^)\s]*)\)/g, '<a href="$2">$1</a>');
    }

    function md(text) {
        const out = [];
        let list = null;
        const flush = () => { if (list) { out.push(`<${list.tag}>${list.items.map(i => `<li>${inline(i)}</li>`).join('')}</${list.tag}>`); list = null; } };
        let para = [];
        const flushPara = () => { if (para.length) { out.push(`<p>${inline(para.join('<br>'))}</p>`); para = []; } };
        esc(text).split('\n').forEach(line => {
            const ol = /^\s*\d+[.)]\s+(.*)$/.exec(line);
            const ul = /^\s*[-*]\s+(.*)$/.exec(line);
            if (ol || ul) {
                flushPara();
                const tag = ol ? 'ol' : 'ul';
                if (!list || list.tag !== tag) { flush(); list = { tag, items: [] }; }
                list.items.push((ol || ul)[1]);
            } else if (!line.trim()) {
                flush(); flushPara();
            } else if (list && /^\s{2,}/.test(line)) {
                list.items[list.items.length - 1] += ' ' + line.trim();
            } else {
                flush(); para.push(line);
            }
        });
        flush(); flushPara();
        return out.join('');
    }

    const KIND_ORDER = ['parallel', 'canon', 'cited', 'note', 'noteref', 'sheet'];
    const KIND_HEADINGS = {
        parallel: 'Parallels',
        canon: 'Cited in the Messages',
        cited: 'Quoted on this site',
        note: 'Notes in other books that refer here',
        noteref: 'This note refers to',
        sheet: 'In source sheets',
    };
    const SECTION_LABELS = { wiki: 'Wiki', article: 'Article', timeline: 'Timeline', dispatch: 'Dispatch', sheet: 'Source sheet', page: 'Page' };
    const PARALLEL_TYPES = { parallel: 'Parallel', 'shared-motif': 'Shared motif', quotation: 'Quotation', retelling: 'Retelling', allusion: 'Allusion', contrast: 'Contrast' };

    /**
     * Render the connections of one unit as HTML. `doc` is the book's
     * connections file; `l` the page language.
     */
    function renderConnections(doc, ref, l) {
        const entries = (doc && doc.refs && doc.refs[ref]) || [];
        if (!entries.length) return '';
        const refLink = r => {
            const at = doc.at[r];
            const book = at && doc.books[at[0]];
            const suffix = book && book.code && r.startsWith(book.code + '-') ? r.slice(book.code.length + 1) : r;
            const label = `${esc(title(book && book.titles, l))} <bdi dir="ltr">${esc(suffix)}</bdi>`;
            // not every book has a page in every language
            const own = book && (book.langs || []).includes(l);
            const href = at ? `${own ? langPrefix(l) : ''}/library/${at[0]}/#${at[1]}` : localRefUrl(r);
            return `<a class="passage-connections__ref" href="${href}">${label}</a>`;
        };
        const pageLink = p => {
            const page = doc.pages[p] || { titles: {}, section: 'page' };
            const translated = page.titles[l];
            const href = translated && l !== 'en' ? `/${l}${p}` : p;
            return `<a class="passage-connections__page" href="${href}"><span class="passage-connections__kind">${esc(L(SECTION_LABELS[page.section] || page.section))}</span>${esc(translated || page.titles.en || p)}</a>`;
        };
        const groups = {};
        entries.forEach(e => (groups[e.k] = groups[e.k] || []).push(e));
        return KIND_ORDER.filter(k => groups[k]).map(k => {
            const items = groups[k].map(e => {
                if (k === 'parallel') {
                    const status = e.status === 'reviewed'
                        ? (e.reviewed ? `<span class="passage-connections__status">${esc(L('Reviewed {n}', e.reviewed))}</span>` : '')
                        : `<span class="passage-connections__status">${L('Proposed, not yet reviewed')}</span>`;
                    return `<li class="passage-connections__parallel">
                        <div class="passage-connections__parallel-head"><span class="passage-connections__kind">${esc(L(PARALLEL_TYPES[e.type] || e.type))}</span>${status}</div>
                        <div class="passage-connections__parallel-title">${esc(e.title || '')}</div>
                        ${e.summary ? `<div class="passage-connections__text">${md(e.summary)}</div>` : ''}
                        ${e.differences ? `<div class="passage-connections__text passage-connections__text--differences"><strong>${L('Differences.')}</strong> ${esc(e.differences)}</div>` : ''}
                        <div class="passage-connections__refs">${(e.refs || []).map(refLink).join('')}</div>
                    </li>`;
                }
                return `<li>${e.p ? pageLink(e.p) : refLink(e.r)}</li>`;
            }).join('');
            return `<section class="passage-connections__group"><h3 class="passage-connections__heading">${L(KIND_HEADINGS[k])} <span class="passage-connections__count">${groups[k].length}</span></h3><ul class="passage-connections__list">${items}</ul></section>`;
        }).join('');
    }

    async function copy(text) {
        if (navigator.clipboard && window.isSecureContext) {
            try {
                await navigator.clipboard.writeText(text);
                window.showCopySuccess?.();
                return true;
            } catch { /* Private browsing may restrict the async clipboard. */ }
        }
        const previous = document.activeElement;
        const ta = document.createElement('textarea');
        ta.value = text;
        ta.style.cssText = 'position:fixed;inset:0 auto auto 0;opacity:0';
        ta.readOnly = true;
        document.body.appendChild(ta);
        ta.select();
        let copied = false;
        try { copied = Boolean(document.execCommand?.('copy')); }
        catch { /* Clipboard unavailable. The page keeps the text selectable. */ }
        finally {
            ta.remove();
            previous?.focus({preventScroll: true});
            if (copied) window.showCopySuccess?.();
            else window.showCopyError?.();
        }
        return copied;
    }

    window.WohRefs = {
        API, parse, canonical, index, resolve, fromCitation, chapter, passage, connections,
        renderConnections, title, lang, langPrefix, refUrl, localRefUrl, esc, line, md, copy,
    };
})();
