// Enhance the static proof links. Only load a spread when it is opened.
(() => {
    'use strict';
    const form = document.querySelector('#page-form');
    if (!form) return;
    const get = selector => document.querySelector(selector);
    const proof = get('#proof');
    const spread = get('[data-spread]');
    const sheets = get('[data-zoom]');
    const heading = get('#preview-title');
    const caption = get('[data-caption]');
    const expand = get('[data-enlarge]');
    const images = [...spread.querySelectorAll('img')];
    const samples = [...document.querySelectorAll('.ph-samples li')].map(row => ({
        link: row.querySelector('[data-section]'),
        leaves: [...row.querySelectorAll('[data-leaf]')]
    }));
    let current = 0;

    function enlarge() {
        sheets.replaceChildren(...samples[current].leaves.map(leaf => {
            const img = new Image();
            img.alt = leaf.dataset.description;
            img.src = leaf.href;
            return img;
        }));
        get('#sheet-title').textContent = caption.textContent;
        get('[data-extended]').href = caption.href;
        sheets.scrollTop = 0;
    }

    function turn(step) {
        current = (current + step + samples.length) % samples.length;
        const {link, leaves} = samples[current];
        images.forEach((img, i) => {
            img.srcset = leaves[i].dataset.srcset;
            img.src = leaves[i].dataset.src;
            img.alt = leaves[i].dataset.description;
        });
        heading.textContent = 'Inside the proof · ' + (current + 1) + ' / ' + samples.length;
        caption.textContent = link.textContent;
        caption.href = link.href;
        if (proof.open) enlarge();
        if (!matchMedia('(prefers-reduced-motion: reduce)').matches) {
            (proof.open ? sheets : spread).animate([
                {opacity: .68, transform: 'translateX(' + (step * 5) + 'px)'},
                {opacity: 1, transform: 'translateX(0)'}
            ], {duration: 250, easing: 'ease-out'});
        }
    }

    function show() {
        expand.focus({preventScroll: true});
        enlarge();
        proof.showModal();
    }
    spread.addEventListener('click', show);
    expand.addEventListener('click', show);
    get('[data-close]').addEventListener('click', () => proof.close());
    document.querySelectorAll('[data-turn]').forEach(button => {
        button.addEventListener('click', () => turn(Number(button.dataset.turn)));
    });
    [proof, get('#inside')].forEach(target => {
        target.addEventListener('keydown', event => {
            if (event.metaKey || event.ctrlKey || event.altKey) return;
            if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
            event.preventDefault();
            turn(event.key === 'ArrowRight' ? 1 : -1);
        });
        let start;
        target.addEventListener('touchstart', event => {
            start = event.touches.length === 1 ? event.touches[0] : null;
        }, {passive: true});
        target.addEventListener('touchend', event => {
            if (!start || event.touches.length) return;
            const dx = event.changedTouches[0].clientX - start.clientX;
            const dy = event.changedTouches[0].clientY - start.clientY;
            if (Math.abs(dx) > 48 && Math.abs(dx) > 1.6 * Math.abs(dy)) turn(dx < 0 ? 1 : -1);
            start = null;
        }, {passive: true});
    });

    // The page index contains destinations and numbers, never the manuscript.
    const data = fetch(form.dataset.index).then(r => r.ok ? r.json() : null).catch(() => null);
    const output = get('#finder-result');
    const field = get('#folio');
    const arrow = get('[data-turn="1"] svg');
    const last = Number(field.max);
    const chapterUrl = chapter => '/timeline/' + chapter.slug + '/';
    function node(tag, text, className) {
        const el = document.createElement(tag);
        if (text) el.textContent = text;
        if (className) el.className = className;
        return el;
    }
    function link(href, label, withArrow = true) {
        const a = node('a', label, withArrow ? 'ph-link' : '');
        a.href = href;
        if (withArrow) a.append(arrow.cloneNode(true));
        return a;
    }
    function noteLinks(chapter, list) {
        const div = node('div', null, 'ph-source');
        div.append(node('p', 'Print notes'));
        for (const [printed, web] of list) {
            const a = link(chapterUrl(chapter) + '#fn-' + web, String(printed), false);
            a.setAttribute('aria-label', 'Print note ' + printed + ' of ' + chapter.title + ', online note ' + web);
            div.append(a);
        }
        return div;
    }

    function showChapter(result, chapter, page) {
        result.append(node('h3', chapter.title));
        // A page may continue a previous section and begin one or more new ones.
        // Each section stores [page, anchor, heading, beginsAtTop].
        const sections = chapter.sections.filter(s => s[0] === page);
        if (!sections[0]?.[3]) {
            const previous = chapter.sections.filter(s => s[0] < page).at(-1);
            if (previous) sections.unshift(previous);
        }
        if (!sections.length) result.append(link(chapterUrl(chapter), chapter.theme || 'Open chapter'));
        for (const [, anchor, title] of sections) {
            result.append(link(chapterUrl(chapter) + '#' + anchor, title));
        }
        const sources = chapter.sources[page];
        if (sources?.length) {
            const box = node('div', null, 'ph-source');
            box.append(node('p', sources.length > 1 ? 'Source texts' : 'Source text'));
            for (const [name, href] of sources) box.append(link(href, name, false));
            result.append(box);
        }
        if (chapter.notes[page]?.length) result.append(noteLinks(chapter, chapter.notes[page]));
    }

    function showEndnotes(result, index, page) {
        const groups = new Map();
        for (const [chapter, printed, web] of index.endnotes[page]) {
            if (!groups.has(chapter)) groups.set(chapter, []);
            groups.get(chapter).push([printed, web]);
        }
        result.append(node('h3', 'Source notes'));
        for (const [i, refs] of groups) {
            const chapter = index.chapters[i];
            result.append(link(chapterUrl(chapter) + '#notes', chapter.title), noteLinks(chapter, refs));
        }
    }

    async function find(page, push = false) {
        const index = await data;
        const valid = Number.isInteger(page) && page >= 1 && page <= last;
        const result = document.createDocumentFragment();
        result.append(node('p', valid ? 'Page ' + page : 'Book companion', 'm-label'));
        if (!valid) {
            result.append(node('h3', 'Check the page number'),
                node('p', 'Use a printed page number between 1 and ' + last + ' from the English proof.'));
        } else if (!index) {
            result.append(node('h3', 'The page index is unavailable'), link('#contents', 'Browse chapters by page'));
        } else {
            const chapter = index.chapters.find(c => page >= c.first && page <= c.last);
            if (chapter && index.unprinted.includes(page)) {
                result.append(node('h3', chapter.title),
                    node('p', 'There is no numbered text here. This chapter begins on page ' + chapter.first + '.'),
                    link(chapterUrl(chapter), 'Open chapter'));
            } else if (chapter) showChapter(result, chapter, page);
            else if (index.endnotes[page]?.length) showEndnotes(result, index, page);
            else {
                const part = index.backMatter.find(part => page >= part.first && page <= part.last);
                if (part) result.append(node('h3', part.title), node('p', part.text), link(part.href, part.action));
                else result.append(link('#contents', 'Browse chapters by page'));
            }
        }
        output.replaceChildren(result);
        field.value = valid ? String(page) : '';
        for (const quick of document.querySelectorAll('[data-page]')) {
            if (Number(quick.dataset.page) === page) quick.setAttribute('aria-current', 'true');
            else quick.removeAttribute('aria-current');
        }
        if (push && valid) {
            const url = new URL(location.href);
            url.searchParams.set('page', String(page));
            url.hash = 'companion';
            if (url.href !== location.href) history.pushState(null, '', url);
            if (matchMedia('(max-width: 49rem)').matches) output.scrollIntoView({block: 'nearest'});
        }
    }

    function restore() {
        const raw = new URLSearchParams(location.search).get('page') ?? field.defaultValue;
        find(/^\d+$/.test(raw) ? Number(raw) : NaN);
    }
    form.addEventListener('submit', event => {
        event.preventDefault();
        find(field.valueAsNumber, true);
    });
    document.querySelectorAll('[data-page]').forEach(quick => {
        quick.addEventListener('click', event => {
            if (event.ctrlKey || event.shiftKey || event.altKey || event.metaKey) return;
            event.preventDefault();
            find(Number(quick.dataset.page), true);
        });
    });
    window.addEventListener('popstate', restore);
    restore();
})();
