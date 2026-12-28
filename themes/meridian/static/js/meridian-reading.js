// Enhancements confined to a single long-form document.
(() => {
    'use strict';
    const reading = document.querySelector('[data-reading]');
    if (!reading) return;

    // Opening a citation near the bottom of the viewport can leave the
    // formats off screen. Align the summary below both sticky bars once on
    // opening, so moving between copy buttons does not hide the first row.
    const cite = reading.querySelector('details.cite');
    cite?.addEventListener('toggle', () => {
        if (cite.open && cite.getBoundingClientRect().bottom > window.innerHeight) {
            cite.querySelector('summary').scrollIntoView({block: 'start'});
        }
    });

    const expand = reading.querySelector('.reading__expand');
    if (expand) {
        const lede = document.getElementById(expand.getAttribute('aria-controls'));
        const compact = matchMedia('(max-width: 36rem)');
        const measure = () => {
            if (expand.getAttribute('aria-expanded') !== 'false') return;
            expand.hidden = false;
            if (compact.matches) return;
            // Engines disagree on scrollHeight for a line clamp. Measure
            // both layouts so exactly five lines need no button.
            const preview = lede.offsetHeight;
            lede.classList.add('is-measuring');
            expand.hidden = lede.offsetHeight <= preview;
            lede.classList.remove('is-measuring');
        };
        expand.addEventListener('click', () => {
            const wasExpanded = expand.getAttribute('aria-expanded') === 'true';
            expand.setAttribute('aria-expanded', String(!wasExpanded));
            if (wasExpanded) {
                measure();
                (lede.offsetHeight ? lede : expand).scrollIntoView({block: 'nearest'});
            }
        });
        compact.addEventListener('change', measure);
        document.fonts?.ready.then(measure);
        if ('ResizeObserver' in window) new ResizeObserver(measure).observe(lede);
        else {
            window.addEventListener('resize', measure);
            measure();
        }
    }

    // A first tap previews the note. Only following its link should
    // unfold the list, including on a return visit or a direct URL.
    const notes = reading.querySelector('[data-notes-fold]');
    if (notes) {
        function revealNote(hash) {
            if (!/^#fn-\d+$/.test(hash)) return;
            const row = document.getElementById(hash.slice(1));
            if (!row || !notes.contains(row)) return;
            notes.open = true;
            return row;
        }
        window.addEventListener('click', event => {
            if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
            revealNote(event.target.closest('a')?.getAttribute('href'));
        });
        const followNote = () => revealNote(location.hash)?.scrollIntoView();
        window.addEventListener('hashchange', followNote);
        followNote();
        let wasOpen;
        window.addEventListener('beforeprint', () => {
            wasOpen = notes.open;
            notes.open = true;
        });
        window.addEventListener('afterprint', () => { notes.open = wasOpen; });
    }

    const search = reading.querySelector('[data-filter-references]');
    if (search) {
        const filter = search.closest('.reading__filter');
        const status = filter.querySelector('[data-count]');
        const lang = document.documentElement.lang;
        // Ignore Latin accents and Hebrew points without stripping combining
        // letters from other scripts (notably voiced Japanese kana).
        const normalize = text => text.toLocaleLowerCase(lang).normalize('NFD')
            .replace(/[\u0300-\u036f\u0591-\u05bd\u05bf\u05c1\u05c2\u05c4\u05c5\u05c7]/g, '')
            .normalize('NFC').trim();
        const rows = [...reading.querySelectorAll('.reading__ref')].map(row => {
            const text = [...row.querySelectorAll('.reading__work, .reading__credit, .reading__date, .reading__locator, p')]
                .map(el => el.textContent).join(' ');
            return {row, text: normalize(row.value + ' ' + text)};
        });

        function apply() {
            const words = normalize(search.value).split(/\s+/);
            let count = 0;
            for (const {row, text} of rows) {
                row.hidden = !words.every(word => text.includes(word));
                if (!row.hidden) count++;
            }
            status.textContent = String(count);
        }
        function reveal(hash) {
            if (!hash?.match(/^#(?:ref|src)-/)) return;
            let id;
            try { id = decodeURIComponent(hash.slice(1)); } catch { return; }
            const row = document.getElementById(id);
            if (!row?.hidden) return;
            search.value = '';
            apply();
            return row;
        }
        // A click can be handled before native fragment navigation. History
        // traversal can only be handled after the hash has changed.
        document.addEventListener('click', event => {
            if (!event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey) {
                reveal(event.target.closest('a')?.getAttribute('href'));
            }
        }, true);
        window.addEventListener('hashchange', () => reveal(location.hash)?.scrollIntoView());
        window.addEventListener('pageshow', () => {
            apply();
            reveal(location.hash)?.scrollIntoView();
        });
        search.addEventListener('input', apply);
        filter.hidden = false;
    }

    function resume() {
        const progress = window.PageProgress;
        const slot = reading.querySelector('[data-reading-resume]');
        if (!slot || !progress) return;
        const record = progress.getAll().find(item => item.path === progress.currentPath());
        if (!record?.anchor || record.lang !== document.documentElement.lang) return;
        const heading = document.getElementById(record.anchor);
        if (!heading || !reading.contains(heading) || !heading.matches('h2, h3')) return;
        const link = slot.querySelector('a');
        link.href = '#' + heading.id;
        link.textContent = heading.textContent.trim();
        slot.querySelector('button').addEventListener('click', () => {
            progress.remove(record.path);
            slot.hidden = true;
        });
        link.addEventListener('click', event => {
            if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
            // Focus the reading before hiding the link. This also closes
            // Page details on a phone, leaving the heading unobscured.
            if (!heading.hasAttribute('tabindex')) heading.tabIndex = -1;
            heading.focus({preventScroll:true});
            slot.hidden = true;
        });
        slot.hidden = location.hash === link.hash;
    }
    if (!window.PageProgress && document.readyState !== 'complete') document.addEventListener('DOMContentLoaded', resume);
    else resume();
})();
