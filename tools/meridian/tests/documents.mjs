// Long-form reading, the writing archive and the guides. The library
// reader and the global saved-items menu have their own journeys.
const reporter = '/articles/the-reporter-at-the-razors-edge/';
const visibleRows = '.writing__entry:visible';

async function jump({page,one,click,visible,assert,frame,width}, link) {
    const hash = await one(link).getAttribute('href');
    assert(hash.startsWith('#'));
    if (width<=600) await one(link).tap();
    else await click(link);
    await page.waitForURL(url=>url.hash===hash);
    const id = decodeURIComponent(hash.slice(1));
    const target = '[id="'+id+'"]';
    await visible(target);
    await frame();
    const box = await one(target).boundingBox();
    assert(box.y>=0 && box.y<page.viewportSize().height, id+' landed at '+box.y);
    if (link.startsWith('.reading__chapters') || link.startsWith('#readerFabToc')) {
        const mast = await one('.mast').boundingBox();
        assert(box.y>=mast.y+mast.height-1, id+' covered by the mast');
        if (width<=1080) {
            const rail = await one('.reading__rail').boundingBox();
            assert(box.y>=rail.y+rail.height-1, id+' covered by the chapter menu');
        }
        const current = '.reading__chapters a[aria-current=location][href="'+hash+'"]';
        await one(current).waitFor({state:'attached'});
        assert.equal(await one('.reading__where').textContent(),(await one(current).textContent()).trim());
    } else if (await page.evaluate(()=>Math.ceil(scrollY+innerHeight)<document.documentElement.scrollHeight)) {
        // A final short closing paragraph may already be against the page end.
        await one('.guide__outline a[aria-current=location][href="'+hash+'"]').waitFor({state:'attached'});
    }
    return target;
}

// A locator click scrolls even a sticky mast into the centre of the viewport,
// artificially changing the current chapter. Use an actual viewport tap.
async function toolbar({page,one,visible,frame,width,touch}, selector) {
    await visible(selector);
    await frame();
    const box = await one(selector).boundingBox();
    const x = box.x + box.width / 2, y = box.y + box.height / 2;
    // Use the fixture's touch setting. Mobile WebKit can report zero
    // maxTouchPoints even when the browser accepts only touch input.
    if (width<=600 || touch) await page.touchscreen.tap(x,y);
    else await page.mouse.click(x,y);
}

async function open(t, selector) {
    const {one,click,visible}=t;
    if (!(await one(selector).evaluate(el=>el.open))) {
        const summary=selector+' > summary';
        if (selector==='.reading__contents' || selector==='.reading__meta') {
            await one(summary).scrollIntoViewIfNeeded();
            await toolbar(t,summary);
        } else await click(summary);
    }
    await visible(selector+'[open]');
}

async function archive({page,one,assert,click,visible,hidden,focused,check}, hit) {
    const query = '[data-writing-search]';
    const rows = page.locator(visibleRows);
    const count = await rows.count();
    assert(count>1);
    const counter = async ()=>assert.equal(Number(await one('[data-writing] [data-count]').innerText()),await rows.count());
    await counter();
    const year = one('[data-writing] select[name=year]');
    if (await year.isVisible()) {
        const [date] = await year.selectOption({index:1});
        assert.equal(new URL(page.url()).searchParams.get('year'),date);
        assert.equal(await page.locator(visibleRows+':not([data-year="'+date+'"])').count(),0);
        await year.selectOption('');
    }
    await one('[data-writing] select[name=sort]').selectOption('old');
    // A dispatch can also show the date of the event in its summary.
    const dates = await page.locator(visibleRows+' .writing__row > time').evaluateAll(nodes=>nodes.map(el=>el.dateTime));
    assert.deepEqual(dates,[...dates].sort());
    await one('[data-writing] select[name=sort]').selectOption('az');
    const titles = await page.locator(visibleRows+' .writing__name bdi').allTextContents();
    const collator = new Intl.Collator('en',{numeric:true,sensitivity:'base'});
    assert.deepEqual(titles,[...titles].sort(collator.compare));
    const link = '.writing__row[href$="'+hit+'"]';
    const title = await one(link+' .writing__name bdi').innerText();
    await one(query).fill(title);
    await visible(link);
    await counter();
    assert.equal(await rows.count(),1);
    await one('[data-summaries]').check();
    await visible(visibleRows+' .writing__summary');
    await check('summaries');
    await one(query).fill('xmmiqlxj');
    await visible('[data-writing] [data-empty]');
    await counter();
    assert.equal(await rows.count(),0);
    await click('[data-writing] [data-reset]');
    await focused(query);
    await hidden('[data-writing] [data-empty]');
    assert.equal(await rows.count(),count);
    assert.equal(new URL(page.url()).search,'');
    await one(query).fill(title);
    await click(link);
    await page.waitForURL(url=>url.pathname===hit);
    await visible('main h1');
}

