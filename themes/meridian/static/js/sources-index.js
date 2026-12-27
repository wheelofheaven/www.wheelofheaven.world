/**
 * The index of sources (/sources/): search, filters, order, and the rows.
 *
 * The rows come without their details; opening one fetches the source's own
 * page and shows its text and its "Cited by" list. Kind, order and "only
 * cited" are kept in the address, like the search term (section-filter.js),
 * so Back from a source returns to the same list. In A–Z order a bar of
 * letters stays in reach above the list.
 */
(function () {
    'use strict';

    const list = document.getElementById('sources-list');
    if (!list) return;
    const root = list.closest('.bibliography');
    const search = document.getElementById('sources-search');
    const medium = document.getElementById('sources-medium-filter');
    const sort = document.getElementById('sources-sort');
    const cited = document.getElementById('sources-cited-only');
    const none = document.getElementById('sources-no-results');
    const count = document.getElementById('sources-visible-count');

    // "c. 5th–4th c. BCE" → -450, "1991 (2nd ed. 1998)" → 1991, '' → null.
    function yearOf(text) {
        const before = /BC/i.test(text) || /^-/.test(text);
        const century = text.match(/(\d+)(?:st|nd|rd|th)(?:\s*[–-]\s*(\d+)(?:st|nd|rd|th))?\s*(?:c\.|cent)/i);
        if (century) {
            const n = (Number(century[1]) + Number(century[2] || century[1])) / 2;
            return before ? -(n * 100 - 50) : n * 100 - 50;
        }
        const year = text.match(/\d{3,4}/) || text.match(/\d{2}/);
        return year ? (before ? -Number(year[0]) : Number(year[0])) : null;
    }

    const rows = [...list.children].map((el, place) => {
        const date = el.querySelector('.bib__byline');
        return {
            el, place,
            letter: el.dataset.letter || '',
            note: el.querySelector('.bib__work p')?.textContent || '',
            title: el.querySelector('h2').textContent.trim(),
            byline: date.textContent.trim(),
            medium: el.dataset.medium || 'unknown',
            cited: Number(el.dataset.cited || 0),
            year: yearOf(date.querySelector('span')?.textContent || ''),
        };
    });

    const orders = {
        '': (a, b) => a.place - b.place,
        cited: (a, b) => b.cited - a.cited || a.place - b.place,
        // Undated ones last, whichever way round.
        newest: (a, b) => (b.year ?? -Infinity) - (a.year ?? -Infinity) || a.place - b.place,
        oldest: (a, b) => (a.year ?? Infinity) - (b.year ?? Infinity) || a.place - b.place,
    };
    let order = '';

    // ---- Letters ------------------------------------------------------------
    const bar = document.getElementById('sources-letters');
    const letters = new Map();
    for (const link of bar?.querySelectorAll('a[data-letter]') || []) {
        const letter = link.dataset.letter;
        letters.set(letter,link);
        link.addEventListener('click', event => {
            if (event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return;
            event.preventDefault();
            if (link.hasAttribute('href')) jump(letter);
        });
    }

    function showLetters() {
        if (!bar) return;
        const first = new Map();
        for (const row of rows) {
            if (!row.el.hidden && !first.has(row.letter)) first.set(row.letter,row.el.querySelector('h2').id);
        }
        letters.forEach((link,letter) => {
            if (first.has(letter)) {
                link.href = '#' + first.get(letter);
                link.removeAttribute('aria-disabled');
            } else {
                link.removeAttribute('href');
                link.setAttribute('aria-disabled','true');
            }
        });
        // Only the A–Z order has letters to jump to, and only a long list needs them.
        bar.hidden = Boolean(sort.value) || first.size < 4;
        mark();
    }

    let pendingJump;
    function jump(letter) {
        pendingJump?.abort();
        const row = rows.find((r) => r.letter === letter && !r.el.hidden);
        if (!row) return;
        // Rows off screen have an estimated height, and on a phone the site's bar
        // slides in or out: hold the row in place until both have settled, or
        // until the reader scrolls.
        const off = () => row.el.getBoundingClientRect().top - bar.getBoundingClientRect().bottom - 8;
        const end = performance.now() + 500;
        const holdEvents = new AbortController();
        pendingJump = holdEvents;
        const stop = () => holdEvents.abort();
        row.el.querySelector('h2 a').focus({ preventScroll: true });
        for (const event of ['wheel', 'touchstart', 'keydown', 'pointerdown', 'focusin']) {
            window.addEventListener(event, stop, { passive: true, signal: holdEvents.signal });
        }
        (function hold() {
            if (holdEvents.signal.aborted) return;
            const top = off();
            if (Math.abs(top) > 1) window.scrollBy({ top, behavior: 'instant' });
            if (performance.now() < end) requestAnimationFrame(hold);
            else { stop(); mark(); }
        })();
    }

    let current = null;
    function mark() {
        if (!bar || bar.hidden) return;
        const box = bar.getBoundingClientRect();
        const at = document.elementFromPoint(box.left + box.width / 2, box.bottom + 24)?.closest('.bib');
        const link = at ? letters.get(at.dataset.letter) : null;
        if (link === current) return;
        current?.removeAttribute('aria-current');
        link?.setAttribute('aria-current', 'true');
        current = link || null;
        if (link) {
            const b = link.getBoundingClientRect();
            if (b.left < box.left || b.right > box.right) bar.scrollLeft += b.left - box.left - box.width / 2;
        }
    }
    let due = 0;
    window.addEventListener('scroll', () => {
        if (!due) due = requestAnimationFrame(() => { due = 0; mark(); });
    }, { passive: true });

    function apply() {
        // Never anchor to a row which has moved or disappeared under a filter.
        pendingJump?.abort();
        const onlyCited = cited.checked;
        let visible = 0;
        for (const row of rows) {
            const show = (!field || field.matches(row.title, row.byline, row.note)) &&
                (!medium.value || row.medium === medium.value) && (!onlyCited || row.cited > 0);
            if (row.el.hidden === show) row.el.hidden = !show;
            if (show) visible++;
        }
        if (sort.value !== order) {
            order = sort.value;
            list.append(...[...rows].sort(orders[order] || orders['']).map((r) => r.el));
        }
        if (count) count.textContent = visible === rows.length ? String(rows.length) : `${visible} / ${rows.length}`;
        none.hidden = visible > 0;
        root.querySelector('.bibliography__status [data-reset]').hidden =
            !(medium.value || sort.value || onlyCited || field?.term());
        showLetters();
    }

    function remember() {
        const url = new URL(location.href);
        const set = (key, value) => (value ? url.searchParams.set(key, value) : url.searchParams.delete(key));
        set('type', medium.value);
        set('sort', sort.value);
        set('cited', cited.checked ? '1' : '');
        if (url.href !== location.href) history.replaceState(history.state, '', url);
    }

    const start = new URLSearchParams(location.search);
    const pick = (select, value) => { if ([...select.options].some((o) => o.value === value)) select.value = value; };
    pick(medium, start.get('type') || '');
    pick(sort, start.get('sort') || '');
    cited.checked = start.get('cited') === '1';

    const field = window.wohFilter?.(search, { root, onChange: apply });
    [medium, sort, cited].forEach((el) => el.addEventListener('change', () => {
        apply();
        remember();
    }));
    root.querySelectorAll('[data-reset]').forEach((button) => button.addEventListener('click', () => {
        medium.value = '';
        sort.value = '';
        cited.checked = false;
        search.value = '';
        search.dispatchEvent(new Event('input'));
        search.focus({ preventScroll: true });
        remember();
    }));
    if (field) field.start(); else apply();

    // The title always opens the canonical page. Preview lazily imports the
    // record's text and links into this row. The full record remains reachable
    // when offline or when an entry has no description or cited-by list.
    async function toggle(row, button) {
        const open = button.getAttribute('aria-expanded') !== 'true';
        button.setAttribute('aria-expanded', String(open));
        let body = row.querySelector('.bib__body');
        if (body) { body.hidden = !open; return; }
        const link = row.querySelector('h2 a');
        body = document.createElement('div');
        body.id = 'preview-' + link.parentElement.id;
        body.className = 'bib__body';
        button.setAttribute('aria-controls', body.id);
        body.setAttribute('aria-busy', 'true');
        const more = link.cloneNode(false);
        more.className = 'bib__open';
        more.textContent = root.dataset.openLabel;
        body.append(more);
        row.append(body);
        try {
            const response = await fetch(link.href);
            if (!response.ok) return;
            const doc = new DOMParser().parseFromString(await response.text(), 'text/html');
            for (const part of doc.querySelectorAll('.record__text, .record__cited, .record__visit')) {
                part.querySelectorAll('[id]').forEach((el) => el.removeAttribute('id'));
                // The row title is already an h2 in this context.
                for (const h of part.querySelectorAll('h2,h3,h4,h5')) {
                    const next = document.createElement('h' + (Number(h.localName.slice(1)) + 1));
                    next.append(...h.childNodes);
                    h.replaceWith(next);
                }
                more.before(document.importNode(part, true));
            }
        } catch {
            // The ordinary link works even if the preview was unavailable.
        } finally {
            body.removeAttribute('aria-busy');
        }
    }

    list.addEventListener('click', (event) => {
        const row = event.target.closest('.bib');
        if (!row || event.target.closest('a,.bib__body') || getSelection()?.toString()) return;
        toggle(row, row.querySelector('.bib__preview'));
    });
})();
