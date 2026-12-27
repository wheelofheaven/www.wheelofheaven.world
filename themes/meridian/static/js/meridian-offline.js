(() => {
    const root = document.querySelector('[data-offline-list]');
    const offline = root.querySelector('.offline__network');
    const status = root.querySelector('.offline__empty');
    const noDocuments = status.textContent;
    const list = root.querySelector('ul');
    const isFallback = !location.pathname.endsWith('/offline/');
    function network() {
        offline.hidden = !isFallback && navigator.onLine;
        offline.querySelector('p').hidden = navigator.onLine;
    }
    network();
    listen('online',network);
    listen('offline',network);
    offline.querySelector('button').addEventListener('click', () => location.reload());
    function listen(type, fn) { window.addEventListener(type,fn); }
    function render(entries, unavailable = false) {
        const nodes = [];
        const collator = new Intl.Collator(document.documentElement.lang, {sensitivity:'base'});
        for (const entry of entries.sort((a,b) => collator.compare(a.title || a.path,b.title || b.path))) {
            const url = new URL(entry.path,location.origin);
            if (url.origin !== location.origin || url.pathname.endsWith('/offline/')) continue;
            const li = document.createElement('li');
            const a = document.createElement('a');
            const title = document.createElement('bdi');
            const language = document.createElement('small');
            a.href = url.href;
            title.textContent = entry.title || url.pathname;
            if (entry.lang) {
                title.lang = entry.lang;
                a.hreflang = entry.lang;
                language.textContent = entry.lang.toUpperCase();
                language.dir = 'ltr';
            }
            a.append(title, language);
            li.append(a);
            nodes.push(li);
        }
        list.replaceChildren(...nodes);
        list.setAttribute('aria-busy','false');
        status.textContent = unavailable ? root.dataset.unavailable : noDocuments;
        status.hidden = nodes.length > 0;
    }
    async function read() {
        if (!('serviceWorker' in navigator)) return render([],true);
        const timeout = setTimeout(() => render([],true),6000);
        try {
            const worker = navigator.serviceWorker.controller || (await navigator.serviceWorker.ready).active;
            const channel = new MessageChannel();
            channel.port1.onmessage = ({data}) => {
                clearTimeout(timeout);
                const entries = data.pages || data.urls?.map(path => ({path})) || [];
                render(entries, data.unavailable);
                channel.port1.close();
            };
            worker.postMessage({type:'GET_CACHED_URLS'}, [channel.port2]);
        } catch { clearTimeout(timeout); render([],true); }
    }
    document.addEventListener('woh:storage-unavailable', () => {
        if (!navigator.serviceWorker?.controller) render([],true);
    });
    listen('pageshow', event => { if (event.persisted) read(); });
    read();
})();
