// Validate the separately served review guide and its links to the local site.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {readFileSync,writeFileSync,existsSync} from 'node:fs';
import {launch,openPage,prefix,site,out,locales} from './context.mjs';

const tour='http://127.0.0.1:18349';
const browser=await launch();
const require=createRequire(import.meta.url);
const axe=readFileSync(require.resolve('axe-core/axe.min.js'),'utf8');
const results=[];
const targets=new Set();
try {
    const checks=existsSync(out+'/review/checks/index.html');
    const paths=checks?[...locales,'checks']:locales;
    for(const locale of paths){
        const isReport=locale==='checks';
        const home=tour+(isReport?'/checks/':prefix(locale)+'/');
        for(const [width,theme,zoom] of [[1440,'light',1],[390,'dark',1],[320,'light',2]]){
            const {page,context,failed,errors}=await openPage(browser,{width,theme,zoom});
            const result=await page.goto(home);
            assert(result.ok(),'Start review-meridian first. Could not load '+home);
            await page.evaluate(()=>document.fonts.ready);
            if (isReport){
                assert.equal(await page.locator('table:first-of-type').first().locator('tbody tr').count(),10);
                assert.ok(await page.locator('h2#speed').isVisible());
            } else {
                assert.equal(await page.locator('.editions a').count(),10);
                assert.equal(await page.locator('.editions a[aria-current]').getAttribute('href'),prefix(locale)+'/');
                if(checks) assert.equal(await page.locator('header a[href="/checks/"]').count(),1);
            }
            const row={locale,width,theme,zoom};
            const links=await page.locator('a').evaluateAll(list=>list.map(a=>a.href));
            for(const raw of links){
                const u=new URL(raw);
                if(u.origin===tour) continue;
                assert.equal(u.origin,site,'Unexpected external link '+u.href);
                targets.add(u.href);
            }
            const overflow=await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth);
            await page.evaluate(axe);
            row.violations=await page.evaluate(async()=>{
                const {violations}=await window.axe.run(document,{runOnly:{type:'tag',values:['wcag2a','wcag2aa','wcag21a','wcag21aa','wcag22aa','best-practice']},resultTypes:['violations']});
                return violations.map(v=>[v.id,v.nodes[0].target,v.nodes[0].failureSummary.slice(0,220)]);
            });
            row.passed=!row.violations.length && overflow<=1 && !errors.length && !failed.size;
            if(!row.passed){
                process.exitCode=1;
                console.log(row,overflow,errors,[...failed]);
            }
            if(isReport||locale==='en'||locale==='he'||!row.passed) await page.screenshot({path:out+'/tour-'+locale+'-'+width+'.jpg',quality:90});
            if(width===1440){
                await page.locator('header a.button').click();
                await page.waitForSelector('main h1');
                const destination=isReport?'en':locale;
                assert.equal(page.url(),site+prefix(destination)+'/');
                assert.equal(await page.locator('html').getAttribute('lang'),destination);
            }
            results.push(row);
            await context.close();
        }
    }
    let fragments=0;
    for(const raw of targets){
        const u=new URL(raw);
        const anchor=decodeURIComponent(u.hash.slice(1));
        const checkId=anchor && !anchor.startsWith('node=');
        const r=await fetch(raw,{method:checkId?'GET':'HEAD',redirect:'manual'});
        const expected=u.pathname==='/missing-page-example/'?404:200;
        assert.equal(r.status,expected,raw+' responded '+r.status);
        assert.match(r.headers.get('content-type'),/^text\/html/);
        if(checkId){
            const body=await r.text();
            assert(body.includes(' id="'+anchor+'"'), 'Missing HTML target '+raw);
            fragments++;
        }
    }
    console.log(results.filter(r=>r.passed).length+'/'+results.length,'review pages passed,',targets.size,'distinct preview links verified,',fragments,'HTML anchors.');
    writeFileSync(out+'/tour.json',JSON.stringify({results,targets:targets.size,fragments},null,2)+'\n');
} finally {await browser.close();}
