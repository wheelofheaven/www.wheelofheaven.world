// Use a separate visit for the interaction check. Clicking a control
// stops LCP observation and would invalidate the load-only timings.
import assert from 'node:assert/strict';
import {writeFileSync} from 'node:fs';
import {launch,openPage,out,site} from './context.mjs';
import {constrain,network,cpu} from './throttle.mjs';

const results=[];
const browser=await launch();
try {
    for (const path of ['/library/genesis-woh/','/he/library/genesis-woh/','/library/quran/']) {
        const {context,page,errors,failed}=await openPage(browser,{width:390,height:844});
        await constrain(context,page);
        const response=await page.goto(site+path,{waitUntil:'commit',timeout:90000});
        assert(response.ok());
        const readyTime = await page.waitForFunction(()=>
            document.querySelector('.mast__toggle:enabled') && Math.round(performance.now()));
        const nav = await readyTime.jsonValue();
        const toggle = page.locator('.mast__toggle');
        await toggle.click();
        await page.locator('#mast-nav').waitFor({state:'visible'});
        const menu = await page.evaluate(()=>Math.round(performance.now()));
        assert(await page.locator('#mast-nav :focus').count(), 'no focus in mobile menu');
        await page.keyboard.press('Escape');
        assert(await toggle.evaluate(el=>el===document.activeElement));
        await page.locator('.mast [data-search-toggle]').click();
        const input=page.locator('#search-modal #site-search-input');
        await input.waitFor({state:'visible'});
        const search=await page.evaluate(()=>Math.round(performance.now()));
        assert(await input.evaluate(el=>el===document.activeElement));
        await page.waitForLoadState('load',{timeout:90000});
        assert(await page.locator('main').evaluate(el=>!!el.closest("[inert]")),'active search must isolate the document');
        assert(await page.locator('#footer').evaluate(el=>!!el.closest("[inert]")),'active search must isolate the footer');
        await page.keyboard.press('Escape');
        await page.locator('.search-modal--active').waitFor({state:'hidden'});
        assert(!await page.locator('main').evaluate(el=>!!el.closest("[inert]")),'search did not release document');
        assert(!await page.locator('#footer').evaluate(el=>!!el.closest("[inert]")),'search did not release footer');
        assert(await page.locator('.mast [data-search-toggle]').evaluate(el=>el===document.activeElement));
        await page.locator('.library-book--enhanced').waitFor({state:'visible'});
        const lastByte=await page.evaluate(()=>Math.round(performance.getEntriesByType('navigation')[0].responseEnd));
        const result={path,nav,menu,search,lastByte,errors,failed:[...failed]};
        results.push(result);
        console.log(result);
        writeFileSync(out+'/stream.json',JSON.stringify({network,cpu,results},null,2)+'\n');
        assert(menu<lastByte && search<lastByte,'Both controls should work before the end of the document');
        assert.deepEqual(errors,[]);
        assert.deepEqual([...failed],[]);
        await context.close();
    }
} finally {await browser.close();}
