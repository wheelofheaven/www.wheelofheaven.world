// A link remains a normal link. Pointer users can move onto the note,
// keyboard users can dismiss it, and touch can follow the first tap.
(() => {
    'use strict';
    const tip = document.getElementById('glossaryTooltip');
    if (!tip) return;

    const main = tip.closest('main');
    const term = document.getElementById('glossaryTerm');
    const description = document.getElementById('glossaryDefinition');
    const mast = document.querySelector('.mast');
    const locale = document.documentElement.lang;
    const prefix = locale === 'en' ? '' : '/' + locale;
    const indexes = new Map();
    const skip = '.related-content, .breadcrumbs, .reading__contents, .m-popup, nav, .wiki-section, .research__orbit, .directory__list';
    let owner, pending, leaving, frame, originalTitle;

    function lookup(url) {
        if (!indexes.has(url)) {
            // One request per edition on the first intentional interaction.
            // Let a later visit retry if the user has just come back online.
            indexes.set(url, fetch(url).then(response => response.ok ? response.json() : null)
                .catch(() => null).then(rows => {
                    if (!rows) indexes.delete(url);
                    return rows;
                }));
        }
        return indexes.get(url);
    }

    function hide() {
        clearTimeout(pending);
        clearTimeout(leaving);
        cancelAnimationFrame(frame);
        tip.hidden = true;
        if (!owner) return;
        const ids = (owner.getAttribute('aria-describedby') || '').split(/\s+/)
            .filter(id => id && id !== tip.id);
        if (ids.length) owner.setAttribute('aria-describedby', ids.join(' '));
        else owner.removeAttribute('aria-describedby');
        if (originalTitle === null) owner.removeAttribute('title');
        else owner.title = originalTitle;
        owner = null;
    }

    function place() {
        if (!owner || tip.hidden) return;
        const box = owner.getBoundingClientRect();
        const inset = 12;
        const width = document.documentElement.clientWidth;
        const top = Math.max(0, mast?.getBoundingClientRect().bottom || 0);
        if (!box.width || box.bottom <= top || box.top >= innerHeight) return hide();
        const w = tip.offsetWidth, h = tip.offsetHeight;
        const maxY = innerHeight - h - inset;
        let x = Math.max(inset, Math.min(width - w - inset, box.left + (box.width - w) / 2));
        let y = box.bottom + inset;
        if (y > maxY) {
            y = box.top - h - inset;
            if (y < top + inset) {
                // At large text sizes a side placement can still fit.
                if (maxY < top + inset) return hide();
                if (box.right + w + 2 * inset <= width) x = box.right + inset;
                else if (box.left >= w + 2 * inset) x = box.left - w - inset;
                else return hide();
                y = Math.max(top + inset, Math.min(maxY, box.top));
            }
        }
        tip.style.left = Math.round(x) + 'px';
        tip.style.top = Math.round(y) + 'px';
    }

    function request(link, delay) {
        if (link === owner) { clearTimeout(leaving); return; }
        if (!link || link.closest(skip) || link.origin !== location.origin ||
            link.pathname === location.pathname || !link.pathname.includes('/wiki/')) return;
        const shared = prefix && link.pathname.startsWith('/wiki/');
        if (!shared && !link.pathname.startsWith(prefix + '/wiki/')) return;
        const path = link.pathname.slice(shared ? 1 : prefix.length + 1).replace(/\/$/, '');
        if (!/^wiki\/[^/]+$/.test(path)) return;
        hide();
        owner = link;
        // An empty title also suppresses a native tip inherited from
        // an enclosing speaker group while this preview is visible.
        originalTitle = link.getAttribute('title');
        link.title = '';
        pending = setTimeout(async () => {
            const rows = await lookup(shared ? tip.dataset.english : tip.dataset.index);
            if (owner !== link) return;
            if (!rows?.[path] || !link.isConnected) return hide();
            [term.textContent, description.textContent] = rows[path];
            for (const node of [term, description]) {
                node.lang = shared ? 'en' : locale;
                node.dir = 'auto';
            }
            const ids = (link.getAttribute('aria-describedby') || '').trim();
            link.setAttribute('aria-describedby', ids ? ids + ' ' + tip.id : tip.id);
            tip.hidden = false;
            place();
        }, delay);
    }

    function leave() {
        clearTimeout(leaving);
        if (owner?.matches(':focus-visible')) return;
        if (tip.hidden) hide(); // Cancel a brief pass over a link.
        else leaving = setTimeout(hide, 200);
    }
    function move() {
        if (tip.hidden) return;
        cancelAnimationFrame(frame);
        frame = requestAnimationFrame(place);
    }
    main.addEventListener('pointerover', event => {
        if (event.pointerType === 'touch' || owner?.matches(':focus-visible')) return;
        if (tip.contains(event.target)) { clearTimeout(leaving); return; }
        request(event.target.closest('a[href]'), 180);
    });
    main.addEventListener('pointerout', event => {
        if (owner?.contains(event.target) && !owner.contains(event.relatedTarget)) leave();
    });
    tip.addEventListener('pointerleave', leave);
    main.addEventListener('focusin', event => {
        const link = event.target.closest('a[href]');
        if (link?.matches(':focus-visible')) request(link, 0);
    });
    main.addEventListener('focusout', event => { if (event.target === owner) hide(); });
    document.addEventListener('keydown', event => {
        if (event.key !== 'Escape' || !owner) return;
        if (!tip.hidden) {
            event.preventDefault();
            event.stopPropagation();
        }
        hide();
    }, true);
    window.addEventListener('scroll', move, {passive: true});
    window.addEventListener('resize', move, {passive: true});
    window.addEventListener('pagehide', hide);
})();
