import assert from 'node:assert/strict';
import {launch,openPage,site,out} from './context.mjs';

// Check a genuinely disconnected context. The first page is loaded before
// the worker exists. The next is a normal controlled navigation.
const browser = await launch();
try {
    for (const edition of ['en','he']) {
        const {page,context,visit,errors,failed} = await openPage(browser,{workers:true,width:390});
        const prefix = edition === 'en' ? '' : '/he';
        const start = prefix+'/start/';
        const second = prefix+'/wiki/elohim/';
        const offline = prefix+'/offline/';
        page.setDefaultTimeout(20000);
        await page.addInitScript(() => {
            navigator.serviceWorker.addEventListener('message', e => {
                if (e.data.type === 'PAGE_READY') window.activePath = e.data.path;
            });
        });
        const inspect = async path => {
            await page.waitForFunction(p=>window.activePath === p, path);
            const entries = await page.evaluate(async()=>{
                const cache=await caches.open('woh-pages-meridian');
                return (await cache.keys()).map(r=>new URL(r.url).pathname);
            });
            assert(entries.includes(path),'did not adopt '+path);
            assert(entries.includes(offline),'missing offline screen for '+path);
            console.log('Cache',entries);
        };
        await visit(start);
        await inspect(start);
        const firstHeading = await page.locator('main h1').innerText();
        await visit(second);
        await inspect(second);
        const secondHeading = await page.locator('main h1').innerText();
        const onlineErrors = [...errors,...failed];
        assert.deepEqual(onlineErrors,[]);
        // A failed or evicted HTML write can leave a saved title behind.
        // Check that a navigation never serves that JSON as the document.
        const missing = prefix+'/wiki/precession/';
        await page.evaluate(async path => {
            const labels = await caches.open('woh-labels-meridian');
            await labels.put(path,Response.json({title:'Precession',lang:document.documentElement.lang}));
        },missing);
        // Model a returning reader. The old worker stored the whole
        // request, while the offline list exposes only its pathname.
        await page.evaluate(async path=>{
            const current=await caches.open('woh-pages-meridian');
            const previous=await caches.open('woh-pages-v27');
            const document=await current.match(path);
            await previous.put(path+'?from=previous-edition',document);
            await current.delete(path);
        },start);
        await context.setOffline(true);
        const openOffline = async path => {
            const r=await page.goto(site+path,{waitUntil:'domcontentloaded'});
            assert(r.fromServiceWorker(),path+' did not come from a service worker');
            assert.equal(r.status(),200);
            assert.match(r.headers()['content-type'],/^text\/html/i,path+' served a non-HTML document');
            assert.equal(await page.locator('html').getAttribute('lang'),edition);
            assert.equal(await page.locator('html').getAttribute('dir'),edition==='he'?'rtl':'ltr');
            const chrome = await page.locator('.mast').evaluate(el=>getComputedStyle(el).position);
            assert.equal(chrome,'sticky','Missing offline CSS on '+path);
        };
        await openOffline(start+'?from=saved');
        assert.equal(await page.locator('main h1').innerText(),firstHeading);
        await openOffline(second);
        assert.equal(await page.locator('main h1').innerText(),secondHeading);
        // Installation happened with reduced motion. The shared band
        // should also be available if a reader enables it while offline.
        await page.emulateMedia({reducedMotion:'no-preference'});
        assert(await page.locator('.reading__dash').evaluate(async el=>{
            const url=getComputedStyle(el).backgroundImage.match(/^url\("(.+)"\)$/)?.[1];
            if (!url?.endsWith('/images/meridian/bifrost.svg')) return false;
            const image=new Image();
            image.src=url;
            await image.decode();
            return image.complete;
        }),'Missing Bifrost band offline');
        await page.emulateMedia({reducedMotion:'reduce'});
        await openOffline(missing);
        const list = page.locator('[data-offline-list]');
        await list.locator('ul[aria-busy=false]').waitFor();
        assert(await list.locator('.offline__network button').isVisible());
        assert.equal(await list.locator('li a').count(),2);
        const link = list.locator('li a').filter({hasText:firstHeading}).first();
        assert.equal(await link.getAttribute('href'),site+start);
        await page.screenshot({path:out+'/offline-'+edition+'.jpg'});
        assert.equal(await list.locator('a[href*="previous-edition"]').count(),0);
        await link.click();
        await page.waitForURL(site+start);
        assert.equal(await page.locator('main h1').innerText(),firstHeading);
        await openOffline(missing);
        await context.setOffline(false);
        await list.locator('.offline__network button').click();
        await page.waitForFunction(()=>!document.querySelector('[data-offline-list]') && !!document.querySelector('main h1'));
        assert.equal(new URL(page.url()).pathname,missing);
        assert.deepEqual(errors,[]);
        console.log('Offline and reconnect OK',edition);
        if (edition === 'en') {
            // On a controlled visit, CDN thumbnails must be reusable status-200
            // responses. An opaque image cannot prove the file was saved.
            await visit('/gallery/');
            await inspect('/gallery/');
            const cover=page.locator('.gallery__tile img').first();
            const src=await cover.evaluate(async img=>{await img.decode();return img.currentSrc;});
            assert.equal(new URL(src).origin,'https://assets.wheelofheaven.world');
            await page.waitForFunction(async src=>{
                const cache = await caches.open('woh-images-meridian');
                const stored = await cache.match(src);
                return stored?.status===200 && stored.headers.get('content-type')?.startsWith('image/');
            }, src);
            await context.setOffline(true);
            const response=await page.reload({waitUntil:'domcontentloaded'});
            assert(response.fromServiceWorker());
            assert(await cover.evaluate(async (img, src)=>{
                await img.decode();
                return img.naturalWidth > 0 && img.currentSrc === src;
            },src),'Gallery thumbnail unavailable offline');
            await page.locator('.mast__toggle').click();
            await page.locator('#mast-nav').waitFor({state:'visible'});
            await page.keyboard.press('Escape');
            await page.locator('#mast-nav').waitFor({state:'hidden'});
            assert.deepEqual(errors,[]);
            console.log('Disconnected gallery and navigation OK');
        }
        await context.close();
    }
} finally { await browser.close(); }
