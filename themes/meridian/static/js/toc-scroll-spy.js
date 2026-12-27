// A single, server-rendered outline doubles as the desktop margin and phone
// chapter menu. Native disclosure and fragment navigation also work offline.
(() => {
    'use strict';
    const reading = document.querySelector('[data-reading]');
    if (!reading) return;
    const rail = reading.querySelector('.reading__rail');
    const contents = rail.querySelector('.reading__contents');
    const tools = rail.querySelector('.reading__meta');
    const compact = matchMedia('(max-width: 67.5rem)');
    const panels = [contents, tools].filter(Boolean);

    function switchLayout() {
        // The shared name makes the closed menus mutually exclusive even
        // before this script loads. At full width both sides are usable.
        for (const panel of panels) {
            if (compact.matches) panel.setAttribute('name', 'reading-panel');
            else panel.removeAttribute('name');
            panel.open = !compact.matches;
        }
    }
    switchLayout();
    compact.addEventListener('change', switchLayout);

    // A reader can reach either summary at the very bottom of the screen.
    // Bring its popup into view without moving an already visible menu.
    for (const panel of panels) {
        panel.addEventListener('toggle', () => {
            if (!compact.matches || !panel.open) return;
            const menu = panel.querySelector(':scope > nav, :scope > .reading__tools');
            menu?.scrollIntoView({block: 'nearest', inline: 'nearest'});
        });
    }

    const dismiss = () => {
        if (!compact.matches) return;
        for (const panel of panels) panel.open = false;
    };
    document.addEventListener('click', event => {
        if (event.target.closest('[data-action="metadata"]')) {
            tools.open = true;
            tools.querySelector('summary').focus({preventScroll: true});
        } else if (!rail.contains(event.target)) dismiss();
    });
    document.addEventListener('keydown', event => {
        if (event.key !== 'Escape' || !compact.matches) return;
        const panel = panels.find(el => el.open);
        if (!panel) return;
        dismiss();
        panel.querySelector('summary').focus({preventScroll: true});
    });
    // Tabbing to another control closes a compact menu. WebKit can focus
    // <main tabindex="-1"> between touchstart and the click on a link inside
    // the menu. Hiding that link on ancestor focus loses the entire tap.
    document.addEventListener('focusin', event => {
        if (!rail.contains(event.target) && !event.target.contains(rail)) dismiss();
    });

    if (!contents) return;
    const where = contents.querySelector('.reading__where');
    const nav = contents.querySelector('nav');
    const activeClass = reading.dataset.reading + '__toc-link--active';
    const links = [...nav.querySelectorAll('a[href^="#"]')].map(link => ({
        link, heading: document.getElementById(link.getAttribute('href').slice(1)),
    })).filter(item => item.heading);
    if (!links.length) return;

    let active;
    let line;
    function revealActive() {
        if (!active || !contents.open) return;
        const panel = compact.matches ? nav :
            reading.classList.contains('reading--feature') ? contents : rail;
        if (panel.scrollHeight <= panel.clientHeight) return;
        const rect = active.link.getBoundingClientRect();
        const view = panel.getBoundingClientRect();
        // Scroll just the margin. scrollIntoView would also move the document.
        if (rect.top < view.top || rect.bottom > view.bottom) {
            panel.scrollTop += rect.top - view.top - (view.height - rect.height) / 2;
        }
    }
    function track() {
        // The anchor clearance includes the sticky mast and compact control.
        // A binary search keeps this inexpensive on the longest wiki pages.
        let low = 0, high = links.length;
        while (low < high) {
            const mid = (low + high) >> 1;
            if (links[mid].heading.getBoundingClientRect().top <= line) low = mid + 1;
            else high = mid;
        }
        const next = links[low - 1];
        if (next === active) return;
        if (active) {
            active.link.classList.remove(activeClass);
            active.link.removeAttribute('aria-current');
        }
        active = next;
        where.textContent = active?.link.textContent.trim() || '';
        if (!active) return;
        active.link.classList.add(activeClass);
        active.link.setAttribute('aria-current', 'location');
        if (!compact.matches && !rail.matches(':focus-within, :hover')) revealActive();
    }
    function measure() {
        // Fragment navigation adds the document's scroll padding and the
        // target heading's own scroll margin. Allow for pixel rounding.
        const padding = parseFloat(getComputedStyle(document.documentElement).scrollPaddingBlockStart) || 0;
        const margin = parseFloat(getComputedStyle(links[0].heading).scrollMarginBlockStart) || 0;
        line = padding + margin + 2;
        track();
    }
    nav.addEventListener('click', event => {
        const link = event.target.closest('a[href^="#"]');
        if (!link || event.defaultPrevented || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
        const heading = document.getElementById(link.getAttribute('href').slice(1));
        if (!heading) return;
        // Preserve the browser's history, focus order and Back behavior.
        if (!heading.hasAttribute('tabindex')) heading.tabIndex = -1;
        dismiss();
        heading.focus({preventScroll: true});
    });
    contents.addEventListener('toggle', () => {
        if (contents.open) requestAnimationFrame(revealActive);
    });
    document.addEventListener('woh:reading-progress', track);
    window.addEventListener('resize', measure, {passive: true});
    window.addEventListener('pageshow', measure);
    measure();
})();
