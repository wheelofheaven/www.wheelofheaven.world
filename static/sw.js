// Meridian offline reading. Keep saved pages across releases. The page key
// contains only its path, never the query string of a search or annotation.
const PAGES = 'woh-pages-meridian';
const STATIC = 'woh-static-meridian';
const IMAGES = 'woh-images-meridian';
const LABELS = 'woh-labels-meridian';
const ORIGIN = self.location.origin;
const CDN = 'https://assets.wheelofheaven.world';
const EDITION = /^\/(de|es|fr|he|ja|ko|ru|zh-Hant|zh)(?=\/|$)/;
const image = /\.(png|jpe?g|gif|svg|webp|avif|ico)$/i;
const asset = /\.(css|js|woff2?|ttf|eot|webmanifest|json|bin)$/i;
const searchIndex = /\/search-index\/$/;
const unavailable = () => new Response('Offline', {status:503, headers:{'Content-Type':'text/plain'}});
const fallback = path => (path.match(EDITION)?.[0] || '') + '/offline/';
const pageKey = url => url.origin === ORIGIN && !url.pathname.startsWith('//') &&
    !searchIndex.test(url.pathname) && url.pathname.endsWith('/') ? url.pathname : null;
const isPage = response => response?.status === 200 && !response.redirected &&
    /^text\/html(?:\s*;|$)/i.test(response.headers.get('content-type') || '');

async function store(name, key, response) {
    if (!response?.ok || response.status === 206 || response.redirected) return;
    if (name === PAGES && !isPage(response)) return;
    const copy = response.clone();
    const cache = await caches.open(name);
    await cache.put(key, copy);
}
async function remember(name, key) {
    const cache = await caches.open(name);
    const hit = await cache.match(key);
    if (hit) return;
    await store(name, key, await fetch(key,{cache:'force-cache'}));
}

self.addEventListener('install', event => {
    // The other language editions are added as they are used. Newly visited
    // documents remember their own versioned CSS, scripts and local images.
    event.waitUntil((async () => {
        const files = ['/main.css','/documents.css','/guide.css','/front.css',
            '/brand/logomark.svg','/brand/wordmark.svg','/images/meridian/bifrost.svg','/site.webmanifest',
            '/js/dist/navigation.bundle.js','/js/dist/core.bundle.js','/js/dist/documents.bundle.js','/js/meridian-offline.js',
            '/fonts/vendor/firmament-sans/0.1/FirmamentSans-Regular.woff2'];
        await Promise.allSettled(files.map(async key => store(STATIC, key, await fetch(key,{cache:'reload'}))));
        await store(PAGES, '/offline/', await fetch('/offline/',{cache:'reload'}));
        await self.skipWaiting();
    })());
});

self.addEventListener('activate', event => { event.waitUntil(self.clients.claim()); });

// Never mask redirects, errors, audio ranges, or live API responses. On a
// network failure, try the current edition, a previous saved copy, then the
// offline screen localized to the requested address.
async function whenOffline(name, key) {
    if (name === PAGES) {
        // Titles in LABELS share document paths. A failed write or an eviction
        // can leave only the title, which must never become the navigation.
        const old = (await caches.keys()).filter(k => k !== PAGES && k.startsWith('woh-pages-')).reverse();
        const editions = [PAGES, ...old];
        for (const path of new Set([key, fallback(key), '/offline/'])) {
            for (const cacheName of editions) {
                const saved = await caches.match(path, {cacheName});
                if (isPage(saved)) return saved;
                // Earlier workers used the complete request as the key.
                // The offline list deliberately exposes just the pathname.
                // Prefer an exact document, then a saved query variant of
                // that same static page before the localized offline screen.
                if (cacheName !== PAGES) {
                    const legacy = await caches.match(path, {cacheName, ignoreSearch:true});
                    if (isPage(legacy)) return legacy;
                }
            }
        }
        return unavailable();
    }
    const hit = await caches.match(key, {cacheName:name});
    if (hit) return hit;
    const legacy = await caches.match(key, {ignoreSearch:name === STATIC});
    return legacy || unavailable();
}