// Capture what the real copy handler submits without touching the operating
// system clipboard or asking for access to any existing clipboard contents.
async function cite({page,one,click,visible,assert,check,frame}, format) {
    await page.evaluate(()=>{
        Object.defineProperty(navigator.clipboard,'writeText',{configurable:true,value:async text=>{
            window.testCitation = text;
        }});
    });
    await open({one,click,visible},'.reading .cite');
    await frame();
    // The contents bar must not obscure APA while the reader copies a
    // later format. Use hit testing as well as checking the element's box.
    const checkTarget = async selector => {
        const usable = await one(selector).evaluate(button=>{
            const rect=button.getBoundingClientRect();
            const x=rect.x+rect.width/2, y=rect.y+rect.height/2;
            if (rect.bottom<=0 || rect.top>=innerHeight) return true;
            return [y-11,y+11].every(at=>button.contains(document.elementFromPoint(x,at)));
        });
        assert(usable,selector+' is obscured on '+page.url());
    };
    await checkTarget('.cite__copy');
    const row = '.cite__format:has(.cite__format-label:text-is("'+format+'"))';
    const text = await one(row+' .cite__text').textContent();
    assert(text.includes(new URL(page.url()).pathname));
    await click(row+' .cite__copy');
    await visible(row+' .cite__copy--done');
    assert.equal(await page.evaluate(()=>window.testCitation),text);
    const feedback = row+' [role=status]';
    const success = await one('.reading .cite').getAttribute('data-copied');
    assert.equal(await one(row+' .cite__copy').textContent(),success);
    assert((await one(feedback).textContent()).includes(success));
    await checkTarget(row+' .cite__copy');
    await checkTarget('.cite__copy');
    const lang = await one('html').getAttribute('lang');
    await check('citation-'+lang+'-'+format);
    await page.evaluate(()=>Object.defineProperty(navigator.clipboard,'writeText',{
        configurable:true,value:async ()=>{throw new DOMException('Denied','NotAllowedError');}
    }));
    await click(row+' .cite__copy');
    await visible(feedback+':not(.visually-hidden)');
    assert.equal(await one(feedback).textContent(),await one('.reading .cite').getAttribute('data-copy-failed'));
    assert.equal(await page.evaluate(()=>getSelection().toString()),text);
}

async function note(t, id) {
    const {page,one,assert,visible,hidden,click,press,check,frame}=t;
    const marker = '#'+id+' a';
    const target = await one(marker).getAttribute('href');
    const touch = t.touch || await page.evaluate(()=>matchMedia('(hover: none)').matches);
    const before = page.url();
    if (touch) await one(marker).tap();
    else await one(marker).hover();
    await visible('#note-peek');
    assert.equal(page.url(),before);
    assert.equal(await one(marker).getAttribute('aria-describedby'),'note-peek');
    assert.equal(await one('#note-peek .claim-note__go').getAttribute('href'),target);
    await check('preview');
    await press('Escape');
    await hidden('#note-peek');
    if (touch) {
        await one(marker).tap();
        await visible('#note-peek');
        await one('#note-peek .claim-note__go').tap();
    } else await click(marker);
    await page.waitForURL(url=>url.hash===target);
    await visible(target);
    const back = target+' a[class*="backlink"]';
    assert.equal(await one(back).getAttribute('href'),'#'+id);
    await click(back);
    await page.waitForURL(url=>url.hash==='#'+id);
    await frame();
    const rect = await one(marker).boundingBox();
    assert(rect.y>=0 && rect.y<page.viewportSize().height);
}

