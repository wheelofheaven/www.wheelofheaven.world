export default function atlasTests(test) {
    test('gallery',async ({page,visit,assert,one,click,visible,hidden,press,check})=>{
        await visit('/gallery/');
        const all = page.locator('.gallery__item:visible');
        const total = await all.count();
        assert(total>=200);
        await click('.gallery__chip[data-filter="timeline"]');
        const filtered = await all.count();
        assert(filtered>40 && filtered<total);
        await one('.gallery__tools input').fill('eden');
        const matching = await all.count();
        assert(matching>0 && matching<filtered);
        await one('.gallery__tools input').fill('');
        await click('.gallery__tile:visible');
        await visible('#galleryLightbox.is-open');
        const first = page.url();
        await press('ArrowRight');
        assert.notEqual(page.url(),first);
        await check('lightbox');
        await press('Escape');
        await hidden('#galleryLightbox');
        assert(!new URL(page.url()).hash);
        assert.equal(await all.count(),filtered);
        assert(await page.evaluate(()=>document.activeElement.classList.contains('gallery__tile')));
        await click('.gallery__chip[data-filter="all"]');
        assert.equal(await all.count(),total);
        const addresses = await page.locator('.gallery__tile').evaluateAll(tiles=>tiles.map(t=>t.dataset.name));
        assert.equal(new Set(addresses).size,total,'every gallery link must be unique');
        await visit('/read/');
        await visit('/gallery/#extraterrestrials-took-me-to-their-planet--intro-hero');
        await visible('#galleryLightbox.is-open');
        const photo=one('#galleryLightbox img');
        assert.match(await photo.getAttribute('src'),/extraterrestrials-took-me-to-their-planet\/intro-hero/);
        await press('Escape');
        await visit('/read/');
        await visit('/gallery/#intro-hero');
        await visible('#galleryLightbox.is-open');
        assert.match(await photo.getAttribute('src'),/the-book-which-tells-the-truth\/intro-hero/);
    });

    test('map',async ({page,visit,assert,one,click,visible,frame,check,width})=>{
        for (const path of ['/map/','/he/map/']) {
            await visit(path);
            await frame();
            const brand = await one('.map-brand-link').boundingBox();
            assert(brand.x>-2 && brand.x+brand.width<width+2, 'Map title cropped '+JSON.stringify(brand));
            const canvas = one('.map-canvas');
            const initial = await canvas.boundingBox();
            await click('#map-zoom-in');
            assert((await canvas.boundingBox()).width>initial.width);
            await click('#map-zoom-out');
            await click('#map-poster-toggle');
            await visible('.map-page.is-poster');
            await check(path==='/map/'?'map':'hebrew-map');
            await click('#map-poster-toggle');
            await click('.map-hero .map-index-link');
            await page.waitForURL(url=>url.hash==='#map-index');
            assert(await page.locator('.map-index__columns li a:visible').count() > 125);
            await click('.map-index h3 a');
            await page.waitForURL(url=>url.pathname.endsWith('/timeline/age-of-capricorn/'));
        }
    });

    test('graph',async ({page,visit,assert,one,click,visible,hidden,press,check})=>{
        await visit('/graph/');
        const search = one('#kg-search');
        await page.waitForFunction(()=>document.querySelector('.kg__canvas').width>300);
        await search.fill('Elohim');
        await visible('#kg-results [role="option"]');
        await search.press('ArrowDown');
        assert.equal(await search.getAttribute('aria-activedescendant'),'kg-hit-0');
        await check('results');
        await search.press('Enter');
        await visible('.kg__card');
        await check('entry');
        await click('.kg__card-close');
        await hidden('.kg__card');
        await one('.kg__show-strip').focus();
        if (!await one('#kg-show-panel').isVisible()) await press('Enter');
        await visible('#kg-show-panel');
        await click('#kg-show-panel [data-kind="topic"]');
        assert.equal(await one('#kg-show-panel [data-kind="topic"]').getAttribute('aria-pressed'),'false');
        await check('kinds');
        await press('Escape');
        await hidden('#kg-show-panel');
    });

    test('observatory',async ({visit,assert,one,click,visible,press,check})=>{
        await visit('/timeline/chronology/');
        await visible('.wheel[data-ready]');
        const view = '.wheel__views input';
        await one(view+'[value="0"]').focus();
        await press('ArrowRight');
        assert(await one(view+'[value="1"]').isChecked());
        await click('.wheel__nav [data-next]');
        assert(await one(view+'[value="2"]').isChecked());
        await check('earth');
        await click('.wheel__views label:last-child');
        assert(await one(view+'[value="4"]').isChecked());
        await check('ages');
    });
}
