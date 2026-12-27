/**
 * The search field of an index page (/wiki/, /library/, /sources/).
 *
 * Each page keeps its own filter function; this gives them one way to match
 * (accents and transliteration marks ignored, every word must occur), a count
 * of what is left, a clear button, Escape, and the term in the address, so
 * Back from an entry returns to the same results.
 *
 *   const field = window.wohFilter(input, { root, count, onChange });
 *   field.term();              // '' when empty
 *   field.matches(a, b, …);    // does any mix of these texts hold every word?
 *   field.report(12, 157);     // "12 / 157" in the count; whole text when equal
 */
(function () {
    const fold = (s) => String(s || '').normalize('NFKD')
        .replace(/[\u0300-\u036f\u0591-\u05bd\u05bf\u05c1\u05c2\u05c4\u05c5\u05c7]/g, '')
        .normalize('NFC').replace(/[ァ-ヶ]/g,c=>String.fromCharCode(c.charCodeAt(0)-0x60))
        .replace(/[\u02b0-\u02ff'’‘`]/g, '')
        .toLowerCase();

    window.wohFilter = function (input, opts) {
        const { root, count, onChange } = opts;
        const whole = count ? count.textContent.trim() : '';
        const clearBtn = input.parentElement.querySelector('[data-filter-clear]');
        const cache = new Map();
        const folded = (s) => {
            if (!cache.has(s)) cache.set(s, fold(s));
            return cache.get(s);
        };
        let words = [];
        let timer = 0;

        function syncAddress() {
            clearTimeout(timer);
            timer = 0;
            const url = new URL(location.href);
            if (input.value.trim()) url.searchParams.set('q', input.value.trim());
            else url.searchParams.delete('q');
            if (url.href !== location.href) history.replaceState(history.state, '', url);
        }

        function apply() {
            words = fold(input.value).split(/\s+/).filter(Boolean);
            if (clearBtn) clearBtn.hidden = !input.value;
            root.classList.toggle('is-searching', words.length > 0);
            onChange();
            clearTimeout(timer);
            if (words.length) timer = setTimeout(syncAddress, 200);
            else syncAddress();
        }

        // A click can leave the index before typing settles. Flush the
        // pending address before navigating, and synchronously on reset.
        input.addEventListener('change', syncAddress);
        input.addEventListener('blur', syncAddress);
        root.addEventListener('click', event => {
            if (timer && event.target.closest('a[href]')) syncAddress();
        }, true);

        function clear() {
            input.value = '';
            apply();
            input.focus({ preventScroll: true });
        }

        input.addEventListener('input', apply);
        input.addEventListener('keydown', (e) => {
            if (e.key === 'Escape' && input.value) { e.preventDefault(); e.stopPropagation(); clear(); }
        });
        root.querySelectorAll('[data-filter-clear]').forEach((b) => b.addEventListener('click', clear));
        // Nothing here: hand the words to the search of the whole site.
        root.querySelectorAll('[data-filter-site]').forEach((b) => b.addEventListener('click', () => window.wohSearchFor?.(input.value.trim())));

        return {
            clear,
            term: () => words.join(' '),
            matches: (...texts) => words.every((w) => texts.some((t) => t && folded(t).includes(w))),
            report(visible, total) {
                if (count) count.textContent = visible === total ? whole : whole.replace(/[\d.,\s]*\d/, `${visible} / ${total} `).replace(/\s+/g, ' ');
            },
            // Call once the page's own listeners are ready.
            start() {
                const q = new URLSearchParams(location.search).get('q');
                if (q && !input.value) input.value = q;
                apply();
            },
        };
    };
})();
