import {locales,prefix} from '../context.mjs';

const address = (locale,ref,language) => {
    if (!ref) return prefix(locale)+'/ref/';
    const path = locale === 'en' ? '/ref/'+ref : prefix(locale)+'/ref/?r='+ref;
    return path + (language ? (locale === 'en' ? '?' : '&')+'lang='+language : '');
};

// The canonical and hreflang set describe the passage. Only actual navigation
// links and copied links should carry an explicit translation preference.
async function verifyLinks({page,assert,site,one},locale,ref,language) {
    const href = selector => one(selector).evaluate(e=>e.href);
    assert.equal(page.url(),site+address(locale,ref,language));
    assert.equal(await href('link[rel=canonical]'),site+address(locale,ref));
    const alternates = await page.locator('link[rel=alternate][hreflang]').evaluateAll(links=>
        Object.fromEntries(links.map(link=>[link.hreflang,link.href])));
    for (const code of [...locales,'x-default']) {
        assert.equal(alternates[code],site+address(code === 'x-default' ? 'en' : code,ref),code);
    }
    const choices = await page.locator('a[data-edition-link]').evaluateAll(links=>links.map(a=>[a.hreflang,a.href]));
    assert(choices.length >= locales.length-1);
    for (const [code,href] of choices) assert.equal(href,site+address(code,ref,language),code);
}

async function result({page,assert,one,visible},ref) {
    await visible('#passage-root:not([hidden]):not([aria-busy]), #passage-go-error:not([hidden])');
    assert(!(await one('#passage-go-error').isVisible()),await one('#passage-go-error').textContent());
    assert.equal(await one('#passage-address').textContent(),ref);
    assert.equal(await one('#passage-go-input').inputValue(),ref);
    assert.equal(await page.locator('#passage-root:visible').count(),1);
}

