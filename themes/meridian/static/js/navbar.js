// Keep the same DOM for keyboard, touch and desktop. The disclosures are
// ordinary groups of links, so normal tab order and modifier-clicks work.
window.WheelOfHeaven = window.WheelOfHeaven || { navbar: {}, search: {}, ui: {} };
(() => {
    const mast = document.querySelector('.mast');
    const toggle = mast.querySelector('.mast__toggle');
    const nav = mast.querySelector('.mast__nav');
    const narrow = window.matchMedia('(max-width: 74rem)');
    const hover = window.matchMedia('(any-hover: hover)');
    let compact = narrow.matches;
    let preview, hoverTimer;
    let groups = [...document.querySelectorAll('.m-drop')];
    const isOpen = () => toggle.getAttribute('aria-expanded') === 'true';
    function setMenu(open, restore = false) {
        toggle.setAttribute('aria-expanded', String(open));
        if (!open) groups.forEach(g => { if (nav.contains(g)) g.open = false; });
        if (restore) toggle.focus({preventScroll: true});
    }
    function cancelHover() {
        clearTimeout(hoverTimer);
        preview = null;
    }
    function dismissPreview() {
        if (preview) preview.open = false;
        cancelHover();
    }
    function closeOthers(keep) {
        cancelHover();
        groups.forEach(group => {
            if (group !== keep && group.open) group.open = false;
        });
    }
    const close = () => { closeOthers(null); setMenu(false); };
    // A resting mouse can preview a disclosure. Click, touch and keyboard
    // keep their native toggle behavior. A deliberate opening takes priority
    // over hovering elsewhere, especially when focus is inside the panel.
    for (const group of mast.querySelectorAll('.m-drop')) {
        group.addEventListener('pointerenter', event => {
            if (compact || event.pointerType !== 'mouse' || event.buttons || !hover.matches) return;
            clearTimeout(hoverTimer);
            if (group.open || groups.some(g => g.open && g !== preview)) return;
            hoverTimer = setTimeout(() => {
                if (!group.matches(':hover')) return;
                closeOthers(group);
                preview = group;
                group.open = true;
            }, 100);
        });
        group.addEventListener('pointerleave', event => {
            if (event.pointerType !== 'mouse') return;
            clearTimeout(hoverTimer);
            // Allow travel across the gap and diagonally to the far column.
            if (preview) hoverTimer = setTimeout(dismissPreview, 185);
        });
        group.addEventListener('pointerdown', () => clearTimeout(hoverTimer));
    }
    window.addEventListener('blur', dismissPreview);
    toggle.addEventListener('click', () => {
        closeOthers(null);
        setMenu(!isOpen());
        if (isOpen()) nav.querySelector('a')?.focus({preventScroll: true});
    });
    // Only the visible part of the notices above the sticky header
    // consumes panel space. No synchronous layout reads on long books.
    let noticeHeight = 0, inset = 0;
    function fitPanels(y) {
        const next = Math.max(0, Math.ceil(noticeHeight - Math.max(y, 0)));
        if (next === inset) return;
        inset = next;
        mast.style.setProperty('--notice-inset', inset + 'px');
    }
    if ('ResizeObserver' in window) {
        const observer = new ResizeObserver(entries => {
            for (const {target, contentRect} of entries) {
                if (target === toggle) {
                    // Text zoom can switch layouts without a viewport resize.
                    const next = contentRect.width > 0;
                    if (next !== compact) { compact = next; close(); }
                } else {
                    noticeHeight = contentRect.height;
                    fitPanels(window.scrollY);
                }
            }
        });
        observer.observe(toggle);
        const notices = document.querySelector('[data-notification-stack]');
        if (notices) observer.observe(notices);
    } else narrow.addEventListener('change', event => {
        compact = event.matches;
        close();
    });
    // A large notice can leave room for less than one row in landscape.
    // Only an explicit opening can move it out of the way.
    mast.addEventListener('click', event => {
        if (inset && innerHeight - inset < 240 &&
            event.target.closest('.m-icon[aria-expanded=true], .m-drop:not([open]) > summary')) {
            window.scrollTo({top: noticeHeight, behavior: 'instant'});
        }
    });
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
        if (preview) {
            // Hover never moved focus, so leave it with the reader.
            dismissPreview();
            e.preventDefault();
            return;
        }
        cancelHover();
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
    function onScroll() {
        const y = window.scrollY;
        if (noticeHeight) fitPanels(y);
        mast.classList.toggle('mast--scrolled', y > 8);
        // A little travel in either direction keeps the wordmark from
        // repeatedly folding and unfolding on small trackpad adjustments.
        if (y > 88 || y <= 8) mast.classList.toggle('mast--reading', y > 88);
    }
    window.addEventListener('pageshow', onScroll);
    window.addEventListener('scroll', onScroll, {passive: true});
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
