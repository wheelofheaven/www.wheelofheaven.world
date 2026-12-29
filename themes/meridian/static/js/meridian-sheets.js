// The full sheet owns every passage. This view reuses its scripts, witness
// notes, reading aids, transliterations and translations without fetching data.
(() => {
    'use strict';
    const root = document.querySelector('.pair');
    if (!root) return;
    const rows = new Map();
    const fields = [...root.querySelectorAll('select')];
    const columns = [...root.querySelectorAll('.pair__texts > div')];
    const english = root.querySelector('#pair-english');
    const copy = root.querySelector('#pair-copy');
    const manual = root.querySelector('#pair-url');
    const status = root.querySelector('#pair-status');
    for (const row of document.querySelectorAll('.sheet__passage[data-ref]')) {
        const ref = row.dataset.ref;
        const link = row.querySelector('.sheet__passage-label');
        const text = row.querySelector('.sheet__text');
        if (!link || !text || !ref || rows.has(ref)) continue;
        const label = link.textContent.trim().replace(/ \([^)]+\)|: Manu and the Flood/g, '');
        rows.set(ref, { label, link, text, id: row.id });
        for (const field of fields) field.add(new Option(label, ref));
    }
    if (rows.size < 2) return;
    const valid = pair => pair.length === 2 && pair[0] !== pair[1] && pair.every(ref => rows.has(ref));
    const defaults = (root.dataset.default || '').split(',');
    let pair;
    let translate;
    let timer;

    function address() {
        const url = new URL(location.href);
        url.searchParams.set('pair', pair.join(','));
        if (translate) url.searchParams.set('english', '1');
        else url.searchParams.delete('english');
        url.hash = 'compare';
        return url;
    }

    function draw(update = true) {
        clearTimeout(timer);
        manual.hidden = true;
        copy.textContent = 'Copy link';
        english.setAttribute('aria-pressed', String(translate));
        pair.forEach((ref, i) => {
            const { label, link, text, id } = rows.get(ref);
            const col = columns[i];
            fields[i].value = ref;
            col.querySelector('.pair__name').textContent = label;
            col.querySelector('bdi').textContent = ref;
            const lines = col.querySelector('.pair__lines');
            // Only copy the text layers. The original passage keeps its unique id.
            lines.replaceChildren(...Array.from(text.children, node => node.cloneNode(true)));
            const translation = lines.querySelector('.sheet__translation');
            if (translation) translation.hidden = !translate;
            const note = col.querySelector('.pair__note');
            const book = col.querySelector('.pair__book');
            note.href = '#' + id;
            book.href = link.href;
            note.setAttribute('aria-label', 'In the sheet, ' + label);
            book.setAttribute('aria-label', 'In the Library, ' + label);
        });
        if (update) {
            history.replaceState(history.state, '', address());
            status.textContent = pair.map(ref => rows.get(ref).label).join(' and ') +
                (translate ? ', with English translation.' : ', original readings.');
        }
    }

    function restore() {
        const params = new URLSearchParams(location.search);
        const requested = (params.get('pair') || '').split(',');
        pair = valid(requested) ? requested : valid(defaults) ? [...defaults] : [...rows.keys()].slice(0, 2);
        translate = params.get('english') === '1';
        draw(false);
    }

    function swap() {
        pair.reverse();
        draw();
    }
    fields.forEach((field, i) => field.addEventListener('change', () => {
        // Choosing the opposite side's reading swaps them instead of duplicating it.
        if (field.value === pair[1 - i]) return swap();
        pair[i] = field.value;
        draw();
    }));
    root.querySelector('#pair-swap').addEventListener('click', swap);
    english.addEventListener('click', () => {
        translate = !translate;
        draw();
    });
    copy.addEventListener('click', async () => {
        const url = address();
        // Share only the comparison, never unrelated query parameters.
        for (const key of [...url.searchParams.keys()]) {
            if (key !== 'pair' && key !== 'english') url.searchParams.delete(key);
        }
        try {
            await navigator.clipboard.writeText(url.href);
            status.textContent = 'Comparison link copied.';
            copy.textContent = 'Copied';
            clearTimeout(timer);
            timer = setTimeout(() => { copy.textContent = 'Copy link'; }, 1800);
        } catch {
            status.textContent = 'Select and copy the comparison link.';
            manual.value = url.href;
            manual.hidden = false;
            manual.select();
        }
    });
    addEventListener('popstate', restore);
    restore();
    root.hidden = false;
})();
