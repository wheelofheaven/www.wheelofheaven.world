// Check actual ranked search results against the printed A–Z links. A
// record present in an index can still be buried under partial matches.
import assert from 'node:assert/strict';
import {writeFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {launch,openPage,out,prefix,locales} from './context.mjs';

const report={editions:{},tested:0,worstRank:0,issues:[]};
const browser=await launch();
try {
    for (const lang of locales) {
        const {page,context,visit,errors,failed}=await openPage(browser,{width:390});
        await visit(prefix(lang)+'/read/#index');
        const probes=await page.evaluate(async lang=>{
            await window.wohLoadSearchBundle();
            await window.wohSearch.ready(lang);
            return [...document.querySelectorAll('#index-results a[data-kind]')]
                .filter(link=>!link.pathname.endsWith('/offline/'))
                .map(link=>({
                    path:link.pathname,
                    title:[...link.querySelector('bdi').childNodes].filter(n=>n.nodeType===Node.TEXT_NODE)
                        .map(n=>n.textContent).join('').trim()
                }));
        },lang);
        assert(probes.length>0);
        assert.equal(new Set(probes.map(row=>row.path)).size,probes.length);
        const ranks={};
        for (let i=0;i<probes.length;i+=50) {
            const results=await page.evaluate(({lang,batch})=>batch.map(({path,title})=>{
                const paths=window.wohSearch.query(title,{lang}).map(hit=>hit.path.split('#')[0]);
                return paths.includes(path) ? {rank:paths.indexOf(path)+1} : {path,title,paths};
            }),{lang,batch:probes.slice(i,i+50)});
            for (const row of results) {
                if (row.rank) {
                    ranks[row.rank]=(ranks[row.rank]||0)+1;
                    report.worstRank=Math.max(report.worstRank,row.rank);
                } else report.issues.push({lang,...row});
            }
        }
        assert.deepEqual(errors,[]);
        assert.deepEqual([...failed],[]);
        report.editions[lang]={tested:probes.length,ranks};
        report.tested+=probes.length;
        console.log(lang,probes.length,'queries',ranks);
        await context.close();
    }
} finally { await browser.close(); }
writeFileSync(resolve(out,'titles.json'),JSON.stringify(report,null,2)+'\n');
console.log(report.tested,'title queries,',report.issues.length,'missing from the first eight results.');
if(report.issues.length) {
    console.error(report.issues.slice(0,4));
    process.exitCode=1;
}
