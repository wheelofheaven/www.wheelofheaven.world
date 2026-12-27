// Keep the same DOM for keyboard, touch and desktop. The disclosures are
// ordinary groups of links, so normal tab order and modifier-clicks work.
window.WheelOfHeaven = window.WheelOfHeaven || { navbar: {}, search: {}, ui: {} };
(() => {
    const mast = document.querySelector('.mast');
    const toggle = mast.querySelector('.mast__toggle');
    const nav = mast.querySelector('.mast__nav');
    const narrow = window.matchMedia('(max-width: 74rem)');
    let groups = [...document.querySelectorAll('.m-drop')];
    const isOpen = () => toggle.getAttribute('aria-expanded') === 'true';
    function setMenu(open, restore = false) {
        toggle.setAttribute('aria-expanded', String(open));
        if (!open) groups.forEach(g => { if (nav.contains(g)) g.open = false; });
        if (restore) toggle.focus({preventScroll: true});
    }
    function closeOthers(keep) {
        groups.forEach(group => {
            if (group !== keep && group.open) group.open = false;
        });
    }
    const close = () => { closeOthers(null); setMenu(false); };
    toggle.addEventListener('click', () => {
        closeOthers(null);
        setMenu(!isOpen());
        if (isOpen()) nav.querySelector('a')?.focus({preventScroll: true});
    });
    // Match both viewport changes and rem-based container changes.
    if ('ResizeObserver' in window) {
        // Use the observer's geometry. Reading offsetWidth here forces
        // layout of the whole document while long books are still parsing.
        let compact = narrow.matches;
        new ResizeObserver(([entry]) => {
            const next = entry.contentRect.width > 0;
            if (next !== compact) { compact = next; close(); }
        }).observe(toggle);
    } else narrow.addEventListener('change', close);
    document.addEventListener('click', e => {
        const group = e.target.closest('.m-drop');
        closeOthers(group);
        if (isOpen() && !e.target.closest('.mast__nav, .mast__toggle')) setMenu(false);
        if (e.target.closest('[data-toggle-reading-list]') && isOpen()) setMenu(false, true);
    });
    document.addEventListener('focusin', e => {
        // On touch, WebKit briefly focuses a tabindex=-1 ancestor
        // (e.g. the footer) before the link receives its click. The
        // click handler still closes all menus on an actual outside tap.
        if (groups.some(group => group.open && e.target.contains(group))) return;
        closeOthers(e.target.closest('.m-drop'));
        if (isOpen() && !nav.contains(e.target) && !toggle.contains(e.target)) setMenu(false);
    });
    document.addEventListener('keydown', e => {
        if (e.key !== 'Escape') return;
        const open = groups.find(group => group.open);
        if (open) {
            open.open = false;
            open.querySelector('summary').focus({preventScroll: true});
            e.preventDefault();
        } else if (isOpen()) {
            setMenu(false, true);
            e.preventDefault();
        }
    });
    document.addEventListener('woh:search-open', close);
    window.addEventListener('pageshow', event => { if (event.persisted) close(); });
    const hairline = () => mast.classList.toggle('mast--scrolled', scrollY > 8);
    window.addEventListener('pageshow', hairline);
    window.addEventListener('scroll', hairline, {passive: true});
    document.addEventListener('click', event => {
        if (event.target.closest('[data-theme-switch]')) {
            const html = document.documentElement;
            const mode = html.dataset.theme === 'light' ? 'dark' : 'light';
            html.dataset.theme = mode;
            try { localStorage.setItem('theme', mode); } catch { /* Private browsing. */ }
        }
    });
    // The Latin identifier is stable across translated book editions.
    function syncEditionLinks() {
        // Once enhanced, a book owns its deep links, including glossary
        // entries and manuscript addresses. This async bundle can arrive
        // after the reader, especially on a warm navigation in WebKit.
        if (document.querySelector('.library-book--enhanced')) return;
        const passage = /^#(?:c\d+p\d+(?:-[\w-]+)?|v\d+|index|method-in-practice|how-to-read|premise|labels|verse|against|next)$/.test(location.hash);
        document.querySelectorAll('[data-edition-link]').forEach(link => {
            link.hash = passage ? location.hash : '';
        });
    }
    syncEditionLinks();
    window.addEventListener('hashchange', syncEditionLinks);
    toggle.disabled = false;
    const search = document.getElementById('site-search-input');
    mast.querySelector('[data-search-toggle]').disabled = false;
    document.addEventListener('click', event => {
        const button = event.target.closest('[data-search-toggle]');
        if (button) {
            if (button.dataset.flash === 'to-top') return;
            window.WheelOfHeaven.search.opener = button;
            search.focus({preventScroll: true});
        }
    });

    function completeNavigation() {
        groups = [...document.querySelectorAll('.m-drop')];
        syncEditionLinks();
        const toc = document.querySelector('#toc-heading, #book-toc-heading');
        const skip = document.querySelector('[data-skip-target="toc"]');
        if (skip && toc) {
            if (!toc.matches('summary,button,a[href]')) toc.tabIndex = -1;
            skip.href = '#' + toc.id;
            skip.hidden = false;
        }

        // Leave the shelves unfolded without JavaScript. After the initial
        // viewport choice, preserve the reader's choices until a resize.
        const phone = matchMedia('(max-width: 48rem)');
        const shelves = document.querySelectorAll('.endpaper__shelf');
        function layOut() {
            shelves.forEach(shelf => { shelf.open = !phone.matches; });
        }
        phone.addEventListener('change', layOut);
        layOut();
    }
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', completeNavigation);
    else completeNavigation();
})();
