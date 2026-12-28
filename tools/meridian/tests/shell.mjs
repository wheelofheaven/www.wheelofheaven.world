import {engine,locales,prefix,useTouch} from '../context.mjs';

export default function shell(test) {
    test('brief',async({page,width,theme,visit,visible,one,assert,frame,press,check})=>{
        const code=width<600?(theme==='light'?'en':'he'):(theme==='light'?'de':'ja');
        const home=prefix(code)+'/';
        const summary='.front__brief summary';
        const loaded=[];
        page.on('request',req=>{if(req.url().endsWith('-poster.webp'))loaded.push(req.url())});
        await visit(home);
        assert.equal(await one('.front__brief').evaluate(el=>el.open),false);
        assert.equal(await page.locator('main [id^=section-]').count(),9);
        await one(summary).focus();
        await frame();
        if(engine==='chromium') assert.deepEqual(loaded,[]);
        await press('Enter');
        await visible('#section-2');
        for(const part of [2,3,4,5,6]){
            const img=one('#section-'+part+' img');
            await img.scrollIntoViewIfNeeded();
            await img.evaluate(el=>el.decode());
            assert(await img.evaluate(el=>el.naturalWidth>0));
        }
        assert.equal(await page.locator('.front__chapter h2').count(),5);
        assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
        await check('open');
        await one(summary).focus();
        await press('Space');
        assert.equal(await one('.front__brief').evaluate(el=>el.open),false);
        // Test a cold navigation as well as an in-page hash change.
        await page.goto('about:blank');
        await visit(home+'#section-4');
        await visible('#section-4');
        await frame();
        const top=await one('#section-4').evaluate(el=>el.getBoundingClientRect().top);
        assert(top>=0 && top<page.viewportSize().height*.66,'Introduction scrolled to '+top);
        await one(summary).evaluate(el=>el.click());
        await page.evaluate(()=>{location.hash='section-9'});
        await visible('#section-9');
    });

    test('sky-still',async ({page,visit,one,assert,visible,hidden,check,frame,focused})=>{
        // Loading the page with reduced motion should leave the poster
        // untouched. A failed movie must never reappear on a later scroll.
        await visit('/');
        const film=one('[data-sky] video');
        const toggle='[data-sky] [data-play]';
        const poster=one('.front__landscape img');
        await page.waitForLoadState('load');
        await frame();
        assert(await poster.evaluate(img=>img.complete && img.naturalWidth>0));
        assert.equal(await film.getAttribute('src'),null);
        if(!await film.evaluate(video=>video.canPlayType('video/webm'))) {
            await hidden(toggle);
            return;
        }
        await visible(toggle);
        await one(toggle).focus();
        await focused(toggle);
        await film.evaluate(video=>video.dispatchEvent(new Event('error')));
        await hidden(toggle);
        await focused('.front__actions a:last-child');
        await page.evaluate(()=>document.dispatchEvent(new Event('visibilitychange')));
        await page.emulateMedia({reducedMotion:'no-preference'});
        await frame();
        await hidden(toggle);
        await hidden('[data-sky] video');
        assert.equal(await film.getAttribute('src'),null);
        await visible('.front__landscape img');
        await check('poster');
    });

    test('sky-motion',async ({page,visit,one,assert,click,visible,hidden,check,frame})=>{
        // Save-Data must prevent an automatic transfer even on a fast link.
        await page.addInitScript(()=>{
            const net=Object.assign(new EventTarget(),{saveData:true,effectiveType:'4g'});
            Object.defineProperty(navigator,'connection',{configurable:true,value:net});
        });
        await visit('/he/');
        const film=one('[data-sky] video');
        const toggle='[data-sky] [data-play]';
        await page.waitForLoadState('load');
        await page.evaluate(()=>new Promise(done=>{
            if ('requestIdleCallback' in window) requestIdleCallback(()=>done(true),{timeout:1800});
            else requestAnimationFrame(()=>done(true));
        }));
        assert.equal(await film.getAttribute('src'),null);
        if(!await film.evaluate(video=>video.canPlayType('video/webm'))) {
            await hidden(toggle);
            return;
        }
        await visible(toggle);
        const play=await one(toggle).getAttribute('data-play');
        const pause=await one(toggle).getAttribute('data-pause');
        assert(play && pause && play!==pause);
        assert.equal(await one(toggle).getAttribute('aria-label'),play);
        await click(toggle);
        await page.waitForFunction(()=>{
            const film=document.querySelector('[data-sky] video');
            return film.currentTime>0 && film.muted && !film.paused;
        },null,{timeout:20000});
        assert.equal(await one(toggle).getAttribute('aria-label'),pause);
        await click(toggle);
        assert.equal(await one(toggle).getAttribute('aria-label'),play);
        await page.evaluate(()=>{
            document.dispatchEvent(new Event('visibilitychange'));
            navigator.connection.saveData=false;
            navigator.connection.dispatchEvent(new Event('change'));
        });
        await page.emulateMedia({reducedMotion:'reduce'});
        await frame();
        await page.emulateMedia({reducedMotion:'no-preference'});
        await frame();
        assert(await film.evaluate(video=>video.paused));
        await check('paused');
    },{motion:'no-preference'});

    test('bifrost-motion',async({page,visit,one,assert,frame,check})=>{
        await visit('/wiki/elohim/');
        const dash=one('.reading__dash');
        const trigger=await one('.mast__toggle').isVisible()?'.mast__toggle':'.mast__explore summary';
        const strip=async()=>page.evaluate(selector=>{
            const edge=getComputedStyle(document.querySelector(selector),'::before');
            const title=getComputedStyle(document.querySelector('.reading__dash'));
            const progress=getComputedStyle(document.querySelector('.reading-progress__bar'));
            return [edge.backgroundImage,title.backgroundImage,progress.backgroundImage];
        },trigger);
        const images=await strip();
        assert.match(images[0],/\/images\/meridian\/bifrost\.svg/);
        assert(images.every(image=>image===images[0]),'Header, title and progress must share the same band');
        const {footer,band}=await page.evaluate(async()=>{
            const source=await fetch('/images/meridian/bifrost.svg');
            const svg=new DOMParser().parseFromString(await source.text(),'image/svg+xml');
            return {
                footer:getComputedStyle(document.documentElement).getPropertyValue('--accent-rainbow').match(/#[0-9a-f]{6}/gi),
                band:Array.from(svg.querySelectorAll('#band stop'),stop=>stop.getAttribute('stop-color'))
            };
        });
        assert.equal(footer.length,7);
        assert.deepEqual(band,[...footer,footer[0]],'The moving band must loop through the footer palette');
        const box=await dash.boundingBox();
        // CSS still points at the same URL when an SVG is frozen. Sample
        // the painted rule itself, allowing time for the first decode.
        const sample=()=>dash.screenshot({timeout:5000});
        const first=await sample();
        await page.waitForTimeout(650);
        assert(!first.equals(await sample()),'Bifrost did not move');
        assert.deepEqual(await dash.boundingBox(),box);
        await page.emulateMedia({reducedMotion:'reduce'});
        await frame();
        assert((await strip()).every(image=>image.startsWith('linear-gradient(')));
        const still=await sample();
        await page.waitForTimeout(350);
        assert(still.equals(await sample()),'Reduced motion must stop the band');
        await page.emulateMedia({reducedMotion:'no-preference'});
        await frame();
        assert.deepEqual(await strip(),images);
        await check('restored');
        // Scrolling a vertical fragment into view used to freeze the
        // shared SVG in WebKit, even on the horizontal rules.
        if(trigger==='.mast__toggle') return;
        await visit('/library/genesis-woh/');
        const mark=one('.lens-mark:visible');
        await mark.evaluate(el=>el.scrollIntoView({block:'center',behavior:'instant'}));
        assert.match(await mark.evaluate(el=>getComputedStyle(el).backgroundImage),/bifrost\.svg#vertical/);
        const top=await mark.screenshot({timeout:5000});
        await page.waitForTimeout(650);
        assert(!top.equals(await mark.screenshot({timeout:5000})),'Vertical Bifrost marker did not move');
    },{motion:'no-preference'});

    test('footer-motion',async({page,visit,one,assert,visible,hidden,frame,check})=>{
        // Count only the footer canvas. Devices without WebGL still get
        // the CSS band and should make no graphics requests in quiet mode.
        await page.addInitScript(()=>{
            const get=HTMLCanvasElement.prototype.getContext;
            window.auroraChecks=[];
            HTMLCanvasElement.prototype.getContext=function (type,...args) {
                const ctx=get.call(this,type,...args);
                if (this.classList.contains('footer__aurora')) window.auroraChecks.push(!!ctx);
                return ctx;
            };
        });
        await visit('/wiki/elohim/');
        const strip='.endpaper .footer__rainbow';
        const lights='.endpaper canvas.footer__aurora';
        const count=()=>page.evaluate(()=>window.auroraChecks.length);
        const scroll=selector=>one(selector).evaluate(el=>el.scrollIntoView({behavior:'instant',block:'center'}));
        await frame();
        assert.equal(await count(),0);
        // Toggle after mount but before coming within sight of the footer.
        await page.emulateMedia({reducedMotion:'reduce'});
        await scroll(strip);
        await frame();
        await frame();
        assert.equal(await count(),0);
        await hidden(lights);
        assert.match(await one(strip).evaluate(el=>getComputedStyle(el).backgroundImage),/gradient/);
        await page.emulateMedia({reducedMotion:'no-preference'});
        await page.waitForFunction(()=>window.auroraChecks.length>0);
        if(await page.evaluate(()=>window.auroraChecks[0])) {
            await visible(lights);
            await frame();
            await frame();
            assert.equal(await one(lights).getAttribute('aria-hidden'),'true');
            const pixels=await one(lights).evaluate(el=>el.width*el.height);
            assert(pixels>0 && pixels<=421000);
            await check('drawing');
            await page.emulateMedia({reducedMotion:'reduce'});
            await one(lights).waitFor({state:'detached'});
            await visible(strip);
            await page.emulateMedia({reducedMotion:'no-preference'});
            await visible(lights);
            if(engine==='chromium') {
                await page.emulateMedia({forcedColors:'active'});
                await one(lights).waitFor({state:'detached'});
                await page.emulateMedia({forcedColors:'none'});
                await visible(lights);
            }
            await one(lights).evaluate(el=>el.dispatchEvent(new Event('webglcontextlost')));
        }
        await hidden(lights);
        await visible(strip);
        await check('fallback');
    },{motion:'no-preference'});

    // The panel only appears when a keyboard user tabs into it. An axe
    // scan of the initial state cannot detect clipped or obscured labels.
    const tabTo = async ({assert,one,press,focused,frame},selector)=>{
        await press('Tab');
        const target='.skip-links '+selector;
        await focused(target);
        await frame();
        const box=await one(target).evaluate(el=>{
            const b=el.getBoundingClientRect();
            return {
                label:el.textContent.trim(), left:b.left, top:b.top, right:b.right, bottom:b.bottom,
                height:b.height, w:innerWidth, h:innerHeight,
                visible:el.contains(document.elementFromPoint(b.x+b.width/2,b.y+b.height/2)),
                fits:el.scrollWidth<=el.clientWidth+1
            };
        });
        assert(box.label && box.visible && box.fits && box.left>=-1 && box.right<=box.w+1 &&
            box.top>=-1 && box.bottom<=box.h+1 && box.height>=44,JSON.stringify(box));
    };
    const toMain='[href="#main-content"]';
    const toContents='[href="#toc-heading"]';
    const toSearch='[data-search-toggle]';
    const toFooter='[href="#footer"]';
    test('skip-links', async ctx=>{
        const {assert,visit,press,focused,page,check,visible,hidden}=ctx;
        const path='/wiki/elohim/';
        await visit(path);
        assert.equal(await page.getByRole('main').count(),1);
        assert.equal(await page.getByRole('contentinfo').count(),1);
        assert.equal(await page.getByRole('heading',{level:1}).count(),1);
        await tabTo(ctx,toMain);
        await check('focus');
        await press('Enter');
        await focused('#main-content');
        await visit('/he/wiki/elohim/');
        await tabTo(ctx,toMain);
        await tabTo(ctx,toContents);
        await press('Enter');
        await focused('#toc-heading');
        await visit('/library/genesis-woh/');
        await tabTo(ctx,toMain);
        await tabTo(ctx,'[href="#book-toc-heading"]');
        await press('Enter');
        await focused('#book-toc-heading');
        await visit('/');
        await tabTo(ctx,toMain);
        await tabTo(ctx,toSearch);
        await press('Enter');
        await visible('.search-modal--active #site-search-input');
        await focused('#site-search-input');
        // A generic role query includes inert DOM in some engines. Verify
        // actual exposure in Chromium's computed accessibility tree too.
        assert(await page.locator('main').evaluate(e=>!!e.closest('[inert]')));
        const client=engine==='chromium' ? await ctx.context.newCDPSession(page) : null;
        const roles=async ()=> (await client.send('Accessibility.getFullAXTree')).nodes
            .filter(n=>!n.ignored).map(n=>n.role.value);
        if (client) {
            const active=await roles();
            assert(active.includes('dialog') && active.includes('searchbox'));
            assert(!active.some(r=>['main','banner','contentinfo'].includes(r)));
        }
        await press('Escape');
        await hidden('.search-modal--active');
        await focused('.skip-links '+toSearch);
        if (client) {
            const restored=await roles();
            assert(!restored.includes('dialog'));
            assert(['main','banner','contentinfo'].every(r=>restored.includes(r)));
            await client.detach();
        }
        await tabTo(ctx,toFooter);
        await press('Enter');
        await focused('#footer');
    });
    test('skip-large', async ctx=>{
        const {visit,press,focused,check,page,width}=ctx;
        await page.setViewportSize({width,height:width<=390?568:320});
        for (const lang of locales) {
            await visit(prefix(lang)+'/wiki/elohim/');
            await tabTo(ctx,toMain);
            await tabTo(ctx,toContents);
            await tabTo(ctx,toSearch);
            await tabTo(ctx,toFooter);
            if (['he','de'].includes(lang)) await check('footer-'+lang);
            await press('Enter');
            await focused('#footer');
        }
    }, {zoom:2,when:width=>width<=600});

    test('forced-colors',async ({page,visit,theme,assert,visible,click,one,check,press})=>{
        await page.emulateMedia({colorScheme:theme,forcedColors:'active',contrast:'more',reducedMotion:'reduce'});
        await visit('/');
        assert(await page.evaluate(()=>matchMedia('(forced-colors: active)').matches));
        await click('.mast [data-search-toggle]');
        await visible('.search-modal--active #site-search-input');
        await one('#site-search-input').fill('elo');
        const match='mark.search-highlight';
        await visible(match);
        assert(await one(match).evaluate(el=>{
            const mark=getComputedStyle(el);
            return mark.color!==mark.backgroundColor && mark.textDecorationLine.includes('underline');
        }),'Matches should have distinct system colors and an underline');
        await check('matches');
        await press('Escape');
        await visit('/wiki/');
        const trigger = await one('.mast__toggle').isVisible() ? '.mast__toggle' : '.mast__explore summary';
        assert(await one(trigger).evaluate(el=>{
            const edge = getComputedStyle(el,'::before');
            return edge.backgroundImage==='none' && edge.borderTopStyle==='solid' && edge.opacity==='1';
        }),'Header needs a visible system border in forced colors');
        for (const view of ['list','grid']) {
            const control='[data-layout-choice="'+view+'"]';
            if (view==='grid') await click(control);
            await visible(control+'[aria-pressed="true"]');
            assert(await one(control).evaluate(el=>parseFloat(getComputedStyle(el).outlineWidth)>=2));
            await check(view);
        }
    },{when:()=>engine==='chromium'});

    test('touch-navigation',async ({assert,visit,one,site,page,visible,check})=>{
        // WebKit can focus a surrounding element before dispatching the
        // touch-generated click. Use a real tap for each transition.
        await visit('/');
        await one('.mast__toggle').tap();
        await one('.mast__explore summary').tap();
        await visible('.mast__atlas a');
        const directory = one('.mast__atlas a[href$="/read/#index"]');
        await directory.tap();
        await visible('#index-results');
        assert.equal(page.url(),site+'/read/#index');
        await one('.mast .m-languages summary').tap();
        await one('.mast .m-languages a[hreflang="he"]').tap();
        await visible('html[lang="he"] #index-results');
        assert.equal(page.url(),site+'/he/read/#index');
        await check('directory');
        await one('footer .m-languages summary').tap();
        await one('footer .m-languages a[hreflang="ja"]').tap();
        await visible('html[lang="ja"] #index-results');
        assert.equal(page.url(),site+'/ja/read/#index');
        await one('.mast__toggle').tap();
        await one('#mast-nav > a[href$="/library/"]').tap();
        await visible('html[lang="ja"] main h1');
        await page.waitForURL(site+'/ja/library/');
    },{when:width=>width<=600});

    test('edition-banner',async ({assert,page,visit,visible,click,hidden,one,check})=>{
        const notice='.notification-card--translation';
        for(const lang of locales.filter(code=>code!=='en')) {
            await visit(prefix(lang)+'/');
            await visible(notice);
            const rects=await one(notice).evaluate(node=>{
                const boxes = [...node.querySelectorAll('p,a,button')].map(el=>el.getBoundingClientRect());
                const [message,link,dismiss]=boxes;
                const overlap=(a,b)=>Math.min(a.right,b.right)>Math.max(a.left,b.left)+1 &&
                    Math.min(a.bottom,b.bottom)>Math.max(a.top,b.top)+1;
                const overflow=[...node.querySelectorAll('p,a')].some(el=>el.scrollWidth>el.clientWidth+1);
                return {overlap:overlap(message,link)||overlap(link,dismiss)||overlap(message,dismiss),overflow};
            });
            assert(!rects.overlap && !rects.overflow,'Edition banner overlaps or clips in '+lang);
            const brand=await one('.mast .m-brand').boundingBox();
            assert(brand.width>=44 && brand.height>=44,'Small home link in '+lang);
        }
        await check('banner');
        await click(notice+' button');
        await hidden(notice);
        await page.reload({waitUntil:'load'});
        await hidden(notice);
    }, {zoom:2, when:(width,theme)=>width<=600 && theme==='light'});

    test('back-to-top',async({page,visit,one,visible,hidden,focused,press,check})=>{
        const button='#toTopBtn';
        await visit('/wiki/elohim/');
        await hidden(button);
        await page.evaluate(()=>window.scrollTo({top:1200,behavior:'instant'}));
        await visible('.mast--scrolled');
        await visible(button);
        await check('reading');
        await one('#footer').evaluate(e=>e.scrollIntoView({behavior:'instant'}));
        await hidden(button);
        await page.evaluate(()=>window.scrollTo({top:1200,behavior:'instant'}));
        await visible(button);
        await one(button).focus();
        await press('Enter');
        await focused('#main-content');
        await page.waitForFunction(()=>window.scrollY===0);
        await hidden(button);
        await hidden('.mast--scrolled');
    },{when:width=>width>=1280});

    test('mast-height',async ({page,theme,visit,one,assert,press,click,frame,visible,check})=>{
        // At large type the translation notice can take up half the
        // viewport. Scroll each panel itself, never the document behind it.
        await visit((theme==='light'?'/de':'/he')+'/wiki/elohim/');
        await visible('.notification-card--translation');
        const atEnd=async selector=>{
            await visible(selector);
            await one(selector).evaluate(el=>{el.scrollTop=el.scrollHeight;});
            await frame();
            const last=await one(selector).evaluate(el=>{
                const node=[...el.querySelectorAll('a,button')].filter(n=>n.getClientRects().length).at(-1);
                const box=node.getBoundingClientRect();
                const point=document.elementFromPoint(box.x+box.width/2,box.y+box.height/2);
                return {bottom:box.bottom, height:innerHeight, hit:node.contains(point)};
            });
            assert(last.hit && last.bottom<=last.height+1,selector+' '+JSON.stringify(last));
            await check(selector.split(' ').at(-1).slice(1));
        };
        await click('.mast .m-languages summary');
        await atEnd('.mast .m-languages__options');
        await press('Escape');
        await click('#readerFabToggle');
        await atEnd('#readerFabPanel');
        await press('Escape');
        await click('.mast__toggle');
        await click('.mast__explore summary');
        await atEnd('#mast-nav');
        await press('Escape');
        await press('Escape');
        await page.evaluate(()=>scrollTo({top:600,behavior:'instant'}));
        await frame();
        await click('.mast__toggle');
        await frame();
        assert((await one('#mast-nav').boundingBox()).height>page.viewportSize().height-115);
    },{height:568,zoom:2,when:width=>width<=600});

    test('mast-brand',async ({page,width,theme,visit,one,assert,frame,check})=>{
        const lang=theme==='light'?'en':'he';
        await visit(prefix(lang)+'/wiki/elohim/');
        const brand='.mast .m-brand';
        const wordmark=brand+' img + img';
        const wheel=brand+' img:first-child';
        const center=async selector=>{
            const {x,width:w}=await one(selector).boundingBox();
            return x+w/2;
        };
        const scroll=top=>page.evaluate(y=>scrollTo({top:y,behavior:'instant'}),top);
        const lettering=opacity=>page.waitForFunction(({selector,opacity})=>
            getComputedStyle(document.querySelector(selector)).opacity===opacity,
            {selector:wordmark,opacity});
        const markX=await center(wheel);
        const toolsX=await center('.mast__tools');
        const homeX=await center(brand);
        if (width>352) assert((await one(wordmark).boundingBox()).width>45);
        if (width>=1400) assert(Math.abs(homeX-width/2)<1);
        await scroll(425);
        await lettering('0');
        await frame();
        const stop=width>=1400?homeX:markX;
        assert(Math.abs(await center(wheel)-stop)<1,'Wheel moved away from its resting point');
        assert.equal(await center('.mast__tools'),toolsX);
        assert.equal(await center(brand),homeX);
        await check('scrolled');
        await scroll(36);
        await frame();
        assert(await one('.mast').evaluate(el=>el.classList.contains('mast--reading')));
        await scroll(0);
        await lettering('1');
        assert(Math.abs(await center(wheel)-markX)<1);
        await page.emulateMedia({reducedMotion:'reduce'});
        await scroll(425);
        await frame();
        assert.equal(await one(wordmark).evaluate(el=>getComputedStyle(el).opacity),'1');
        assert.equal(await center(wheel),markX);
    },{motion:'no-preference'});

    test('mast-motion',async ({page,visit,one,assert,focused,press,click,frame,check,visible})=>{
        await visit('/wiki/elohim/');
        const mobile=await one('.mast__toggle').isVisible();
        const explore='.mast__explore summary';
        const about='.mast__explore + .m-drop summary';
        const duration=(selector,pseudo)=>one(selector).evaluate((el,p)=>
            parseFloat(getComputedStyle(el,p).transitionDuration),pseudo);
        const button=mobile?'.mast__toggle':explore;
        assert.equal(await one(explore).getAttribute('aria-current'),'true');
        assert(await one(explore).evaluate(el=>parseFloat(getComputedStyle(el).fontWeight)>=600),
            'The current section needs a cue independent of its stroke color');
        assert(await duration(button,'::before')>0);
        if (mobile) await click(button);
        await one(explore).focus();
        // Native focus must work on the first frame of entry.
        await press('Enter');
        await press('Tab');
        await focused('.mast__atlas a[href$="/read/#index"]');
        await page.waitForFunction(()=>getComputedStyle(document.querySelector('.mast__atlas')).opacity==='1');
        // Do not wait for the fade. A closing panel must stop taking focus
        // as soon as Escape returns the reader to its summary.
        await press('Escape');
        await press('Tab');
        await focused(about);
        if (mobile) {
            await press('Escape');
            await press('Tab');
            await focused('.mast__tools button:visible');
        }
        await page.emulateMedia({reducedMotion:'reduce'});
        await frame();
        assert.equal(await duration(button,'::before'),0);
        assert.equal(await duration('.mast__explore .m-chevron'),0);
        if (mobile) await click(button);
        await one(explore).focus();
        await press('Enter');
        await visible('.mast__atlas a');
        assert.equal(await duration('.mast__atlas'),0);
        // The face must reveal the same viewport gradient on every side.
        // An inline rule under the label would miss the upper and side edges.
        for (const selector of [explore,mobile?button:'.mast .m-button']) {
            assert(await one(selector).evaluate(el=>{
                const stroke=getComputedStyle(el,'::before');
                const face=getComputedStyle(el,'::after');
                return stroke.backgroundAttachment==='fixed' &&
                    stroke.backgroundImage.includes('linear-gradient') &&
                    Math.abs(parseFloat(stroke.backgroundSize)-innerWidth)<1 &&
                    ['left','right','top','bottom'].every(side=>parseFloat(stroke[side])<parseFloat(face[side]));
            }),'Missing full Bifrost outline on '+selector);
        }
        assert.equal(await one(explore).evaluate(el=>getComputedStyle(el,'::before').opacity),'1');
        await check('reduced');
    },{motion:'no-preference'});

    test('mast-panels',async ({visit,one,assert,press,visible,check})=>{
        const about='.mast__explore + .m-drop';
        for (const lang of locales) {
            await visit(prefix(lang)+'/wiki/elohim/');
            const mark=await one('.mast .m-brand img + img').boundingBox();
            assert(mark.width>=120,'Compressed desktop wordmark in '+lang);
            for (const panel of ['.mast__explore',about,'.mast .m-languages']) {
                await one(panel+' summary').focus();
                await press('Enter');
                await visible(panel+'[open] .m-popup');
                const box=await one(panel+' .m-popup').evaluate(el=>{
                    const {width,left,right}=el.getBoundingClientRect();
                    const rem=parseFloat(getComputedStyle(document.documentElement).fontSize);
                    const links=[...el.querySelectorAll('a')];
                    return {width:width/rem,left,right:innerWidth-right,overflow:el.scrollWidth-el.clientWidth,
                        targets:links.every(a=>a.getBoundingClientRect().height>=44),
                        wrapped:links.filter(a=>a.offsetHeight>45).map(a=>a.textContent.trim())};
                });
                const label=lang+' '+panel+' '+JSON.stringify(box);
                assert(box.width>=13.99 && box.left>=0 && box.right>=0 && box.overflow<=1 && box.targets,label);
                // The single-column About panel should fit its longest label.
                if (panel===about) assert.equal(box.wrapped.length,0,label);
                await press('Escape');
            }
        }
        await check('dismissed');
    },{when:(width,theme)=>width>1184 && theme==='light'});

    test('mast-hover',async ({page,visit,one,assert,focused,press,check,visible,hidden})=>{
        await visit('/he/wiki/elohim/');
        const explore='.mast__explore summary';
        const about='.mast__explore + .m-drop summary';
        const open='.mast .m-drop[open]';
        const link='.mast__atlas a[href$="/read/"]';
        const here='.mast .m-brand';
        await one(here).focus();
        // Locator.hover() can scroll the edition banner out of view.
        // Move directly to the rendered coordinates to detect any shift.
        const hover=async selector=>{
            const {x,y,width,height}=await one(selector).boundingBox();
            await page.mouse.move(x+width/2,y+height/2);
        };
        const before=await one(explore).boundingBox();
        await hover(explore);
        await visible('.mast__explore[open]');
        await hover(link);
        await page.waitForFunction(()=>getComputedStyle(document.querySelector('.mast__atlas')).opacity==='1');
        assert.deepEqual(await one(explore).boundingBox(),before);
        await focused(here);
        await check('preview');
        await hover(about);
        await visible('.mast__explore + .m-drop[open]');
        assert.equal(await page.locator(open).count(),1);
        await press('Escape');
        await hidden(open);
        await focused(here);
        await hover('.mast .m-languages summary');
        await visible('.mast .m-languages[open]');
        await page.mouse.move(5,350);
        await hidden(open);
        // Moving the pointer must never close a menu opened by keyboard
        // or steal focus from a link inside it.
        await one(explore).focus();
        await press('Enter');
        await press('Tab');
        await hover(about);
        await check('keyboard');
        await focused('.mast__atlas a');
        assert(await one('.mast__explore').evaluate(el=>el.open));
        await press('Escape');
        await focused(explore);
    },{motion:'no-preference',when:width=>width>1184 && !useTouch(width)});

    test('mast-resize', async ({page,assert,width,one,visit,visible,hidden,click,check,frame})=>{
        await visit('/timeline/chronology/');
        const menu = '.mast__toggle';
        const explore = '.mast__explore summary';
        const height = page.viewportSize().height;
        await visible(explore);
        await click(explore);
        await visible('.mast__atlas a');
        await page.setViewportSize({width:390,height});
        await visible(menu);
        await hidden('#mast-nav');
        await frame();
        assert.equal(await one('.mast__explore').evaluate(e=>e.open),false);
        await click(menu);
        await visible('#mast-nav');
        await check('compact');
        await page.setViewportSize({width,height});
        await hidden(menu);
        await visible(explore);
        await frame();
        assert.equal(await one(menu).getAttribute('aria-expanded'),'false');
        assert.notEqual(await page.evaluate(()=>getComputedStyle(document.documentElement).overflowY),'hidden');
        await check('wide');

        // Text enlargement can also switch the container to the phone
        // layout while the viewport stays at its desktop dimensions.
        await page.evaluate(()=>{document.documentElement.style.fontSize='200%'});
        await visible(menu);
        await click(menu);
        await visible('#mast-nav');
        await page.evaluate(()=>{document.documentElement.style.removeProperty('font-size')});
        await hidden(menu);
        await frame();
        assert.equal(await one(menu).getAttribute('aria-expanded'),'false');
        await check('restored');
    },{when:width=>width>=1280});

    test('navigation', async ({assert,site,visit,one,click,visible,hidden,press,focused,check})=>{
        await visit('/');
        const mobile = await one('.mast__toggle').isVisible();
        if (mobile) {
            await click('.mast__toggle');
            await visible('#mast-nav');
            await focused('.mast__start');
        }
        const menu = '.mast__explore summary';
        await one(menu).focus();
        await press('Enter');
        await visible('.mast__atlas a');
        await check('explore');
        await press('Tab');
        await focused('.mast__atlas a');
        await press('Escape');
        await focused(menu);
        await hidden('.mast__atlas a');
        if (mobile) {
            await press('Escape');
            await hidden('#mast-nav');
            await focused('.mast__toggle');
        }
        await click('.mast .m-languages summary');
        await visible('.mast .m-languages__options a');
        await check('languages');
        await press('Escape');
        await focused('.mast .m-languages summary');
        await visit('/he/wiki/elohim/');
        await click('.mast .m-languages summary');
        const links = one('.mast .m-languages').locator('a');
        assert.equal(await links.count(),10);
        for (const lang of locales) {
            const target = one('.mast .m-languages a[hreflang="'+lang+'"]');
            assert.equal(await target.getAttribute('href'),site+prefix(lang)+'/wiki/elohim/');
        }
        await check('hebrew-menu');
        await click('.mast a[hreflang="zh-Hant"]');
        await visible('html[lang="zh-Hant"] main h1');
        const shelves = one('footer.endpaper').locator('.endpaper__shelf');
        assert.equal(await shelves.count(),4);
        for (const shelf of await shelves.all()) {
            if (!await shelf.evaluate(e=>e.open)) await shelf.locator('summary')[mobile ? 'tap' : 'click']();
            await shelf.locator('a').first().waitFor({state:'visible'});
        }
        // The expanded shelves can take up several phone screens. At
        // this depth the mast should leave the viewport with the article.
        if (mobile) {
            await shelves.last().evaluate(el=>el.scrollIntoView({block:'center',behavior:'instant'}));
            const mast = await one('.mast').boundingBox();
            const first = await shelves.first().boundingBox();
            assert(mast.y + mast.height <= first.y + 1,'header overlaps the footer');
        }
        await check('footer');
    });

    test('preferences', async ({page,assert,visit,one,click,visible,hidden,press,focused,theme,check})=>{
        await visit('/');
        await click('.endpaper__prefs [data-theme-switch]');
        const current = theme === 'dark' ? 'light' : 'dark';
        assert.equal(await one('html').getAttribute('data-theme'),current);
        await visit('/wiki/');
        assert.equal(await one('html').getAttribute('data-theme'),current);
        await one('.mast .m-brand').focus();
        await press('?');
        const modal='#keyboardShortcutsModal';
        await visible(modal+'[open]');
        await focused('[data-close-shortcuts]');
        await press('Tab');
        await focused('#single-keys');
        await check('shortcuts');
        await press('Space');
        await press('Escape');
        await hidden(modal);
        await focused('.mast .m-brand');
        await page.reload({waitUntil:'load'});
        await press('?');
        assert(!await one(modal).isVisible());
        await press('h');
        assert(page.url().endsWith('/wiki/'));
        await press('Control+/');
        await visible('.search-modal--active');
        await press('Escape');
        await hidden('.search-modal--active');
        if (!await one('[data-shortcuts]').isVisible()) await click('.endpaper__shelf summary');
        await click('[data-shortcuts]');
        await visible(modal);
        await click('#single-keys');
        await press('Escape');
        await focused('[data-shortcuts]');
        await press('h');
        await page.waitForURL(url=>url.pathname==='/');
    });

    test('phone-viewport',async ({page,assert,visit,one,click,visible,hidden,frame,focused,check})=>{
        await visit('/');
        // Device emulation does not supply a cutout or software keyboard.
        const inset=async (top,side,bottom)=>{
            await page.evaluate(values=>{
                for (const [edge,px] of Object.entries(values)) {
                    document.documentElement.style.setProperty('--safe-'+edge,px+'px');
                }
            },{top,side,bottom});
            await frame();
        };
        await inset(62,0,34);
        await page.evaluate(()=>scrollTo({top:330,behavior:'instant'}));
        await frame();
        const mast=await one('.mast').boundingBox();
        assert(Math.abs(mast.y-62)<1,'Header slipped under the status area');
        await click('.mast__toggle');
        await click('.mast__explore summary');
        const menu=await one('#mast-nav').boundingBox();
        assert(menu.y>=mast.y+mast.height-1 && menu.y+menu.height<=page.viewportSize().height-33);
        await click('.mast__toggle');

        const button='.mast [data-search-toggle]';
        const input='#site-search-input';
        const viewport=async (height,offsetTop)=>{
            await page.evaluate(({height,offsetTop})=>{
                Object.defineProperties(visualViewport,{
                    height:{value:height,configurable:true},
                    offsetTop:{value:offsetTop,configurable:true}
                });
                visualViewport.dispatchEvent(new Event('resize'));
                visualViewport.dispatchEvent(new Event('scroll'));
            },{height,offsetTop});
            await frame();
            const panel=await one('.search-modal__container').boundingBox();
            assert(Math.abs(panel.y-offsetTop)<1 && Math.abs(panel.height-height)<1,JSON.stringify(panel));
        };
        await click(button);
        await visible('.search-modal--active');
        await focused(input);
        await viewport(345,10);
        assert((await one(input).boundingBox()).y>=72);
        await one(input).fill('Elohim');
        await visible('.search-result[href*="/wiki/elohim/"]');
        await check('keyboard');
        await page.setViewportSize({width:812,height:375});
        await inset(0,44,21);
        await viewport(125,0);
        const hit=await one('.search-result__title').boundingBox();
        assert(hit.y>=0 && hit.y+hit.height<=125,'First search hit hidden by the landscape keyboard');
        const close=await one('.search-modal__close').boundingBox();
        assert(close.x+close.width<=812-44);
        await click('.search-modal__close');
        await hidden('.search-modal--active');
        await focused(button);
        assert.equal(await one('#search-modal').evaluate(el=>el.style.getPropertyValue('--search-height')),'');
    },{height:667,when:width=>width<=430});

    test('search',async ({page,assert,visit,one,click,visible,hidden,press,focused,check})=>{
        await visit('/');
        const input='#site-search-input';
        await click('.mast [data-search-toggle]');
        await visible('.search-modal--active');
        await focused(input);
        await check('open');
        await one(input).fill('Elohim');
        await visible('.search-result[href*="/wiki/elohim/"]');
        await check('results');
        await click('button.search-filter-chip[data-section="Wiki"]');
        await visible('.search-result[href*="/wiki/elohim/"]');
        await one(input).focus();
        await press('ArrowDown');
        assert(await page.evaluate(()=>document.activeElement.matches('.search-result,.search-suggestion')));
        await press('Escape');
        await hidden('.search-modal--active');
        await focused('.mast [data-search-toggle]');
        await press('/');
        await visible('.search-modal--active');
        await one(input).fill('Elohim');
        await click('.search-result[href*="/wiki/elohim/"]');
        await page.waitForURL(url=>url.pathname==='/wiki/elohim/');
        await visible('main h1');
    });

    test('saved',async ({page,assert,visit,one,click,visible,hidden,press,focused,check})=>{
        await visit('/wiki/elohim/');
        assert(await one('[data-bookmark]').count());
        await press('b');
        await page.waitForSelector('[data-bookmark][aria-pressed="true"]',{state:'attached'});
        await visit('/');
        const mobile = await one('.mast__toggle').isVisible();
        if (mobile) await click('.mast__toggle');
        await click('.mast [data-toggle-reading-list]:visible');
        await visible('#readingListPanel[open]');
        await click('[data-reading-list-tab="saved"]');
        await visible('[data-saved-list] a[href*="/wiki/elohim/"]');
        await check('list');
        await press('ArrowRight');
        await focused('[data-reading-list-tab="notes"]');
        await press('ArrowLeft');
        await focused('[data-reading-list-tab="saved"]');
        await click('[data-remove-url]');
        await hidden('[data-saved-list] a[href*="/wiki/elohim/"]');
        await click('#readingListPanel .snackbar__action');
        await visible('[data-saved-list] a[href*="/wiki/elohim/"]');
        await press('Escape');
        await hidden('#readingListPanel');
        await focused(mobile ? '.mast__toggle' : '.mast__bookmarks');
    });

    test('install', async ({assert,page,site,visit,one})=>{
        for (const lang of locales) {
            const home=prefix(lang)+'/';
            await visit(home);
            const url=await one('link[rel=manifest]').getAttribute('href');
            assert.equal(url,site+home+'site.webmanifest');
            const {data,mime,sizes}=await page.evaluate(async url=>{
                const resp=await fetch(url);
                const data=await resp.json();
                const files=[...data.icons,...data.screenshots,...data.shortcuts.flatMap(s=>s.icons)];
                const sizes=await Promise.all(files.map(async file=>{
                    const image=new Image();
                    image.src=file.src;
                    await image.decode();
                    return [file.src,file.sizes,image.naturalWidth+'x'+image.naturalHeight];
                }));
                return {data,mime:resp.headers.get('content-type'),sizes};
            },url);
            assert.match(mime,/^application\/manifest\+json/);
            assert.equal(data.lang,lang);
            assert.equal(data.dir,lang==='he'?'rtl':'ltr');
            assert.equal(data.start_url,home);
            assert.equal(data.id,'/');
            assert.equal(data.scope,'/');
            assert.deepEqual(data.shortcuts.map(s=>s.url),['library/','articles/','wiki/','start/'].map(s=>home+s));
            assert.deepEqual(data.screenshots.map(s=>s.form_factor),['wide','narrow']);
            for (const [src,given,actual] of sizes) {
                if (given!=='any') assert.equal(actual,given,src);
            }
        }
    }, {when:(width,theme)=>width>=1000 && theme==='light'});

    test('share',async ({assert,page,site,visit,one,visible,hidden,click,focused,check})=>{
        // Capture only the attempted payload. Neither the OS clipboard nor
        // the external social sites are involved in this test.
        await page.addInitScript(()=>{
            Object.defineProperty(navigator,'clipboard',{value:{
                writeText:async text=>{
                    if (window.deny) throw new DOMException('Denied','NotAllowedError');
                    window.attempt=text;
                }
            }});
        });
        const path='/wiki/elohim/';
        const copy='.social-share [data-share="copy"]';
        const input='.social-share__url';
        await visit(path+'?q=private#etymology');
        if (!await one(copy).isVisible()) await click('.reading__meta > summary');
        await click(copy);
        await visible('.snackbar--success');
        assert.equal(await page.evaluate(()=>window.attempt),site+path+'#etymology');
        await hidden(input);
        await check('copied');
        await page.evaluate(()=>{
            window.deny=true;
            history.replaceState(null,'','#not-a-passage');
        });
        await click(copy);
        await visible(input);
        await focused(input);
        assert.equal(await one(input).inputValue(),site+path);
        assert(await one(input).evaluate(el=>el.selectionStart===0 && el.selectionEnd===el.value.length));
        await check('clipboard-denied');
    });

    test('share-noscript',async ({visit,hidden,visible})=>{
        await visit('/wiki/elohim/');
        await visible('#etymology');
        await hidden('.social-share');
    }, {scripts:false});
}
