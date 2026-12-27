// A supplementary *measured* run on a constrained connection. Lighthouse
// default simulation remains a separate test (lighthouse.mjs).
import {constrain,network as bounds,cpu} from './throttle.mjs';
import {writeFileSync} from 'node:fs';
import {launch,openPage,out,site} from './context.mjs';

const browser = await launch();
const results=[];
const paths = process.argv.length>2 ? process.argv.slice(2) : [
    '/','/library/genesis-woh/','/library/quran/','/library/rig-veda-book-10/',
    '/library/isaiah-woh/', '/library/the-book-which-tells-the-truth/'
];
const run=process.env.RUN || 'transfer';
try {
    for (const path of paths) {
        const url = new URL(path,site);
        if (url.origin!==site || !path.startsWith('/')) throw Error('Local pages only');
        const {page,context,errors,failed} = await openPage(browser,{width:390,height:844,motion:'no-preference'});
        await constrain(context,page);
        await page.addInitScript(()=>{
            window.paintInfo = {lcp:0,cls:0};
            new PerformanceObserver(records=>{
                for(const e of records.getEntries()) {
                    window.paintInfo.lcp = Math.round(e.startTime);
                    window.paintInfo.largest = e.element?.tagName+' '+e.element?.className;
                }
            }).observe({type:'largest-contentful-paint', buffered:true});
            new PerformanceObserver(records=>{
                for (const e of records.getEntries()) if(!e.hadRecentInput) window.paintInfo.cls+=e.value;
            }).observe({type:'layout-shift',buffered:true});
        });
        const resp=await page.goto(url.href, {waitUntil:'load',timeout:90000});
        if(!resp.ok()) throw Error('HTTP '+resp.status()+' on '+path);
        // Let the final paint and any font swap be observed after load.
        await page.evaluate(()=>document.fonts.ready);
        await page.waitForTimeout(1000);
        const row=await page.evaluate(()=>{
            const n = performance.getEntriesByType('navigation')[0];
            return {
                title:document.querySelector('main h1').textContent.trim(),
                bytes:n.encodedBodySize,firstByte:Math.round(n.responseStart), lastByte:Math.round(n.responseEnd),
                fcp:Math.round(performance.getEntriesByName('first-contentful-paint')[0]?.startTime),
                ...window.paintInfo,ready:Math.round(n.domContentLoadedEventEnd), load:Math.round(n.loadEventEnd)
            };
        });
        results.push({path,...row,errors,failed:[...failed]});
        console.log(path,row.bytes,'bytes, FCP',row.fcp,'LCP',row.lcp,'CLS',row.cls.toFixed(3),'HTML',row.lastByte,'DCL',row.ready,'ms',row.largest);
        writeFileSync(out+'/'+run+'.json',JSON.stringify({bounds,cpu,results},null,2)+'\n');
        if(errors.length || failed.size || !row.lcp || !row.fcp) process.exitCode=1;
        await context.close();
    }
} finally {await browser.close();}