export default function passages(test) {
    test('passage-locales',async fixture=>{
        const {page,assert,visit,one,visible,focused,check,width,theme}=fixture;
        const all = width === 1440 && theme === 'light';
        // Each example is a book-name citation in the current language.
        for (const code of (all ? locales : ['de','he'])) {
            await visit(address(code));
            const input = one('#passage-go-input');
            assert.equal(await one('html').getAttribute('lang'),code);
            assert.equal(await one('html').getAttribute('dir'),code === 'he' ? 'rtl' : 'ltr');
            const example = await input.getAttribute('placeholder');
            if (code !== 'en') assert.notEqual(await one('.passage__go-button').innerText(),'Open');
            await input.fill(example);
            await input.press('Enter');
            await result(fixture,'GEN-WOH-1:26');
            await focused('#passage-title');
            assert(await one('#passage-address').evaluate(el=>
                el.getBoundingClientRect().top >= document.querySelector('.mast').getBoundingClientRect().bottom));
            await verifyLinks(fixture,code,'GEN-WOH-1:26');
            await visible('.passage__original[lang=he][dir=rtl]');
            await visible('.passage__translit[lang=he-Latn][dir=ltr]');
            assert.match(await one('.passage__original').innerText(),/[א-ת]/);
            const lang = await one('.passage__translation').getAttribute('lang');
            const current = await one('.passage__lang[aria-current]').getAttribute('data-lang');
            assert.equal(lang,current);
            if (code !== 'he') assert.equal(lang,code);
            await visible('.passage__notes[lang=en][dir=ltr]');
            await visible('.passage-connections__group');
            if (code !== 'en') assert.doesNotMatch(await one('.passage__section--connections h2').textContent(),/Connections/);
            assert.equal(await one('a.passage__action').getAttribute('href'),prefix(code)+'/library/genesis-woh/#c1p26');
            assert.equal(await page.locator('.passage__reference[lang=en]').count(),2);
            await check(code);
        }
    });

    test('passage-direct',async fixture=>{
        const {page,assert,visit,click,visible,check} = fixture;
        const requests = [];
        page.on('request', request=>{
            const path = new URL(request.url()).pathname;
            if (/^\/v1\/(?:refs|passages)\//.test(path)) requests.push(path);
        });
        // Visiting the help page and requesting an unpublished chapter
        // must not start downloading text or the full remote index.
        await visit('/ref/');
        await visible('#passage-help');
        await visit('/ref/GEN-WOH-999:25');
        await visible('#passage-go-error');
        assert.deepEqual(requests,[]);
        await visit('/ref/GEN-WOH-1:26');
        await result(fixture,'GEN-WOH-1:26');
        await verifyLinks(fixture,'en','GEN-WOH-1:26');
        await visible('.passage__original[lang=he]');
        await click('.passage__pager-link[rel=next]');
        await result(fixture,'GEN-WOH-1:27');
        assert.deepEqual(requests,['/v1/passages/genesis-woh/1.json']);
        await check('verse');
        await visit('/he/ref/?r=GEN-WOH-1%3A26&lang=fr');
        await result(fixture,'GEN-WOH-1:26');
        await verifyLinks(fixture,'he','GEN-WOH-1:26','fr');
        await visible('.passage__translation[lang=fr]');
        assert.equal(requests.length,2);
        assert.equal(requests[1],requests[0]);
    });

    test('passage-links',async fixture=>{
        const {page,assert,site,visit,one,click,visible,focused,check}=fixture;
        // Use a private clipboard stub, never the system clipboard.
        await page.addInitScript(()=>Object.defineProperty(navigator,'clipboard',{
            value:{writeText:async text=>{document.documentElement.dataset.copied=text;}}
        }));
        await visit('/fr/ref/');
        await verifyLinks(fixture,'fr');
        await click('#passage-help a[href$="GEN-WOH-1:26"]');
        await result(fixture,'GEN-WOH-1:26');
        await click('.passage__lang[data-lang=ja]');
        await focused('.passage__lang[data-lang=ja]');
        await visible('.passage__translation[lang=ja]');
        await verifyLinks(fixture,'fr','GEN-WOH-1:26','ja');
        assert.equal(await one('a.passage__action').getAttribute('href'),'/ja/library/genesis-woh/#c1p26');
        await click('.passage__actions button[data-copy]');
        const url=site+address('fr','GEN-WOH-1:26','ja');
        assert.equal(await one('html').getAttribute('data-copied'),url);
        await click('.passage__actions button:last-child');
        assert((await one('html').getAttribute('data-copied')).endsWith(url));
        await click('.passage__pager-link[rel=next]');
        await result(fixture,'GEN-WOH-1:27');
        await verifyLinks(fixture,'fr','GEN-WOH-1:27','ja');
        await page.goBack();
        await result(fixture,'GEN-WOH-1:26');
        await verifyLinks(fixture,'fr','GEN-WOH-1:26','ja');
        await page.goBack();
        await visible('#passage-help');
        await verifyLinks(fixture,'fr');
        await page.goForward();
        await result(fixture,'GEN-WOH-1:26');
        const input=one('#passage-go-input');
        await input.fill('');
        await input.press('Enter');
        await visible('#passage-go-error');
        assert.match(await one('#passage-go-error').innerText(),/adresse/);
        await input.fill('GEN-WOH-999:999');
        await input.press('Enter');
        await visible('#passage-go-error');
        await focused('#passage-go-input');
        assert.equal(await input.getAttribute('aria-invalid'),'true');
        assert.match(await one('#passage-go-error').innerText(),/GEN-WOH-999:999/);
        await verifyLinks(fixture,'fr','GEN-WOH-1:26','ja');
        await check('invalid');
    });

    test('passage-sources',async fixture=>{
        const {assert,visit,one,click,visible,check}=fixture;
        await visit('/fr/ref/?q=TBWTT-2:58');
        await result(fixture,'TBWTT-2:58');
        await visible('.passage__original[lang=fr]');
        await visible('.passage__notes[lang=fr]');
        await click('.passage__lang[data-lang=he]');
        await visible('.passage__translation[lang=he][dir=rtl]');
        await visible('.passage__notes[lang=fr]');
        await verifyLinks(fixture,'fr','TBWTT-2:58','he');
        await check('french');
        await visit('/he/ref/#ENUM-WOH-I:81');
        await result(fixture,'ENUM-WOH-I:81');
        await visible('.passage__translit[lang=akk-Latn][dir=ltr]');
        await visible('.passage__translation[lang=en]');
        await verifyLinks(fixture,'he','ENUM-WOH-I:81');
        assert.equal(await one('a.passage__action').getAttribute('hreflang'),'en');
        await check('tablet');
        await visit('/ja/ref/?r=APPU-WOH-1.1A.II:11&lang=ja');
        await result(fixture,'APPU-WOH-1.1A.II:11');
        await verifyLinks(fixture,'ja','APPU-WOH-1.1A.II:11','ja');
        await visible('.passage__notice');
        await visible('.passage__translation[lang=en]');
        const anchor='c1p11-appu-woh-1-1a-ii-11';
        assert.equal(await one('a.passage__action').getAttribute('href'),'/library/appu-woh/#'+anchor);
        await check('column');
        await click('a.passage__action');
        await visible('#'+anchor+'[data-ref-id="APPU-WOH-1.1A.II:11"]');
    });

    test('passage-help',async ({visit,assert,one,visible,hidden,check})=>{
        await visit('/zh-Hant/ref/?r=GEN-WOH-1:26');
        await visible('#passage-help');
        await visible('aside noscript p');
        await hidden('#passage-go');
        assert.match(await one('aside noscript p').innerText(),/JavaScript/);
        assert((await one('#passage-book').getAttribute('href')).endsWith('/zh-Hant/library/'));
        assert((await one('.passage__examples a').getAttribute('href')).endsWith('/zh-Hant/library/genesis-woh/#c1p26'));
        assert((await one('.passage__examples li:last-child a').getAttribute('href')).endsWith('/library/enuma-elish-woh/#c1p81'));
        await check('no-scripts');
    },{scripts:false});
}
