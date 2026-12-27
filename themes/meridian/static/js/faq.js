// Each question is a native disclosure with a permanent address. Preserve
// the reader's open answers across filtering and deep-link navigation.
(() => {
    'use strict';
    const tools = document.querySelector('[data-faq-tools]');
    if (!tools) return;
    const lang = document.documentElement.lang;
    const fold = text => text.toLocaleLowerCase(lang).normalize('NFD')
        .replace(/[\u0300-\u036f\u0591-\u05bd\u05bf\u05c1\u05c2\u05c4\u05c5\u05c7]/g, '')
        .normalize('NFC').trim();
    const items = [...document.querySelectorAll('.faq__item')].map(item => ({
        item, text: fold(item.textContent),
    }));
    const groups = [...document.querySelectorAll('.faq__group')];
    const input = tools.querySelector('[data-faq-search]');
    const all = tools.querySelector('[data-faq-all]');
    const none = document.querySelector('[data-faq-none]');
    const status = document.querySelector('[data-faq-status]');
    const openLabel = all.textContent.trim();

    function sync() {
        const visible = items.filter(({item}) => !item.hidden);
        const allOpen = visible.length && visible.every(({item}) => item.open);
        all.textContent = allOpen ? all.dataset.labelClose : openLabel;
        all.dataset.open = String(Boolean(allOpen));
        all.hidden = !visible.length;
        none.hidden = Boolean(visible.length);
        return visible.length;
    }
    function search() {
        const words = fold(input.value).split(/\s+/);
        for (const {item, text} of items) {
            item.hidden = !words.every(word => text.includes(word));
        }
        for (const group of groups) {
            group.hidden = !group.querySelector('.faq__item:not([hidden])');
        }
        const count = sync();
        const query = input.value.trim();
        const template = count === 1 ? status.dataset.one : status.dataset.many;
        status.textContent = !query ? '' : !count ? none.textContent :
            template.replace('{count}', count).replace('{query}', () => query);
    }
    function clear() {
        input.value = '';
        search();
    }
    function openTarget() {
        let id;
        try { id = decodeURIComponent(location.hash.slice(1)); } catch { return; }
        const target = id && document.getElementById(id);
        if (!target || !target.closest('.faq__group')) return;
        if (target.closest('[hidden]')) clear();
        const item = target.closest('.faq__item');
        if (item) item.open = true;
        target.scrollIntoView({block: 'start'});
    }
    // Restore a group before the native fragment navigation, including a
    // click on the same hash (which would not cause a hashchange event).
    document.querySelector('.faq__toc')?.addEventListener('click', event => {
        if (input.value && event.target.closest('a[href^="#"]')) clear();
    }, true);
    input.addEventListener('input', search);
    input.addEventListener('keydown', event => {
        if (event.key !== 'Escape' || !input.value) return;
        event.preventDefault();
        clear();
    });
    all.addEventListener('click', () => {
        const open = all.dataset.open !== 'true';
        for (const {item} of items) if (!item.hidden) item.open = open;
        sync();
    });
    for (const {item} of items) item.addEventListener('toggle', sync);
    window.addEventListener('hashchange', openTarget);
    window.addEventListener('pageshow', search);
    search();
    openTarget();
})();
