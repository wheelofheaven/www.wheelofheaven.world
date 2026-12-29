import {readFileSync} from 'node:fs';

export default function collection(test) {
    test('library-discovery', async ({visit, one, click, assert, visible, hidden, width, check}) => {
        await visit('/library/');
        await visible('#library-comparisons');
        await hidden('#library-featured');
        if (width <= 768) {
            await hidden('#library-sort');
            await click('.catalogue__adjust');
            await visible('#library-sort');
            await click('.catalogue__adjust');
        }
        await click('button[aria-controls=library-featured]');
        await visible('#library-featured .catalogue__pick');
        await hidden('#library-comparisons');
        await one('#library-search').fill('gilgamesh');
        await hidden('#library-suggestions');
        await visible('#library-books a[data-book]:visible');
        await one('#library-search').fill('');
        await visible('#library-featured .catalogue__pick');
        await check('selected');
        await visit('/library/genesis-woh/lenses/');
        await visit('/library/#library-lenses');
        await visible('#library-lenses');
        await click('button[aria-controls=library-comparisons]');
        await click('#library-comparisons a[href$="/sheets/the-first-human/"]');
        await visible('#compare');
        assert.equal(await one('#pair-first').inputValue(),'GEN-WOH-2:7');
    });

    test('discovery-noscript', async ({visit, visible, hidden}) => {
        await visit('/library/');
        await visible('#library-featured a');
        await visible('#library-comparisons a');
        await hidden('.catalogue__choose');
        await visit('/sheets/the-decision-to-destroy-humankind/#p2');
        await hidden('#compare');
        await visible('#p2 .sheet__signs[lang="sux-Xsux"]');
        await visible('#p2 .passage__translit');
        await visible('#p2 .sheet__translation');
    }, {scripts:false});

    test('catalogue',async ({page,site,visit,assert,one,click,visible,hidden,focused,check})=>{
        await visit('/sources/tradition/hebrew/');
        await click('.tradition-hub__shelf');
        const rows = page.locator('#library-books a[data-book]');
        const shown = rows.filter({visible:true});
        const query = one('#library-search');
        const tradition = one('#library-tradition-filter');
        await visible('#library-books [data-tradition="hebrew-bible"]:visible');
        assert.equal(await tradition.inputValue(),'hebrew-bible');
        assert(await shown.count()>1);
        assert.equal(await page.locator('#library-books [data-book]:not([data-tradition="hebrew-bible"]):visible').count(),0);

        await one('#library-status-filter').selectOption('partial');
        await query.fill('exodus-woh');
        await click('#library-grid');
        await visible('#library-books[data-view="grid"] [data-book="exodus-woh"]');
        assert.equal(await shown.count(),1);
        assert.equal(new URL(page.url()).searchParams.get('status'),'partial');
        await page.reload({waitUntil:'load'});
        assert.equal(await query.inputValue(),'exodus-woh');
        assert.equal(await shown.count(),1);
        await visible('#library-grid[aria-pressed="true"]');
        await check('shelf');

        await query.fill('zz-no-such-edition');
        await visible('#library-no-results');
        assert.equal(await shown.count(),0);
        assert(await one('#random-book-btn').isDisabled());
        await click('#library-no-results [data-clear-all]');
        await focused('#library-search');
        await hidden('#library-no-results');
        const initial = await shown.count();
        assert(initial>0 && initial<await rows.count());
        await click('#library-more');
        assert(await shown.count()>initial);
        await click('#library-all');
        assert.equal(await shown.count(),await rows.count());

        await click('#library-list');
        await one('#library-sort').selectOption('group');
        await click('#library-expand-toggle');
        assert.equal(await shown.count(),0);
        await click('#library-expand-toggle');
        assert.equal(await shown.count(),await rows.count());
        await click('#library-tradition-rail-heading');
        await click('[data-collection="anatolian"]');
        await visible('#library-rows [data-book="appu-woh"]');
        assert.equal(await tradition.inputValue(),'anatolian');
        assert.equal(await shown.count(),await page.locator('#library-books [data-tradition="anatolian"]').count());

        // Published localized text and fallback to an English-only book.
        await visit('/he/library/');
        await query.fill('genesis-woh');
        await visible('[data-book="genesis-woh"][href="'+site+'/he/library/genesis-woh/"]');
        await query.fill('appu-woh');
        const fallback = '[data-book="appu-woh"][hreflang="en"]';
        await visible(fallback);
        assert.equal(await one(fallback).getAttribute('href'),site+'/library/appu-woh/');
        await check('fallback');
        await click(fallback);
        await visible('html[lang="en"] .library-book--enhanced[data-book-slug="appu-woh"]');
    });

    test('edition',async ({page,visit,site,assert,one,click,visible,press,check})=>{
        // Two Hittite fragments both number line 11. Reopening the second
        // must select that tablet column and leave the first line untouched.
        const id = 'c1p11-appu-woh-1-1a-ii-11';
        await visit('/library/appu-woh/#'+id);
        await visible('#'+id+'.library-book__paragraph--selected');
        assert.equal(await one('#'+id).getAttribute('data-ref-id'),'APPU-WOH-1.1A.II:11');
        assert.equal(await one('#c1p11').getAttribute('data-ref-id'),'APPU-WOH-1.1A.I:11');
        await press('b');
        await page.reload({waitUntil:'load'});
        await visible('#'+id+' [data-action="bookmark"][aria-pressed="true"]');
        await click('.mast .m-languages summary');
        const english = '.mast .m-languages a[hreflang="en"]';
        assert.equal(await one(english).getAttribute('href'),site+'/library/appu-woh/#'+id);
        await press('Escape');
        await visible('#'+id+'.library-book__paragraph--selected');
        await click('#c1p11 .library-book__para-num');
        await visible('#c1p11 [data-action="bookmark"][aria-pressed="false"]');
        await click('.mast .m-languages summary');
        const hebrew = '.mast .m-languages a[hreflang="he"]';
        assert.equal(await one(english).getAttribute('href'),site+'/library/appu-woh/#c1p11');
        assert.equal(await one(hebrew).getAttribute('href'),site+'/he/');

        // The English and Hebrew editions both publish chapter 2. Neither
        // publishes chapter 1. The translated link must retain the passage.
        await page.route('**/audio/**/manifest.json',route=>route.fulfill({
            headers:{'Access-Control-Allow-Origin':'*'},json:{chapters:[]}
        }));
        await visit('/library/lets-welcome-the-extraterrestrials/#c2p7');
        await visible('#c2p7.library-book__paragraph--selected');
        await press('j');
        await visible('#c2p8.library-book__paragraph--selected');
        await click('.mast .m-languages summary');
        await click(hebrew);
        await visible('html[lang="he"][dir="rtl"] #c2p8.library-book__paragraph--selected');
        assert.equal(page.url(),site+'/he/library/lets-welcome-the-extraterrestrials/#c2p8');
        await visible('#c2p8 .library-book__para-translation[lang="fr"]');
        await check('translated');
    });

    test('lenses',async ({page,visit,site,assert,one,click,press,visible,hidden,check})=>{
        const route = '/library/genesis-woh/lenses/1/';
        await visit(route+'?view=verse#v26');
        const active = '.genesis-card.is-target';
        const original = active+' [data-source-verse="26"] .genesis-verse__original[lang="he"][dir="rtl"]';
        await visible(original);
        assert.match(await one(original).innerText(),/[א-ת]/);
        assert.equal(await one('#genesis-select').inputValue(),'26');
        await click('#genesis-translit');
        await hidden(original+' .genesis-verse__translit');
        await click('#genesis-translit');
        await visible(original+' .genesis-verse__translit');
        await click('label[for="genesis-lens-3"]');
        await visible(active+' .genesis-pane--3');
        await hidden(active+' .genesis-pane--2');
        await press('4');
        await visible(active+' .genesis-pane--4');
        await click('[data-step="1"]');
        assert.equal(new URL(page.url()).hash,'#v27');
        await click('[data-step="-1"]');
        const shared = new URL(page.url());
        assert.equal(shared.hash,'#v26');
        assert.equal(shared.searchParams.get('lens'),'4');
        assert.equal(shared.searchParams.get('view'),'verse');
        assert.equal(await one('#genesis-edition').getAttribute('href'),site+'/library/genesis-woh/#c1p26');
        await check('meaning');

        // Change the saved preference first so the URL has to win.
        await press('2');
        await visible(active+' .genesis-pane--2');
        await visit(shared.pathname+shared.search+shared.hash);
        await visible(original);
        await visible(active+' .genesis-pane--4');
        assert(await one('#genesis-lens-4').isChecked());
        await click('#genesis-full');
        await visible('.genesis--js:not(.genesis--focus)');
        assert.equal(new URL(page.url()).hash,'#v26');
        assert(await page.locator('.genesis-card:visible').count()>1);
        await click('#genesis-compare');
        await hidden('.genesis-card .genesis-verse__original');
        await click('#genesis-compare');
        await visible('.genesis-card .genesis-verse__original');
        await check('chapter');

        await visit('/library/genesis-woh/lenses/12/?lens=4&view=verse#v1');
        await visible(active+' .genesis-pane--2');
        assert(await one('#genesis-lens-4').isDisabled());
        assert(!new URL(page.url()).searchParams.has('lens'));

        // Chapter one has no preceding link. Exercise a middle chapter,
        // where a button on each side moves the picker on narrow screens.
        await visit('/library/genesis-woh/lenses/12/');
        const trigger='.genesis-jump__summary';
        const panel='.genesis-jump__panel';
        await click(trigger);
        await visible(panel);
        const fits=await one(panel).evaluate(el=>{
            const rect=el.getBoundingClientRect();
            return rect.left>=-1 && rect.right<=innerWidth+1 && el.scrollWidth<=el.clientWidth+1;
        });
        assert(fits,'Chapter choices must fit without horizontal scrolling');
        assert.equal(await page.locator(panel+' .genesis-jump__chapter').count(),50);
        await check('chapters');
        await one(panel+' a[aria-current]').focus();
        await press('Escape');
        await hidden(panel);
        assert(await one(trigger).evaluate(el=>document.activeElement===el));
        await click(trigger);
        await click(panel+' a[href$="/lenses/50/"]');
        await page.waitForURL(url=>url.pathname==='/library/genesis-woh/lenses/50/');
        await visible(trigger);
        assert.equal(await page.locator(panel+' a[aria-current][href$="/lenses/50/"]').count(),1);
    });

    test('study',async ({page,visit,assert,one,click,visible,hidden,press,focused,frame,check})=>{
        await visit('/library/exodus-woh/#c3p1');
        await visible('#c3p1.library-book__paragraph--selected');
        const mobile = await one('#readerFabToggle').isVisible();
        const action = name => '#readerFabPanel [data-action="'+name+'"]';
        const content = one('.library-book__content');
        assert.equal(await content.getAttribute('data-font-size'),'medium');
        if (mobile) {
            await click('#readerFabToggle');
            const pct = await one('[data-reader-fab-progress]').textContent();
            assert.match(pct,/^\d+%$/);
            assert(parseInt(pct,10)>0 && parseInt(pct,10)<100);
            await click(action('font-increase'));
            await click(action('interlinear'));
            await visible('#c3p1 .library-book__para-original');
            await click(action('reference'));
            await visible('#c3p1 .library-book__para-reference');
            await hidden('#c3p1 .library-book__para-original');
            await visible(action('reference')+'[aria-pressed="true"]');
            await check('options');
            await click(action('reference'));
            await click(action('toc'));
            await visible('#readerFabToc[open]');
            await focused('button[data-reader-fab-toc-close]');
            await check('chapters');
            await click('#readerFabToc a[href="#chapter-13"]');
            await hidden('#readerFabToc');
        } else {
            await click('.library-book__settings-summary');
            await click('button[data-font-size="large"]');
            await click('button[data-reader-theme="sepia"]');
            await check('options');
            await click('.library-book__settings-summary');
            await click('.library-book__toc-link[href="#chapter-13"]');
        }
        assert.equal(new URL(page.url()).hash,'#chapter-13');
        await frame();
        const gap = await one('#chapter-13').evaluate(el =>
            el.getBoundingClientRect().top - parseFloat(getComputedStyle(document.documentElement).scrollPaddingTop));
        assert(Math.abs(gap)<4, 'Chapter 13 misplaced by '+gap+'px below the mast');
        assert.equal(await one('.library-book__toc-link[aria-current="location"]').getAttribute('href'),'#chapter-13');
        assert.equal(await content.getAttribute('data-font-size'),'large');
        await click('#c13p1 .library-book__para-num');
        await click('#c13p1 [data-action="note"]');
        const field = one(mobile?'#study-note-input':'.study-tools__note-input');
        const note = 'Compare chapter 3.\nMoses & משה';
        await field.fill(note);
        if (mobile) {
            await press('Escape');
            await visible('.study-note-dialog__confirmation');
            await click('.study-note-dialog__keep');
            assert.equal(await field.inputValue(),note);
            assert.match(await one('.study-note-dialog__quote').innerText(),/Moses/);
        }
        await check('note');
        await click(mobile?'.study-note-dialog__save':'[data-action="save-note"]');
        await one('#c13p1 [data-action="note"].has-note').waitFor({state:'attached'});

        // Use a native text selection and the actual color picker.
        const line = one('#c13p1 .library-book__para-translation');
        const quote = await line.innerText();
        await line.selectText();
        await visible('#highlight-picker [data-color="blue"]');
        await check('swatches');
        await click('#highlight-picker [data-color="blue"]');
        const mark = '#c13p1 mark.study-highlight';
        await visible(mark);
        await page.reload({waitUntil:'load'});
        await visible(mark);
        assert.equal(await one(mark).textContent(),quote);
        assert.equal(await content.getAttribute('data-font-size'),'large');
        if (mobile) {
            await click('#readerFabToggle');
            await click(action('bookmarks'));
        } else {
            assert.equal(await one('.library-book').getAttribute('data-reader-theme'),'sepia');
            await click('#study-panel-toggle');
        }
        await click('#study-tab-notes');
        const saved = '#study-panel-notes [data-ref="EXO-WOH-13:1"]';
        assert.equal(await one(saved+' .study-panel__item-note').textContent(),note);
        await check('saved-notes');
        await click(saved+' [data-action="goto"]');
        await visible('#c13p1.library-book__paragraph--selected');
        await one(mark).selectText();
        const remove = '#highlight-picker [data-action="remove-highlight"]:enabled';
        await visible(remove);
        await click(remove);
        await hidden(mark);
        assert.equal(await line.innerText(),quote);
        await page.reload({waitUntil:'load'});
        await visible('.library-book--enhanced');
        assert.equal(await page.locator(mark).count(),0);
    });

    test('listen-noscript',async ({page,visit,assert,one,click,visible,hidden})=>{
        await visit('/he/listen/');
        await visible('#listen-root noscript p');
        const slug='lets-welcome-the-extraterrestrials';
        await click('[data-slug="'+slug+'"] .recordings__editions a[hreflang="fr"]');
        await visible('html[lang="fr"] .chapter-audio summary');
        // The title and audio links precede the body of the book. Finish
        // loading the speaker portraits before leaving for the next book.
        await page.waitForLoadState('load',{timeout:15000});
        await click('.chapter-audio summary');
        const numbers=await page.locator('.library-book__chapter').evaluateAll(els=>els.map(el=>el.id.slice(8)));
        const tracks=await page.locator('.chapter-audio a').evaluateAll(links=>links.map(link=>link.href));
        assert(numbers.length,'An audiobook needs chapters');
        assert.deepEqual(tracks,numbers.map(n=>'https://assets.wheelofheaven.world/audio/fr/'+slug+'/c'+n+'.opus'));
        await visible('.chapter-audio a');
        await hidden('#audioPlayer');
        await visit('/library/genesis-woh/');
        assert.equal(await page.locator('.chapter-audio').count(),0);
    },{scripts:false});

    test('audio-arrival',async({page,visit,assert,one,visible,hidden,frame})=>{
        // The published recording can become available after the first paint.
        // Do not move the text or a selected line when the play button appears.
        const book='extraterrestrials-took-me-to-their-planet';
        const path='/audio/de/'+book+'/manifest.json';
        const calls=[];
        let reveal;
        const ready=new Promise(resolve=>{reveal=resolve});
        await page.route('**/audio/**',async route=>{
            const url=new URL(route.request().url());
            calls.push(url.pathname);
            if(url.pathname!==path) return route.abort();
            await ready;
            return route.fulfill({headers:{'Access-Control-Allow-Origin':'*'},json:{
                book, lang:'de', chapters:[{n:1},{n:2},{n:3}]
            }});
        });
        const button='.library-book__title-listen';
        const selector='#c3p133.library-book__paragraph--selected';
        const measure=async()=>one(selector).evaluate(row=>[
            document.querySelector('.library-book__title-row').getBoundingClientRect().height,
            row.getBoundingClientRect().top
        ]);
        try {
            await visit('/de/library/'+book+'/#c3p133');
            await visible(selector);
            await frame();
            await hidden(button);
            const before=await measure();
            reveal();
            await visible('body.woh-audio-available '+button);
            await frame();
            const after=await measure();
            assert.equal(before[0],after[0],'The play button rewrapped the title');
            assert(Math.abs(before[1]-after[1])<=1,JSON.stringify({before,after}));
            assert.deepEqual(calls,[path]);
        } finally {
            reveal();
        }
    },{when:(_,theme)=>theme==='light'});

    test('listen',async ({page,visit,site,assert,one,click,visible,hidden,focused,press,frame,check})=>{
        const data = name => JSON.parse(readFileSync(new URL('../../../data/'+name,import.meta.url),'utf8'));
        const {books} = data('audioplays.json');
        const slug = 'lets-welcome-the-extraterrestrials';
        const entry = '.recordings__entry[data-slug="'+slug+'"]';
        await visit('/he/library/');
        await one('#library-search').fill(slug);
        const other = '[data-book="'+slug+'"]:not([data-audioplay])';
        await visible(other+' .catalogue__name small bdi[lang="en"]');
        await visible(other+' .catalogue__name small bdi[lang="fr"]');
        await one('#library-search').fill('');
        await click('#library-audioplay-toggle');
        const matches = await page.locator('#library-books a[data-book]:visible').evaluateAll(rows=>rows.map(r=>r.dataset.book));
        assert.deepEqual(matches.sort(),books.filter(book=>book.languages.includes('he')).map(book=>book.slug).sort());
        await check('recordings');
        await click('#library-audio-languages');
        await visible('html[lang="he"] #listen-root');
        for (const book of books) {
            const row = one('.recordings__entry[data-slug="'+book.slug+'"]');
            const codes = row.locator('.recordings__editions a');
            assert.deepEqual(await codes.evaluateAll(links=>links.map(link=>link.hreflang)),book.languages);
            for (const language of book.languages) {
                const href = site+(language==='en'?'':'/'+language)+'/library/'+book.slug+'/';
                assert.equal(await row.locator('a[hreflang="'+language+'"]').last().getAttribute('href'),href);
            }
        }
        await visible(entry+' h2 a[hreflang="en"] .recordings__other');
        await hidden(entry+' .recordings__preferred');
        await check('languages');

        // No media streams, speech, or external requests. Exercise the real
        // controller with a silent audio element and local chapter metadata.
        // Optionally supply the current French release manifest to check
        // streaming formats and chapter labels against production.
        const base = 'audio/fr/'+slug+'/';
        const {chapterFiles} = data('library/'+slug+'/_meta.json');
        const chapters = chapterFiles.map(({n,title})=>({
            n,title,duration_seconds:100,timing_url:base+'c'+n+'.timing.json',audio_url:base+'c'+n+'.opus'
        }));
        const manifest = process.env.MERIDIAN_AUDIO_MANIFEST
            ? JSON.parse(readFileSync(process.env.MERIDIAN_AUDIO_MANIFEST,'utf8'))
            : {book:slug,lang:'fr',chapters};
        assert.deepEqual(manifest.chapters.map(c=>c.n),chapters.map(c=>c.n));
        // Simulate a stale cached list including unpublished chapters.
        manifest.chapters = [{n:1},...manifest.chapters,{n:4}];
        await page.addInitScript(()=>{
            window.WOH_ASSETS_BASE = location.origin;
            window.Audio = class {
                paused = true;
                duration = Infinity;
                currentTime = 0;
                readyState = 1;
                appendChild() {}
                load() {}
                async play() { this.paused = false; this.onplay?.(); this.onplaying?.(); }
                pause() { this.paused = true; this.onpause?.(); }
            };
            if (window.speechSynthesis) speechSynthesis.speak = ()=>{ throw Error('Unexpected speech fallback'); };
        });
        const requests = [];
        await page.route('**/audio/**',route=>{
            const path = new URL(route.request().url()).pathname.slice(1);
            requests.push(path);
            if (path===base+'manifest.json') return route.fulfill({json:manifest});
            if (path.endsWith('.cinematic.json')) return route.fulfill({json:{scenes:[]}});
            if (path.endsWith('.timing.json')) return route.fulfill({json:{duration_seconds:100,paragraphs:[]}});
            return route.abort();
        });
        await click(entry+' .recordings__editions a[hreflang="fr"]');
        await visible('html[lang="fr"] body.woh-audio-available');
        const trigger=one('#listenTrigger');
        const originalName=await trigger.getAttribute('aria-label');
        const originalHelp=await trigger.getAttribute('title');
        const expectCaption=async name=>{
            assert(name && name.trim());
            assert.equal(await trigger.getAttribute('aria-label'),name);
            assert.equal((await trigger.textContent()).trim(),name);
        };
        await expectCaption(originalName);
        const expand = one('#audioExpandToggle');
        assert((await expand.textContent()).trim(),'Player toggle must have a name before media loads');
        await click('.library-book__title-listen');
        await visible('#audioPlayer.audio-player--playing:not([inert])');
        await expectCaption(await one('#audioPlayer').getAttribute('data-label-pause'));
        assert(await one('#audioPanel').evaluate(panel=>panel.inert));
        const glyph = one('#audioPlayer .audio-player__icon--pause svg');
        await visible('#audioPlayer .audio-player__icon--pause svg');
        assert(await glyph.evaluate(svg=>getComputedStyle(svg).fill!==getComputedStyle(svg.closest('button')).backgroundColor),
            'Pause glyph must contrast with the button fill');
        await expand.press('Enter');
        await focused('#audioProgress');
        await press('Escape');
        await focused('#audioExpandToggle');
        assert(await one('#audioPanel').evaluate(panel=>panel.inert));
        await click('#audioExpandToggle');
        await visible('#audioExpandToggle[aria-expanded="true"]');
        assert(!(await one('#audioPanel').evaluate(panel=>panel.inert)));
        const items = '#audioChapterMenu .audio-player__chapter-item';
        assert.deepEqual(await page.locator(items+'-num').allTextContents(),chapters.map(c=>String(c.n)));
        await click('#audioPlayPause');
        await visible('#audioPlayer.audio-player--paused');
        await expectCaption(originalName);
        assert.equal(await trigger.getAttribute('title'),originalHelp);
        await one('#audioProgress').press('ArrowRight');
        assert.equal(await one('#audioProgress').getAttribute('aria-valuenow'),'5');
        await check('player');

        // Put real chapter prose behind the bar, then move the sidebar
        // across the breakpoint while the same player stays open.
        const initial = page.viewportSize();
        await one('#c2p40').scrollIntoViewIfNeeded();
        for (const width of [768,1000,768]) {
            await page.setViewportSize({width,height:initial.height});
            await frame();
            const rail = width>=1000?'.library-book__rail':'.library-book__container';
            await visible(rail+' > .library-book__sidebar');
            if (width<1000) {
                await click('#readerFabToggle');
                await visible('#readerFabPanel [data-action="listen"]');
                await click('#readerFabToggle');
            }
            await click('#audioExpandToggle');
            await visible('#audioExpandToggle[aria-expanded="false"]');
            await click('#audioExpandToggle');
            await visible('#audioPlayer.audio-player--paused.audio-player--expanded');
            assert.equal(await one('#audioProgress').getAttribute('aria-valuenow'),'5');
        }
        await page.setViewportSize(initial);
        await frame();
        await page.locator(items).last().click();
        await visible(items+':last-child.is-current');
        assert(requests.includes(base+'c2.timing.json') && requests.includes(base+'c3.timing.json'));
        assert(!requests.some(path=>/\/c[14]\./.test(path)));
        await click('#audioClose');
        assert.equal(await one('#audioPlayer').getAttribute('aria-hidden'),'true');
        assert(await one('#audioPlayer').evaluate(player=>player.inert));
    });
}
