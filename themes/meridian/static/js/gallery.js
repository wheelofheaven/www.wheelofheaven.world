// Gallery URLs use ?show=<category>&q=<terms>#<image>. The image identifier
// is independent of the interface language, as are older film bookmarks.
(() => {
    'use strict';
    const root = document.querySelector('[data-gallery]');
    if (!root) return;

    const lang = document.documentElement.lang;
    const forward = document.documentElement.dir === 'rtl' ? -1 : 1;
    const number = new Intl.NumberFormat(lang);
    const plural = new Intl.PluralRules(lang);
    const chips = [...root.querySelectorAll('.gallery__chip')];
    const search = root.querySelector('input[type="search"]');
    const count = root.querySelector('.gallery__matches');
    const matches = JSON.parse(count.dataset.matches);
    const normalize = text => text.toLocaleLowerCase(lang).normalize('NFD')
        .replace(/[\u0300-\u036f\u0591-\u05bd\u05bf\u05c1\u05c2\u05c4\u05c5\u05c7]/g, '')
        .normalize('NFC').trim();

    // The same captions and publication links are readable without scripts.
    const names = new Map();
    const items = [...root.querySelectorAll('.gallery__item')].map(row => {
        const tile = row.querySelector('.gallery__tile');
        const alt = tile.querySelector('img').alt;
        const caption = row.querySelector('.gallery__caption').textContent;
        const sources = [...row.querySelectorAll('.gallery__publication')];
        const text = normalize([alt, caption, tile.dataset.name, ...sources.map(link => link.textContent)].join(' '));
        const item = {row, tile, alt, caption, sources, text};
        names.set(tile.dataset.name, item);
        if (tile.dataset.alias) names.set(tile.dataset.alias, item);
        tile.setAttribute('aria-haspopup', 'dialog');
        return item;
    });
    let category = 'all';
    let visible = [];

    function applyFilter(cat) {
        category = cat;
        const words = normalize(search.value).split(/\s+/).filter(Boolean);
        visible = items.filter(({row, text}) => {
            row.hidden = (cat !== 'all' && row.dataset.category !== cat) ||
                !words.every(word => text.includes(word));
            return !row.hidden;
        });
        const total = visible.length;
        const pattern = matches[plural.select(total)] || matches.other;
        count.textContent = total ? pattern.replace('{count}', number.format(total)) : count.dataset.empty;
        count.classList.toggle('visually-hidden', !!total && !words.length);
        for (const chip of chips) {
            const active = chip.dataset.filter === cat;
            chip.classList.toggle('is-active', active);
            chip.setAttribute('aria-pressed', String(active));
        }
    }

    function updateFilter(cat) {
        applyFilter(cat);
        const url = new URL(location.href);
        const query = search.value.trim();
        if (cat === 'all') url.searchParams.delete('show');
        else url.searchParams.set('show', cat);
        if (query) url.searchParams.set('q', query);
        else url.searchParams.delete('q');
        history.replaceState(history.state, '', url);
    }

    search.addEventListener('input', () => updateFilter(category));
    for (const chip of chips) {
        chip.addEventListener('click', () => updateFilter(chip.dataset.filter));
    }

    const viewer = document.getElementById('galleryLightbox');
    const avif = document.getElementById('galleryLbAvif');
    const webp = document.getElementById('galleryLbWebp');
    const image = document.getElementById('galleryLbImg');
    const picture = image.parentElement;
    const panel = viewer.querySelector('.gallery__lightbox-panel');
    const title = document.getElementById('galleryLbTitle');
    const used = document.getElementById('galleryLbUsed');
    const links = used.querySelector('.gallery__lightbox-used-links');
    const position = document.getElementById('galleryLbCount');
    const closeButton = viewer.querySelector('.gallery__lightbox-close');
    const steps = [...viewer.querySelectorAll('[data-lb-step]')];
    for (const button of steps) {
        button.setAttribute('aria-keyshortcuts', Number(button.dataset.lbStep) === forward ? 'ArrowRight' : 'ArrowLeft');
    }

    // Move the viewer out of the article so the rest of the page can be inert.
    document.body.append(viewer);
    const behind = [];
    let current;
    let hiding;
    let pushed = false;

    function show(item) {
        current = item;
        const {tile, caption, alt, sources} = item;
        viewer.classList.add('is-loading');
        panel.scrollTop = 0;
        // Keep the selected image visible while its full resolution file
        // loads. A shared address should not require a separate thumbnail.
        const preview = tile.querySelector('img');
        const cached = preview.complete && preview.naturalWidth && preview.currentSrc;
        picture.style.backgroundImage = cached ? 'url(' + JSON.stringify(cached) + ')' : '';
        picture.classList.toggle('is-film', item.row.dataset.category === 'cinematic');
        // Film stills use their original JPEG without an AVIF or WebP source.
        if (tile.dataset.full) avif.srcset = tile.dataset.full;
        else avif.removeAttribute('srcset');
        if (tile.dataset.fullWebp) webp.srcset = tile.dataset.fullWebp;
        else webp.removeAttribute('srcset');
        image.alt = alt;
        image.src = tile.href;
        if (image.complete && image.naturalWidth) loaded();
        title.textContent = caption || alt;
        const onPublication = links.contains(document.activeElement);
        links.replaceChildren(...sources.map(source => source.cloneNode(true)));
        used.hidden = !sources.length;
        if (onPublication) (links.firstElementChild || closeButton).focus({preventScroll: true});
        const index = visible.indexOf(item);
        const total = visible.length;
        position.textContent = position.dataset.position
            .replace('{index}', number.format(index + 1))
            .replace('{count}', number.format(total));
        for (const button of steps) button.hidden = total < 2;
        if (total < 2 || navigator.connection?.saveData) return;
        for (const offset of total === 2 ? [1] : [-1, 1]) {
            const neighbour = visible[(index + offset + total) % total].tile;
            new Image().src = neighbour.dataset.full || neighbour.href;
        }
    }

    function loaded() {
        viewer.classList.remove('is-loading');
        picture.style.backgroundImage = '';
    }

    function open(item) {
        // A translated publication title can change search results. Give a
        // shared image priority over a query which would otherwise hide it.
        if (item.row.hidden) {
            search.value = '';
            updateFilter(category === item.row.dataset.category ? category : 'all');
        }
        show(item);
        if (behind.length) return;
        clearTimeout(hiding);
        viewer.hidden = false;
        viewer.inert = false;
        document.body.classList.add('gallery-lightbox-open');
        for (const el of document.body.children) {
            if (el === viewer || el.inert || /^(SCRIPT|STYLE|LINK)$/.test(el.tagName)) continue;
            el.inert = true;
            behind.push(el);
        }
        closeButton.focus({preventScroll: true});
        requestAnimationFrame(() => {
            if (behind.length) viewer.classList.add('is-open');
        });
    }

    function hide() {
        if (!behind.length) return;
        viewer.classList.remove('is-open');
        viewer.inert = true;
        document.body.classList.remove('gallery-lightbox-open');
        for (const el of behind) el.inert = false;
        behind.length = 0;
        if (matchMedia('(prefers-reduced-motion: reduce)').matches) viewer.hidden = true;
        else hiding = setTimeout(() => { viewer.hidden = true; }, 200);
        // Return to the last image shown, including after stepping a long way.
        const target = current.row.hidden ? search : current.tile;
        target.focus({preventScroll: true});
        const box = target.getBoundingClientRect();
        if (box.top < 80 || box.bottom > innerHeight) target.scrollIntoView({block: 'center'});
    }

    function close() {
        if (pushed) history.back();
        else {
            history.replaceState(history.state, '', location.pathname + location.search);
            hide();
        }
    }

    function address(item) {
        return location.pathname + location.search + '#' + encodeURIComponent(item.tile.dataset.name);
    }

    function step(by) {
        if (visible.length < 2) return;
        show(visible[(visible.indexOf(current) + by + visible.length) % visible.length]);
        history.replaceState(history.state, '', address(current));
    }

    for (const item of items) {
        item.tile.addEventListener('click', event => {
            if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return;
            event.preventDefault();
            history.pushState({gallery: true}, '', address(item));
            pushed = true;
            open(item);
        });
    }

    function restore() {
        const params = new URLSearchParams(location.search);
        const wanted = params.get('show');
        search.value = params.get('q') || '';
        applyFilter(chips.some(chip => chip.dataset.filter === wanted) ? wanted : 'all');
        let item;
        try { item = names.get(decodeURIComponent(location.hash.slice(1))); }
        catch { /* A malformed fragment should never hide the collection. */ }
        pushed = !!(item && history.state?.gallery);
        if (item) open(item);
        else hide();
    }

    window.addEventListener('popstate', restore);
    image.addEventListener('load', loaded);
    image.addEventListener('error', loaded);
    viewer.addEventListener('click', event => {
        if (event.target.closest('[data-lb-close]')) close();
        const button = event.target.closest('[data-lb-step]');
        if (button) step(Number(button.dataset.lbStep));
    });
    document.addEventListener('keydown', event => {
        if (!behind.length || event.altKey || event.ctrlKey || event.metaKey) return;
        if (event.key === 'Escape') {
            event.preventDefault();
            close();
        } else if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') {
            event.preventDefault();
            step(event.key === 'ArrowRight' ? forward : -forward);
        } else if (event.key === 'Tab') {
            const stops = [...viewer.querySelectorAll('button:not([hidden]), a[href]')];
            const index = stops.indexOf(document.activeElement);
            event.preventDefault();
            stops[(index + (event.shiftKey ? -1 : 1) + stops.length) % stops.length].focus();
        }
    });

    // Swipes follow the reading direction. Leave zoom, caption scrolling and
    // pinch gestures to the browser.
    let from;
    viewer.addEventListener('touchstart', event => {
        const touch = event.touches[0];
        const zoomed = window.visualViewport?.scale > 1.05;
        from = event.touches.length === 1 && !zoomed && !event.target.closest('figcaption') ?
            {x: touch.clientX, y: touch.clientY} : null;
    }, {passive: true});
    viewer.addEventListener('touchcancel', () => { from = null; }, {passive: true});
    viewer.addEventListener('touchend', event => {
        if (!from || event.touches.length) return;
        const dx = event.changedTouches[0].clientX - from.x;
        const dy = event.changedTouches[0].clientY - from.y;
        from = null;
        if (Math.abs(dx) > 50 && Math.abs(dx) > 1.5 * Math.abs(dy)) step(dx < 0 ? forward : -forward);
        else if (dy > 90 && dy > 1.5 * Math.abs(dx)) close();
    }, {passive: true});

    restore();
    root.querySelector('.gallery__tools').hidden = false;
})();
