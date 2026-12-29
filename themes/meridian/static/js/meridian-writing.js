/* Filter the publication archive without losing the section's deep links.
   The DOM order doubles as the canonical newest-first chronology. */
(() => {
    'use strict';
    const root = document.querySelector('[data-writing]');
    if (!root) return;
    const list = root.querySelector('.writing__list');
    const query = root.querySelector('[data-writing-search]');
    const selects = Object.fromEntries(Array.from(root.querySelectorAll('select'), el => [el.name, el]));
    const reset = root.querySelector('[data-reset]');
    const count = root.querySelector('[data-count]');
    const summaries = root.querySelector('[data-summaries]');
    const empty = root.querySelector('[data-empty]');
    const lead = root.querySelector('[data-lead]');
    const url = new URL(location.href);
    const params = url.searchParams;
    const lang = document.documentElement.lang;
    const normalize = text => text.toLocaleLowerCase(lang).normalize('NFD')
        .replace(/[\u0300-\u036f\u0591-\u05bd\u05bf\u05c1\u05c2\u05c4\u05c5\u05c7]/g, '').normalize('NFC').trim();
    const collate = new Intl.Collator(lang, { numeric: true, sensitivity: 'base' });
    const entries = Array.from(list.children, row => ({
        row,
        title: row.querySelector('.writing__name bdi').textContent,
        text: normalize([...row.querySelectorAll('.writing__name bdi, .writing__label, .writing__summary, time')]
            .map(el => el.textContent).join(' ')),
    }));

    // Series follow the publication slug across languages. Keep them
    // independent of the reader's free-text query and sort order.
    const series = root.querySelector('.writing__series [role="group"]');
    const choices = [...root.querySelectorAll('[data-series]')];
    const belongs = (row, key) => row.dataset.path.startsWith('/news/' + key + '-');
    let selected = '';
    if (series) {
        for (const choice of choices) {
            const key = choice.dataset.series;
            if (key && !entries.some(({row}) => belongs(row, key))) {
                choice.hidden = true;
                continue;
            }
            if (params.get('series') === key) selected = key;
            choice.addEventListener('click', () => {
                selected = key;
                selectFilter();
            });
        }
        series.hidden = !choices.some(choice => choice.dataset.series && !choice.hidden);
    }

    for (const [name, field] of Object.entries(selects)) {
        const desired = (name === 'kind' && params.get('type') || params.get(name) || '').trim();
        field.value = [...field.options].find(o => normalize(o.value) === normalize(desired))?.value || '';
    }

    // Derive links from the current edition's published rows, only using a
    // saved heading if it belongs to the target language. This also covers
    // English-only originals in non-English archives.
    const resume = root.querySelector('[data-resume]');
    const savedList = resume.querySelector('ul');
    const template = resume.querySelector('template');
    const index = new Map(entries.map(item => [item.row.dataset.path, item]));
    function showProgress() {
        const progress = window.PageProgress;
        if (!progress) return;
        const current = progress.getAll().filter(record =>
            index.has(record.path) && Date.now() - Date.parse(record.updatedAt) <= 90 * 86400000
        ).slice(0, 3);
        savedList.replaceChildren();
        for (const record of current) {
            const item = index.get(record.path);
            const source = item.row.querySelector('.writing__row');
            const part = template.content.cloneNode(true);
            const link = part.querySelector('a');
            const title = part.querySelector('bdi');
            const remove = part.querySelector('button');
            link.href = source.href;
            title.textContent = item.title;
            if (source.hreflang) {
                link.hreflang = source.hreflang;
                title.lang = source.hreflang;
                title.dir = 'ltr';
            }
            if (record.anchor && record.lang === (source.hreflang || lang)) link.hash = record.anchor;
            if (Number.isFinite(record.percent)) {
                part.querySelector('span').textContent = new Intl.NumberFormat(lang, { style: 'percent' }).format(record.percent / 100);
            }
            remove.setAttribute('aria-label', remove.getAttribute('aria-label') + ' · ' + item.title);
            remove.addEventListener('click', () => {
                progress.remove(record.path);
                (savedList.querySelector('button') || query).focus();
            });
            savedList.append(part);
        }
        resume.hidden = !current.length;
    }
    document.addEventListener('DOMContentLoaded', showProgress);
    document.addEventListener('woh:continue-changed', showProgress);
    window.addEventListener('storage', showProgress);
    window.addEventListener('pageshow', showProgress);

    let previousSort = '';
    function apply() {
        const kind = selects.kind?.value;
        const sort = selects.sort.value;
        const category = selects.category?.value;
        const year = selects.year?.value;
        const search = normalize(query.value);
        const words = search.split(/\s+/);
        let shown = 0;
        if (sort !== previousSort) {
            const ordered = [...entries];
            if (sort === 'old') ordered.reverse();
            if (sort === 'az') ordered.sort((a, b) => collate.compare(a.title, b.title));
            list.replaceChildren(...ordered.map(item => item.row));
            previousSort = sort;
        }
        for (const { row, text } of entries) {
            const data = row.dataset;
            row.hidden = Boolean((kind && kind !== data.kind && kind !== data.type) ||
                (selected && !belongs(row, selected)) ||
                (category && category !== data.category) || (year && year !== data.year) ||
                !words.every(word => text.includes(word)));
            if (!row.hidden) shown++;
        }
        if (selects.category) selects.category.disabled = kind === 'news';
        count.textContent = String(shown);
        empty.hidden = shown > 0;
        for (const choice of choices) choice.setAttribute('aria-pressed', String(choice.dataset.series === selected));
        reset.hidden = !(selected || search || kind || year || category || sort);
        list.classList.toggle('writing__list--expanded', summaries.checked);
    }

    function selectFilter() {
        if (series) {
            if (selected) params.set('series', selected);
            else params.delete('series');
        }
        if (selects.kind?.value === 'news' && selects.category) selects.category.value = '';
        for (const [name, field] of Object.entries(selects)) {
            params.delete(name);
            if (name === 'kind') params.delete('type');
            const key = name === 'kind' && ['explainer', 'comparison'].includes(field.value) ? 'type' : name;
            if (field.value) params.set(key, field.value);
        }
        try { history.replaceState(history.state, '', url.pathname + url.search + location.hash); }
        catch { /* Filtering works without history, too. */ }
        apply();
    }

    function clear() {
        selected = '';
        query.value = '';
        for (const field of Object.values(selects)) field.value = '';
        if (lead) lead.hidden = false;
        selectFilter();
        query.focus();
    }

    query.addEventListener('input', apply);
    Object.values(selects).forEach(field => field.addEventListener('change', selectFilter));
    reset.addEventListener('click', clear);
    summaries.addEventListener('change', apply);
    window.addEventListener('pageshow', apply);
    // A category/type link goes straight to the matching list. Keep the lead in
    // place during interactive search so the controls stay under the pointer.
    if (lead && Object.values(selects).some(field => field.value)) lead.hidden = true;
    if (selects.kind?.value === 'news' && selects.category) selects.category.value = '';
    apply();
})();
