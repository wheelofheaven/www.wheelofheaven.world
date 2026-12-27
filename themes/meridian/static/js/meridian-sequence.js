// Each chapter owns a series of stills. Only replace the image on a user's
// request. An anchor still opens the artwork without script or native dialogs.
(() => {
    const dialog = document.querySelector('.sequence__lightbox');
    const viewer = dialog.querySelector('.sequence__viewer');
    const subtitle = dialog.querySelector('p');
    const position = dialog.querySelector('.sequence__pager span');
    const direction = document.dir === 'rtl' ? -1 : 1;
    let current;

    function move(element, step) {
        const {frames, link, count} = element;
        element.index = (element.index + step + frames.length) % frames.length;
        const picture = step ? frames[element.index].cloneNode(true) : link.querySelector('picture');
        const img = picture.querySelector('img');
        const status = (element.index + 1) + ' / ' + frames.length;
        if (step) {
            img.loading = 'eager';
            link.querySelector('picture').replaceWith(picture);
            link.href = img.src;
            count.textContent = status;
        }
        if (dialog.open) {
            const enlargement = picture.cloneNode(true);
            enlargement.querySelector('source').sizes = '100vw';
            const large = enlargement.querySelector('img');
            large.loading = 'eager';
            large.alt = '';
            viewer.replaceChildren(enlargement);
            position.textContent = status;
            subtitle.textContent = img.alt;
        }
    }
    function controls(root, getActive) {
        root.querySelectorAll('[data-step]').forEach(button => {
            button.addEventListener('click', () => move(getActive(), Number(button.dataset.step)));
        });
        root.addEventListener('keydown', event => {
            if (event.altKey || event.metaKey || event.ctrlKey) return;
            if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
            event.stopPropagation();
            event.preventDefault();
            move(getActive(), (event.key === 'ArrowRight' ? 1 : -1) * direction);
        });
        let start;
        root.addEventListener('touchstart', e => {
            start = e.touches.length === 1 && e.touches[0];
        }, {passive: true});
        root.addEventListener('touchend', e => {
            if (!start || e.changedTouches.length !== 1) return;
            const dx = e.changedTouches[0].clientX - start.clientX;
            const dy = e.changedTouches[0].clientY - start.clientY;
            start = null;
            if (Math.abs(dx) > 55 && Math.abs(dy) < Math.abs(dx) / 2) {
                move(getActive(), -Math.sign(dx) * direction);
            }
        }, {passive: true});
    }
    document.querySelectorAll('[data-scenes]').forEach(group => {
        const link = group.querySelector('a');
        const frames = [link.querySelector('picture'), ...Array.from(link.querySelectorAll('template'), t => t.content.querySelector('picture'))];
        const state = {link, frames, index: 0, count:group.querySelector('.sequence__pager span')};
        controls(group, () => state);
        group.querySelector('.sequence__pager').hidden = frames.length < 2;
        if (dialog.showModal) {
            link.setAttribute('aria-haspopup','dialog');
            link.addEventListener('click', event => {
                if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
                event.preventDefault();
                current = state;
                dialog.querySelector('h2').textContent = document.getElementById(group.getAttribute('aria-labelledby')).textContent.trim();
                // On touch, WebKit can leave focus on the surrounding main.
                // Give the native dialog a specific link to return to.
                link.focus({preventScroll:true});
                dialog.showModal();
                move(state, 0);
            });
        }
    });
    controls(dialog, () => current);
    dialog.addEventListener('click', event => {
        if (event.target === dialog) dialog.close();
    });
    dialog.addEventListener('close', () => {
        if (dialog.open) return;
        viewer.replaceChildren();
        current = null;
    });
})();
