// Carry the reader's place between real editions. The HTML holds ordinary
// links for scripts-off browsing. Home fallbacks never copy page state.
(() => {
    const route = document.currentScript.dataset.route;
    const links = [...document.querySelectorAll('[data-edition-link]')];
    const targets = links.map(link => ({link, href:link.href}));
    const writing = ['type','kind','category','year','sort'];
    const keys = {
        gallery: ['show','q'],
        library: ['q','tradition','status','sort','woh','audio','view','limit'],
        articles: writing, news: writing,
        sources: ['type','sort','cited'],
        'timeline/chronology': ['age','view']
    };
    const fragments = {
        graph: /^#(?:node=[^&]+|graph-key|graph-data|graph-index)$/,
        gallery: /^#[^#]+$/,
        library: /^#tradition-[\w-]+$/,
        'timeline/chronology': /^#(?:guide|age-list|observatory|chronology-chapter)$/
    };
    let passage;
    function update() {
        const current = new URL(location.href);
        const params = new URLSearchParams();
        for (const key of keys[route] || []) {
            if (current.searchParams.has(key)) params.set(key,current.searchParams.get(key));
        }
        if (route === 'timeline/chronology') {
            const wheel = document.querySelector('.wheel[data-view]')?.dataset;
            const sky = document.querySelector('[data-chronology]')?.dataset;
            if (wheel?.view && (wheel.view !== 'rotation' || params.has('view'))) params.set('view',wheel.view);
            const age = wheel?.view === 'ages' ? wheel.selectedAge : sky?.selectedAge;
            if (age && (age !== sky?.todayIndex || params.has('age'))) params.set('age',age);
        }
        const hash = fragments[route]?.test(current.hash) ? current.hash : '';
        for (const {link,href} of targets) {
            const target = new URL(href);
            if (route === 'ref') {
                if (passage?.ref) {
                    const ref = encodeURIComponent(passage.ref).replace(/%3A/g,':');
                    if (link.hreflang === 'en') target.pathname += ref;
                    else target.search = '?r='+ref;
                    if (passage.lang) target.search += (target.search ? '&' : '?')+'lang='+encodeURIComponent(passage.lang);
                }
            } else {
                target.search = params.toString();
                target.hash = hash;
            }
            link.href = target.href;
        }
    }
    if (route === 'ref') {
        document.addEventListener('woh:passage-change', e => {
            passage = e.detail;
            update();
        });
    }
    // Filters can change through replaceState, which emits no browser event.
    // Resolve at opening time so even a context-menu "Open in new tab" works.
    for (const menu of document.querySelectorAll('.m-languages')) {
        menu.addEventListener('toggle',()=>{ if (menu.open) update(); });
        menu.addEventListener('focusin',update);
    }
    document.addEventListener('woh:prepare-edition-links',update);
    window.addEventListener('hashchange',update);
    window.addEventListener('popstate',update);
    document.addEventListener('DOMContentLoaded',update);
    update();
})();
