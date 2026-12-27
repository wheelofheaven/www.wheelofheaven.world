import {locales, prefix} from '../context.mjs';

export default function findabilityTests(test) {
    test('search-script', async ({page,visit,assert}) => {
        // Query editions other than the document language. Loading an index
        // for another edition must not duplicate or retarget the first one.
        await visit('/he/read/');
        await page.evaluate(() => window.wohLoadSearchBundle());
        for (const lang of locales) {
            const results = await page.evaluate(async lang => {
                await window.wohSearch.ready(lang);
                return ['Elohim', 'Age of Aquarius', 'Gallery', 'Graph'].map(q =>
                    window.wohSearch.query(q,{lang,limit:15}).map(r => r.path));
            },lang);
            const paths = ['/wiki/elohim/', '/timeline/age-of-aquarius/', '/gallery/', '/graph/'];
            for (const [i, hits] of results.entries()) {
                const expected = prefix(lang) + paths[i];
                assert.equal(hits[0], expected, lang + ' first result for ' + paths[i]);
                assert.equal(hits.filter(path => path === expected || path === paths[i]).length, 1);
            }
        }
        const hits = await page.evaluate(() => {
            const query = q => window.wohSearch.query(q,{lang:'he',limit:25}).map(r => r.path);
            return ['בראשית','בְּרֵאשִׁית','יהוה','יְהוָה','תנך','תנ״ך','תנ"ך'].map(query);
        });
        assert(hits[0].includes('/he/library/genesis-woh/'));
        assert.deepEqual(hits[0],hits[1]);
        assert.equal(hits[2][0],'/he/wiki/yahweh/');
        assert.deepEqual(hits[2],hits[3]);
        assert(hits[4].includes('/he/wiki/hebrew-bible/'));
        assert.deepEqual(hits[4],hits[5]);
        assert.deepEqual(hits[4],hits[6]);
        const {edition,mixed,translated} = await page.evaluate(() => {
            const query = (q,lang) => window.wohSearch.query(q,{lang,limit:15});
            return {
                edition:query('Genesis','de').some(hit => hit.path === '/de/library/genesis/'),
                mixed:query('Council of the Eternals','he')[0],
                translated:query('Elohim','he')[0]
            };
        });
        assert(edition);
        assert.equal(mixed.path,'/he/wiki/council-of-the-eternals/');
        assert.equal(mixed.lang,'he');
        assert.equal(mixed.bLang,'en');
        assert.equal(typeof mixed.snippet,'string');
        assert(!('bLang' in translated));
    });

    test('search-findability', async ({page,visit,assert,one,click,visible,hidden,check}) => {
        await visit('/he/wiki/elohim/');
        await click('.mast [data-search-toggle]');
        await visible('.search-modal--active');
        await visible('.search-result--nav[href="/datasets/"][hreflang="en"] small[lang="en"]');
        const field = one('#site-search-input');
        await field.fill('Elohim');
        await visible('.search-result[href="/he/wiki/elohim/"]');
        assert.equal(await one('.search-result').getAttribute('href'),'/he/wiki/elohim/');
        assert.equal(await one('.search-result').locator('.search-result__title small').count(),0);
        await field.fill('Council of the Eternals');
        const mixed = '.search-result[href="/he/wiki/council-of-the-eternals/"]';
        const marker = mixed + ' .search-result__title small[lang="he"]';
        await visible(marker);
        assert.equal(await one(marker).textContent(),await page.evaluate(() => window.__searchI18n.englishBody));
        assert.equal(await one(mixed).getAttribute('hreflang'),null);
        assert.equal(await one(mixed + ' .search-result__title bdi').getAttribute('lang'),'he');
        assert.equal(await one(mixed + ' .search-result__url bdi').getAttribute('lang'),'en');
        assert.equal(await one(mixed + ' .search-result__body').getAttribute('lang'),'en');
        await check('mixed-language');
        await field.fill('Sacred Geometry');
        await visible('.search-result[href="/he/wiki/sacred-geometry/"] .search-result__url bdi[lang="en"]');
        await field.fill('Gallery');
        const gallery = '.search-result[href="/he/gallery/"] .search-result__section';
        await visible(gallery);
        assert.match(await one(gallery).textContent(),/גלריה/);
        await field.fill('Myth Index');
        const fallback = '.search-result[href="/datasets/myth-index/"][hreflang="en"]';
        await visible(fallback + ' small[lang="en"]');
        assert.equal(await one(fallback + ' .search-result__title bdi').getAttribute('lang'),'en');
        assert.equal(await one(fallback + ' .search-result__body').getAttribute('lang'),'en');
        await field.fill('בראשית');
        const mark = '.search-result[href="/he/library/genesis-woh/"] .search-result__title mark';
        await visible(mark);
        assert.equal((await one(mark).textContent()).normalize('NFC'),'בְּרֵאשִׁית'.normalize('NFC'));
        await check('pointed-title');
        await field.fill('יְהוָה');
        await visible('.search-result[href="/he/wiki/yahweh/"]');
        await field.press('Enter');
        await page.waitForURL(url => url.pathname === '/he/wiki/yahweh/');
        // The mobile edition keeps the portrait inside Page details.
        if (!await one('.reading__meta').evaluate(el=>el.open)) {
            await click('.reading__meta > summary');
        }
        await visible('.wiki__portrait-image');
        await one('.wiki__portrait-image').scrollIntoViewIfNeeded();
        await page.waitForFunction(()=>{
            const img=document.querySelector('.wiki__portrait-image');
            return img?.complete && img.naturalWidth>0 && img.alt.trim();
        });
        await visit('/zh/graph/');
        await click('.mast [data-search-toggle]');
        await visible('.search-modal--active');
        await field.fill('龘');
        await visible('.search-modal__empty-state');
        await check('single-han-empty');
        await field.fill('神');
        await visible('.search-result:not(.search-result--nav)');
        await hidden('.search-modal__empty-state');
    });
}
