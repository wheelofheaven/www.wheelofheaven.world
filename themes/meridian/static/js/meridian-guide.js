// Guide navigation uses the same document-progress event as the reading
// margin. Anchors and the timed Start route also work before enhancement.
(() => {
    'use strict';
    const guide = document.querySelector('.guide');
    if (!guide) return;
    const compact = matchMedia('(max-width: 67.5rem)');
    const outline = guide.querySelector('.guide__outline');
    const bio = guide.querySelector('.author__card');
    const timed = outline?.classList.contains('guide__outline--timed');
    function layout() {
        if (outline) outline.open = timed || !compact.matches;
        if (bio) bio.open = !compact.matches;
    }
    layout();
    compact.addEventListener('change', layout);

    if (outline) {
        const links = [...outline.querySelectorAll('a[href^="#"]')].map(link => ({
            link, heading: document.getElementById(link.getAttribute('href').slice(1)),
        })).filter(entry => entry.heading);
        let previous;
        let line;
        function track() {
            let current;
            for (const entry of links) {
                if (entry.heading.closest('[hidden]')) continue;
                if (entry.heading.getBoundingClientRect().top > line) break;
                current = entry;
            }
            if (current === previous) return;
            previous?.link.removeAttribute('aria-current');
            current?.link.setAttribute('aria-current', 'location');
            previous = current;
        }
        function measure() {
            if (!links.length) return;
            const padding = parseFloat(getComputedStyle(document.documentElement).scrollPaddingBlockStart) || 0;
            const margin = parseFloat(getComputedStyle(links[0].heading).scrollMarginBlockStart) || 0;
            line = padding + margin + 2;
            track();
        }
        outline.addEventListener('click', event => {
            const link = event.target.closest('a[href^="#"]');
            if (!link || event.defaultPrevented || event.shiftKey || event.altKey || event.ctrlKey || event.metaKey) return;
            const heading = document.getElementById(link.getAttribute('href').slice(1));
            if (!heading || heading.closest('[hidden]')) return;
            if (compact.matches && !timed) outline.open = false;
            heading.tabIndex = -1;
            heading.focus({preventScroll: true});
        });
        outline.addEventListener('keydown', event => {
            if (event.key !== 'Escape' || !outline.open) return;
            outline.open = false;
            outline.querySelector('summary').focus();
        });
        document.addEventListener('woh:reading-progress', track);
        window.addEventListener('resize', measure, {passive: true});
        window.addEventListener('pageshow', measure);
        measure();
    }

    // Press boilerplate is ready for direct selection, even when the
    // clipboard API is unavailable or access was declined.
    const press = guide.querySelector('[data-copy-success]');
    if (!press) return;
    for (const button of press.querySelectorAll('.press-boilerplate__copy')) {
        const box = button.closest('.press-boilerplate');
        const heading = box.querySelector('h3');
        const original = button.textContent.trim();
        button.setAttribute('aria-label', original + ' · ' + heading.textContent.trim());
        const status = document.createElement('span');
        status.setAttribute('role', 'status');
        status.className = 'press-boilerplate__status';
        button.after(status);
        let timer;
        button.addEventListener('click', async () => {
            clearTimeout(timer);
            const paragraphs = [...box.querySelectorAll('p')];
            const text = paragraphs.map(p => p.textContent.trim()).join('\n\n');
            try {
                await navigator.clipboard.writeText(text);
                status.textContent = press.dataset.copySuccess;
            } catch {
                const range = document.createRange();
                range.setStartBefore(paragraphs[0]);
                range.setEndAfter(paragraphs[paragraphs.length - 1]);
                const selection = window.getSelection();
                selection.removeAllRanges();
                selection.addRange(range);
                status.textContent = press.dataset.copyFailure;
            }
            timer = setTimeout(() => { status.textContent = ''; }, 3200);
        });
    }
})();
