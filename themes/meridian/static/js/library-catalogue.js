// All links belong to the document. Filters, reading views and saved URLs
// are enhancements of the same set of server-rendered catalogue records.
(() => {
    'use strict';
    const root = document.querySelector('[data-catalogue]');
    if (!root || !window.wohFilter) return;

    const find = (selector) => root.querySelector(selector);
    const input = find('#library-search');
    const tradition = find('#library-tradition-filter');
    const edition = find('#library-status-filter');
    const sort = find('#library-sort');
    const curated = find('#library-curation-toggle');
    const audio = find('#library-audioplay-toggle');
    const audioLanguages = find('#library-audio-languages');
    const random = find('#random-book-btn');
    const count = find('#library-count bdi');
    const area = find('#library-books');
    const list = find('#library-rows');
    const grouped = find('#library-by-tradition');
    const overview = find('.catalogue__families');
    const expand = find('#library-expand-toggle');
    const gridButton = find('#library-grid');
    const listButton = find('#library-list');
    const clear = find('.catalogue__filtered [data-clear-all]');
    const more = find('#library-more');
    const showAll = find('#library-all');
    const empty = find('#library-no-results');
    const archive = find('#catalogue');
    const suggestions = find('#library-suggestions');
    const choose = find('.catalogue__choose');
    const adjust = find('.catalogue__adjust');
    const page = 24;
    const params = new URLSearchParams(location.search);
    const books = [...list.querySelectorAll('[data-book]')].map((row) => ({
        row,
        title: row.querySelector('.catalogue__work').textContent.trim(),
        terms: [row.dataset.book, row.dataset.book.replace(/-/g, ' '), row.dataset.search, row.textContent].join(' '),
    }));
    const collator = new Intl.Collator(document.documentElement.lang, {numeric: true, sensitivity: 'base'});
    const alpha = [...books].sort((a, b) => collator.compare(a.title, b.title));
    const groups = new Map();
    let limit = Math.min(books.length, Math.max(page, parseInt(params.get('limit'), 10) || page));
    let ready = false;
    let order = '';
    let matches = [];
    let printState;

    const validChoice = (select, value) => {
        select.value = value || '';
        if (select.selectedIndex < 0) select.value = '';
    };
    validChoice(tradition, params.get('tradition'));
    validChoice(edition, params.get('status'));
    validChoice(sort, params.get('sort'));
    curated.checked = params.get('woh') === '1';
    audio.checked = params.get('audio') === '1';

    function filters(open) {
        adjust.setAttribute('aria-expanded', String(open));
    }
    // A saved filter must be visible when a reader comes back to it.
    filters(!!(tradition.value || edition.value || sort.value || curated.checked ||
        audio.checked || params.get('view') === 'grid'));
    adjust.addEventListener('click', () => filters(adjust.getAttribute('aria-expanded') !== 'true'));
    adjust.hidden = false;

    if (choose) {
        const panels = [...choose.querySelectorAll('button')].map(button => ({
            button, panel: document.getElementById(button.getAttribute('aria-controls')),
        }));
        function show(active) {
            for (const {button, panel} of panels) {
                button.setAttribute('aria-pressed', String(panel === active));
                panel.hidden = panel !== active;
            }
        }
        function revealTarget() {
            const target = document.getElementById(location.hash.slice(1));
            const match = target && panels.find(item => item.panel.contains(target));
            if (!match) return;
            if (suggestions.hidden) reset();
            show(match.panel);
            target.scrollIntoView({block: 'start'});
        }
        for (const {button, panel} of panels) button.addEventListener('click', () => show(panel));
        choose.hidden = false;
        show(panels[0].panel);
        window.addEventListener('hashchange', revealTarget);
        window.addEventListener('load', revealTarget, {once: true});
    }

    function reflectURL() {
        const url = new URL(location.href);
        const state = {
            q: input.value.trim(), tradition: tradition.value, status: edition.value,
            sort: sort.value, woh: curated.checked ? '1' : '', audio: audio.checked ? '1' : '',
            view: area.dataset.view === 'grid' ? 'grid' : '', limit: limit > page ? String(limit) : '',
        };
        Object.entries(state).forEach(([key, value]) => {
            if (value) url.searchParams.set(key, value);
            else url.searchParams.delete(key);
        });
        if (ready && url.hash.startsWith('#tradition-') && url.hash !== '#tradition-coming-soon' &&
            url.hash !== '#tradition-' + tradition.value) url.hash = '';
        if (ready && suggestions.hidden && url.hash && suggestions.contains(document.getElementById(url.hash.slice(1)))) {
            url.hash = '';
        }
        if (url.href !== location.href) {
            try { history.replaceState(history.state, '', url); } catch { /* local file or rate limit */ }
        }
    }

    // In the grouped view each tradition remembers the open state chosen by
    // the reader. Filtering can reveal results without replacing that choice.
    function makeGroups() {
        for (const option of tradition.options) {
            if (!option.value) continue;
            const panel = document.createElement('details');
            const summary = document.createElement('summary');
            const title = document.createElement('span');
            const size = document.createElement('bdi');
            const rows = document.createElement('div');
            const key = 'woh.library.group.' + option.value;
            panel.className = 'catalogue__group';
            title.textContent = option.textContent;
            summary.append(title, size);
            rows.className = 'catalogue__list';
            panel.append(summary, rows);
            grouped.append(panel);
            const group = {panel, size, rows, visible: 0, open: true};
            try { group.open = localStorage.getItem(key) !== 'closed'; } catch { /* private mode */ }
            panel.addEventListener('toggle', () => {
                if (printState) return;
                if (group.open !== panel.open && !filtered()) {
                    group.open = panel.open;
                    try { localStorage.setItem(key, panel.open ? 'open' : 'closed'); } catch { /* private mode */ }
                }
                updateExpand();
            });
            groups.set(option.value, group);
        }
    }

    function updateExpand() {
        const open = [...groups.values()].every(({panel}) => panel.hidden || panel.open);
        expand.textContent = open ? expand.dataset.close : expand.dataset.open;
        expand.setAttribute('aria-expanded', String(open));
        return open;
    }

    function filtered() {
        return !!(input.value.trim() || tradition.value || edition.value || curated.checked || audio.checked);
    }

    const field = window.wohFilter(input, {root, onChange: () => {
        if (input.value !== initialQuery) limit = page;
        initialQuery = input.value;
        render();
    }});
    let initialQuery = params.get('q') || '';

    function render() {
        const byTradition = sort.value === 'group';
        const rows = sort.value === 'az' ? alpha : sort.value === 'za' ? [...alpha].reverse() : books;
        if (order !== sort.value) {
            if (byTradition) {
                if (!groups.size) makeGroups();
                for (const {row} of books) groups.get(row.dataset.tradition).rows.append(row);
            } else {
                list.replaceChildren(...rows.map(({row}) => row));
            }
            order = sort.value;
        }
        list.hidden = byTradition;
        grouped.hidden = !byTradition;
        groups.forEach(group => { group.visible = 0; });
        matches = [];
        for (const {row, terms} of rows) {
            const facet = row.dataset;
            const match = (!tradition.value || facet.tradition === tradition.value) &&
                (!edition.value || facet.status === edition.value) &&
                (!curated.checked || row.hasAttribute('data-preferred')) &&
                (!audio.checked || row.hasAttribute('data-audioplay')) && field.matches(terms);
            if (match) matches.push(row);
            if (match && byTradition) groups.get(facet.tradition).visible++;
            row.hidden = !match || (!byTradition && matches.length > limit);
        }
        if (byTradition) {
            for (const {panel, visible, size, open} of groups.values()) {
                panel.hidden = !visible;
                panel.open = filtered() || open;
                size.textContent = visible;
            }
            updateExpand();
        }

        const total = matches.length;
        count.textContent = byTradition || limit >= total ? String(total) : limit + ' / ' + total;
        random.disabled = total === 0;
        if (audioLanguages) audioLanguages.hidden = !audio.checked;
        clear.hidden = !filtered() && !sort.value;
        suggestions.hidden = !clear.hidden;
        empty.hidden = total > 0;
        expand.hidden = !byTradition || total === 0;
        more.hidden = showAll.hidden = byTradition || limit >= total;
        if (!more.hidden) more.textContent = archive.dataset.showMore.replace('{count}', Math.min(page, total - limit));
        reflectURL();
    }

    function reset() {
        input.value = tradition.value = edition.value = sort.value = '';
        curated.checked = audio.checked = false;
        limit = page;
        input.dispatchEvent(new Event('input'));
    }

    function selectView(view) {
        area.dataset.view = view;
        gridButton.setAttribute('aria-pressed', String(view === 'grid'));
        listButton.setAttribute('aria-pressed', String(view === 'list'));
    }

    function showMore(all) {
        const next = matches[limit];
        limit = all ? matches.length : limit + page;
        render();
        next?.focus({preventScroll: true});
    }

    function goToTradition() {
        if (!location.hash.startsWith('#tradition-')) return;
        const key = location.hash.slice('#tradition-'.length);
        if (key === 'coming-soon') {
            const plans = find('#tradition-coming-soon');
            if (plans) plans.open = true;
            return;
        }
        if (![...tradition.options].some(option => option.value === key)) return;
        overview.open = false;
        // A new shelf starts unfiltered. A restored shelf URL already
        // carries the reader's search, sorting and pagination choices.
        if (ready) {
            input.value = edition.value = sort.value = '';
            audio.checked = curated.checked = false;
            limit = page;
        }
        if (ready || tradition.value !== key) {
            tradition.value = key;
            input.dispatchEvent(new Event('input'));
        }
        filters(true);
        tradition.focus({preventScroll: true});
        archive.scrollIntoView({block: 'start'});
    }

    [tradition, edition, sort, curated, audio].forEach(node => node.addEventListener('change', () => {
        limit = page;
        render();
    }));
    root.querySelectorAll('[data-clear-all]').forEach(button => button.addEventListener('click', () => {
        reset();
        input.focus();
    }));
    random.addEventListener('click', () => {
        const book = matches[Math.floor(Math.random() * matches.length)];
        if (book) location.assign(book.href);
    });
    gridButton.addEventListener('click', () => { selectView('grid'); reflectURL(); });
    listButton.addEventListener('click', () => { selectView('list'); reflectURL(); });
    expand.addEventListener('click', () => {
        const close = updateExpand();
        for (const {panel} of groups.values()) if (!panel.hidden) panel.open = !close;
        updateExpand();
    });
    more.addEventListener('click', () => showMore(false));
    showAll.addEventListener('click', () => showMore(true));

    // Print the entire filtered set, even if only the first page has
    // been viewed. Never persist a temporary expansion or change the URL.
    window.addEventListener('beforeprint', () => {
        if (printState) return;
        const rows = matches.filter(row => row.hidden);
        const panels = [...groups.values()].map(group => group.panel)
            .filter(panel => !grouped.hidden && !panel.hidden && !panel.open);
        printState = { rows, panels, label: count.textContent };
        for (const row of rows) row.hidden = false;
        for (const panel of panels) panel.open = true;
        count.textContent = String(matches.length);
    });
    window.addEventListener('afterprint', () => {
        if (!printState) return;
        for (const row of printState.rows) row.hidden = true;
        for (const panel of printState.panels) panel.open = false;
        count.textContent = printState.label;
        printState = null;
    });

    window.addEventListener('hashchange', goToTradition);
    overview.addEventListener('click', event => {
        const link = event.target.closest('[data-collection]');
        if (link && link.hash === location.hash) {
            event.preventDefault();
            goToTradition();
        }
    });
    selectView(params.get('view') === 'grid' ? 'grid' : 'list');
    field.start();
    goToTradition();
    ready = true;
})();
