// Read's complete index is rendered on the server. With scripting, start
// with one initial, search all initials, and preserve filters on Back.
(() => {
    const index = document.getElementById('index');
    if (!index) return;
    const query = index.querySelector('input');
    const kind = index.querySelector('select');
    const clear = index.querySelector('[data-reset]');
    const empty = index.querySelector('.directory__empty');
    const status = index.querySelector('[role=status] > bdi');
    const all = index.querySelector('[data-all]');
    // Match either kana script. Keep voicing and the original display text.
    const fold = value => value.normalize('NFKD')
        .replace(/[\u0300-\u036f\u0591-\u05bd\u05bf\u05c1\u05c2\u05c4\u05c5\u05c7'’‘]/g,'')
        .normalize('NFC').replace(/[ァ-ヶ]/g,c=>String.fromCharCode(c.charCodeAt(0)-0x60))
        .toLowerCase();
    const labels = [...index.querySelectorAll('[data-initial]')];
    const lists = labels.map(link => {
        const section = document.getElementById(link.hash.slice(1));
        const links = [...section.querySelectorAll('a')];
        return {link, section, links, initial:link.dataset.initial};
    });
    const texts = new WeakMap();
    const hits = (link, terms) => {
        if (kind.value && link.dataset.kind !== kind.value) return false;
        if (!terms.length) return true;
        if (!texts.has(link)) {
            // Keep edition codes, dates and exact source IDs searchable.
            const slug = link.getAttribute('href').split('/').at(-2);
            texts.set(link, fold([link.firstElementChild.textContent, link.dataset.alias, slug, slug.replace(/-/g, ' ')].join(' ')));
        }
        return terms.every(t => texts.get(link).includes(t));
    };
    const total = lists.reduce((n, group)=>n + group.links.length,0);
    let initial;
    function update() {
        const terms = fold(query.value.trim()).split(/\s+/).filter(Boolean);
        let count = 0, available = 0;
        for (const {section,link,links,initial:key} of lists) {
            const selected = key === initial;
            let size = 0;
            for (const entry of links) {
                const match = hits(entry, terms);
                if (entry.hidden === match) entry.hidden = !match;
                size += Number(match);
            }
            available += size;
            link.hidden = !size;
            if (selected) link.setAttribute('aria-current', 'true');
            else link.removeAttribute('aria-current');
            const show = (!initial || selected) && size > 0;
            section.hidden = !show;
            if (show) count += size;
        }
        if (!count && available && initial) {
            initial = '';
            update();
            return;
        }
        all.setAttribute('aria-pressed', String(!initial));
        all.hidden = !available;
        empty.hidden = count > 0;
        clear.hidden = !terms.length && !kind.value;
        status.textContent = count + ' / ' + total;
    }
    function write() {
        const url = new URL(location.href);
        const params = url.searchParams;
        for (const [key,value] of [['title',query.value.trim()],['type',kind.value],['letter',initial]]) {
            if (value) params.set(key, value);
            else params.delete(key);
        }
        if (!initial && !kind.value && !query.value) params.set('letter','*');
        url.hash = 'index';
        history.replaceState(history.state, '', url);
        updateEditionLinks();
    }
    function updateEditionLinks() {
        if (!location.hash.startsWith('#index')) return;
        document.querySelectorAll('[data-edition-link]').forEach(a => {
            const url = new URL(a.href);
            url.hash = 'index';
            for (const key of ['type','title']) {
                const value = new URLSearchParams(location.search).get(key);
                if (value) url.searchParams.set(key,value);
                else url.searchParams.delete(key);
            }
            a.href = url;
        });
    }
    function read() {
        const params = new URLSearchParams(location.search);
        query.value = params.get('title') || '';
        kind.value = params.get('type') || '';
        if (kind.selectedIndex < 0) kind.selectedIndex = 0;
        const requested = lists.find(group => group.link.hash === location.hash || group.initial === params.get('letter'));
        initial = requested?.initial ?? (kind.value || query.value || params.get('letter') === '*' ? '' : lists[0]?.initial);
        update();
        updateEditionLinks();
    }
    for (const group of lists) group.link.addEventListener('click', e => {
        if (e.metaKey || e.ctrlKey || e.altKey || e.shiftKey) return;
        e.preventDefault();
        initial = group.initial;
        update();
        write();
    });
    all.addEventListener('click', () => { initial = ''; update(); write(); });
    function filter() {
        initial = !kind.value && !query.value ? lists[0]?.initial : '';
        update();
        write();
    }
    clear.addEventListener('click', () => {
        kind.selectedIndex = 0;
        query.value = '';
        filter();
        query.focus({preventScroll:true});
    });
    empty.querySelector('button').addEventListener('click', () => window.wohSearchFor?.(query.value.trim()));
    query.addEventListener('input', filter);
    kind.addEventListener('change', filter);
    addEventListener('hashchange', () => {
        if (location.hash.startsWith('#index')) read();
    });
    addEventListener('pageshow', e => { if (e.persisted) read(); });
    read();
})();
