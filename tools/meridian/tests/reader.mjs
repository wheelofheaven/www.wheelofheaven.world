import {fileURLToPath} from 'node:url';
import {engine} from '../context.mjs';

export default function readerTests(test) {
    test('from-bifrost',async({page,visit,one,visible,click,press,assert,site,check})=>{
        // Use the pinned previous theme's own writers. No old build, user
        // profile or hand-written localStorage schema is needed.
        const empty=site+'/__local_reader_test__/';
        await page.route(empty,route=>route.fulfill({
            contentType:'text/html',body:'<!doctype html><html lang="en"><title>Reader test</title><body></body></html>'
        }));
        await page.goto(empty);
        for(const file of ['library-storage','reading-list']){
            const path=fileURLToPath(new URL('../../../themes/bifrost/static/js/'+file+'.js',import.meta.url));
            await page.addScriptTag({path});
        }
        const note='Compare the singular and plural readings.';
        const quote='Let us make humankind';
        const ref='GEN-WOH-1:26';
        const book='genesis-woh';
        const old=await page.evaluate(({book,ref,note,quote})=>{
            const store=window.LibraryStorage;
            const meta={chapter:1,paragraph:26,bookTitle:'Genesis',quote};
            window.ReadingList.add({url:location.origin+'/wiki/elohim/',title:'Elohim',section:'Wiki'});
            store.setPreference('theme','sepia');
            store.setPreference('fontSize','large');
            store.addNote(book,ref,note,meta);
            store.addNote('appu-woh','APPU-WOH-1.1A.II:12','A second column.',{bookTitle:'Appu'});
            store.addBookmark(book,ref,'',meta);
            store.addHighlight(book,ref,'yellow',quote);
            store.updateProgress(book,{...meta,refId:ref,lang:'en',langs:['en','de'],scrollPosition:1337});
            store.addToHistory(book,meta.bookTitle,ref);
            return [store.getBookmarks(book)[0].refId,store.getNotes(book)[0].content,store.getProgress(book).anchor||null];
        },{book,ref,note,quote});
        assert.deepEqual(old,[ref,note,null]);
        await visit('/library/'+book+'/');
        const row='#c1p26.library-book__paragraph--selected';
        await visible(row+'.library-book__paragraph--noted.library-book__paragraph--bookmarked');
        await visible(row+' mark.study-highlight');
        assert.equal(await one(row+' mark.study-highlight').innerText(),quote);
        assert.equal(await one('.library-book').getAttribute('data-reader-theme'),'sepia');
        assert.equal(await one('.library-book__content').getAttribute('data-font-size'),'large');
        assert.equal(await one(row).getAttribute('data-ref-id'),ref);
        const {y,height}=await one(row).boundingBox();
        assert(y+height>0 && y<page.viewportSize().height,'Saved position is offscreen');
        await click('#study-panel-toggle');
        await click('#study-tab-notes');
        assert((await one('#study-panel-notes').innerText()).includes(note));
        await check('previous-note');
        await press('Escape');
        const exported=await page.evaluate(()=>window.LibraryStorage.exportNotes().notes.find(n=>n.bookSlug==='appu-woh'));
        await visit('/wiki/elohim/');
        assert.equal(await one('[data-bookmark]').getAttribute('aria-pressed'),'true');
        if(await one('.mast__toggle').isVisible()) await click('.mast__toggle');
        await click('.mast [data-toggle-reading-list]:visible');
        await click('[data-reading-list-tab="saved"]');
        await visible('[data-saved-list] a[href*="/wiki/elohim/"]');
        await click('[data-reading-list-tab="notes"]');
        const link='#readingListPanel a[href*="/library/appu-woh/"]';
        await visible(link);
        const href=await one(link).evaluate(node=>node.href);
        assert.equal(decodeURIComponent(new URL(href).hash),'#APPU-WOH-1.1A.II:12');
        assert.equal(exported.link,href);
        await click(link);
        await visible('.library-book__paragraph--selected.library-book__paragraph--noted[data-ref-id="APPU-WOH-1.1A.II:12"]');
    },{when:(_width,theme)=>theme==='light'});

    test('copy-book-record',async ({page,width,theme,assert,visit,one,visible,press,focused,check})=>{
        const edition=width<600 ? (theme==='light'?'he':'zh-Hant') : (theme==='light'?'de':'en');
        const record=edition==='he'?'en':edition;
        const base=lang=>lang==='en'?'':'/'+lang;
        const book='genesis-woh';
        const target='https://api.wheelofheaven.world/v1'+base(record)+'/library/books/'+book+'/';
        const data={kind:'Book',metadata:{slug:book,language:record}};
        const payload=JSON.stringify(data);
        let calls=0;
        await page.route('https://api.wheelofheaven.world/v1/**',async route=>{
            if(route.request().url()!==target) return route.abort();
            calls++;
            // A valid response for another edition must never reach the clipboard.
            const body=calls===1?payload:JSON.stringify({...data,metadata:{slug:book,language:'xx'}});
            await route.fulfill({body,contentType:'application/json',headers:{'Access-Control-Allow-Origin':'*'}});
        });
        await page.addInitScript(()=>{
            window.copies=[];
            const clipboard={writeText:async text=>window.copies.push(text)};
            if(window.ClipboardItem) clipboard.write=async items=>{
                const blob=await items[0].getType('text/plain');
                window.copies.push(await blob.text());
            };
            Object.defineProperty(navigator,'clipboard',{configurable:true,value:clipboard});
        });
        await visit(base(edition)+'/library/'+book+'/');
        const button=one('[data-book-json]');
        const link=one('.library-book__agent-buttons a');
        await visible('[data-book-json]');
        assert.equal(calls,0);
        assert.equal(await button.getAttribute('data-book-json'),target);
        assert.equal(await link.getAttribute('href'),target);
        assert.equal(await link.getAttribute('hreflang'),record);
        assert.equal(await one('#book-record-label [lang=en]').count(),edition===record?0:1);
        assert.equal(await one('link[rel=alternate][type="application/json"]').count(),edition===record?1:0);
        await button.focus();
        for(const status of ['ok','error']) {
            await press('Enter');
            await page.waitForFunction(key=>{
                const node=document.querySelector('[data-book-json]');
                return !node.hasAttribute('aria-disabled') &&
                    node.querySelector('[data-agent-label]').textContent===node.dataset[key];
            },status);
            await focused('[data-book-json]');
            assert.deepEqual(await page.evaluate(()=>window.copies),[payload]);
        }
        assert.equal(calls,2);
        await check('record');
    });

    test('book',async ({page,assert,visit,one,visible,hidden,click,press,frame,check})=>{
        await visit('/library/genesis-woh/#c48p8');
        await visible('.library-book--enhanced');
        // The title starts the page. Navigation stays in the footer and
        // the tradition link belongs with the other publication details.
        assert.equal(await page.locator('.library-book__page-header a[href*="#tradition-"]').count(),0);
        assert.equal(await page.locator('.library-book__sidebar a[href$="/library/#tradition-hebrew-bible"]').count(),1);
        assert.equal(await page.locator('footer .footer__trail a[href$="/library/"]').count(),1);
        const selected = '.library-book__paragraph--selected';
        const expectAt = async (id,chapter) => {
            await visible('#'+id+selected);
            await frame();
            const pos = await one('#'+id).boundingBox();
            assert(pos.y < page.viewportSize().height && pos.y + pos.height > 80,
                id+' is outside viewport at '+pos.y);
            assert((await one('#chapter-progress').textContent()).includes(String(chapter)));
        };
        await expectAt('c48p8',48);
        await press('j');
        await expectAt('c48p9',48);
        const german='.library-book__meta-row--languages a[hreflang="de"]';
        assert.equal(await one(german).evaluate(a=>a.hash),'#c48p9');
        await press('k');
        await expectAt('c48p8',48);
        await press('b');
        await visible('#c48p8 [data-action="bookmark"][aria-pressed="true"]');
        await press('n');
        await frame();
        assert(page.url().endsWith('#chapter-49'), page.url());
        await press('p');
        await frame();
        assert(page.url().endsWith('#chapter-48'),page.url());
        await click('#study-panel-toggle');
        await visible('#study-panel[open]');
        await check('bookmarks');
        await click('#study-panel-bookmarks [data-action="goto"]');
        await hidden('#study-panel');
        await expectAt('c48p8',48);
        await click('#c48p8 [data-passage-action="notes"]');
        await visible('#c48p8 .library-book__commentary-popover');
        await press('Escape');
        await hidden('#c48p8 .library-book__commentary-popover');
        const search=one('#library-book-search');
        await search.fill('49:28');
        await search.press('Enter');
        await expectAt('c49p28',49);
        assert.equal(await one(german).evaluate(a=>a.hash),'#c49p28');
        assert.equal(await search.inputValue(),'');
        await search.fill('Elohim');
        await visible('#library-search-bar:not([hidden])');
        await click('#library-search-clear');
        assert.equal(await search.inputValue(),'');
        await click('#interlinear-toggle');
        await visible('.library-book--interlinear');
        await click('#interlinear-menu-toggle');
        await click('#interlinear-menu [data-source="reference"]');
        await visible('.library-book--show-reference');
        await click('#interlinear-toggle');
        await hidden('.library-book--show-reference');
        await visit('/library/');
        await visit('/library/genesis-woh/#c48p8');
        await visible('#c48p8 [data-action="bookmark"][aria-pressed="true"]');
        await check('saved');
        await press('b');
        await visible('#c48p8 [data-action="bookmark"][aria-pressed="false"]');
        await press('j');
        await click(german);
        await visible('html[lang=de] #c48p9.library-book__paragraph--selected');
        assert(page.url().endsWith('/de/library/genesis-woh/#c48p9'));
        assert.equal(await one('.library-book__chapter-title').getAttribute('lang'),'en');
        assert.equal(await one('.library-book__toc-chapter-title').getAttribute('lang'),'en');
    });

    // The second surah is long enough for layout to be deferred in groups.
    // Navigation across the group and chapter edges must stay transparent.
    test('long-chapter',async ({visit,page,one,visible,press,frame,assert})=>{
        await visit('/library/quran/#c2p24');
        await visible('.library-book--enhanced');
        const at = async id=>{
            const row='#'+id+'.library-book__paragraph--selected';
            await visible(row);
            await frame();
            const box=await one(row).boundingBox();
            const mast=await one('.mast').boundingBox();
            assert(box.y < page.viewportSize().height && box.y + box.height > mast.y + mast.height,
                'Hidden behind the header or outside the viewport at '+id+': '+JSON.stringify(box));
            assert(page.url().endsWith('#'+id));
            assert.equal(await one(row+' .library-book__para-translation').getAttribute('lang'),'ar');
        };
        await at('c2p24');
        assert.equal(await page.locator('#chapter-2 .library-book__paragraph').count(),286);
        await press('j');
        await at('c2p25');
        await press('k');
        await at('c2p24');
        const search=one('#library-book-search');
        await search.fill('2:286');
        await search.press('Enter');
        await at('c2p286');
        await press('j');
        await at('c3p1');
        await press('k');
        await at('c2p286');
        await search.fill('114:6');
        await search.press('Enter');
        await at('c114p6');
        // Keep the result on screen when WebKit replaces the estimated
        // heights of the preceding surahs a few frames after the jump.
        await frame();
        await at('c114p6');
        await page.emulateMedia({media:'print'});
        assert.equal(await one('#chapter-2 .library-book__verses').evaluate(el=>getComputedStyle(el).contentVisibility || 'visible'),'visible');
    });

    test('speaker-flow',async ({page,assert,visit,one,visible,frame,check})=>{
        await page.route('**/audio/**/manifest.json',route=>route.fulfill({
            headers:{'Access-Control-Allow-Origin':'*'},json:{chapters:[]}
        }));
        // A single speaker, a pair and a quotation spanning two addresses.
        for (const [path,id,count] of [
            ['/library/the-book-which-tells-the-truth/','c1p40',1],
            ['/library/extraterrestrials-took-me-to-their-planet/','c3p133',2],
            ['/fr/library/extraterrestrials-took-me-to-their-planet/','c3p193',2]
        ]) {
            await visit(path+'#'+id);
            const row='#'+id+'.library-book__paragraph--selected';
            await visible(row);
            await one(row+' .library-book__speaker').evaluate(el=>el.scrollIntoView({block:'center'}));
            await frame();
            const box=await one(row).evaluate(el=>{
                const group=el.closest('.library-book__reading-paragraph');
                const start=group ? group.getBoundingClientRect().left+parseFloat(getComputedStyle(group).paddingLeft)
                    : el.querySelector('.library-book__para-content').getBoundingClientRect().left;
                const images=[...el.querySelectorAll('.library-book__speaker-image')].map(img=>img.getBoundingClientRect());
                // Measure the rendered words, not the paragraph's outer box.
                const words=el.querySelector('.library-book__para-translation');
                const text=document.createTreeWalker(words,NodeFilter.SHOW_TEXT);
                const range=document.createRange(),rects=[];
                while (text.nextNode()) {
                    range.selectNodeContents(text.currentNode);
                    rects.push(...[...range.getClientRects()].filter(r=>r.width>1));
                }
                const first=rects[0],second=rects.find(r=>r.top>first.top+first.height/2);
                return {start,first:first.left,second:second?.left,people:images.length,
                    end:images.at(-1).right,aligned:images.every(r=>r.top<first.bottom && r.bottom>first.top && r.bottom<=second?.top+2)};
            });
            assert.equal(box.people,count);
            assert(box.aligned && box.first>=box.end-1,JSON.stringify(box));
            assert(Math.abs(box.second-box.start)<=1,JSON.stringify(box));
            await check(id);
        }
    },{when:(_,theme)=>theme==='light'});

    test('speaker-targets',async ({page,assert,visit,one,visible,frame,check,width})=>{
        await page.route('**/audio/**/manifest.json',route=>route.fulfill({
            headers:{'Access-Control-Allow-Origin':'*'},json:{chapters:[]}
        }));
        for (const [path,id,people] of [
            ['/he/library/lets-welcome-the-extraterrestrials/','c2p95',['yahweh','rael']],
            ['/fr/library/extraterrestrials-took-me-to-their-planet/','c3p193',['yahweh','rael']],
            ['/library/the-book-which-tells-the-truth/','c1p7',['rael']]
        ]) {
            await visit(path+'#'+id);
            await visible('#'+id+'.library-book__paragraph--selected');
            const speakers = one('#'+id+' .library-book__para-gutter');
            await speakers.evaluate(el=>el.scrollIntoView({block:'center'}));
            await frame();
            // Both people must have independent, unobscured targets. This
            // includes a quotation with several units sharing one gutter.
            const targets = await speakers.locator('a[aria-label]:not(.library-book__para-num)').evaluateAll(links=>
                links.map(link=>{
                    const {x,y,width,height}=link.getBoundingClientRect();
                    const hit=document.elementFromPoint(x+width/2,y+height/2)?.closest('a') === link;
                    return {path:link.pathname,hit,width,height};
                }));
            assert.equal(targets.length,people.length);
            for (const [i,target] of targets.entries()) {
                assert(target.path.endsWith('/wiki/'+people[i]+'/'));
                assert(target.hit && target.width>=32 && target.height>=(width<=600?44:32),JSON.stringify(target));
            }
            await check(id);
        }
    },{zoom:2,when:(_,theme)=>theme==='light'});

    test('portrait-stack',async ({page,assert,visit,one,visible,frame,press,focused,check,touch})=>{
        await page.route('**/audio/**/manifest.json',route=>route.fulfill({
            headers:{'Access-Control-Allow-Origin':'*'},json:{chapters:[]}
        }));
        const toggle='#book-people .library-book__portrait-toggle';
        const people=one('#book-people');
        const faces=()=>people.locator('img').evaluateAll(images=>images.map(img=>{
            const {x,y,width,height}=img.getBoundingClientRect();
            const hit=document.elementFromPoint(x+width/2,y+height/2);
            return {x,width,linked:img.closest('a').contains(hit),folded:!!hit?.closest('button')};
        }));
        for (const [path,n] of [
            ['/library/the-book-which-tells-the-truth/',5],
            ['/he/library/extraterrestrials-took-me-to-their-planet/',4]
        ]) {
            await visit(path+'#book-people');
            await visible(toggle);
            await one(toggle).evaluate(el=>el.scrollIntoView({block:'center'}));
            await frame();
            assert.equal(await page.locator('.library-book__speaker--pair .library-book__portrait-toggle').count(),0);
            assert.equal(await one(toggle).getAttribute('aria-label'),await people.getAttribute('aria-label'));
            const before=await faces();
            assert.equal(before.length,n);
            assert(before.every((p,i)=>p.folded && (!i || Math.abs(p.x-before[i-1].x)<p.width)),JSON.stringify(before));
            const names=()=>people.locator('.library-book__portrait-text').evaluateAll(nodes=>
                nodes.map(node=>[node.innerText,node.offsetLeft,node.offsetTop]));
            const labels=await names();
            assert.equal(labels.length,n);
            if (touch) await one(toggle).tap();
            else await one(toggle).hover();
            await visible(toggle+'[aria-expanded=true]');
            const after=await faces();
            assert(after.every((p,i)=>p.linked && (!i || Math.abs(p.x-after[i-1].x)>p.width)),JSON.stringify(after));
            assert.deepEqual(await names(),labels);
            await check('open-'+n);
            if (touch) await people.locator('.library-book__meta-label').tap();
            else await page.mouse.move(2,2);
            await visible(toggle+'[aria-expanded=false]');
            await one(toggle).focus();
            await press('Enter');
            await visible(toggle+'[aria-expanded=true]');
            await press('Tab');
            await focused('#book-people a');
            await press('Escape');
            await focused(toggle);
            await visible(toggle+'[aria-expanded=false]');
            await check('closed-'+n);
        }
    });

    test('speaker-stack',async ({page,assert,visit,one,visible,frame,press,click,check,site,touch})=>{
        await page.route('**/audio/**/manifest.json',route=>route.fulfill({
            headers:{'Access-Control-Allow-Origin':'*'},json:{chapters:[]}
        }));
        // The books currently have no three-speaker passages. Insert a
        // separate test row before the deferred reader scripts initialise.
        await page.addInitScript(()=>document.addEventListener('readystatechange',()=>{
            const pair=document.querySelector('#c3p133 .library-book__speaker--pair');
            if (!pair) return;
            const row=document.createElement('div');
            row.className='library-book__paragraph';
            row.id='c3p9001';
            row.style.setProperty('--speaker-count',3);
            row.innerHTML='<div class="library-book__para-gutter"><a class="library-book__para-num" href="#c3p9001">1</a></div>'+
                '<div class="library-book__para-content"><div class="library-book__para-translation">A separate test row for opening three portraits without moving the text or changing the selection.</div></div>';
            const stack=pair.cloneNode(true);
            stack.classList.replace('library-book__speaker--pair','library-book__speaker--stack');
            stack.removeAttribute('title');
            stack.setAttribute('aria-label','Three portraits');
            const third=stack.firstElementChild.cloneNode(true);
            third.href='/wiki/elohim/';
            third.setAttribute('aria-label','The Elohim');
            third.querySelector('img').src=document.querySelector('#book-people a[href="/wiki/elohim/"] img').src;
            stack.append(third);
            row.firstElementChild.append(stack);
            pair.closest('.library-book__paragraph').before(row);
        },{once:true}));
        await visit('/library/extraterrestrials-took-me-to-their-planet/#c3p9001');
        const selected='#c3p9001.library-book__paragraph--selected';
        const toggle=selected+' .library-book__portrait-toggle';
        await visible(toggle);
        await one(toggle).evaluate(el=>el.scrollIntoView({block:'center'}));
        await frame();
        const lines=()=>one(selected+' .library-book__para-translation').evaluate(el=>{
            const range=document.createRange();
            range.selectNodeContents(el);
            return [...range.getClientRects()].map(r=>[r.x,r.width,r.y-el.getBoundingClientRect().y].map(Math.round));
        });
        const before=await lines();
        await one(toggle).focus();
        await press('Space');
        await visible(toggle+'[aria-expanded=true]');
        assert.deepEqual(await lines(),before);
        await press('Escape');
        await visible(toggle+'[aria-expanded=false]');
        await page.evaluate(()=>window.dispatchEvent(new Event('beforeprint')));
        await page.emulateMedia({media:'print'});
        assert(await one(toggle).isHidden());
        await page.emulateMedia({media:'screen'});
        await page.evaluate(()=>window.dispatchEvent(new Event('afterprint')));
        await visible(toggle);
        // As in book-print, let the reader finish restoring the position
        // before moving the mouse to a specific point in the text.
        await page.evaluate(()=>document.fonts.ready);
        await page.waitForTimeout(580);
        await one(toggle).evaluate(el=>el.scrollIntoView({block:'center',behavior:'instant'}));
        await frame();
        // Measure in screen CSS pixels. WebKit's automation coordinates
        // can still refer to the printed layout in a long chapter.
        const centre=selector=>one(selector).evaluate(el=>{
            const r=el.getBoundingClientRect();
            const x=r.x+r.width/2, y=r.y+r.height/2;
            if (!el.contains(document.elementFromPoint(x,y))) throw Error('Obscured portrait');
            return [x,y];
        });
        if (touch) await click(toggle);
        else await page.mouse.move(...await centre(toggle));
        await visible(toggle+'[aria-expanded=true]');
        await check('three-speakers');
        // Desktop Safari can focus the enclosing chapter on mousedown.
        // The destination must remain clickable through mouseup.
        const third=selected+' a[href="/wiki/elohim/"]';
        if (touch) await click(third);
        else await page.mouse.click(...await centre(third));
        await page.waitForURL(site+'/wiki/elohim/',{waitUntil:'domcontentloaded'});
    },{when:(_,theme)=>theme==='light'});

    test('reader-selection',async ({page,assert,visit,one,visible,hidden,frame,click,press,focused,check,touch})=>{
        await visit('/library/exodus-woh/#c13p1');
        await visible('#c13p1.library-book__paragraph--selected');
        const line=one('#c13p1 .library-book__para-translation');
        await line.evaluate(el=>el.scrollIntoView({block:'center'}));
        await frame();
        // A physical drag opens the site's quote controls and the reader's
        // swatches together. A programmatic selection only opens swatches.
        const rect=await line.evaluate(el=>{
            const text=document.createTreeWalker(el,NodeFilter.SHOW_TEXT).nextNode();
            const range=document.createRange();
            range.selectNodeContents(text);
            range.setEnd(text,Math.min(14,text.length));
            return range.getClientRects()[0].toJSON();
        });
        const select=async ()=>{
            if (touch) {
                // Seed one character in a non-editable line, then extend
                // with the keyboard. No desktop mouseup or quote bubble.
                await line.evaluate(el=>{
                    const text=document.createTreeWalker(el,NodeFilter.SHOW_TEXT).nextNode();
                    getSelection().setBaseAndExtent(text,0,text,1);
                });
                for(let i=0;i<12;i++) await press('Shift+ArrowRight');
                await visible('#highlight-picker [data-color=green]');
                return;
            }
            await page.mouse.move(rect.left+2,rect.y+rect.height/2);
            await page.mouse.down();
            await page.mouse.move(rect.right-.5,rect.y+rect.height/2,{steps:8});
            await page.mouse.up();
            await visible('#highlight-picker [data-color=green]');
            await visible('#highlightShare[aria-hidden=false] button[data-action=copy]');
        };
        await select();
        const selected=await page.evaluate(()=>getSelection().toString());
        assert(selected.length>=5);
        await check(touch?'keyboard-swatches':'both-toolbars');
        await press('Tab');
        await focused('#highlight-picker [data-color=yellow]');
        if (!touch) {
            for (let i=0;i<4;i++) await press('Tab');
            await focused('#highlightShare button[data-action=copy]');
        }
        await press('Escape');
        await hidden('#highlight-picker');
        await focused('#c13p1 .library-book__para-num');
        await select();
        if (touch) {
            await press('Tab');
            await press('Tab');
            await focused('#highlight-picker [data-color=green]');
            await press('Enter');
        } else await click('#highlight-picker [data-color=green]');
        const mark=one('#c13p1 mark.study-highlight');
        assert.equal(await mark.textContent(),selected.trim());
    },{when:(width,theme)=>width>=1024 && theme==='light'});

    test('cuneiform',async ({visit,one,press,assert,visible,hidden,focused,check})=>{
        await visit('/library/enuma-elish-woh/#c1p1');
        await visible('#c1p1.library-book__paragraph--selected');
        await press('o');
        const partial='#c1p1 .library-book__cuneiform-badge--partial';
        const summary=partial+' > summary';
        const warning=partial+' .library-book__cuneiform-warning';
        await visible(summary);
        await one(summary).focus();
        await press('Enter');
        await visible(warning);
        assert.match(await one(warning).innerText(),/reading aid/);
        assert.equal(await one(warning).evaluate(el=>el.closest('[lang]').lang),'en');
        await check('warning');
        await press('Escape');
        await hidden(warning);
        await focused(summary);
        await visible('#c1p1.library-book__paragraph--selected');
        const low='#c1p26 .library-book__cuneiform-badge--low';
        await one(low+' > summary').focus();
        await press('Space');
        await visible(low+'[open]');
        assert.match(await one(low).innerText(),/fragmentary/);
    });


    test('tablet-links',async({page,one,visit,assert,visible,press,hidden,check})=>{
        // A single number may occur in several columns of a tablet.
        // The old commentary fragment targets the first *annotated* row.
        for(const [book,fragment,ref] of [
            ['appu','c1p12','APPU-WOH-1.1A.II:12'],
            ['illuyanka','c1p16′','ILLU-WOH-1C.I:16p'],
            ['telipinu','c1p2′','TELI-WOH-1.I:2p'],
            ['song-of-hedammu','c1p3′','HEDA-WOH-1.26A.III:3p'],
            ['song-of-silver','c1p10′','SILV-WOH-1.2B.II:10p'],
            ['elkunirsha','c1p5','ELKU-WOH-1.1-1A.IV:5']
        ]) {
            await visit('/library/'+book+'-woh/#commentary-'+fragment);
            const selected='.library-book__paragraph--selected';
            const panel=selected+' .library-book__commentary-popover';
            await visible(panel);
            assert.equal(await one(selected).getAttribute('data-ref-id'),ref);
            assert.notEqual(await one('#'+fragment).getAttribute('data-ref-id'),ref);
            if(book==='appu') await check('tablet-note');
            await press('Escape');
            await hidden(panel);
        }
    },{when:(width,theme)=>theme==='light'});

    test('glossary', async({page,site,visit,assert,one,click,visible,hidden,focused,frame,check,width})=>{
        const prefix=width<=600?'/he':'/fr';
        const book=site+prefix+'/library/genesis-woh/';
        const term='wife-sister-type-scene';
        await visit(prefix+'/library/genesis-woh/#commentary-c20p2');
        const link='#commentary-c20p2 a[href="#'+term+'"]';
        await visible(link);
        // Compare the actual document. WebKit's timeOrigin can differ by
        // a millisecond across same-document history entries.
        const first=await page.evaluateHandle(()=>document);
        const sameDocument=()=>page.evaluate(original=>document===original,first);
        await click(link);
        await page.waitForURL(book+'#'+term);
        await visible('.book-glossary[open] dl[lang="en"][dir="ltr"] #'+term);
        await hidden('#commentary-c20p2');
        await frame();
        assert(await sameDocument(),'Glossary navigation replaced the book');
        await focused('#'+term);
        const position=await one('#'+term).boundingBox();
        assert(position.y>=-2 && position.y<page.viewportSize().height, JSON.stringify(position));
        assert(await page.locator('.book-glossary dt').count()>100);
        const back='#'+term+' .book-glossary__return';
        await visible(back);
        assert.equal(await one(back).getAttribute('href'),'#commentary-c20p2');
        assert.equal(await one(back).getAttribute('lang'),prefix.slice(1));
        await check('entry');
        assert.equal(await one('.mast [data-edition-link][hreflang="de"]').evaluate(a=>a.hash),'#'+term);
        await page.waitForFunction(()=>window.LibraryStorage.getProgress('genesis-woh')?.anchor==='c20p2');
        await click(back);
        await visible(link);
        await visible('#c20p2.library-book__paragraph--selected');
        await click(link);
        await visible(back);
        await page.goBack();
        await visible('#c20p2.library-book__paragraph--selected');
        const p=await one('#c20p2 .library-book__para-translation').boundingBox();
        assert(p.y+p.height>0 && p.y<page.viewportSize().height, JSON.stringify(p));
        assert(await sameDocument(),'Returning from the glossary reloaded the book');
    },{when:(_,theme)=>theme==='light'});

    test('wiki-preview',async({page,visit,assert,one,visible,hidden,focused,press,frame,check,touch,width})=>{
        const indexes=[];
        page.on('request',request=>{
            const {pathname}=new URL(request.url());
            if(pathname.startsWith('/data/wiki-previews/')) indexes.push(pathname);
        });
        await visit('/de/library/extraterrestrials-took-me-to-their-planet/#c3p133');
        const row='#c3p133';
        const people=row+' .library-book__speaker-layer';
        const first=people+'[href="/de/wiki/yahweh/"]';
        const second=people+'[href="/de/wiki/rael/"]';
        const preview='main #glossaryTooltip[role=tooltip]';
        await visible(row+'.library-book__paragraph--selected');
        await page.waitForLoadState('load');
        await hidden(preview);
        assert.deepEqual(indexes,[]);
        await one(row+' .library-book__para-num').focus();
        const read=async(target,name)=>{
            await press('Tab');
            await focused(target);
            await visible(preview);
            await frame();
            assert.equal(await one(target).getAttribute('aria-describedby'),'glossaryTooltip');
            assert.equal(await one('#glossaryTerm').innerText(),name);
            assert.equal(await one('#glossaryDefinition').getAttribute('lang'),'de');
            assert((await one('#glossaryDefinition').innerText()).includes(name));
            assert.equal(await page.locator(preview+' :is(a,button,input,[tabindex])').count(),0);
            const box=await one(preview).boundingBox();
            const mast=await one('.mast').boundingBox();
            const clear=await one(target).evaluate(link=>{
                const r=link.getBoundingClientRect();
                return link.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));
            });
            assert(clear,'A preview covered its own link');
            assert(box.y>=mast.y+mast.height && box.y+box.height<=page.viewportSize().height);
            assert(box.x>=0 && box.x+box.width<=width);
        };
        await read(first,'Jahwe');
        await read(second,'Raël');
        assert.equal(await one(first).getAttribute('aria-describedby'),null);
        await check('speaker');
        await press('Escape');
        await hidden(preview);
        await focused(second);
        assert.equal(await one(second).getAttribute('aria-describedby'),null);
        await visible(row+'.library-book__paragraph--selected');
        assert.equal(new URL(page.url()).hash,row);
        if(!touch && width>900) {
            await one(row+' .library-book__para-num').focus();
            await one(first).hover();
            await visible(preview);
            await one(preview).hover();
            // The note stays available after the pointer crosses the gap.
            await page.waitForTimeout(300);
            assert(await one(preview).isVisible());
            await page.mouse.move(width-10,5);
            await hidden(preview);
        }
        assert.deepEqual(indexes,['/data/wiki-previews/de.json']);
    });

    test('reading-language', async({page,site,visit,assert,one,click,visible,width,check,press,frame})=>{
        const code=width<=600?'ja':'de';
        const prefix='/'+code;
        await visit(prefix+'/articles/monotheism-is-the-wrong-question/');
        const related=prefix+'/articles/the-religion-of-religions/';
        await click('.reading__prose a[href="'+related+'"]');
        await page.waitForURL(site+related);
        await visible('html[lang="'+code+'"] main h1');
        await visit(prefix+'/timeline/age-of-aquarius/');
        const local='.scripture[data-book="joel"] .scripture__cite-link';
        const shared='.scripture[data-book="zephaniah-woh"] .scripture__cite-link';
        assert.equal(await one(local).getAttribute('hreflang'),code);
        assert.equal(await one(shared).getAttribute('hreflang'),'en');
        assert(!(await one(shared).getAttribute('title')).includes('Read this passage'));
        await visible(shared+' small[lang="en"]');
        await click(local);
        await page.waitForURL(site+prefix+'/library/joel/#c2p28');
        await visible('#c2p28.library-book__paragraph--selected');
        await visit(prefix+'/library/extraterrestrials-took-me-to-their-planet/#c3p133');
        const pair='#c3p133 .library-book__speaker--pair';
        await visible(pair);
        // The previous dialogue starts above the sticky header. Tab to it
        // and verify the keyboard can expose both full targets again.
        await one(pair+' a').focus();
        let reachedPrevious=false;
        for (let i=0;i<4;i++) {
            await press('Shift+Tab');
            await frame();
            const focus=await page.evaluate(()=>{
                const link=document.activeElement;
                const box=link.getBoundingClientRect();
                return {y:box.y, id:link.closest('.library-book__paragraph')?.id,
                    height:box.height, header:document.querySelector('.mast').getBoundingClientRect().bottom,
                    hit:link.contains(document.elementFromPoint(box.x+box.width/2,box.y+box.height/2))};
            });
            assert(focus.hit && focus.y>=focus.header-1 && focus.height>=24,JSON.stringify(focus));
            if(focus.id==='c3p132'){reachedPrevious=true;break}
        }
        assert(reachedPrevious,'The preceding speaker was unreachable');
        if(width<=600){
            for(const box of await page.locator(pair+' a').evaluateAll(links=>links.map(a=>a.getBoundingClientRect().toJSON()))) {
                assert(box.width>=32 && box.height>=44,JSON.stringify(box));
            }
        }
        await check('portraits');
        await click(pair+' a[href="'+prefix+'/wiki/rael/"]');
        await page.waitForURL(site+prefix+'/wiki/rael/');
        await visible('html[lang="'+code+'"] main h1');
    },{when:(_,theme)=>theme==='light'});

    test('citation-route',async({page,site,visit,assert,one,click,visible,width,check,frame})=>{
        // This work has one English reader. The source citation must
        // survive both the change of language and passage selection.
        const locale=width<=600?'he':'ja';
        await visit('/'+locale+'/wiki/menorah/');
        const verse='/library/zechariah-woh/#c4p10';
        const link='.reading__prose a[href="'+verse+'"]';
        assert.equal(await one(link).getAttribute('hreflang'),'en');
        await click(link);
        await page.waitForURL(site+verse);
        const target='html[lang="en"] #c4p10.library-book__paragraph--selected';
        await visible(target);
        await page.evaluate(()=>document.fonts.ready);
        await frame();
        assert.equal(await one(target).getAttribute('data-ref-id'),'ZEC-WOH-4:10');
        const line=await one(target+' .library-book__para-translation').boundingBox();
        const mast=await one('.mast').boundingBox();
        assert(line.y+line.height>mast.y+mast.height && line.y<page.viewportSize().height);
        await check('passage');
    },{when:(_,theme)=>theme==='light'});

    test('book-print',async ({visit,page,one,visible,hidden,frame,assert})=>{
        await visit('/library/genesis-woh/#c48p8');
        const row='#c48p8.library-book__paragraph--selected';
        await visible(row);
        const top=async()=>Math.round((await one(row).boundingBox()).y);
        const ink=()=>one(row+' .library-book__para-translation').evaluate(node=>getComputedStyle(node).color);
        const original=await one('html').getAttribute('data-theme');
        const dark='button[data-reader-theme="dark"]';
        await one(dark).evaluate(node=>node.click());
        await visible('.library-book--theme-dark');
        await page.evaluate(()=>document.fonts.ready);
        await frame();
        const before=await top();
        const screen=await ink();
        const notes=page.locator('.library-book__licensing-note[open]');
        const opened=await notes.count();
        await page.evaluate(()=>{
            window.dispatchEvent(new Event('beforeprint'));
            window.dispatchEvent(new Event('beforeprint'));
        });
        await page.emulateMedia({media:'print'});
        await page.evaluate(()=>document.fonts.ready);
        await frame();
        assert.notEqual(await ink(),screen);
        assert.equal(await ink(), 'rgb(33, 37, 41)');
        await visible('#book-licensing-heading');
        await visible('#book-references');
        await visible('#c50p26');
        await hidden('.library-book__toolbar');
        await hidden('.library-book__agent-section');
        await hidden('.mast');
        assert.equal(await page.locator('.library-book__licensing-note:not([open])').count(),0);
        await page.emulateMedia({media:'screen'});
        await page.evaluate(()=>window.dispatchEvent(new Event('afterprint')));
        await page.evaluate(()=>document.fonts.ready);
        await page.waitForTimeout(580);
        assert.equal(await notes.count(),opened);
        assert.equal(await one('html').getAttribute('data-theme'),original);
        assert.equal(await one(dark).getAttribute('aria-pressed'),'true');
        assert.equal(await ink(),screen);
        const end=await top();
        assert(Math.abs(end-before)<8,'Reading position before print '+before+', after '+end);
        assert(page.url().endsWith('#c48p8'));
    });

    test('print-return',async ({visit,page,one,visible,press,assert})=>{
        await visit('/library/genesis-woh/#c48p8');
        await visible('#c48p8.library-book__paragraph--selected');
        await one('button[data-reader-theme="dark"]').evaluate(node=>node.click());
        // Chromium paginates the full book even when only the first sheet
        // goes to an in-memory print job. This exercises its native events.
        for (const moved of [false,true]) {
            if (moved) {
                await press('PageDown');
                await press('PageDown');
            }
            await page.waitForTimeout(700);
            const anchor=await one('.library-book__paragraph--active').getAttribute('id');
            assert.equal(anchor==='c48p8',!moved);
            const position=async()=>Math.round((await one('#'+anchor).boundingBox()).y);
            const before=await position();
            const printed=await page.pdf({format:'A4',pageRanges:'1',tagged:true});
            assert(printed.length>1000);
            await page.waitForTimeout(680);
            const end=await position();
            assert(Math.abs(end-before)<8,anchor+' moved from '+before+' to '+end);
            assert.equal(await one('html').getAttribute('data-theme'),'dark');
            assert.equal(await one('.library-book').getAttribute('data-reader-theme'),'dark');
            assert(page.url().endsWith('#c48p8'));
        }
    },{when:(width,theme)=>engine==='chromium' && theme==='dark'});

    test('note-noscript',async({page,visit,one,assert,visible})=>{
        for(const [book,ref] of [
            ['appu-woh','APPU-WOH-1.1A.II:12'],
            ['gospel-of-thomas-woh','THOM-42'],
            ['etana-woh',"ETANA-WOH-SBH:r.10'"],
        ]) {
            await visit('/library/'+book+'/#'+encodeURIComponent(ref).replace(/'/g,'%27'));
            await visible('a.library-book__para-num:target');
            const row=one('.library-book__paragraph:has(a.library-book__para-num:target)');
            assert.equal(await row.getAttribute('data-ref-id'),ref);
            const {y}=await row.boundingBox();
            assert(y>=-18 && y<page.viewportSize().height,'Exported note is offscreen at '+y);
            assert.equal(await row.evaluate(node=>getComputedStyle(node).outlineStyle),'solid');
        }
    },{scripts:false});

    test('print-noscript',async({page,visit,assert,visible,hidden})=>{
        await page.emulateMedia({media:'print'});
        for (const sheet of ['the-first-human','the-decision-to-destroy-humankind']) {
            await visit('/sheets/'+sheet+'/');
            await visible('.sheet__text');
            await hidden('.mast');
            await hidden('.guide__rail');
            const texts=page.locator('.sheet__text');
            assert(await texts.count()>1);
            assert(await texts.evaluateAll(blocks=>blocks.every(block=>
                block.innerText.trim() && block.offsetHeight>0 &&
                (getComputedStyle(block).contentVisibility||'visible')==='visible'
            )));
        }
        await visit('/library/genesis-woh/');
        await visible('#book-licensing-heading');
        await visible('#book-references');
        await hidden('.library-book__toolbar');
        await visible('#c50p26');
        assert.equal(await page.locator('.library-book--enhanced').count(),0);
    },{scripts:false});

    test('catalogue-print',async ({visit,page,one,click,assert,frame,visible})=>{
        await visit('/library/');
        await visible('#library-more');
        const rows=page.locator('#library-books [data-book]');
        const shown=page.locator('#library-books [data-book]:visible');
        async function print(expected) {
            const initial=await shown.count();
            const label=one('#library-count bdi');
            const before=await label.textContent();
            const url=page.url();
            await page.evaluate(()=>window.dispatchEvent(new Event('beforeprint')));
            await page.emulateMedia({media:'print'});
            await frame();
            assert.equal(await shown.count(),expected);
            assert.equal(await label.textContent(),String(expected));
            await page.emulateMedia({media:'screen'});
            await page.evaluate(()=>window.dispatchEvent(new Event('afterprint')));
            await frame();
            assert.equal(await shown.count(),initial);
            assert.equal(await label.textContent(),before);
            assert.equal(page.url(),url);
        }
        assert(await rows.count()>await shown.count());
        await print(await rows.count());
        const filter=one('#library-status-filter');
        await filter.selectOption('partial');
        await print(await page.locator('#library-books [data-status=partial]').count());
        await filter.selectOption('');
        await one('#library-sort').selectOption('group');
        await click('#library-expand-toggle');
        await frame();
        assert.equal(await shown.count(),0);
        await print(await rows.count());
        await page.reload({waitUntil:'load'});
        assert.equal(await shown.count(),0);
    },{when:(width,theme)=>width>=1024 && theme==='light'});

    test('passage',async ({page,assert,visit,one,visible,check})=>{
        for (const path of ['/ref/GEN-WOH-1:26','/ref/?r=GEN-WOH-1:26']) {
            await visit(path);
            await visible('#passage-root:not([hidden]), #passage-go-error:not([hidden])');
            assert(!(await one('#passage-go-error').isVisible()), await one('#passage-go-error').textContent());
            assert.match(await one('#passage-root').innerText(),/[א-ת]/);
        }
        await check('genesis');
    });
}
