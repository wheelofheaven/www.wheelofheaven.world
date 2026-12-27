// Measure navigation to a specific passage in a long book on a cold visit.
// Read the text at a real point on the screen. A resolved URL alone can
// leave the passage off screen or under the navigation controls.
import {writeFileSync} from 'node:fs';
import {launch,openPage,out,site} from './context.mjs';
import {constrain,network,cpu} from './throttle.mjs';

const paths=[
    '/library/genesis-woh/#c1p26',
    '/he/library/genesis-woh/#c1p26',
    '/library/quran/#c15p26',
    '/de/library/genesis-woh/#c48p8',
    '/library/genesis-woh/#c50p26',
    '/library/the-book-which-tells-the-truth/#c5p65',
    '/ja/library/extraterrestrials-took-me-to-their-planet/#c3p133',
];
const browser=await launch();
const results=[];
const movement=[];
try {
    for(const path of paths) {
        const {context,page,errors,failed}=await openPage(browser,{width:390,height:844});
        await constrain(context,page);
        const anchor=path.split('#')[1];
        await page.addInitScript(id=>{
            const result=window.addressReport={};
            const now=()=>Math.round(performance.now());
            let last=false,previouslyVisible=false,frames=0;
            let line, near=false;
            const observer=new IntersectionObserver(entries=>{
                near=entries[entries.length-1].isIntersecting;
            });
            function visible(){
                if (!line) {
                    const target=document.getElementById(id);
                    const text=target?.querySelector('.library-book__para-translation');
                    if(!text?.textContent.trim()) return false;
                    result.parsed=now();
                    line=text;
                    observer.observe(line);
                }
                if (!near) return false;
                const r=line.getBoundingClientRect();
                const bottom=Math.min(innerHeight,r.bottom);
                const top=Math.max(0,r.top);
                if(!r.width || bottom-top<16) return false;
                return line.contains(document.elementFromPoint(r.x+r.width/2,(top+bottom)/2));
            }
            window.addressVisible=visible;
            function probe() {
                const inView=visible();
                if(inView && last){
                    result.readable??=now();
                    previouslyVisible=true;
                    frames=0;
                }
                if (!inView && previouslyVisible && ++frames===3) result.leftViewport=now();
                last=inView;
                if(!result.end) requestAnimationFrame(probe);
            }
            requestAnimationFrame(probe);
        },anchor);
        const response=await page.goto(site+path,{timeout:90000,waitUntil:'load'});
        await page.evaluate(()=>document.fonts.ready);
        await page.locator('.library-book--enhanced').waitFor({state:'visible'});
        await page.waitForTimeout(750);
        const data=await page.evaluate(id=>{
            window.addressReport.end=Math.round(performance.now());
            return {...window.addressReport,
                lastByte:Math.round(performance.getEntriesByType('navigation')[0].responseEnd),
                selected:document.querySelector('.library-book__paragraph--selected')?.id,
                stillVisible:window.addressVisible(),
                anchoringRestored:!document.documentElement.hasAttribute('data-verse-arriving'),
                sameHash:location.hash==='#'+id
            };
        },anchor);
        const passed=response.ok() && data.stillVisible && data.sameHash && !!data.readable &&
            !data.leftViewport && data.anchoringRestored &&
            data.selected===anchor && !errors.length && !failed.size;
        const row={path,anchor,...data,passed,errors,failed:[...failed]};
        results.push(row);
        console.log(path,'received',row.parsed,'visible',row.readable,'HTML',row.lastByte,'lost view',row.leftViewport||'-','selected',row.selected,'OK',row.passed);
        writeFileSync(out+'/direct.json',JSON.stringify({network,cpu,results,movement},null,2)+'\n');
        if(!passed) process.exitCode=1;
        await context.close();
    }
    // A fragment is a starting point. Once a reader moves on, do not
    // let native fragment processing or the reader jump back at load.
    for(const action of ['PageDown','wheel']) {
        const {context,page,errors,failed}=await openPage(browser,{width:390,height:844});
        await constrain(context,page);
        const path=paths[0];
        await page.goto(site+path,{waitUntil:'commit',timeout:90000});
        await page.waitForSelector('#c1p26[data-arriving]',{timeout:20000});
        const box=()=>page.evaluate(()=>({
            top:Math.round(document.getElementById('c1p26').getBoundingClientRect().top),
            ready:document.readyState
        }));
        await page.waitForTimeout(550);
        const before=await box();
        if(action==='PageDown') await page.keyboard.press(action);
        else await page.mouse.wheel(0,840);
        await page.waitForTimeout(450);
        const moved=await box();
        await page.waitForLoadState('load',{timeout:60000});
        await page.evaluate(()=>document.fonts.ready);
        await page.waitForTimeout(850);
        const after=await box();
        const passed=before.top>0 && before.top<844 && moved.ready==='loading' && moved.top<0 &&
            Math.abs(moved.top-after.top)<40 && page.url()===site+path && !errors.length && !failed.size;
        console.log(action,'before',before.top,'scrolled',moved.top,'final',after.top,'OK',passed);
        movement.push({path,action,before,moved,after,passed,errors,failed:[...failed]});
        writeFileSync(out+'/direct.json',JSON.stringify({network,cpu,results,movement},null,2)+'\n');
        if(!passed) process.exitCode=1;
        await context.close();
    }
} finally { await browser.close(); }
