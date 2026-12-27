import {locales, prefix} from '../context.mjs';

const openLink = '.kg__card-open';
const topic = 'elohim-hypothesis';
const topicLink = '.graph-index__list [id="topic:' + topic + '"] a';

export default function graphTests(test) {
    test('graph-localized', async ({page,visit,assert,one,visible,hidden,press,focused,check}) => {
        for (const lang of locales) {
            const base = prefix(lang);
            await visit(base + '/graph/#node=topic:' + topic);
            await visible('.kg.is-ready');
            await visible(openLink);
            const address = () => one(openLink).evaluate(a => a.pathname);
            assert.equal(await address(), base + '/topics/' + topic + '/');
            const title = await one(topicLink).textContent();
            assert.equal(await one('.kg__card-title').textContent(), title);
            assert.equal(await one('.kg__card-desc').getAttribute('lang'), lang);
            assert.equal(await one('html').getAttribute('dir'), lang === 'he' ? 'rtl' : 'ltr');
            const overlap = await page.evaluate(() => {
                const boxes = ['.kg__search','.kg__show-strip','.kg__view']
                    .map(s => document.querySelector(s).getBoundingClientRect());
                return boxes.some((b, i) => boxes.slice(i + 1).some(c =>
                    b.left < c.right && b.right > c.left && b.top < c.bottom && b.bottom > c.top));
            });
            assert(!overlap, lang + ' graph controls overlap');
            const search = one('#kg-search');
            await search.fill(title);
            await visible('#kg-hit-0');
            assert.equal(await one('#kg-hit-0 .kg__hit-name').textContent(), title);
            await search.fill('Elohim');
            await search.press('ArrowDown');
            await search.press('Enter');
            await focused(openLink);
            assert.equal(await address(), base + '/wiki/elohim/');
            assert.equal(new URL(page.url()).hash, '#node=/wiki/elohim/');
            if (lang === 'he') await check('rtl');
            await press('Escape');
            await focused('#kg-search');
            await hidden('.kg__card');
            if (lang === 'he') {
                await one('.kg__show-strip').focus();
                await press('Enter');
                await visible('#kg-show-panel');
                const offset = await one('[data-kind="topic"] .kg__switch').evaluate(
                    el => new DOMMatrix(getComputedStyle(el,'::after').transform).m41);
                assert(offset < 0, 'in RTL an enabled switch moves to the left');
                await check('rtl-filters');
                await press('Escape');
            }
            await search.fill('Flood-Myth Concordance');
            await search.press('Enter');
            assert.equal(await address(), '/datasets/flood-myths/');
            assert.equal(await one(openLink).getAttribute('hreflang'), 'en');
            if (lang !== 'en') await visible(openLink + ' .kg__en[lang="en"]');
            if (lang === 'fr') await check('english-fallback');
            await search.fill('Hamlet’s Mill: An Essay');
            await search.press('Enter');
            assert.equal(await address(), base + '/sources/hamlets-mill/');
            if (lang === 'ja') {
                await search.fill('仮');
                await visible('#kg-results [role="option"]:not([aria-disabled="true"])');
                await check('single-character');
            }
        }
    });

    test('graph-no-script', async ({page,visit,assert,one,hidden,visible,click,check}) => {
        await visit('/he/graph/');
        await hidden('.kg__search');
        await hidden('.kg-tools');
        await hidden('[data-copy-url]');
        await visible('noscript .kg__status');
        const links = await page.locator('.graph-index__list a').evaluateAll(list => list.map(a => a.pathname));
        assert.equal(new Set(links).size, Number(await one('[data-kind="topic"] .kg__row-count').textContent()));
        assert(links.every(s => s.startsWith('/he/topics/')));
        await check('index');
        await click(topicLink);
        await page.waitForURL(url => url.pathname === '/he/topics/' + topic + '/');
        await visible('a[href$="/he/graph/#node=topic:' + topic + '"]');
    }, {scripts:false});

    test('graph-zoom', async ({page,visit,assert,one,click,visible,hidden,press,focused,check}) => {
        for (const lang of ['en','de','he']) {
            await visit(prefix(lang) + '/graph/');
            await visible('.kg.is-ready');
            await click('.kg-tools__export summary');
            await visible('.kg-tools__menu');
            const overflow = await page.locator('.kg-tools__menu, .kg-tools__menu *').evaluateAll(items =>
                items.filter(item => {
                    const box = item.getBoundingClientRect();
                    return box.left < -1 || box.right > innerWidth + 1;
                }).map(item => item.outerHTML.slice(0,100)));
            assert.deepEqual(overflow, [], lang + ' export menu must fit at 200% text');
            const menuFillsRow = await one('.kg-tools__menu').evaluate(menu =>
                menu.clientWidth >= Math.min(menu.closest('.kg-tools').clientWidth, 13 * parseFloat(getComputedStyle(document.documentElement).fontSize)) - 3);
            assert(menuFillsRow, lang + ' export menu should fit its labels even when the summary is short');
            await check('export-' + lang);
            await press('Escape');
            await hidden('.kg-tools__menu');
            await focused('.kg-tools__export summary');
            await one('#kg-search').fill('Council of the Eternals');
            await press('Enter');
            await visible(openLink);
            assert.equal(await one(openLink).evaluate(a => a.pathname), prefix(lang) + '/wiki/council-of-the-eternals/');
            await check('card-' + lang);
        }
    }, {zoom:2,height:844,when:width => width <= 390});
}
