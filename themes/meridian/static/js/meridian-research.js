// Topics and dataset indexes remain a complete list of links without JS.
(() => {
    'use strict';
    const root = document.querySelector('[data-directory]');
    if (root && window.wohFilter) {
        const input = root.querySelector('input[type="search"]');
        const reset = root.querySelector('.research__tools [data-filter-clear]');
        const count = root.querySelector('[data-result-count]');
        const empty = root.querySelector('.research__empty');
        const nav = root.querySelector('.research__nav');
        const compact = root.querySelector('[data-summaries]');
        const groups = [...root.querySelectorAll('.research__group')].map(section => {
            const heading = section.querySelector('h2');
            const link = nav.querySelector('a[href="#' + heading.id + '"]');
            const rows = [...section.querySelectorAll('li')].map(row => ({
                row, text: row.textContent.trim(),
            }));
            return { section, name: heading.textContent, link, rows };
        });
        const total = groups.reduce((n, group) => n + group.rows.length, 0);
        function filter() {
            let visible = 0;
            for (const group of groups) {
                let n = 0;
                for (const { row, text } of group.rows) {
                    const show = field.matches(text, group.name);
                    if (row.hidden === show) row.hidden = !show;
                    if (show) n++;
                }
                visible += n;
                group.section.hidden = !n;
                group.link.hidden = !n;
                group.link.querySelector('small').textContent = n;
            }
            count.textContent = visible === total ? String(total) : visible + ' / ' + total;
            nav.hidden = visible === 0;
            empty.hidden = visible > 0;
            reset.hidden = !input.value;
        }
        const field = window.wohFilter(input, { root, onChange: filter });
        field.start();
        if (compact) {
            const update = () => root.classList.toggle('research--compact', !compact.checked);
            compact.addEventListener('change', update);
            update();
        }
    }

    const copy = document.querySelector('[data-copy-citation]');
    if (!copy || !navigator.clipboard?.writeText) return;
    copy.hidden = false;
    const message = document.getElementById('citation-status');
    copy.addEventListener('click', async () => {
        const text = document.getElementById('citation-text');
        try {
            await navigator.clipboard.writeText(text.textContent.trim());
            message.textContent = 'Citation copied.';
        } catch {
            const selection = window.getSelection();
            if (selection) selection.selectAllChildren(text);
            message.textContent = 'Select the citation and copy it manually.';
        }
    });
})();
