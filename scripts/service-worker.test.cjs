const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { runInNewContext } = require('node:vm');

const source = readFileSync(join(__dirname, '../static/sw.js'), 'utf8');

function worker(network = async () => { throw new TypeError("offline"); }, storage) {
    const handlers = {};
    const cached = new Response('stale cached content');
    let cacheReads = 0;
    const scope = {origin:'https://www.wheelofheaven.world'};
    const writes = [], tasks = [];
    runInNewContext(source, {
        self: { location: scope, addEventListener(name, handler) { handlers[name] = handler; } },
        location: scope,
        URL, Response, console, fetch:network,
        caches: storage || {
            async match() { cacheReads++; return cached; },
            async open(name) {
                return {async put(req, res) { writes.push({name,req,res}); }};
            }
        },
    });
    function dispatch(request) {
        let response;
        handlers.fetch({
            request,
            waitUntil(value) { tasks.push(value); },
            respondWith(value) { response = value; },
        });
        return response;
    }
    return {
        request(path, extra = {}) {
            return dispatch(new Request(new URL(path,'https://assets.wheelofheaven.world/'), extra));
        },
        navigate(path) {
            // Only the browser can construct a Request with mode "navigate".
            return dispatch({url: new URL(path, scope.origin).href, method:'GET', headers:new Headers(), mode:'navigate'});
        },
        reads() { return cacheReads; },
        async saved() { await Promise.all(tasks); return writes; },
    };
}

// CacheStorage.match without a name searches all stores in creation order.
function pageWorker(stores) {
    return worker(undefined, {
        async keys() { return Object.keys(stores); },
        async match(key, {cacheName,ignoreSearch} = {}) {
            const names = cacheName ? [cacheName] : Object.keys(stores);
            for (const name of names) {
                const records = stores[name] || {};
                const match = ignoreSearch ? Object.keys(records).find(url=>url.split('?')[0]===key) : key;
                const entry = records[match];
                if (entry) return entry.clone();
            }
        },
    });
}
const html = text => new Response(text, {headers:{'Content-Type':'text/html; charset=utf-8'}});

test('a label without a saved page falls back to the localized HTML document', async () => {
    const sw = pageWorker({
        'woh-labels-meridian': {'/de/graph/': Response.json({title:'Graph',lang:'de'})},
        'woh-pages-meridian': {'/offline/':html('English'), '/de/offline/':html('Deutsch')},
    });
    const response = await sw.navigate('/de/graph/?from=saved');
    assert.match(response.headers.get('Content-Type'), /^text\/html/);
    assert.equal(await response.text(), 'Deutsch');
});

test('an older saved document wins over metadata or an incomplete copy', async () => {
    const sw = pageWorker({
        'woh-labels-meridian': {'/he/wiki/elohim/':Response.json({title:'אלוהים'})},
        'woh-pages-meridian': {
            '/he/wiki/elohim/':new Response('partial',{status:206,headers:{'Content-Type':'text/html'}}),
            '/he/offline/':html('offline'),
        },
        'woh-pages-v27': {'/he/wiki/elohim/':html('saved page')},
    });
    assert.equal(await (await sw.navigate('/he/wiki/elohim/')).text(), 'saved page');
});

test('legacy query keys resolve from the clean offline list without masking a newer or exact page', async () => {
    const previous = {
        '/start/?from=old':html('legacy'),
        '/de/start/?from=old':html('other'),
        '/de/start/':html('exact'),
        '/he/start/?from=old':html('outdated'),
        '/fr/start/?from=old':Response.json({title:'Start'}),
    };
    const sw = pageWorker({
        'woh-pages-v27': previous,
        'woh-pages-meridian': {'/he/start/':html('newest'), '/fr/offline/':html('offline')},
    });
    for(const [url,text] of [['/start/','legacy'], ['/de/start/','exact'], ['/he/start/','newest'], ['/fr/start/','offline']]) {
        assert.equal(await (await sw.navigate(url)).text(),text);
    }
});

test('an offline fallback must itself be an HTML page in a page cache', async () => {
    const sw = pageWorker({
        'unrelated': {'/fr/graph/':html('unrelated')},
        'woh-pages-meridian': {'/fr/offline/':Response.json({title:'Hors ligne'}), '/offline/':html('English')},
    });
    assert.equal(await (await sw.navigate('/fr/graph/')).text(), 'English');
    const missing = pageWorker({'woh-labels-meridian':{'/offline/':Response.json({title:'Offline'})}});
    assert.equal((await missing.navigate('/missing/')).status, 503);
});

test('audio metadata bypasses stale offline entries, including explicit revalidation', () => {
    const sw = worker();
    for (const file of ['manifest.json', 'c1.timing.json', 'c1.cinematic.json']) {
        assert.equal(sw.request(`/audio/en/book/${file}`, { cache: 'no-cache' }), undefined);
    }
    assert.equal(sw.reads(), 0);
});

test('full and ranged audio requests bypass the offline image cache', () => {
    const sw = worker();
    for (const file of ['c1.mp3?v=new', 'c1.opus?v=new', 'c1.ambient.opus?v=new']) {
        assert.equal(sw.request(`/audio/en/book/${file}`), undefined);
        assert.equal(sw.request(`/audio/en/book/${file}`, { headers: { Range: 'bytes=1000-' } }), undefined);
    }
    assert.equal(sw.reads(), 0);
});

test('CDN images retain offline cache support', async () => {
    const sw = worker();
    const response = await sw.request('/images/wiki/elohim.webp');
    assert.equal(await response.text(), 'stale cached content');
    assert.equal(sw.reads(), 1);
});

test('CDN thumbnails acquire a readable and complete cached response', async () => {
    const sw = worker(async (req, options) => {
        assert.equal(options.mode, 'cors');
        assert.equal(options.credentials, 'omit');
        return new Response('image content', {headers:{'Content-Type':'image/avif'}});
    });
    const response = await sw.request('/images/timeline/mountains.avif', {mode:'no-cors'});
    assert.equal(await response.text(), 'image content');
    const writes = await sw.saved();
    assert.equal(writes.length, 1);
    assert.equal(writes[0].name,'woh-images-meridian');
    assert.equal(await writes[0].res.text(), 'image content');
});

test('only complete responses enter the image cache', async () => {
    const sw = worker(async () => new Response('missing',{status:404}));
    const response = await sw.request('/images/wiki/missing.webp');
    assert.equal(response.status,404);
    assert.equal(sw.request('/images/test.jpg',{headers:{range:'bytes=123-'}}),undefined);
    assert.equal(sw.request('https://example.org/images/elsewhere.jpg'),undefined);
    assert.equal(sw.request('https://api.wheelofheaven.world/library/v1.json'),undefined);
    assert.equal(sw.request('https://www.wheelofheaven.world/feedback/',{method:'POST'}),undefined);
    assert.deepEqual(await sw.saved(),[]);
});
