// Enhance groups only. Single speakers and pairs keep their direct links.
(() => {
    'use strict';

    const groups = document.querySelectorAll('.library-book__portrait-list, .library-book__speaker--stack');
    if (!groups.length) return;
    let active;

    for (const group of groups) {
        const links = [...group.querySelectorAll(':scope > a')];
        if (links.length <= 2) continue;

        const inline = group.classList.contains('library-book__speaker--stack');
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'library-book__portrait-toggle';
        button.setAttribute('aria-label', group.closest('[aria-label]').getAttribute('aria-label'));
        group.dataset.portraitStack = '';
        group.style.setProperty('--portrait-count', links.length);
        // Fold inline groups towards the centre of their first-line space.
        const origin = inline ? (links.length - 1) / 2 : 0;
        links.forEach((link, index) => link.style.setProperty('--portrait-index', index - origin));
        group.prepend(button);

        const stack = { group, button, close: () => expand(false) };
        let hover;
        function expand(open) {
            clearTimeout(hover);
            if (open) {
                if (active === stack) return;
                active?.close();
                active = stack;
            } else if (active === stack) active = null;
            button.setAttribute('aria-expanded', String(open));
            // Names in the People section stay usable even when folded.
            if (inline) for (const link of links) link.inert = !open;
        }
        expand(false);

        // Give a quick click the same behaviour as a tap. Once open, the
        // control yields the entire strip to the original biography links.
        group.addEventListener('pointerenter', event => {
            if (event.pointerType === 'mouse' && active !== stack) {
                hover = setTimeout(() => expand(true), 100);
            }
        });
        group.addEventListener('pointerleave', event => {
            clearTimeout(hover);
            if (event.pointerType === 'mouse' && !group.matches(':focus-within')) expand(false);
        });
        button.addEventListener('pointerdown', () => clearTimeout(hover));
        button.addEventListener('click', () => expand(active !== stack));
        group.addEventListener('focusin', event => {
            if (event.target !== button) expand(true);
        });
    }

    function closeOutside(event) {
        if (!active || active.group.contains(event.target)) return;
        // Safari can focus the enclosing chapter between pointerdown and
        // pointerup on a portrait. Keep that link alive through the click.
        if (event.type === 'focusin' && event.target.contains(active.group)) return;
        active.close();
    }
    document.addEventListener('pointerdown', closeOutside);
    document.addEventListener('focusin', closeOutside);
    // Dismiss the stack and its wiki preview together, without also
    // clearing the reader's passage selection.
    window.addEventListener('keydown', event => {
        if (event.key !== 'Escape' || !active || event.defaultPrevented) return;
        event.preventDefault();
        if (active.group.contains(document.activeElement)) active.button.focus({ preventScroll: true });
        active.close();
    }, true);
})();
