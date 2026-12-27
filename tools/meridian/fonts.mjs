import assert from 'node:assert/strict';
import {writeFileSync} from 'node:fs';
import {launch,openPage,locales,out,prefix} from './context.mjs';

// Check glyph selection rather than just the computed font-family stack.
// In particular, macOS Mincho contains a full-width Cyrillic alphabet.
const browser=await launch();
const result={};
try {
    for (const locale of locales) {
        const {page,context,visit}=await openPage(browser,{width:1280,height:920});
        await visit(prefix(locale)+'/');
        const cdp=await context.newCDPSession(page);
        await cdp.send('DOM.enable');
        await cdp.send('CSS.enable');
        const {root}=await cdp.send('DOM.getDocument');
        async function glyphs(selector) {
            const {nodeId}=await cdp.send('DOM.querySelector',{nodeId:root.nodeId,selector});
            const {fonts}=await cdp.send('CSS.getPlatformFontsForNode',{nodeId});
            const families=fonts.filter(f=>f.glyphCount).map(f=>f.familyName);
            assert(families.length, locale+' '+selector+' has no rendered text');
            return families;
        }
        const headline=await glyphs('.front__opening h1');
        const body=await glyphs('.front__opening p');
        const original=await glyphs('.front__verse h2');
        if (locale==='ru') {
            assert(headline.includes('Firmament Sans'),'Missing Cyrillic display face');
            assert(!headline.some(f=>/Hiragino|Songti|Mincho/.test(f)),'Wide Cyrillic fallback');
        }
        if (['en','de','es','fr'].includes(locale)) assert(headline.some(f=>f.startsWith('Space Grotesk')));
        assert(original.includes('Noto Serif Hebrew'),'Hebrew face unavailable');
        result[locale]={headline,body,original};
        console.log(locale,headline.join(', '),'/',body.join(', '));
        await context.close();
    }
    writeFileSync(out+'/fonts.json',JSON.stringify(result,null,2)+'\n');
} finally {await browser.close();}
