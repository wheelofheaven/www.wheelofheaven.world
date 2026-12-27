// Exercise the actual Read link during an HTML download. A painted title or
// an interactive menu alone cannot tell us when the first passage is usable.
import assert from 'node:assert/strict';
import {writeFileSync} from 'node:fs';
import {launch,openPage,out,site} from './context.mjs';
import {constrain,network,cpu} from './throttle.mjs';

const browser=await launch();
const results=[];
const paths=['/library/genesis-woh/','/he/library/genesis-woh/','/library/quran/',
    '/library/isaiah-woh/','/library/the-book-which-tells-the-truth/'];
try {
    for (const path of paths) {
        const {context,page,errors,failed}=await openPage(browser,{width:390,height:844});
        await constrain(context,page);
        await page.addInitScript(()=>{
            const now=()=>Math.round(performance.now());
            const firstRow=()=>{
                const row=document.getElementById(window.opening.chapter)?.querySelector('.library-book__para-translation');
                if(!row?.textContent.trim()) return false;
                const box=row.getBoundingClientRect();
                const bottom=Math.min(innerHeight,box.bottom);
                const top=Math.max(0,box.top);
                if(!box.width || bottom-top<20) return false;
                return row.contains(document.elementFromPoint(box.x+box.width/2,(top+bottom)/2));
            };
            window.rowVisible=firstRow;
            document.addEventListener('click',event=>{
                const start=event.target.closest('.library-book__begin');
                if(!start) return;
                window.opening={tap:now(),chapter:start.hash.slice(1)};
                const probe=()=>{
                    if(!firstRow()) return requestAnimationFrame(probe);
                    requestAnimationFrame(()=>{
                        if(firstRow()) window.opening.readable=now();
                        else probe();
                    });
                };
                requestAnimationFrame(probe);
            },true);
        });
        const response=await page.goto(site+path,{waitUntil:'commit',timeout:90000});
        assert(response.ok());
        await page.locator('.library-book__begin').tap({timeout:30000});
        await page.waitForFunction(()=>window.opening?.readable,null,{timeout:30000});
        await page.waitForLoadState('load',{timeout:60000});
        await page.locator('.library-book--enhanced').waitFor({state:'visible'});
        await page.evaluate(()=>document.fonts.ready);
        await page.waitForTimeout(350);
        const row=await page.evaluate(()=>({
            ...window.opening,
            stillVisible:window.rowVisible(),
            lastByte:Math.round(performance.getEntriesByType('navigation')[0].responseEnd)
        }));
        const result={path,...row,errors,failed:[...failed]};
        results.push(result);
        console.log(path,'tap',row.tap,'read',row.readable,'HTML',row.lastByte,'kept position',row.stillVisible);
        writeFileSync(out+'/open-book.json',JSON.stringify({network,cpu,results},null,2)+'\n');
        assert.deepEqual(errors,[]);
        assert.deepEqual([...failed],[]);
        if (!row.stillVisible || row.readable>=row.lastByte) process.exitCode=1;
        await context.close();
    }
} finally {await browser.close();}
