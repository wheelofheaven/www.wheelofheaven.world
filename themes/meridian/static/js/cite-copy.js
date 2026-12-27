// The page and book widgets submit exactly the visible citation. Keep its
// original format accessible and selectable when clipboard access is denied.
(() => {
    function wire() {
        for (const button of document.querySelectorAll('.cite__copy')) {
            if (button.dataset.citeWired) continue;
            button.dataset.citeWired = '1';
            const labels = button.closest('.cite').dataset;
            const row = button.closest('.cite__format');
            const text = row.querySelector('.cite__text');
            const format = row.querySelector('.cite__format-label').textContent;
            const status = row.querySelector('[role="status"]');
            const name = button.getAttribute('aria-label');
            const original = button.textContent;
            let timer;
            function restore() {
                clearTimeout(timer);
                button.textContent = original;
                button.setAttribute('aria-label', name);
                button.classList.remove('cite__copy--done');
                status.textContent = '';
                status.classList.add('visually-hidden');
            }
            button.addEventListener('click', async () => {
                restore();
                try {
                    await navigator.clipboard.writeText(text.textContent);
                } catch {
                    const selection = window.getSelection();
                    const range = document.createRange();
                    range.selectNodeContents(text);
                    selection.removeAllRanges();
                    selection.addRange(range);
                    status.classList.remove('visually-hidden');
                    status.textContent = labels.copyFailed;
                    return;
                }
                button.textContent = labels.copied;
                button.setAttribute('aria-label', labels.copied + ' · ' + format);
                button.classList.add('cite__copy--done');
                status.textContent = labels.copied + ' · ' + format;
                timer = setTimeout(restore, 1800);
            });
        }
    }
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', wire);
    else wire();
})();
