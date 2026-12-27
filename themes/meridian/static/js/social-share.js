// Share the canonical page and, when present, a real on-page anchor.
// Do not include search terms, filters, or other query-string state.
(() => {
    for (const group of document.querySelectorAll('.social-share')) {
        const native = group.querySelector('[data-share="native"]');
        if (native && !navigator.share) native.hidden = true;
        let timer;
        group.addEventListener('click', async event => {
            const action = event.target.closest('[data-share]');
            if (!action) return;
            const title = group.dataset.title;
            const link = new URL(group.dataset.url, location.href);
            if (location.hash) {
                try {
                    const anchor = document.getElementById(decodeURIComponent(location.hash.slice(1)));
                    if (anchor?.closest('main')) link.hash = location.hash;
                } catch { /* A malformed fragment still has a usable page URL. */ }
            }
            const url = link.href;
            switch (action.dataset.share) {
                case 'twitter':
                case 'reddit': {
                    const reddit = action.dataset.share === 'reddit';
                    const share = new URL(reddit ? 'https://www.reddit.com/submit' : 'https://x.com/intent/tweet');
                    share.searchParams.set('url', url);
                    share.searchParams.set(reddit ? 'title' : 'text', title);
                    window.open(share, '_blank', 'noopener,noreferrer,width=550,height=420');
                    break;
                }
                case 'copy': {
                    const input = group.querySelector('.social-share__url');
                    clearTimeout(timer);
                    action.classList.remove('social-share__btn--copied');
                    try {
                        await navigator.clipboard.writeText(url);
                        input.hidden = true;
                        action.classList.add('social-share__btn--copied');
                        window.showCopySuccess?.();
                        timer = setTimeout(() => action.classList.remove('social-share__btn--copied'), 2000);
                    } catch {
                        input.value = url;
                        input.hidden = false;
                        input.focus();
                        input.select();
                        window.showCopyError?.();
                    }
                    break;
                }
                case 'native':
                    try { await navigator.share({title, url}); }
                    catch { /* Cancelled by the reader. */ }
                    break;
            }
        });
    }
})();
