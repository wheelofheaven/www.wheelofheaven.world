// English addresses use the site's /ref/CODE rewrite. Other interfaces use
// /<locale>/ref/?r=CODE. The optional lang parameter selects the translation,
// independently of the interface and the manuscript's source language.
(() => {
    'use strict';

    const R = window.WohRefs;
    const root = document.getElementById('passage-root');
    if (!R || !root) return;
    const books = JSON.parse(document.getElementById('passage-books').textContent);
    const strings = JSON.parse(document.getElementById('passage-ui').textContent);
    const { ui, labels, sourceLanguages } = strings;
    const siteLang = R.lang();
    // The shared connection renderer uses the same translation table in the reader.
    const L = (key, n) => n === undefined ? labels[key] || key : (labels[key] || key).replace('{n}', n);
    window.wohLabel = L;
    // The local library catalogue maps a numeric address directly to its
    // chapter. Tablet columns and book-name citations need the full index.
    const catalogue = { codes: Object.create(null), anchors: Object.create(null) };
    for (const [slug, entry] of Object.entries(books)) {
        if (entry.code) catalogue.codes[entry.code] = { slug, title: entry.title, titleLang: entry.titleLang, chapters: entry.chapters };
    }
    const form = document.getElementById('passage-go');
    const field = document.getElementById('passage-go-input');
    const error = document.getElementById('passage-go-error');
    const status = document.getElementById('passage-status');
    const help = document.getElementById('passage-help');
    const heading = document.getElementById('passage-title');
    const description = document.getElementById('passage-description');
    const address = document.getElementById('passage-address');
    const canonical = document.querySelector('link[rel="canonical"]');
    const alternates = [...document.querySelectorAll('link[rel="alternate"][hreflang]')]
        .map(link => ({ link, base: link.href }));
    const initial = { title: document.title, heading: heading.textContent, url: canonical?.href };
    const tags = [...document.querySelectorAll('meta[name],meta[property]')]
        .map(node => ({node, key:node.name || node.getAttribute('property'), original:node.content}))
        .filter(tag => ['description','ai.summary','ai.license','og:url','og:title','og:description',
            'twitter:url','twitter:title','twitter:description'].includes(tag.key));

    // History can move between editions, or back to the address form.
    // The project licence on the address form must never be attributed
    // to a third-party text or to a book with reserved rights.
    function metadata(ref, name, license) {
        const summary = ref ? name + ' · ' + ref + ' · ' + ui.context : '';
        for (const {node,key,original} of tags) {
            if (!ref) node.content = original;
            else if (key === 'ai.license') node.content = license || 'NOASSERTION';
            else if (key.endsWith(':url')) node.content = absolute(ref);
            else if (key.endsWith(':title')) node.content = name;
            else node.content = summary;
        }
    }

    const names = { en: 'English', de: 'Deutsch', es: 'Español', fr: 'Français', ja: '日本語', ko: '한국어', ru: 'Русский', zh: '简体中文', 'zh-Hant': '繁體中文', he: 'עברית' };
    const rtl = new Set(['he', 'hbo', 'arc', 'ar', 'ara', 'arb', 'fa', 'fas', 'syr', 'sam', 'ave']);
    const esc = R.esc;
    function requestedLang() {
        const lang = new URLSearchParams(location.search).get('lang');
        return Object.hasOwn(names, lang) ? lang : null;
    }
    const route = (ref, lang) => R.localRefUrl(ref) + (lang ? (siteLang === 'en' ? '?' : '&') + 'lang=' + encodeURIComponent(lang) : '');
    const absolute = (ref, lang) => new URL(route(ref, lang), initial.url || location.origin).href;
    const htmlTag = lang => lang.replace(/^[a-z]+/, code => strings.htmlLangTags?.[code] || code);
    const language = lang => `lang="${esc(htmlTag(lang))}" dir="${rtl.has(lang) ? 'rtl' : 'ltr'}"`;
    const languageName = lang => `<bdi ${language(lang)}>${esc(names[lang] || lang)}</bdi>`;
    function announce(ref, lang) {
        // Edition choices are reader preferences. Each interface publishes
        // one canonical address, shared by all its translation choices.
        if (canonical) canonical.href = ref ? absolute(ref) : initial.url;
        for (const { link, base } of alternates) {
            const url = new URL(base);
            if (ref) {
                const encoded = encodeURIComponent(ref).replace(/%3A/g, ':');
                if (link.hreflang === 'en' || link.hreflang === 'x-default') url.pathname += encoded;
                else url.search = '?r=' + encoded;
            }
            link.href = url.href;
        }
        document.dispatchEvent(new CustomEvent('woh:passage-change', { detail: { ref, lang } }));
    }
    let request = 0;
    let active;

    function decode(value) {
        try { return decodeURIComponent(value); }
        catch { return value; }
    }

    function addressFromLocation() {
        const path = location.pathname.replace(/^\/(?:[a-z]{2}(?:-Hant)?\/)?ref\/?/, '').replace(/\/$/, '');
        if (path) return decode(path);
        const params = new URLSearchParams(location.search);
        if (params.get('r') || params.get('q')) return params.get('r') || params.get('q');
        const bare = location.search.slice(1).split('&')[0];
        if (bare && !bare.includes('=')) return decode(bare.replace(/\+/g, ' '));
        const hash = decode(location.hash.slice(1));
        return hash && !document.getElementById(hash) ? hash : '';
    }

    async function lookup(text, index) {
        // Only the catalogue prefix is case-insensitive. The tablet/column
        // locator can contain significant case, punctuation and primes.
        const match = /^([1-9]?[A-Z][A-Z0-9]*(?:-WOH)?)-([A-Z0-9.':-]+)$/i.exec(text);
        if (!match) return R.fromCitation(text);
        const code = match[1].toUpperCase();
        if (!index.codes[code]) return null;
        const ref = code + '-' + match[2];
        const anchors = index.anchors[code];
        if (!anchors || anchors[ref]) return ref;
        const folded = ref.toUpperCase();
        const variants = Object.keys(anchors).filter(id => id.toUpperCase() === folded);
        return variants.length === 1 ? variants[0] : ref;
    }

    function choose(available, preferred) {
        if (available.includes(preferred)) return preferred;
        if (available.includes(siteLang)) return siteLang;
        for (const locale of navigator.languages || []) {
            const code = /^zh-(Hant|TW|HK|MO)/i.test(locale) ? 'zh-Hant' : locale.split('-')[0];
            if (available.includes(code)) return code;
        }
        return available[0] || 'en';
    }

    function showError(message, focus) {
        error.textContent = message;
        error.hidden = false;
        field.setAttribute('aria-invalid', 'true');
        if (focus) field.focus();
    }

    function clearError() {
        field.removeAttribute('aria-invalid');
        error.hidden = true;
        error.textContent = '';
    }

    function source(unit, lang) {
        const original = unit.original || unit.sourceText;
        const script = unit.original ? strings.original : L('Source text');
        // Some tablets carry a single Latin transcription in both fields.
        const hasOriginal = original && original !== unit.translit;
        const title = hasOriginal ? script : ui.translit;
        const sourceName = sourceLanguages[lang] || lang;
        return `
            ${unit.witness_primary || unit.rasm ? `<div class="passage__label">${esc(ui.manuscript)}${unit.witness_primary ? ` · <bdi lang="en">${esc(unit.witness_primary)}</bdi>` : ''}</div>` : ''}
            ${unit.rasm ? `<p class="passage__witness" ${language(lang)}>${esc(unit.rasm)}</p>` : ''}
            ${original || unit.translit ? `<div class="passage__label">${esc(title)} · <bdi>${esc(sourceName)}</bdi></div>` : ''}
            ${hasOriginal ? `<p class="passage__original" ${language(lang)}>${esc(original)}</p>` : ''}
            ${unit.translit ? `<p class="passage__translit" ${language(lang.split('-')[0] + '-Latn')}>${esc(unit.translit)}</p>` : ''}`;
    }

    function translations(unit, ref, available, lang) {
        if (!available.length) return '';
        const choices = available.map(code =>
            `<a class="passage__lang" ${language(code)} href="${esc(route(ref, code))}" data-lang="${esc(code)}"${lang === code ? ' aria-current="true"' : ''}>${esc(names[code] || code)}</a>`
        ).join('');
        return `
            <div class="passage__label passage__translation-label">${esc(strings.translation)} · ${languageName(lang)}</div>
            <blockquote class="passage__translation" ${language(lang)} data-ai-summary="true">${R.line(unit.i18n[lang])}</blockquote>
            ${available.length > 1 ? `<nav class="passage__langs" aria-label="${esc(strings.translation)}">${choices}</nav>` : ''}`;
    }

    function notes(unit, lang, preferred) {
        const multilingual = unit.notes && typeof unit.notes === 'object';
        const available = multilingual ? Object.keys(names).filter(code => unit.notes[code]) : [];
        const locale = [preferred, siteLang, lang, 'en'].find(code => available.includes(code)) || available[0] || 'en';
        const text = multilingual ? unit.notes[locale] : unit.notes;
        // A note can exist in the source language even when that edition
        // has no translation to select, e.g. French in the Messages.
        const other = available.filter(code => code !== locale && !unit.i18n?.[code]);
        const alternative = unit.i18n?._note_alt;
        if (!text && !alternative && !other.length) return '';
        return `<section class="passage__section"><h2 class="passage__heading">${esc(siteLang === 'en' ? 'Notes' : L('Verse notes'))}${locale !== siteLang ? ` <small>${languageName(locale)}</small>` : ''}</h2>
            ${alternative ? `<p class="passage__alternative" lang="en" dir="ltr">${R.line(alternative)}</p>` : ''}
            ${text ? `<div class="passage__notes guide__prose" ${language(locale)}>${R.md(text)}</div>` : ''}
            ${other.map(code => `<details class="passage__other">
                <summary ${language(code)}>${esc(names[code])}</summary>
                <div class="guide__prose" ${language(code)}>${R.md(unit.notes[code])}</div>
            </details>`).join('')}
        </section>`;
    }

    function neighbor(unit, direction, preferred) {
        if (!unit) return '';
        const label = strings[direction];
        return `<a class="passage__pager-link" rel="${direction}" href="${esc(route(unit.refId, preferred))}" data-ref="${esc(unit.refId)}">
            <span>${esc(label)}</span><bdi dir="ltr">${esc(unit.refId)}</bdi></a>`;
    }

    function setHeading(title, titleLang, suffix) {
        heading.innerHTML = `<bdi ${language(titleLang || siteLang)}>${esc(title)}</bdi> <bdi dir="ltr">${esc(suffix)}</bdi>`;
    }

    function contextLink(entry, shard, unit, preferred) {
        if (!entry) return '';
        const locale = [preferred, siteLang, 'en'].find(code => entry.langs.includes(code));
        if (!locale) return '';
        // The same number can occur on several tablet columns. The reader
        // retains the first number and appends the stored ref to later ones.
        // Merged paragraphs have one unit with aliases and keep one anchor.
        let anchor = unit.anchor;
        if (shard.units.find(item => item.anchor === anchor) !== unit) {
            const suffix = (unit.storedRefId || unit.refId).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
            anchor += '-' + suffix;
        }
        const url = `${R.langPrefix(locale)}/library/${shard.book}/#${encodeURIComponent(anchor)}`;
        const badge = locale !== siteLang ? ` · ${languageName(locale)}` : '';
        return `<a class="passage__action m-button" hreflang="${esc(locale)}" href="${esc(url)}">${esc(ui.context)}${badge}</a>`;
    }

    function showConnections(doc, ref, unit, ticket) {
        if (request !== ticket || !doc) return;
        const key = doc.refs[ref] ? ref : unit.refId;
        const html = R.renderConnections(doc, key, siteLang);
        if (!html) return;
        const section = root.querySelector('.passage__section--connections');
        section.querySelector('.passage-connections').innerHTML = html;
        if (siteLang !== 'en') {
            // Parallel annotations are in English even on a translated page.
            for (const el of section.querySelectorAll('.passage-connections__parallel-title, .passage-connections__text')) {
                el.lang = 'en';
                el.dir = 'ltr';
                const label = el.querySelector('.passage-connections__text--differences > strong');
                if (label) label.lang = siteLang;
            }
            for (const link of section.querySelectorAll('a[href^="/"]')) {
                if (link.pathname.startsWith(R.langPrefix(siteLang) + '/')) continue;
                link.hreflang = 'en';
                const kind = link.querySelector('.passage-connections__kind');
                if (kind) kind.lang = siteLang;
                if (kind || link.classList.contains('passage-connections__page')) link.lang = 'en';
                link.insertAdjacentHTML('beforeend', ` <small>${languageName('en')}</small>`);
            }
        }
        section.hidden = false;
    }

    function render(data, preferred, ticket) {
        const { unit, shard, ref } = data;
        const available = Object.keys(names).filter(code => unit.i18n?.[code]);
        const lang = choose(available, preferred);
        const sourceLang = unit.text_lang || shard.originalLang || 'und';
        const present = available.includes(preferred) ||
            (preferred === sourceLang && (unit.original || unit.sourceText || unit.translit));
        const entry = books[shard.book];
        const title = entry?.title || R.title(shard.titles, siteLang) || data.code;
        const titleLang = entry ? entry.titleLang : shard.titles?.[siteLang] ? siteLang : 'en';
        const label = `${title} ${data.suffix}`;
        const license = shard.license || entry?.license || '';
        const link = absolute(ref, preferred);
        const citation = `${label}, Wheel of Heaven. ${link}`;

        setHeading(title, titleLang, data.suffix);
        document.title = label + ' — Wheel of Heaven';
        field.value = ref;
        metadata(ref, label, license);
        address.textContent = ref;
        address.hidden = false;
        help.hidden = description.hidden = true;
        root.hidden = false;
        root.innerHTML = `
            <div class="passage__text">
                ${source(unit, sourceLang)}
                ${preferred && !present ? `<p class="passage__notice">${esc(ui.missingEdition)} ${languageName(preferred)}</p>` : ''}
                ${translations(unit, ref, available, lang)}
            </div>
            ${(unit.references || []).map(r => `<p class="passage__reference" ${language(r.lang || 'en')}><span class="passage__label">${esc(r.label)}</span><bdi>${esc(r.text)}</bdi></p>`).join('')}
            <div class="passage__actions">
                ${contextLink(entry, shard, unit, preferred)}
                <button class="passage__action" type="button" data-copy="${esc(link)}">${esc(L('Copy link'))}</button>
                <button class="passage__action" type="button" data-copy="${esc(citation)}">${esc(ui.copyCitation)}</button>
            </div>
            ${notes(unit, lang, preferred)}
            <section class="passage__section passage__section--connections" hidden>
                <h2 class="passage__heading">${esc(L('Connections'))}</h2>
                <div class="passage-connections passage-connections--page"></div>
            </section>
            <nav class="passage__pager" aria-label="${esc(ui.neighbors)}">
                ${neighbor(data.prev, 'prev', preferred)}
                ${neighbor(data.next, 'next', preferred)}
            </nav>
            <p class="passage__meta">${shard.chapterTitle ? `<bdi lang="${esc(entry?.chapterLang || 'en')}">${esc(shard.chapterTitle)}</bdi>` : ''}${shard.chapterTitle && license ? ' · ' : ''}${license ? `<bdi lang="en" dir="ltr">${esc(license)}</bdi>` : ''}</p>`;
        announce(ref, preferred);
        if (entry?.connections) R.connections(shard.book).then(doc => showConnections(doc, ref, unit, ticket));
    }

    async function go(value, navigate) {
        const ticket = ++request;
        const text = value.normalize('NFKC').trim().replace(/\s+/g, ' ').replace(/\s*:\s*/g, ':');
        clearError();
        // A failed lookup from history must never show the previous address
        // under the new URL. Keep the last good result for a mistyped search.
        if (!text || (!navigate && active && text !== active.ref)) {
            active = null;
            root.hidden = address.hidden = true;
            root.replaceChildren();
            help.hidden = description.hidden = false;
            heading.textContent = initial.heading;
            document.title = initial.title;
            metadata(null);
            field.value = status.textContent = '';
            root.removeAttribute('aria-busy');
            announce(null, null);
            if (!text) return;
        }
        field.value = text;
        if (!active) {
            description.hidden = help.hidden = true;
            const direct = R.parse(text.toUpperCase(), catalogue);
            const book = direct && catalogue.codes[direct.code];
            if (book) setHeading(book.title, book.titleLang, text.slice(direct.code.length + 1, field.maxLength));
            address.textContent = text.slice(0, field.maxLength);
            address.hidden = false;
        }
        status.classList.remove('visually-hidden');
        status.textContent = ui.loading;
        root.setAttribute('aria-busy', 'true');
        try {
            const numeric = /^([1-9]?[A-Z][A-Z0-9]*(?:-WOH)?)-\d+:\d+$/i.exec(text);
            const index = numeric && catalogue.codes[numeric[1].toUpperCase()] ? catalogue : await R.index();
            if (ticket !== request) return;
            if (!index) {
                showError(ui.indexError, navigate);
                return;
            }
            const ref = text.length <= field.maxLength && await lookup(text, index);
            const data = ref && await R.passage(ref, index);
            if (ticket !== request) return;
            if (!data) {
                showError(ui.missing.replace('{ref}', () => '\u2068' + text.slice(0, field.maxLength) + '\u2069'), navigate);
                return;
            }
            active = data;
            const preferred = requestedLang();
            const path = route(ref, preferred);
            const push = navigate && location.pathname + location.search !== path;
            history[push ? 'pushState' : 'replaceState'](null, '', path);
            render(data, preferred, ticket);
            if (navigate) {
                heading.focus({preventScroll: true});
                heading.closest('.passage__header').scrollIntoView({block: 'start'});
            }
        } catch {
            if (ticket === request) showError(ui.unavailable, navigate);
        } finally {
            if (ticket === request) {
                root.removeAttribute('aria-busy');
                status.classList.add('visually-hidden');
                status.textContent = error.hidden && !navigate ? heading.textContent : '';
                if (!active) {
                    heading.textContent = initial.heading;
                    address.hidden = true;
                    description.hidden = help.hidden = false;
                }
            }
        }
    }

    form.addEventListener('submit', event => {
        event.preventDefault();
        if (field.value.trim()) go(field.value, true);
        else showError(ui.empty, true);
    });
    field.addEventListener('input', clearError);
    document.querySelector('.passage').addEventListener('click', event => {
        const target = event.target.closest('a,button');
        if (!target || event.defaultPrevented || event.button !== 0 ||
            event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
        if (target.hasAttribute('data-copy')) {
            R.copy(target.dataset.copy);
        } else if (target.dataset.lang && active) {
            event.preventDefault();
            const lang = target.dataset.lang;
            root.removeAttribute('aria-busy');
            status.textContent = '';
            clearError();
            history.replaceState(null, '', route(active.ref, lang));
            render(active, lang, ++request);
            root.querySelector('[aria-current]')?.focus({preventScroll: true});
        } else if (target.dataset.ref || (help.contains(target) && target.pathname.startsWith(R.langPrefix(siteLang) + '/ref/'))) {
            event.preventDefault();
            go(target.dataset.ref || new URL(target.href).searchParams.get('r') || decode(target.pathname.split('/').pop()), true);
        }
    });
    window.addEventListener('popstate', () => go(addressFromLocation(), false));
    go(addressFromLocation(), false);
    root.closest('.passage').classList.remove('passage--opening');
})();