async function claim({page,one,assert,visible,hidden,press,focused,click,frame,check,touch}, record) {
    const marker = record ? '.claim__marker[data-claim-id]' : '.claim__marker';
    const note = '#claim-note';
    const method = note+' .claim-note__method';
    const entry = note+' .claim-note__record';
    const close = note+' .claim-note__close';
    const trigger = one(marker);
    await trigger.focus();
    await frame();
    await press('Enter');
    await visible(note+'[role=dialog]');
    await focused(method);
    assert.equal(await one(method).getAttribute('href'),await trigger.getAttribute('href'));
    assert.equal(await one(note+' .claim-note__name').textContent(),await trigger.getAttribute('data-claim-label'));
    assert.equal(await one(note+' .claim-note__desc').textContent(),await trigger.getAttribute('data-claim-desc'));
    await check('claim');
    if (record) {
        const id = await trigger.getAttribute('data-claim-id');
        assert((await one(entry).getAttribute('href')).endsWith('/claims/'+id+'.json'));
        await press('Tab');
        await focused(entry);
    } else {
        await hidden(entry);
        await press('Shift+Tab');
        await focused(marker);
        await hidden(note);
        await press('Space');
        await focused(method);
    }
    await press('Tab');
    await focused(close);
    await press('Escape');
    await focused(marker);
    await hidden(note);
    assert.equal(await trigger.getAttribute('aria-expanded'),'false');
    if (!record) {
        await press('Enter');
        await press('Tab');
        await press('Tab');
        await hidden(note);
        const next = page.locator(marker).nth(1);
        assert(await next.evaluate(el=>el===document.activeElement));
        await click(marker);
        if (touch) await next.tap();
        else await next.click();
        await frame();
        await focused(method);
        assert.equal(await page.locator('.claim--active').count(),1);
        await click(close);
        assert.equal(await page.locator('.claim--active').count(),0);
    }
}