self.addEventListener('fetch', event => {
    const req = event.request;
    if (req.method !== 'GET' || req.headers.has('range')) return;
    const url = new URL(req.url);
    if (url.origin !== ORIGIN && !(url.origin === CDN && image.test(url.pathname))) return;
    const path = req.mode === 'navigate' && pageKey(url);
    let name;
    if (path) name = PAGES;
    else if (image.test(url.pathname)) name = IMAGES;
    else if (asset.test(url.pathname) || searchIndex.test(url.pathname)) name = STATIC;
    else return;

    const key = path || req;
    const versioned = !path && (url.searchParams.has('h') || url.searchParams.has('v') || url.pathname.startsWith('/fonts/'));
    // Start the download without waiting for Cache Storage on navigations.
    // Never delay drawing a page while a large edition is written to disk.
    let fromCache = false;
    const response = (async () => {
        if (versioned) {
            const cached = await caches.match(key,{cacheName:name}).catch(() => null);
            if (cached) { fromCache = true; return cached; }
        }
        // Public CDN images allow CORS. Use a readable response so an
        // offline copy has a real status and does not consume opaque-entry
        // padding for every thumbnail. A non-CORS image can still display.
        if (url.origin === CDN && req.mode === 'no-cors') {
            return fetch(req, {mode:'cors', credentials:'omit'}).catch(() => fetch(req));
        }
        return fetch(req);
    })();
    event.waitUntil(response.then(result => {
        if (!fromCache) return store(name,key,result);
    }).catch(() => {}));
    event.respondWith(response.catch(() => whenOffline(name,key)).catch(unavailable));
});

async function cachePages(urls) {
    const keys = new Set();
    for (const raw of urls) {
        const path = pageKey(new URL(raw,ORIGIN));
        if (path) keys.add(path);
    }
    const saved = [];
    await Promise.allSettled([...keys].map(async path => {
        await remember(PAGES,path);
        if (await caches.match(path, {cacheName:PAGES})) saved.push(path);
    }));
    return saved;
}

async function visit(client, data) {
    // A first navigation predates service-worker control. Adopt the page
    // and the assets already in the browser's HTTP cache on that occasion.
    const path = pageKey(new URL(client.url));
    if (!path) return;
    const jobs = [remember(PAGES,fallback(path))];
    if (data.first) {
        jobs.push(remember(PAGES,path));
        const files = new Set();
        for (const raw of data.files || []) {
            const url = new URL(raw, ORIGIN);
            if ((url.origin === ORIGIN && (image.test(url.pathname) || asset.test(url.pathname))) ||
                (url.origin === CDN && image.test(url.pathname))) files.add(url.href);
        }
        for (const file of files) jobs.push(remember(image.test(new URL(file).pathname) ? IMAGES : STATIC,file));
    }
    const labels = await caches.open(LABELS);
    jobs.push(labels.put(path, Response.json({title:String(data.title || '').slice(0,260),lang:String(data.lang || 'en')})));
    await Promise.allSettled(jobs);
    if (await caches.match(path, {cacheName:PAGES})) client.postMessage({type:'PAGE_READY', path});
}

async function cachedPages() {
    const urls = new Set();
    for (const name of (await caches.keys()).filter(k => k.startsWith('woh-pages-'))) {
        const cache = await caches.open(name);
        for (const req of await cache.keys()) {
            const key = pageKey(new URL(req.url));
            if (key && key !== fallback(key)) urls.add(key);
        }
    }
    const labels = await caches.open(LABELS);
    return Promise.all([...urls].map(async path => {
        const saved = await labels.match(path);
        const label = saved ? await saved.json() : {};
        return {path,...label};
    }));
}

self.addEventListener('message', event => {
    const data = event.data || {};
    const client = event.source;
    if (!client || new URL(client.url).origin !== ORIGIN) return;
    const reply = event.ports[0] || client;
    if (data.type === 'SKIP_WAITING') event.waitUntil(self.skipWaiting());
    if (data.type === 'VISITED') event.waitUntil(visit(client,data).catch(()=>{}));
    if (data.type === 'CACHE_URLS' && Array.isArray(data.urls)) {
        event.waitUntil(cachePages(data.urls).then(urls => reply.postMessage({type:'CACHE_COMPLETE',urls})));
    }
    if (data.type === 'GET_CACHED_URLS') {
        event.waitUntil(cachedPages().then(pages => reply.postMessage({type:'CACHED_URLS',pages,urls:pages.map(p=>p.path)}))
            .catch(() => reply.postMessage({type:'CACHED_URLS',pages:[],urls:[],unavailable:true})));
    }
});
