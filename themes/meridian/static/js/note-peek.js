// Hover or focus reveals a note in context. On a touchscreen, the first
// tap previews it and a second follows the ordinary, shareable fragment.
(() => {
    'use strict';
    const selector = '.wiki-cite__link, .wiki-cite__text, .wiki-footnote__link';
    const markers = document.querySelectorAll(selector);
    if (!markers.length) return;
    const reading = document.querySelector('[data-reading]');
    const canHover = matchMedia('(hover: hover) and (pointer: fine)');
    const small = matchMedia('(max-width: 600px)');
    const titles = new WeakMap();
    let note, current, timer, returning;

    function target(marker) {
        const href = marker.getAttribute('href');
        if (!href?.startsWith('#')) return null;
        try { return document.getElementById(decodeURIComponent(href.slice(1))); }
        catch { return null; }
    }

    // The static page already includes a unique address for every mention.
    // Point the primary arrow at the latest one, keeping each numbered
    // return link independent and normal browser history intact.
    function remember(marker) {
        const row = target(marker);
        const origin = marker.closest('[id^="citeref-"],[id^="fnref-"]');
        if (!row || !origin) return;
        const back = row.querySelector('a[class*="backlink"]');
        if (back) back.setAttribute('href', '#' + origin.id);
        row.querySelectorAll('.reading__return').forEach(link => {
            if (target(link) === origin) link.setAttribute('aria-current', 'location');
            else link.removeAttribute('aria-current');
        });
        row.tabIndex = -1;
    }

    function close(focus = false) {
        clearTimeout(timer);
        if (!current) return;
        const marker = current;
        current = null;
        note.classList.remove('claim-note--open');
        note.hidden = true;
        marker.removeAttribute('aria-describedby');
        if (focus) {
            returning = marker;
            marker.focus({preventScroll: true});
            returning = null;
        }
    }

    function mount() {
        note = document.createElement('div');
        note.className = 'claim-note claim-note--peek';
        note.id = 'note-peek';
        note.setAttribute('role', 'note');
        note.hidden = true;
        (document.querySelector('main') || document.body).append(note);
        note.addEventListener('pointerenter', () => clearTimeout(timer));
        note.addEventListener('pointerleave', () => {
            if (canHover.matches && !note.matches(':focus-within')) later(close);
        });
        note.addEventListener('click', event => {
            if (event.target.closest('.claim-note__close')) close(true);
            else if (event.target.closest('.claim-note__go')) {
                remember(current);
                close();
            }
        });
    }

    function later(fn) {
        clearTimeout(timer);
        timer = setTimeout(fn, 180);
    }

    function place(marker) {
        note.classList.toggle('claim-note--docked', small.matches);
        note.style.left = note.style.top = '';
        if (small.matches) return;
        const rect = marker.getBoundingClientRect();
        const width = note.offsetWidth;
        let top = rect.bottom + 8;
        if (top + note.offsetHeight > innerHeight - 16) top = Math.max(16, rect.top - note.offsetHeight - 8);
        note.style.left = Math.max(16, Math.min(rect.left + rect.width / 2 - width / 2, innerWidth - width - 16)) + 'px';
        note.style.top = top + 'px';
    }

    function open(marker) {
        clearTimeout(timer);
        if (current === marker) return true;
        const row = target(marker);
        const title = titles.get(marker);
        if (!row && !title) return false;
        if (!note) mount();
        close();

        const label = document.createElement('p');
        label.className = 'claim-note__label';
        label.textContent = marker.getAttribute('aria-label') || marker.textContent.trim();
        const dismiss = document.createElement('button');
        dismiss.className = 'claim-note__close m-icon';
        dismiss.type = 'button';
        dismiss.setAttribute('aria-label', reading?.dataset.close || document.querySelector('[data-close]')?.dataset.close || 'Close');
        dismiss.innerHTML = '<svg aria-hidden="true" viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.7"><path d="m5 5 14 14M19 5 5 19"/></svg>';
        label.append(dismiss);

        const body = document.createElement('div');
        body.className = 'claim-note__desc';
        if (title) {
            // Citations can supply a specific locator or explanation. Treat
            // author-supplied text as text, preserving Markdown italics.
            const parts = title.split(/\*([^*]+)\*/);
            parts.forEach((part, i) => {
                if (i % 2 === 0) body.append(part);
                else {
                    const em = document.createElement('em');
                    em.textContent = part;
                    body.append(em);
                }
            });
        } else {
            const copy = row.cloneNode(true);
            copy.querySelectorAll('[class*="backlink"], .reading__returns, .reading__letter').forEach(el => el.remove());
            copy.querySelectorAll('[id]').forEach(el => el.removeAttribute('id'));
            body.append(...copy.childNodes);
        }
        note.replaceChildren(label, body);

        const links = document.createElement('p');
        links.className = 'claim-note__links';
        const source = title && row?.querySelector('a[class*="reference-link"], a[class*="source-link"]');
        if (source) {
            const link = source.cloneNode(true);
            link.removeAttribute('class');
            links.append(link);
        }
        const heading = row?.closest('section')?.querySelector('h2, h3')?.textContent.trim();
        if (heading || marker.href) {
            const go = document.createElement('a');
            go.href = marker.getAttribute('href');
            go.textContent = heading ? heading + ' ↓' : (reading?.dataset.source || marker.textContent) + ' →';
            if (heading) go.className = 'claim-note__go';
            links.append(go);
        }
        if (links.childNodes.length) note.append(links);

        note.hidden = false;
        current = marker;
        marker.setAttribute('aria-describedby', note.id);
        place(marker);
        requestAnimationFrame(() => {
            if (current === marker) note.classList.add('claim-note--open');
        });
        return true;
    }

    for (const marker of markers) {
        if (marker.title && marker.closest('.wiki-cite')) titles.set(marker, marker.title);
        if (titles.has(marker) || target(marker)) marker.removeAttribute('title');
        if (!marker.href && titles.has(marker)) {
            marker.tabIndex = 0;
            marker.setAttribute('role', 'button');
        }
    }
    document.addEventListener('pointerover', event => {
        if (!canHover.matches || event.pointerType === 'touch') return;
        const marker = event.target.closest?.(selector);
        if (marker) later(() => open(marker));
    });
    document.addEventListener('pointerout', event => {
        if (!canHover.matches || !event.target.closest?.(selector)) return;
        if (!note?.contains(event.relatedTarget)) later(close);
    });
    document.addEventListener('focusin', event => {
        const marker = event.target.closest?.(selector);
        if (marker && marker !== returning && marker.matches(':focus-visible')) open(marker);
        // A WebKit tap can focus <main> before clicking an anchor in the
        // preview. Keep the anchor mounted until that click is dispatched.
        else if (current && !note.contains(event.target) && !event.target.contains(note)) close();
    });
    document.addEventListener('click', event => {
        const marker = event.target.closest?.(selector);
        if (marker) {
            if (event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return;
            const touch = event.pointerType === 'touch' || !canHover.matches;
            if (touch && current !== marker && open(marker)) event.preventDefault();
            else if (marker.href) {
                remember(marker);
                close();
            } else open(marker);
            return;
        }
        const back = event.target.closest?.('a[href^="#fnref-"],a[href^="#citeref-"]');
        const origin = back && target(back)?.querySelector(selector);
        if (origin && !event.metaKey && !event.ctrlKey && !event.shiftKey) {
            returning = origin;
            origin.focus({preventScroll: true});
            returning = null;
        }
        if (current && !note.contains(event.target)) close();
    });
    document.addEventListener('keydown', event => {
        const marker = event.target.closest?.(selector);
        if (marker && !marker.href && (event.key === ' ' || event.key === 'Enter')) {
            event.preventDefault();
            if (open(marker)) note.querySelector('button').focus({preventScroll: true});
        } else if (event.key === 'Escape' && current) close(note.contains(event.target));
        else if (event.key === 'Tab' && current) {
            if (event.target === current && !event.shiftKey) {
                event.preventDefault();
                note.querySelector('button').focus({preventScroll: true});
            } else if (note.contains(event.target)) {
                const controls = note.querySelectorAll('button, a[href]');
                if (event.shiftKey && event.target === controls[0]) {
                    event.preventDefault();
                    close(true);
                } else if (!event.shiftKey && event.target === controls[controls.length - 1]) {
                    // Let the default action continue in the paragraph.
                    close(true);
                }
            }
        }
    });
    window.addEventListener('scroll', () => {
        if (current && !small.matches && !note.matches(':focus-within')) close();
    }, {passive: true});
    window.addEventListener('resize', () => { if (current) place(current); }, {passive: true});
})();
