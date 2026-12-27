// atlas.mjs covers the English collection, film aliases and basic filtering.
// Check publication titles, edition changes and RTL controls independently.
export default function gallery(test) {
    test('gallery-editions',async ({visit,page,one,click,visible,hidden,focused,press,check,assert})=>{
        await visit('/he/gallery/?show=timeline');
        const rows = page.locator('.gallery__item:visible');
        const search = one('.gallery__tools input');
        const viewer = '#galleryLightbox';
        const sources = '#galleryLbUsed a';
        const total = await rows.count();
        const title = await rows.first().locator('.gallery__publication').textContent();
        assert.match(title,/[א-ת]/);
        await search.fill(title);
        const subset = await rows.count();
        assert(subset>1 && subset<total);
        await page.waitForURL(url=>url.searchParams.get('q')===title);
        await check('results');

        const names = await rows.locator('.gallery__tile').evaluateAll(tiles=>tiles.map(tile=>tile.dataset.name));
        await click('.gallery__tile:visible');
        await visible(viewer+'.is-open');
        await focused('.gallery__lightbox-close');
        assert.match(await one(viewer).getAttribute('aria-label'),/[א-ת]/);
        assert.match(await one('#galleryLbCount').textContent(),/[א-ת]/);
        assert.equal(await one('#galleryLbTitle').getAttribute('lang'),'en');
        assert.equal(await one('#galleryLbImg').getAttribute('lang'),'en');
        assert.equal(await one(sources).innerText(),title);
        assert((await one(sources).getAttribute('href')).startsWith('/he/timeline/'));
        const prev = await one('[data-lb-step="-1"]').boundingBox();
        const next = await one('[data-lb-step="1"]').boundingBox();
        assert(next.x<prev.x);
        await press('ArrowLeft');
        await page.waitForURL(url=>url.hash==='#'+names[1]);
        await press('ArrowRight');
        await page.waitForURL(url=>url.hash==='#'+names[0]);
        await visible(viewer+':not(.is-loading)');
        await press('Tab');
        await focused(sources);
        await check('rtl');
        await press('Escape');
        await hidden(viewer);
        await focused('.gallery__tile:visible');
        assert.equal(await search.inputValue(),title);
        assert.equal(await rows.count(),subset);

        await click('.gallery__chip[data-filter="wiki"]');
        await search.fill('zzxxqqvv');
        assert.equal(await rows.count(),0);
        assert.match(await one('.gallery__matches').innerText(),/[א-ת]/);
        await search.fill('ezekiel-portrait-v1');
        assert.equal(await rows.count(),1);
        await click('.gallery__tile:visible');
        await visible(viewer+'.is-open');
        await hidden('[data-lb-step]');
        assert.equal(await one(sources).getAttribute('href'),'/wiki/ezekiel/');
        assert.equal(await one(sources).getAttribute('hreflang'),'en');
        assert.equal(await one(sources).getAttribute('lang'),'en');
        await press('Escape');
        await hidden(viewer);

        await click('.mast .m-languages summary');
        await click('.mast .m-languages a[hreflang=fr]');
        await page.waitForURL(url=>url.pathname==='/fr/gallery/');
        await visible('.gallery__tools input');
        assert.equal(await search.inputValue(),'ezekiel-portrait-v1');
        assert.equal(await one('.gallery__chip[aria-pressed=true]').getAttribute('data-filter'),'wiki');
        await search.fill('prophetic-lineage');
        await click('.gallery__tile:visible');
        await visible(viewer+'.is-open');
        assert.equal(await page.locator(sources+'[hreflang=fr][href^="/fr/wiki/"]').count(),2);
        await check('publications');
        await click(sources);
        await page.waitForURL(url=>url.pathname==='/fr/wiki/prophet/');
        await visible('main h1');
    });

    test('gallery-noscript',async ({visit,page,one,visible,hidden,assert})=>{
        await visit('/ja/gallery/#the-book-which-tells-the-truth--intro-hero');
        await hidden('.gallery__tools');
        const row = '.gallery__item:target';
        await visible(row+' .gallery__tile');
        await visible(row+' .gallery__caption[lang=en]');
        const link = one(row+' .gallery__publication[hreflang=ja]');
        assert.equal(await link.getAttribute('href'),'/ja/library/the-book-which-tells-the-truth/');
        assert.match(await link.innerText(),/[一-龯]/);
        assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
    },{scripts:false});
}
