// The checkbox is reachable from the footer even after '?' is disabled.
// The reader and saved list consult the same preference before acting.
(() => {
    const modal = document.getElementById('keyboardShortcutsModal');
    if (!modal) return;
    const box = modal.querySelector('#single-keys');
    const opener = document.querySelector('[data-shortcuts]');
    const preference = 'woh:single-keys';
    try { box.checked = localStorage.getItem(preference) !== 'off'; } catch { /* private mode */ }
    window.wohSingleKeys = box.checked;
    box.addEventListener('change', () => {
        window.wohSingleKeys = box.checked;
        try { localStorage.setItem(preference, box.checked ? 'on' : 'off'); } catch { /* session only */ }
    });

    const book = !!document.querySelector('.library-book__paragraph');
    const adjacent = direction => document.querySelector('main a[rel~="'+direction+'"], main a.wiki__nav-'+direction);
    function open() {
        document.querySelectorAll('[data-shortcut]').forEach(row => {
            const action = row.dataset.shortcut;
            row.hidden = !book && !(action === 'save' ? document.querySelector('[data-bookmark]') : adjacent(action));
        });
        modal.classList.add('keyboard-shortcuts-modal--open');
        modal.showModal();
    }
    if (opener) {
        opener.hidden = false;
        opener.addEventListener('click', () => {
            // WebKit does not focus buttons on tap. Give the dialog a
            // return target so dismissal lands on this button everywhere.
            opener.focus({preventScroll:true});
            open();
        });
    }
    modal.querySelector('[data-close-shortcuts]').addEventListener('click', () => modal.close());
    modal.addEventListener('click', event => {
        if (event.target === modal) modal.close();
    });
    modal.addEventListener('close', () => modal.classList.remove('keyboard-shortcuts-modal--open'));

    document.addEventListener('keydown', event => {
        if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey ||
            event.isComposing || event.repeat || !window.wohSingleKeys ||
            event.target.isContentEditable || event.target.closest('input,textarea,select,[role="listbox"],[role="textbox"]') ||
            document.querySelector('dialog[open], .reading-list-panel--open, .search-modal--active, [role="dialog"][aria-modal="true"]:not([inert]):not([hidden]):not([aria-hidden="true"])')) return;
        switch (event.key) {
            case '/':
                event.preventDefault();
                document.querySelector('[data-search-toggle]')?.click();
                break;
            case '?':
                event.preventDefault();
                open();
                break;
            case 'j':
            case 'k':
                if (!book) adjacent(event.key === 'j' ? 'next' : 'prev')?.click();
                break;
            case 'h':
                document.querySelector('.mast a')?.click();
                break;
        }
    });
})();
