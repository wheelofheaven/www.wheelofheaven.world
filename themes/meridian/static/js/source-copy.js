// Load the exact document advertised by the adjacent fallback link, only
// when requested. This covers the Markdown source and the JSON book record.
(() => {
    'use strict';
    const copy = document.querySelector('[data-action="copy-md"], [data-book-json]');
    if (!copy) return;
    const book = copy.dataset.bookJson;
    const label = copy.querySelector('[data-agent-label]');
    const initial = label.textContent;
    let timer;
    async function sourceText() {
        const response = await fetch(book || copy.dataset.mdUrl, {
            mode: 'cors', credentials: 'omit', redirect: 'error', referrerPolicy: 'no-referrer',
        });
        if (!response.ok) throw new Error('Source unavailable');
        const text = await response.text();
        if (book) {
            const record = JSON.parse(text);
            const slug = new URL(book).pathname.split('/').at(-2);
            if (record.kind !== 'Book' || record.metadata?.slug !== slug ||
                record.metadata.language !== copy.dataset.bookLang) throw new Error('Different edition');
        }
        return text;
    }
    function legacyCopy(text) {
        const field = document.createElement('textarea');
        field.readOnly = true;
        field.value = text;
        field.style.position = 'fixed';
        field.style.opacity = '0';
        document.body.append(field);
        try {
            field.select();
            if (!document.execCommand('copy')) throw new Error('Clipboard unavailable');
        } finally {
            const restore = document.activeElement === field;
            field.remove();
            if (restore) copy.focus({preventScroll: true});
        }
    }
    copy.hidden = false;
    copy.addEventListener('click', async () => {
        // Keep the keyboard on the button while the source is in flight.
        if (copy.hasAttribute('aria-disabled')) return;
        clearTimeout(timer);
        copy.setAttribute('aria-disabled', 'true');
        try {
            if (navigator.clipboard?.write && window.ClipboardItem) {
                // Start the clipboard request inside the user gesture, even
                // if the network needs several seconds to return the text.
                const data = sourceText().then(text => new Blob([text], {type: 'text/plain'}));
                const item = new ClipboardItem({'text/plain': data});
                await Promise.all([data, navigator.clipboard.write([item])]);
            } else if (navigator.clipboard?.writeText) {
                await navigator.clipboard.writeText(await sourceText());
            } else {
                legacyCopy(await sourceText());
            }
            label.textContent = copy.dataset.success || copy.dataset.ok;
        } catch {
            // The adjacent source link remains available if a browser
            // blocks clipboard writes or the remote source is offline.
            label.textContent = copy.dataset.failure || copy.dataset.error;
        } finally {
            copy.removeAttribute('aria-disabled');
            timer = setTimeout(() => { label.textContent = initial; }, 2500);
        }
    });
})();
