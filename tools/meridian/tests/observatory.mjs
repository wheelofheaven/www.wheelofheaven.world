import {locales, prefix} from '../context.mjs';

export default function observatory(test) {
    // Check the drawing itself, not just the survival of the surrounding UI.
    async function drawn(one,assert) {
        const scene = one('.wheel__figure canvas');
        await scene.scrollIntoViewIfNeeded();
        await scene.page().waitForFunction(()=>{
            const c=document.querySelector('.wheel__figure canvas');
            if (!c || c.width<100 || c.height<100) return false;
            const rgba=c.getContext('2d').getImageData(c.width/2-48,c.height/2-48,96,96).data;
            return rgba.some((v,i)=>i%4===3 && v>0);
        });
        assert(await scene.isVisible());
    }
    // Confirm each lazy illustration has actually changed before selecting
    // the next epoch. Rapid srcset replacements cancel an in-flight image.
    async function illustration(page,one,age) {
        const art = one('[data-readout-art-img]');
        await art.scrollIntoViewIfNeeded();
        await page.waitForFunction(i=>{
            const node=document.querySelector('[data-node="'+i+'"]');
            const img=document.querySelector('[data-readout-art-img]');
            if (!node?.dataset.vignette || !img?.complete || !img.naturalWidth) return false;
            const source = node.dataset.vignette;
            return (img.currentSrc===source || img.currentSrc===source.replace('.webp','.avif')) &&
                img.alt===node.dataset.name && !img.classList.contains('is-swapping');
        },age);
    }
    test('observatory-editions',async({page,one,assert,visit,visible,hidden,click,focused,press,site,check,width})=>{
        const languages = process.env.ALL_EDITION_TESTS ? locales : ['he',width<=640?'ru':'de'];
        for (const lang of languages) {
            const base=prefix(lang);
            const other=lang==='en'?'he':'en';
            const rtl=lang==='he';
            await visit(base+'/timeline/chronology/?age=4&view=precession');
            await visible('.wheel[data-ready]');
            await hidden('.wheel__still');
            await illustration(page,one,4);
            await drawn(one,assert);
            assert(await one('.wheel__views input[value="1"]').isChecked());
            const player = '[data-chronology]';
            const range = '.wheel__controls input[type=range]';
            await one(range).focus();
            await press('End');
            assert.equal(await one(range).inputValue(),'25772');
            await click('[data-reset]');
            assert.equal(await one(range).inputValue(),'0');
            await click('.wheel__views label:last-child');
            await visible('[data-chapter]');
            await click('.wheel__ring button:nth-child(7)');
            await illustration(page,one,7);
            const selected = await one('[data-node="7"]').getAttribute('data-href');
            assert.equal(await one('[data-chapter]').getAttribute('href'),selected);
            assert(selected.startsWith(site+base+'/timeline/'));
            assert.equal(await one(player).getAttribute('data-selected-age'),'7');
            await click('.mast .m-languages summary');
            const editionLink = one('.mast [data-edition-link][hreflang="'+other+'"]');
            await visible('.mast .m-languages__options a');
            const target=new URL(await editionLink.getAttribute('href'));
            assert.equal(target.pathname,prefix(other)+'/timeline/chronology/');
            assert.equal(target.searchParams.get('age'),'7');
            assert.equal(target.searchParams.get('view'),'ages');
            await press('Escape');
            await one('[data-stage]').focus();
            await press(rtl ? 'ArrowLeft':'ArrowRight');
            assert.equal(await one('[data-age-picker]').inputValue(),'8');
            await illustration(page,one,8);
            await one('[data-age-picker]').selectOption('1');
            await illustration(page,one,1);
            assert.equal(await one('[data-readout-cta]').getAttribute('href'),site+base+'/timeline/age-of-capricorn/');
            await click('[data-expand]');
            await visible('dialog[open] [data-sky]');
            await check(lang+'-full');
            await press('Escape');
            await hidden('dialog[open]');
            // The native dialog dispatches close on the next task. The
            // player moves back to the page when that event is delivered.
            await visible('#observatory [data-expand]:focus');
            await focused('[data-expand]');
            await visit(base+'/timeline/');
            await click('[data-preview-open]');
            await visible('dialog[open] [data-sky]');
            await check(lang+'-preview');
            await press('Escape');
            await visible('[data-preview-open]:focus');
            await focused('[data-preview-open]');
            await visit(base+'/wiki/precession/');
            await one('[data-wheel-embed]').scrollIntoViewIfNeeded();
            await visible('.wheel[data-ready]');
            await drawn(one,assert);
            assert((await one('[data-open-guide]').getAttribute('href')).includes(base+'/timeline/chronology/'));
            await check(lang+'-embedded');
        }
    });
    test('observatory-motion',async({visit,click,visible,hidden,one,assert,page,check})=>{
        await visit('/de/timeline/chronology/');
        await visible('[data-run]');
        await click('[data-run]');
        await visible('[data-run][data-play-state=pause]');
        await page.waitForFunction(()=>document.querySelector('.wheel__time input').valueAsNumber>0);
        await click('[data-run]');
        assert.equal(await one('[data-run]').getAttribute('data-play-state'),'play');
        await illustration(page,one,12);
        await click('[data-play]');
        await visible('[data-play][data-play-state=pause]');
        await page.emulateMedia({reducedMotion:'reduce'});
        await hidden('[data-run]');
        await hidden('[data-play]');
        await check('reduce');
        await page.emulateMedia({reducedMotion:'no-preference'});
        await visible('[data-play][data-play-state=play]');
    }, {motion:'no-preference'});

    test('observatory-noscript',async({visit,one,page,assert,visible,hidden,site})=>{
        await visit('/he/timeline/chronology/');
        await visible('.wheel__still');
        await hidden('.wheel__player');
        assert.equal(await page.locator('.wheel__copy article:visible').count(),5);
        assert.equal(await page.locator('#age-list a:visible').count(),13);
        assert.equal(await one('#age-list a').getAttribute('href'),site+'/he/timeline/in-the-beginning/');
    },{scripts:false});
}