export default function documents(test) {
    const printBook = '/publishing/wheel-of-heaven/';
    test('publishing',async ({page,site,visit,assert,one,click,press,visible,hidden,focused,check})=>{
        await visit('/publishing/');
        await check('publishing');
        assert.equal(await page.locator('.endpaper__shelf a[href$="/publishing/"]').count(),1);
        await click('.ph-actions .m-button');
        await page.waitForURL(site+printBook);
        await check('book');
        await click('[data-turn="-1"]');
        assert.equal(await one('[data-caption]').innerText(),'The twelve ages');
        await click('[data-enlarge]');
        await visible('#proof[open]');
        await press('ArrowLeft');
        await page.evaluate(()=>Promise.all([...document.querySelectorAll('.ph-sheet img')].map(img=>img.decode())));
        assert.match(await one('#sheet-title').innerText(),/Colour plates/);
        await check('plates');
        await press('Escape');
        await hidden('#proof');
        await focused('[data-enlarge]');

        await one('#folio').fill('205');
        await click('#page-form button');
        await page.waitForURL(site+printBook+'?page=205#companion');
        await visible('#finder-result a[href$="#iii-the-warning"]');
        await visible('#finder-result a[href$="#iv-the-ark"]');
        await click('[data-page="453"]');
        await visible('#finder-result a[href$="#fn-2"]');
        await page.goBack();
        await visible('#finder-result a[href$="#iv-the-ark"]');
        assert.equal(await one('#folio').inputValue(),'205');

        await visit('/publishing/');
        await one('#reader-page').fill('143');
        await click('.ph-field button');
        await page.waitForURL(site+printBook+'?page=143#companion');
        await visible('#finder-result a[href$="#c1p26"]');
        await check('sources');
        await click('#finder-result a[href$="#c1p26"]');
        await visible('#c1p26.library-book__paragraph--selected');
    });

    test('publishing-noscript',async ({visit,assert,page,visible,hidden,check})=>{
        await visit(printBook);
        await hidden('#page-form');
        await hidden('[data-enlarge]');
        await visible('#companion a[href="#contents"]');
        await visible('.ph-samples a[data-leaf]');
        assert.equal(await page.locator('#contents li a').count(),15);
        await check('print-chapters');
    },{scripts:false,when:(_,theme)=>theme==='light'});

    test('copy-markdown',async ({page,width,theme,assert,visit,one,press,focused,check,failed})=>{
        // The remote file and clipboard are both local test doubles.
        const source='# Original script\n\nאֱלֹהִים';
        const itemMode=theme==='light';
        await page.addInitScript(useItems=>{
            const clipboard={writeText:async value=>{window.written=value;}};
            if(useItems && window.ClipboardItem) clipboard.write=async items=>{
                window.activeAtWrite=navigator.userActivation?.isActive ?? true;
                const blob=await items[0].getType('text/plain');
                window.written=await blob.text();
            };
            Object.defineProperty(navigator,'clipboard',{configurable:true,value:clipboard});
        },itemMode);
        let calls=0;
        await page.route('https://raw.githubusercontent.com/wheelofheaven/data-content/**',async route=>{
            calls++;
            const success=calls===1;
            await route.fulfill({status:success?200:404,headers:{'Access-Control-Allow-Origin':'*'},
                contentType:'text/plain; charset=utf-8',body:success?source:'missing'});
        });
        const prefix=width<600?'/he':theme==='dark'?'/fr':'';
        await visit(prefix+'/wiki/elohim/');
        const selector='.reading__source [data-action="copy-md"]';
        const button=one(selector);
        const title=(await button.textContent()).trim();
        assert(title.length);
        assert.equal(await page.getByRole('button',{name:title,exact:true}).count(),1);
        await button.focus();
        for (const state of ['success','failure']) {
            await press('Enter');
            await page.waitForFunction(([sel,key])=>{
                const target=document.querySelector(sel);
                return !target.hasAttribute('aria-disabled') && target.textContent.trim()===target.dataset[key];
            },[selector,state]);
            await focused(selector);
            assert.equal(await page.evaluate(()=>window.written),source);
        }
        if(itemMode && await page.evaluate(()=>!!window.ClipboardItem)) {
            assert(await page.evaluate(()=>window.activeAtWrite),'Missing user activation at clipboard request');
        }
        assert.equal(calls,2);
        // Only the intentionally missing second response is expected.
        const url=await button.getAttribute('data-md-url');
        assert(failed.delete('404 '+url),'Did not receive the simulated missing source');
        await check('feedback');
        await page.waitForFunction(([sel,initial])=>document.querySelector(sel).textContent.trim()===initial,
            [selector,title]);
        await focused(selector);
    });

    test('writing',async t=>{
        const {visit,page,assert,one,click,hidden}=t;
        await visit('/articles/?type=comparison');
        await hidden('[data-lead]');
        if (t.width <= 576) {
            const filters = await page.locator('.writing__filters select:visible').all();
            assert(filters.length, 'Missing writing filters');
            for (const field of filters) {
                assert((await field.boundingBox()).height>=44,'Filter too short for touch');
            }
        }
        const rows = page.locator(visibleRows);
        assert(await rows.count()>0);
        assert.equal(await page.locator('.writing__entry:not([data-type=comparison]):visible').count(),0);
        const kind = one('[data-writing] [name=kind]');
        const category = one('[data-writing] [name=category]');
        await kind.selectOption('articles');
        const [selected] = await category.selectOption({index:1});
        assert.equal(new URL(page.url()).searchParams.get('category'),selected);
        assert(await rows.count()>0);
        assert((await rows.evaluateAll(els=>els.map(el=>el.dataset.category))).every(value=>value===selected));
        await kind.selectOption('news');
        assert(await category.isDisabled());
        assert.equal(await category.inputValue(),'');
        assert.equal(await page.locator('.writing__entry[data-kind=articles]:visible').count(),0);
        await click('[data-writing] [data-reset]');
        await archive(t,reporter);
    });

    test('newsroom',async t=>{
        await t.visit('/news/');
        t.assert.equal(await t.page.locator('.writing__entry:not([data-kind=news])').count(),0);
        for (const series of ['library','pursue']) {
            await t.click('[data-series="'+series+'"]');
            t.assert.equal(new URL(t.page.url()).searchParams.get('series'),series);
            const visible=await t.page.locator(visibleRows).evaluateAll(rows=>rows.map(row=>row.dataset.path));
            t.assert(visible.length && visible.every(path=>path.startsWith('/news/'+series+'-')));
        }
        await t.click('[data-series=""]');
        await archive(t,'/news/library-genesis-in-four-lenses/');
    });

    test('guide',async t=>{
        const {page,visit,assert,one,click,press,visible,hidden,check}=t;
        await visit('/start/');
        assert.equal(await page.locator('.aid-route__link:visible').count(),5);
        assert.equal(await page.locator('.guide__prose a[hreflang=en][href^="/datasets/"]').count(),0);
        await jump(t,'.aid-route__link[href="#verse"]');
        await visible('.aid-words__orig');
        assert.match(await one('.aid-words__orig').innerText(),/[א-ת]/);
        assert((await one('.library-quote__button').getAttribute('href')).endsWith('/library/genesis-woh/#c1p26'));
        await check('verse');
        await claim(t,false);
        for(const [path,scope] of [['/he/start/','.guide__prose'],['/he/read/','.paths__intro']]){
            await visit(path);
            const links=page.locator(scope+' a[href*="/datasets/"]');
            assert(await links.count()>0);
            for(const link of await links.all()){
                if((await link.getAttribute('href')).startsWith('/he/')) continue;
                assert.equal(await link.getAttribute('hreflang'),'en');
                assert.equal(await link.locator('small[lang=en][dir=ltr]').innerText(),'EN');
            }
        }
        await visit('/faq/#who-wrote-this');
        await visible('#who-wrote-this[open] .faq__answer');
        const search=one('[data-faq-search]');
        const all='[data-faq-all]';
        await search.fill(await one('#what-is-wheel-of-heaven summary').innerText());
        assert.equal(await page.locator('.faq__item:visible').count(),1);
        await click(all);
        await visible('#what-is-wheel-of-heaven[open] .faq__answer');
        await check('answer');
        await click(all);
        await hidden('#what-is-wheel-of-heaven .faq__answer');
        await search.fill('xmmiqlxj');
        await visible('[data-faq-none]');
        await hidden(all);
        await press('Escape');
        assert.equal(await search.inputValue(),'');
        await visible('#who-wrote-this[open] .faq__answer');
        await search.fill('xmmiqlxj');
        await open(t,'.guide__outline');
        await jump(t,'.faq__toc a');
        assert.equal(await search.inputValue(),'');
        await visit('/he/faq/');
        const question=await one('.faq__question span').innerText();
        await one('[data-faq-search]').fill(question);
        assert.equal(await page.locator('.faq__item:visible').count(),1);
        assert((await one('[data-faq-status]').innerText()).includes(question));
        await click('.faq__question:visible');
        await check('rtl');
    });

    test('reading-progress',async t=>{
        const {visit,page,one,visible,assert,check,click,frame,theme}=t;
        const path=theme==='dark'?'/he/wiki/elohim/':reporter;
        await visit(path);
        await page.waitForFunction(()=>window.PageProgress && document.getElementById('readingProgressBar'));
        const target=await page.evaluate(()=>{
            const entry=document.querySelector('.article__content,.wiki__content');
            const {top,height}=entry.getBoundingClientRect();
            const sections=[...entry.querySelectorAll('h2[id],h3[id]')];
            const halfway=sections.find(el=>el.getBoundingClientRect().top>top+height*.38);
            window.scrollTo({top:scrollY+halfway.getBoundingClientRect().top-60,behavior:'instant'});
            return halfway.id;
        });
        await page.waitForFunction(id=>window.PageProgress.getAll().some(r=>r.anchor===id),target);
        const location=await page.evaluate(()=>{
            const bar=document.getElementById('readingProgressBar').getBoundingClientRect();
            const area=document.getElementById('readingProgress').getBoundingClientRect();
            return {amount:bar.width/area.width,expected:window.scrollY/(document.documentElement.scrollHeight-innerHeight),
                offset:document.dir==='rtl'?area.right-bar.right:bar.left-area.left};
        });
        assert(Math.abs(location.amount-location.expected)<.005,JSON.stringify(location));
        assert(Math.abs(location.offset)<1,'Progress starts on wrong side');
        await visit('/start/');
        await visit(path);
        await open(t,'.reading__meta');
        const resume='[data-reading-resume] a';
        await visible(resume);
        assert.equal(await one(resume).getAttribute('href'),'#'+target);
        await check('resume');
        await click(resume);
        await page.waitForURL(url=>url.hash==='#'+target);
        await frame();
        const heading=page.locator('[id="'+target+'"]');
        const box=await heading.boundingBox();
        assert(box.y>=0 && box.y<page.viewportSize().height,'Resume lost the selected heading');
        assert(await heading.evaluate(h=>h===document.activeElement),'Resume should restore keyboard focus');
        if (t.width<=1080) assert(!await one('.reading__meta').evaluate(d=>d.open),'Page details obscure the reading');
    });

    test('article',async t=>{
        const {visit,one,click,press,visible,hidden,focused,check}=t;
        await visit(reporter);
        await open(t,'.reading__abstract');
        await check('abstract');
        await click('.reading__abstract summary');
        await open(t,'.reading__contents');
        const id=await jump(t,'.reading__chapters a[href="#the-bargain"]');
        await focused(id);
        if (await one('#readerFabToggle').isVisible()) {
            await toolbar(t,'#readerFabToggle');
            await visible('#readerFabPanel[aria-hidden=false]');
            await check('options');
            await press('Escape');
            await hidden('#readerFabPanel[aria-hidden=false]');
            await focused('#readerFabToggle');
            await toolbar(t,'#readerFabToggle');
            await toolbar(t,'#readerFabPanel [data-action=toc]');
            await visible('#readerFabToc[open]');
            await focused('button[data-reader-fab-toc-close]');
            await visible('#readerFabToc a[aria-current=location][href="#the-bargain"]');
            await check('chapters');
            const section = await jump(t,'#readerFabToc a[href="#the-veil"]');
            await hidden('#readerFabToc');
            await focused(section);
            await toolbar(t,'#readerFabToggle');
            await toolbar(t,'#readerFabPanel [data-action=metadata]');
            await hidden('#readerFabPanel[aria-hidden=false]');
            await focused('.reading__meta summary');
            await visible('.reading__meta[open] .reading__tools');
        }
        await open(t,'.reading__meta');
        await check('metadata');
        await press('Escape');
        await note(t,'fnref-1');
        await cite(t,'APA');
    });

    test('wiki-reading',async t=>{
        const {visit,one,page,assert,visible,hidden,check}=t;
        await visit('/wiki/precession/');
        await open(t,'.reading__contents');
        await jump(t,'.reading__chapters a[href="#cause-the-lunisolar-gravitational-torque"]');
        const input=one('[data-filter-references]');
        const row='#ref-hamlets-mill';
        const original=await one(row).getAttribute('value');
        await input.fill('Santillana');
        await visible(row);
        assert.equal(await one(row).getAttribute('value'),original);
        assert(await page.locator('.reading__ref[hidden]').count()>0);
        await check('sources');
        await input.fill('xmmiqlxj');
        await hidden(row);
        await note(t,'citeref-hamlets-mill-2');
        assert.equal(await input.inputValue(),'');
        await cite(t,'BibTeX');
        await visit('/he/wiki/elohim/');
        await open(t,'.reading__contents');
        await jump(t,'.reading__chapters a');
        assert.equal(await one('html').getAttribute('dir'),'rtl');
        await check('rtl');
        await claim(t,true);
        await cite(t,'BibTeX');
        await cite(t,'APA');
    });

    test('timeline-notes',async t=>{
        const {page,one,visit,click,assert,visible,hidden,check}=t;
        const path='/timeline/age-of-aquarius/';
        const fold='[data-notes-fold]';
        await visit(path);
        await hidden('#fn-1');
        assert.equal(await one('#fnref-1 a').textContent(),'[1]');
        assert.equal(await one('#fn-1 a').textContent(),'1.');
        await note(t,'fnref-1');
        await visible(fold+'[open]');
        await click(fold+' summary');
        await hidden('#fn-1');
        await page.evaluate(()=>dispatchEvent(new Event('beforeprint')));
        await visible('#fn-1');
        await page.evaluate(()=>dispatchEvent(new Event('afterprint')));
        await hidden('#fn-1');
        // A cold deep link must work before the reader has opened the list.
        await page.goto('about:blank');
        await visit(path+'#fn-27');
        await visible('#fn-27');
        const position=await one('#fn-27').boundingBox();
        assert(position.y>=0 && position.y<page.viewportSize().height,'Note must be visible on arrival');
        assert.equal(await one('#fn-27 a').getAttribute('href'),'#fnref-27');
        await check('numbered notes');
        await visit('/timeline/');
        // Finish the index's first lazy image requests before navigating.
        await page.waitForLoadState('networkidle');
        await click('.sequence__actions a[href$="/timeline/bibliography/"]');
        await visible('#info-title');
        assert.equal(await one('meta[name="ai.content_type"]').getAttribute('content'),'CollectionPage');
        await check('bibliography');
    });

    test('work-article',async({site,one,visit,assert,check})=>{
        for (const [book,article] of [['/library/gilgamesh-woh/','/wiki/epic-of-gilgamesh/'],['/he/library/genesis-woh/','/he/wiki/genesis/']]) {
            await visit(book);
            assert.equal(await one('.library-book__work-article a').getAttribute('href'),site+article);
            await check(book);
        }
    });

    test('reading-summary',async ({page,assert,visit,one,click,visible,hidden,check,width})=>{
        await visit('/wiki/elohim/');
        const summary='#reading-lede',button='.reading__expand';
        await visible(button);
        const text=(await one(summary).textContent()).trim();
        if(width<=576) {
            const preview=(await one(summary).innerText()).trim();
            assert(preview.endsWith('.') && text.startsWith(preview) && preview.length<text.length);
        }
        await click(button);
        assert.equal(await one(button).getAttribute('aria-expanded'),'true');
        assert.equal((await one(summary).innerText()).trim(),text);
        await click(button);
        assert.equal(await one(button).getAttribute('aria-expanded'),'false');
        await check('summary');
        if(width>576) {
            // No expander when all five desktop lines fit exactly.
            await visit('/wiki/hekhalot-literature/');
            await page.evaluate(()=>document.fonts.ready);
            const clipped=await one(summary).evaluate(el=>{
                const before=el.offsetHeight;
                const control=el.nextElementSibling;
                control.setAttribute('aria-expanded','true');
                const full=el.offsetHeight;
                control.setAttribute('aria-expanded','false');
                return full>before;
            });
            assert.equal(await one(button).isVisible(),clipped);
            return;
        }
        // No mid-abbreviation preview when the definition begins with U.S.
        await visit('/wiki/us-space-force/');
        await hidden(summary);
        await click(button);
        await visible(summary);
    });

    test('reading-layout',async t=>{
        const {visit,one,page,assert,visible,check,press}=t;
        await visit('/articles/anunnaki-and-the-elohim/');
        const table = '.reading__prose table';
        await visible(table+' thead td:first-child');
        assert.equal(await page.locator(table+' thead th:empty').count(),0);
        assert.equal(await page.locator(table+' tbody th[scope=row]').count(),await page.locator(table+' tbody tr').count());
        await check('matrix');

        await visit('/he/wiki/great-month/');
        await visible('.reading__language');
        await visible('.reading__prose[lang=en][dir=ltr]');
        const chapter='.reading__chapters a[lang=en][dir=ltr]';
        assert(await page.locator(chapter).count()>0);
        assert.equal(await page.locator('.reading__backmatter a[lang=en]').count(),0);
        if (await one('#readerFabToggle').isVisible()) {
            await toolbar(t,'#readerFabToggle');
            await toolbar(t,'#readerFabPanel [data-action=toc]');
            const copiedTitle='#readerFabToc .reader-fab-toc__chapter-title[lang=en][dir=ltr]';
            await visible(copiedTitle);
            assert.equal(await one(copiedTitle).textContent(),(await one(chapter).textContent()).trim());
            await press('Escape');
            await t.hidden('#readerFabToc');
        }
        const formula = one('.reading__formula');
        await visible('.reading__formula[dir=ltr] .katex-display');
        if (await formula.evaluate(el=>el.scrollWidth>el.clientWidth+1)) {
            await visible('.reading__formula[tabindex="0"]');
            await formula.scrollIntoViewIfNeeded();
            await formula.focus();
            await t.frame();
            await t.focused('.reading__formula');
            // A sustained key followed by a second press also exercises
            // keyboard scrolling on touch browsers after a modal closes.
            await page.keyboard.press('ArrowRight',{delay:250});
            await press('ArrowRight');
            await page.waitForFunction(()=>document.querySelector('.reading__formula').scrollLeft>0);
        }
        await check('formula');

        await visit('/timeline/age-of-aquarius/');
        const quote = '.reading__prose .scripture__interlinear[lang=he][dir=rtl]';
        await visible(quote);
        assert.match(await one(quote+' .scripture__interlinear-orig').textContent(),/[א-ת]/);
        assert(await one(quote+' .scripture__interlinear-translit').textContent());
        assert((await one('.timeline-page__navigation [rel=prev]').getAttribute('href')).endsWith('/timeline/age-of-pisces/'));
        await open(t,'.reading__meta');
        const earth = one('.timeline-page__earth-figure img');
        await earth.scrollIntoViewIfNeeded();
        await page.waitForFunction(()=>{
            const img=document.querySelector('.timeline-page__earth-figure img');
            return img.complete && img.naturalWidth>0;
        });
        assert((await one('.timeline-page__earth-link').getAttribute('href')).endsWith('/timeline/chronology/?age=12'));
        await check('age');

        await visit('/de/news/pursue-release-03-multi-agency-and-international/');
        await visible('.reading__prose .figure__caption');
        assert(await one('.reading__prose .figure__image').getAttribute('alt'));
        await check('dispatch');
    });

    test('reading-large-text',async t=>{
        const {visit,one,page,assert,visible,check}=t;
        await visit('/wiki/great-month/');
        await visible('.reading__formula .katex-display');
        // Mobile browsers can expand innerWidth to a wide child's extent,
        // so check the root layout box directly.
        const extra = await page.evaluate(()=>document.documentElement.scrollWidth-document.documentElement.clientWidth);
        assert(extra<=1,'Display math widened the page by '+extra+'px');
        const checkPanel = async selector=>{
            await t.frame();
            const box=await one(selector).boundingBox();
            assert(box.y>=0 && box.y+box.height<=page.viewportSize().height+1,selector+' is off screen');
        };
        await open(t,'.reading__contents');
        await checkPanel('.reading__contents > nav');
        const nav=one('.reading__contents > nav');
        assert(await nav.evaluate(el=>el.scrollWidth<=el.clientWidth+1),'Chapters require horizontal scrolling');
        await check('large-chapters');
        await open(t,'.reading__meta');
        await checkPanel('.reading__meta .reading__tools');
        await t.hidden('.reading__contents > nav');

        await visit('/de/news/pursue-release-03-multi-agency-and-international/');
        await visible('.reading__search-label');
        const input=one('[data-filter-references]');
        assert.equal(await one('.reading__search-label').innerText(),await input.getAttribute('placeholder'));
        await check('large-label');
    },{zoom:2,when:width=>width<=390});

    test('compare',async ({visit,page,one,click,hidden,visible,assert,check})=>{
        await visit('/sheets/the-decision-to-destroy-humankind/?pair=invalid,invalid');
        const first=one('#pair-first');
        const second=one('#pair-second');
        assert.equal(await first.inputValue(),'GEN-WOH-6:13');
        assert.equal(await second.inputValue(),'SBFL-WOH-1:2');
        await hidden('#pair-left .sheet__translation');
        await visible('#pair-left .sheet__original[lang=he][dir=rtl]');
        await first.selectOption('ATRA-WOH-II:vii.391');
        await visible('#pair-left .sheet__signs');
        assert.match(await one('#pair-left .sheet__rendering').innerText(),/Partial/);
        await second.selectOption('ATRA-WOH-II:vii.391');
        assert.equal(await first.inputValue(),'SBFL-WOH-1:2');
        await click('#pair-swap');
        await click('#pair-english');
        await visible('#pair-right .sheet__translation');
        await check('translated-pair');
        await page.evaluate(()=>Object.defineProperty(navigator,'clipboard',{
            configurable:true,value:{writeText:async value=>{window.copiedPair=value;}}
        }));
        await click('#pair-copy');
        const url=new URL(await page.evaluate(()=>window.copiedPair));
        assert.equal(url.searchParams.get('pair'),'ATRA-WOH-II:vii.391,SBFL-WOH-1:2');
        await visit('/sheets/');
        await visit(url.pathname+url.search+url.hash);
        await visible('#pair-left .sheet__translation');
        assert.equal(await first.inputValue(),'ATRA-WOH-II:vii.391');
        await click('#pair-left .pair__note');
        await page.waitForURL(url=>url.hash==='#p1');
        assert.equal(await one('#p1 .sheet__signs').textContent(),await one('#pair-left .sheet__signs').textContent());
    });

    test('sheets',async t=>{
        const {visit,page,assert,one,visible,click,check}=t;
        await visit('/sheets/');
        await click('.sheet__index-title[href$="/sheets/the-first-human/"]');
        await visible('.sheet__passage');
        await open(t,'.guide__outline');
        const row=await jump(t,'.guide__chapters a[href="#p5"]');
        const source=one(row+' .sheet__original');
        assert.equal(await source.getAttribute('dir'),'rtl');
        assert.match(await source.innerText(),/[א-ת]/);
        assert((await source.boundingBox()).y<(await one(row+' .sheet__translation').boundingBox()).y);
        assert((await one(row+' .sheet__passage-label').getAttribute('href')).endsWith('/library/genesis-woh/#c2p7'));
        await visible(row+' .sheet__note');
        await check('original');
        await open(t,'.guide__outline');
        await jump(t,'.guide__chapters a[href="#sheet-differences"]');
        await visible('.sheet__closing p');
        const address='/ref/QUR-WOH-15:26';
        const passage=one('.sheet__passage:has([href="'+address+'"])');
        const original=passage.locator('.passage__witness');
        const sourceText=(await original.textContent()).trim();
        assert.match(sourceText,/[\u0600-\u06ff]/);
        // Bring the manuscript into view before comparing rendered lines.
        // innerText may be empty on a deferred, offscreen subtree.
        await open(t,'.guide__outline');
        await jump(t,'.guide__chapters a[href="#'+await passage.getAttribute('id')+'"]');
        await original.scrollIntoViewIfNeeded();
        await page.evaluate(()=>document.fonts.ready);
        const witness=await original.innerText();
        assert.equal(witness.trim(),sourceText);
        await check('sheet-witness');
        await click('.sheet__address[href="'+address+'"]');
        await page.waitForURL(url=>url.pathname===address);
        await visible('.passage__witness');
        assert.equal(await one('.passage__witness').innerText(),witness);
        await visible('.passage__notes');
        await check('manuscript');
    });

    test('documents-noscript',async ({visit,one,page,click,visible,hidden,assert})=>{
        await visit('/articles/');
        await hidden('[data-writing-search]');
        await visible('.writing__entry .writing__summary');
        assert.equal(await page.locator(visibleRows).count(), await page.locator('.writing__entry').count());
        await visit('/he/wiki/elohim/');
        await click('.cite > summary');
        await visible('.cite__text');
        await hidden('.cite__copy');
        assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
        assert((await one('.claim__marker').getAttribute('href')).endsWith('/he/method/'));
        await click('.claim__marker');
        await page.waitForURL(url=>url.pathname==='/he/method/');
        await visible('main h1');
    },{scripts:false});
}
