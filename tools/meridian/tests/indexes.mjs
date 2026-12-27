export default function indexes(test) {
    test('directory',async ({page,visit,assert,one,click,visible,hidden,check})=>{
        await visit('/read/#index');
        const field = one('#index-search');
        const links = page.locator('#index-results a[data-kind]');
        const total = await links.count();
        assert(total>1000);
        await click('#index [data-all]');
        assert.equal(await links.filter({visible:true}).count(),total);
        await click('#index [data-initial="G"]');
        assert.equal(new URL(page.url()).searchParams.get('letter'),'G');
        await field.fill('Elohim');
        await one('#index-kind').selectOption('wiki');
        const hit = '#index-results a[href$="/wiki/elohim/"]';
        await visible(hit);
        const other = page.locator('#index-results a:not([data-kind="wiki"]):visible');
        assert.equal(await other.count(),0);
        const filtered = page.url();
        await check('filtered');
        await click(hit);
        await page.waitForURL(url=>url.pathname==='/wiki/elohim/');
        // Read the illustration before navigating back. WebKit otherwise
        // reports the interrupted response as a failed network request.
        // On phones the portrait lives inside the information panel.
        await page.waitForLoadState('load');
        if (!await one('.reading__meta').evaluate(panel=>panel.open)) {
            await click('.reading__meta > summary');
        }
        await visible('.wiki__portrait-image');
        await one('.wiki__portrait-image').scrollIntoViewIfNeeded();
        await page.waitForFunction(selector=>{
            const image=document.querySelector(selector);
            return image?.complete && image.naturalWidth>0;
        },'.wiki__portrait-image',{timeout:12000});
        await page.goBack();
        assert.equal(page.url(),filtered);
        await visible(hit);
        assert.equal(await field.inputValue(),'Elohim');
        await click('#index [data-reset]');
        await field.fill('xmmiqlxj');
        await visible('.directory__empty');
        await click('#index [data-reset]');
        await hidden('.directory__empty');
        await visit('/he/read/#index');
        assert.equal(await links.count(),total);
        await one('#index-search').fill('Genesis');
        await visible('#index-results a[href$="/he/library/genesis-woh/"]');
    });

    // A title should stay under the same heading across the two indexes.
    // Also check links made before the encyclopedia grouped whole scripts.
    for (const scripts of [true,false]) test(scripts?'alphabets':'alphabets-noscript',
        async ({page,visit,assert,one,click,visible,check})=>{
            for (const [lang,book,wiki,old] of [
                ['ko','ㅊ','ㅇ','엘'], ['ja','さ','あ','エ'], ['zh','C','Y','耶'], ['zh-Hant','12劃','9劃','耶']
            ]) {
                const base='/'+lang+'/';
                await visit(base+'read/#index');
                const label='#index [data-initial="'+book+'"]';
                const href=await one(label).getAttribute('href');
                await click(label);
                const target='a[href$="'+base+'library/genesis-woh/"]';
                await visible(href+' '+target);
                if (scripts) {
                    assert.equal(new URL(page.url()).searchParams.get('letter'),book);
                    await page.reload({waitUntil:'load'});
                    await visible(label+'[aria-current]');
                    await visible(href+' '+target);
                    if (lang==='ja') {
                        await one('#index-search').fill('えろひむ');
                        await visible('#index-results a[href$="/ja/wiki/elohim/"]');
                    }
                } else assert.equal(new URL(page.url()).hash,href);
                await visit(base+'wiki/#letter-'+encodeURIComponent(old));
                const hit='#letter-'+wiki+' a[href$="'+base+'wiki/elohim/"]';
                await visible(hit);
                await visible('#letter-'+old);
                assert.equal(await one('#letter-'+old).getAttribute('data-initial'),wiki);
                if (scripts) {
                    await one('#wiki-group-by').selectOption('topics');
                    await one('#wiki-group-by').selectOption('alpha');
                    await visible(hit);
                    if (lang==='ja') {
                        await one('#wiki-search').fill('えろひむ');
                        await visible(hit);
                        await click('.mast [data-search-toggle]');
                        await visible('.search-modal--active #site-search-input');
                        await one('#site-search-input').fill('えろひむ');
                        const title='.search-result[href="/ja/wiki/elohim/"] .search-result__title mark';
                        await visible(title);
                        assert.equal(await one(title).textContent(),'エロヒム');
                        await page.keyboard.press('Escape');
                    }
                }
                await check(lang);
            }
        },{scripts});

    test('directions',async ({visit,one,assert,check})=>{
        for (const path of ['read','wiki']) {
            await visit('/he/'+path+'/');
            const positions=await one('.m-letters').evaluate(letters=>{
                const links=[...letters.querySelectorAll('a')];
                return ['א','ב','A','B'].map(letter=>links.find(a=>a.textContent===letter)?.getBoundingClientRect().x);
            });
            assert(positions[0]>positions[1] && positions[2]<positions[3],JSON.stringify(positions));
            await one('.m-letters').evaluate(letters=>letters.scrollIntoView({block:'center'}));
            await check('he-'+path);
        }
    });

    test('wiki',async ({page,visit,assert,one,click,visible,hidden,check})=>{
        await visit('/wiki/');
        const hits=page.locator('.wiki-section__link:visible');
        const total=await hits.count();
        assert(total>120);
        await one('#wiki-search').fill('Elohim');
        await visible('a.wiki-section__link[href$="/wiki/elohim/"]');
        assert(await hits.count() < total);
        await click('[data-layout-choice="grid"]');
        await one('#wiki-group-by').selectOption('topics');
        await visible('#wiki-articles[data-view="grid"][data-mode="topics"]');
        await click('#wiki-summaries');
        await visible('#wiki-articles .lexicon__entry:visible p:visible');
        await check('topics');
        await one('#wiki-group-by').selectOption('date');
        await visible('#wiki-articles[data-mode="date"]');
        await one('#wiki-search').fill('xmmiqlxj');
        await visible('#wiki-no-results');
        await click('#wiki-articles [data-reset]');
        await hidden('#wiki-no-results');
        assert.equal(await hits.count(),total);
        const first = '.lexicon__topics a[data-topic]';
        if (!await one(first).isVisible()) await click('.lexicon__topics summary');
        await click(first);
        assert(await hits.count()>0 && await hits.count()<total);
        const filtered = await hits.count();
        await page.reload({waitUntil:'load'});
        assert.equal(await hits.count(),filtered);
    });

    for (const scripts of [true,false]) test(scripts?'bibliography':'bibliography-noscript',
        async ({page,visit,one,assert,click,visible,hidden,focused,check})=>{
            await visit('/he/sources/');
            const links='#sources-letters a[href]';
            const count=await page.locator('.bib').count();
            assert(count>800);
            const headings=await page.locator(links).evaluateAll(items=>items.map(a=>{
                const head=document.querySelector(a.hash);
                return [a.textContent,head?.closest('.bib')?.dataset.letter,head?.querySelector('a')?.pathname];
            }));
            assert(headings.length>=26);
            for(const [label,letter,path] of headings) {
                assert.equal(label,letter);
                assert(path?.startsWith('/he/sources/'));
            }
            const choose='#sources-letters [data-letter="M"]';
            const target=await one(choose).getAttribute('href');
            await click(choose);
            if (!scripts) {
                await page.waitForURL(url=>url.hash===target);
                await visible(target+' a');
                await hidden('#sources-search');
                await hidden('.bib__preview');
                return;
            }
            await focused(target+' a');
            await page.waitForFunction(id=>{
                const r=document.querySelector(id).getBoundingClientRect();
                return r.y>=document.getElementById('sources-letters').getBoundingClientRect().bottom-1 && r.bottom<=innerHeight;
            },target);
            // Return to the control with keyboard focus. selectOption by
            // itself can operate a select tens of thousands of pixels away.
            const medium=one('#sources-medium-filter');
            await medium.focus();
            await medium.scrollIntoViewIfNeeded();
            await medium.selectOption('academic-paper');
            await focused('#sources-medium-filter');
            await page.waitForFunction(()=>{
                const r=document.getElementById('sources-medium-filter').getBoundingClientRect();
                return r.top>=0 && r.bottom<=innerHeight;
            });
            assert((await page.locator('.bib:visible').count())<count);
            await visible(links);
            assert(await page.locator(links).evaluateAll(items=>items.every(a=>!document.querySelector(a.hash).closest('.bib').hidden)));
            await check('medium');
            await one('#sources-sort').selectOption('newest');
            await hidden('#sources-letters');
            await click('.bibliography__status [data-reset]');
            await focused('#sources-search');
            await visible(links);
            await one('#sources-search').fill('Hamlets Mill');
            const title='h2 a[href$="/he/sources/hamlets-mill/"]';
            await visible(title);
            const row='.bib:has('+title+')';
            await click(row+' .bib__preview');
            await visible(row+' .bib__body:not([aria-busy]) .bib__open');
            assert.equal(await one(row+' .bib__open').getAttribute('href'),await one(title).getAttribute('href'));
            assert.equal(await one(row+' .bib__preview').getAttribute('aria-controls'),await one(row+' .bib__body').getAttribute('id'));
            await check('preview');
            await click(row+' .bib__preview');
            await hidden(row+' .bib__body');
            await click(title);
            await page.waitForURL(url=>url.pathname==='/he/sources/hamlets-mill/');
            // Read the illustration before navigating back. WebKit otherwise
            // reports the interrupted response as a failed network request.
            await one('img[src*="hamlets-mill-book"]').scrollIntoViewIfNeeded();
            await page.waitForFunction(selector=>{
                const image=document.querySelector(selector);
                return image?.complete && image.naturalWidth>0;
            },'img[src*="hamlets-mill-book"]',{timeout:12000});
            await page.goBack();
            await visible(title);
            assert.equal(await one('#sources-search').inputValue(),'Hamlets Mill');
        },{scripts});

    test('sequence',async ({page,visit,assert,one,click,visible,hidden,press,focused,check,theme})=>{
        const rtl=theme==='dark';
        await visit((rtl?'/he':'')+'/timeline/#age-of-aquarius');
        const tile='#age-of-aquarius .sequence__scene';
        const dialog='dialog.sequence__lightbox';
        const picture = async()=>{
            await page.waitForFunction(()=>{
                const img=document.querySelector('.sequence__viewer img');
                return img?.complete && img.naturalWidth>0;
            });
            const large=one('.sequence__viewer img');
            assert.equal(await large.getAttribute('src'),await one(tile).getAttribute('href'));
            assert.equal(await one(dialog+' p').textContent(),await one(tile+' img').getAttribute('alt'));
        };
        await click(tile);
        await visible(dialog+'[open]');
        await picture();
        const place=one(dialog+' .sequence__pager span');
        const position=await place.innerText();
        await press(rtl?'ArrowLeft':'ArrowRight');
        assert.equal(await place.innerText(),position.replace(/^1 /,'2 '));
        await picture();
        await check('viewer');
        await press(rtl?'ArrowRight':'ArrowLeft');
        assert.equal(await place.innerText(),position);
        await picture();
        await press('Escape');
        await hidden(dialog);
        await focused(tile);
        await press('Enter');
        await visible(dialog+'[open]');
        await click(dialog+' form button');
        await hidden(dialog);
        await focused(tile);
        await click('[data-preview-open]');
        await visible('.chronology__cinema[open]');
        await check('observatory');
        await press('Escape');
        await hidden('.chronology__cinema');
        await visible('[data-preview-open]:focus');
    });

    test('noscript',async ({page,visit,assert,one,click,visible})=>{
        await visit('/');
        await click('.mast__explore summary');
        await visible('.mast__atlas a[href$="/wiki/"]');
        await visit('/read/#index');
        assert(await page.locator('#index-results a[data-kind]:visible').count()>1000);
        await visit('/gallery/');
        const fallback = await one('.gallery__tile').getAttribute('href');
        assert(fallback.endsWith('.webp') || fallback.endsWith('.jpg'));
        await visit('/wiki/');
        assert(await page.locator('a.wiki-section__link:visible').count()>120);
        await visit('/library/genesis-woh/#c48p8');
        await visible('#c48p8');
        assert.equal(await page.locator('.library-book--enhanced').count(),0);
        assert.match(await one('#c48p8').innerText(),/children|those|these|Yosef/i);
        await visit('/he/map/');
        assert(await page.locator('.map-index a:visible').count()>125);
    },{scripts:false});
}
