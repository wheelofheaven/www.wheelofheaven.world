// Slim in-flow notices. Dismissal keys match existing offline installations.
(() => {
    const root = document.querySelector('[data-notification-stack]');
    if (!root) return;
    const notices = new Map(Array.from(root.querySelectorAll('[data-card-id]'), node => [node.dataset.cardId, node]));
    const keys = new Map(Array.from(notices.keys(), id => [id, 'woh-banner-dismissed.' + id]));
    function isDismissed(id, key) {
        try { return localStorage.getItem(key || keys.get(id)) === '1'; }
        catch { return false; }
    }
    function show(id, options = {}) {
        if (options.dismissalKey) keys.set(id, options.dismissalKey);
        if (notices.has(id) && (options.force || !isDismissed(id))) notices.get(id).hidden = false;
    }
    function hide(id) {
        const notice = notices.get(id);
        if (!notice) return;
        if (notice.contains(document.activeElement)) {
            document.querySelector('.mast .m-brand')?.focus({preventScroll: true});
        }
        notice.hidden = true;
    }
    function dismiss(id) {
        if (!notices.has(id)) return;
        try { localStorage.setItem(keys.get(id), '1'); } catch { /* no persistent storage */ }
        hide(id);
    }
    root.addEventListener('click', event => {
        const button = event.target.closest('[data-card-action]');
        if (!button) return;
        if (button.dataset.cardAction === 'dismiss') dismiss(button.closest('[data-card-id]').dataset.cardId);
        if (button.dataset.cardAction === 'reload') location.reload();
        // Installation is owned by the PWA controller.
    });
    for (const id of notices.keys()) if (isDismissed(id)) hide(id);
    window.WOHNotificationStack = {show, hide, dismiss, isDismissed};
})();
