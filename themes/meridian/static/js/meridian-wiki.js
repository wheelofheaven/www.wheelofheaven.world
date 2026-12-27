// Every entry has an ordinary link before enhancement. Keep the user's
// query, grouping and topic in the address, including #category-… bookmarks.
(() => {
    const root = document.querySelector('.lexicon');
    const input = root.querySelector('#wiki-search');
    const grouping = root.querySelector('#wiki-group-by');
    const topics = root.querySelector('.lexicon__topics');
    const narrow = matchMedia('(max-width: 52rem)');
    const onSize = () => { topics.open = !narrow.matches; };
    onSize();
    narrow.addEventListener('change', onSize);
    const filters = [...topics.querySelectorAll('nav > a')];
    const choices = [...root.querySelectorAll('[data-layout-choice]')];
    const letters = root.querySelector('.lexicon__letters');
    const jumps = new Map([...letters.querySelectorAll('a')].map(link=>[link.textContent,link]));
    const list = root.querySelector('#wiki-articles');
    const groups = root.querySelector('#wiki-groups');
    const clear = root.querySelector('[data-reset]');
    const random = root.querySelector('#wiki-random');
    const empty = root.querySelector('#wiki-no-results');
    const language = document.documentElement.lang;
    const collator = new Intl.Collator(language, {numeric:true, sensitivity:'base'});
    const month = new Intl.DateTimeFormat(language, {month:'long', year:'numeric', timeZone:'UTC'});
    const entries = Array.from(groups.querySelectorAll('article'), node => ({
        node, topic:node.dataset.topic, date:node.dataset.pass, initial:node.dataset.initial,
        title:node.querySelector('bdi').textContent, tag:node.querySelector('.lexicon__tag').textContent,
        names:node.querySelector('.lexicon__names bdi')?.textContent, summary:node.querySelector('p')?.textContent
    }));
    const summaries = root.querySelector('#wiki-summaries');
    let visible = entries;
    let active = '';
    let mode;
    let sections;

    function configure(view, order) {
        list.dataset.view = view === 'grid' ? 'grid' : 'list';
        for (const choice of choices) {
            choice.setAttribute('aria-pressed', String(choice.dataset.layoutChoice === list.dataset.view));
        }
        grouping.value = ['alpha','date','topics'].includes(order) ? order : 'alpha';
        if (mode === grouping.value) return;
        mode = grouping.value;
        list.dataset.mode = mode;
        const byDate = mode === 'date';
        const byTopic = mode === 'topics';
        const buckets = new Map();
        for (const entry of entries) {
            const key = byDate ? entry.date : byTopic ? entry.tag : entry.initial;
            if (!buckets.has(key)) buckets.set(key, []);
            buckets.get(key).push(entry);
        }
        sections = [];
        const fragment = document.createDocumentFragment();
        // Keep the server's phonetic ordering. Re-sorting by the first
        // printed character would undo the Japanese and Chinese indexes.
        const keys = [...buckets.keys()];
        if (byDate) keys.sort((a,b)=>b.localeCompare(a));
        if (byTopic) keys.sort(collator.compare);
        for (const key of keys) {
            const matches = buckets.get(key);
            if (byDate || byTopic) matches.sort((a,b)=>collator.compare(a.title,b.title));
            const block = document.createElement('section');
            block.className = 'lexicon__group';
            const title = document.createElement('h2');
            title.dir = 'auto';
            title.textContent = byDate ? (/^\d{4}-(0[1-9]|1[0-2])$/.test(key) ? month.format(new Date(key+'-01T00:00:00Z')) : list.dataset.older) : key;
            const items = document.createElement('div');
            items.append(...matches.map(e => e.node));
            block.append(title,items);
            fragment.append(block);
            const jump = mode === 'alpha' ? jumps.get(key) : null;
            if (jump) block.id = 'letter-' + key;
            sections.push({matches, block, jump});
        }
        groups.replaceChildren(fragment);
        letters.hidden = mode !== 'alpha';
    }
    const field = window.wohFilter(input,{root, count:root.querySelector('#wiki-count'), onChange:apply});
    function apply() {
        visible = entries.filter(entry => {
            const show = (!active || entry.topic === active) && field.matches(entry.title, entry.names, entry.summary, entry.tag);
            entry.node.hidden = !show;
            return show;
        });
        let available = 0;
        for (const {matches,block,jump} of sections) {
            block.hidden = !matches.some(e => !e.node.hidden);
            if (jump) jump.hidden = block.hidden;
            if (!block.hidden) available++;
        }
        for (const filter of filters) {
            if ((filter.dataset.topic || '') === active) filter.setAttribute('aria-current','true');
            else filter.removeAttribute('aria-current');
        }
        if (active) {
            const label = filters.find(a => a.dataset.topic === active)?.querySelector('span');
            topics.querySelector('summary').firstChild.textContent = label?.textContent || topics.dataset.all;
        } else topics.querySelector('summary').firstChild.textContent = topics.dataset.all;
        field.report(visible.length,entries.length);
        random.disabled = !visible.length;
        empty.hidden = !!visible.length;
        clear.hidden = !(active || field.term());
        letters.hidden = mode !== 'alpha' || available < 2;
    }
    function write() {
        const url = new URL(location.href);
        for (const [key,value] of [['group',mode === 'alpha' ? '' : mode],['view',list.dataset.view === 'grid' ? 'grid' : ''],['topic',active],['summary',summaries.checked ? '1' : '']]) {
            if (value) url.searchParams.set(key,value);
            else url.searchParams.delete(key);
        }
        if (url.hash.startsWith('#category-') || url.hash.startsWith('#letter-')) url.hash = '';
        history.replaceState(history.state,'',url);
        reflectEditions();
    }
    function reflectEditions() {
        for (const link of document.querySelectorAll('[data-edition-link]')) {
            link.hash = active ? 'category-' + active : '';
        }
    }
    function select(topic, jump) {
        active = filters.some(a => a.dataset.topic === topic) ? topic : '';
        if (narrow.matches) topics.open = false;
        apply();
        reflectEditions();
        if (jump) {
            const bar = root.querySelector('#wiki-filter');
            bar.tabIndex = -1;
            bar.focus({preventScroll:true});
            bar.scrollIntoView({block:'start'});
        }
    }
    function fromAddress() {
        const url = new URL(location.href);
        summaries.checked = url.searchParams.get('summary') === '1';
        list.toggleAttribute('data-compact', !summaries.checked);
        configure(url.searchParams.get('view'),url.hash.startsWith('#letter-') ? 'alpha' : url.searchParams.get('group'));
        const category = url.hash.startsWith('#category-') && url.hash.slice(10);
        select(category || url.searchParams.get('topic') || '', !!category);
        if (category && active) {
            // A hash handed to another edition must still open the desired
            // topic. Consume the fragment before native scroll (a collapsed
            // topic list has no anchor on mobile). Keep the filter in the URL.
            write();
            requestAnimationFrame(() => root.querySelector('#wiki-filter').scrollIntoView({block:'start'}));
        }
        if (url.hash.startsWith('#letter-')) {
            try { document.getElementById(decodeURIComponent(url.hash.slice(1)))?.scrollIntoView({block:'start'}); }
            catch { /* Malformed external fragment. */ }
        }
    }
    topics.dataset.all = topics.querySelector('summary').firstChild.textContent;
    for (const link of filters) {
        link.addEventListener('click', event => {
            if (event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return;
            event.preventDefault();
            select(link.dataset.topic || '', narrow.matches || list.getBoundingClientRect().top < 0);
            write();
        });
    }
    summaries.addEventListener('change', () => {
        list.toggleAttribute('data-compact', !summaries.checked);
        write();
    });
    grouping.addEventListener('change', () => {
        configure(list.dataset.view, grouping.value);
        apply();
        write();
    });
    for (const button of choices) button.addEventListener('click', () => {
        configure(button.dataset.layoutChoice,mode);
        write();
    });
    random.addEventListener('click', () => {
        if (visible.length) location.assign(visible[Math.floor(Math.random() * visible.length)].node.querySelector('a').href);
    });
    clear.addEventListener('click', () => {
        input.value = '';
        active = '';
        field.clear();
        write();
    });
    window.addEventListener('hashchange',fromAddress);
    window.addEventListener('pageshow', e => { if (e.persisted) fromAddress(); });
    fromAddress();
    field.start();
    if (location.search && !location.hash && performance.getEntriesByType('navigation')[0]?.type === 'navigate') {
        requestAnimationFrame(() => root.querySelector('#wiki-filter').scrollIntoView({block:'start'}));
    }
})();
