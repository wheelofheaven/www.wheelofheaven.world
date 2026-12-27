// Drive the actual pages with keyboard and pointer input. All data (including
// bookmarks and reading preferences) is scoped to a disposable local context.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {readFileSync,writeFileSync} from 'node:fs';
import {engine,launch,openPage,out,site,useTouch} from './context.mjs';

const require = createRequire(import.meta.url);
const axeSource = readFileSync(require.resolve('axe-core/axe.min.js'), 'utf8');
const widths = (process.env.WIDTHS || '1440,390').split(',').map(Number);
const themes = (process.env.THEMES || 'light').split(',');
const filter = new Set((process.env.GROUPS || '').split(',').filter(Boolean));
const cases = [];
const test = (name,run,options={}) => {
    if (!filter.size || filter.has(name)) cases.push({name,run,options});
};
for (const group of ['reader','graph','collection','documents','indexes','atlas','observatory','gallery','passages','discovery','findability','shell']) {
    (await import('./tests/'+group+'.mjs')).default(test);
}
const missing = [...filter].filter(name=>!cases.some(test=>test.name===name));
if (missing.length) throw Error('Unknown interaction checks: '+missing.join(', '));
if (!cases.length) throw Error('No matching interaction checks.');
const browser = await launch();
const results = [];
const label = process.env.RUN || 'controls';
try {
    for (const {name,run,options} of cases) for (const width of widths) for (const theme of themes) {
        if (options.when && !options.when(width,theme)) continue;
        const fixture = await openPage(browser, {width,theme,...options});
        const {context,page,errors,failed} = fixture;
        page.setDefaultTimeout(6500);
        const touch = (engine === 'webkit' && useTouch(width)) || process.env.TOUCH==='1';
        const row = {name,engine,width,theme,touch};
        const key = [label,name,width,theme].join('-');
        const one = selector => page.locator(selector).first();
        const click = selector => touch ? one(selector).tap() : one(selector).click();
        // macOS WebKit uses Option+Tab to visit links and checkboxes
        // when the system is configured to tab only to text fields.
        const press = key => page.keyboard.press(
            engine==='webkit' && process.platform==='darwin' && /^(Shift\+)?Tab$/.test(key)
                ? 'Alt+'+key : key
        );
        const visible = selector => one(selector).waitFor({state:'visible'});
        const hidden = selector => one(selector).waitFor({state:'hidden'});
        const focused = async selector => {
            assert(await one(selector).evaluate(e=>e===document.activeElement),
                'Expected focus on ' + selector + ' but got ' + await page.evaluate(()=>document.activeElement.outerHTML.slice(0,120)));
        };
        const frame = () => options.scripts === false ? Promise.resolve() : page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve(true)))));
        const check = async state => {
            await frame();
            const over = await page.evaluate(w=>document.documentElement.scrollWidth - Math.min(w,document.documentElement.clientWidth),width);
            assert(over<=1,state+' page overflow by '+over);
            if (process.env.SHOTS === '1') await page.screenshot({path:out+'/'+key+'-'+state+'.jpg',quality:78});
            if (process.env.AXE !== '1' || options.scripts === false) return;
            if (!(await page.evaluate(()=>!!window.axe))) await page.evaluate(axeSource);
            const violations = await page.evaluate(async()=>{
                const {violations}=await axe.run(document,{
                    runOnly:{type:'tag',values:['wcag2a','wcag2aa','wcag21a','wcag21aa','wcag22aa','best-practice']},
                    resultTypes:['violations']
                });
                return violations.map(v=>[v.id,v.nodes.length,v.nodes[0].target,v.nodes[0].failureSummary.slice(-250)]);
            });
            if (violations.length) (row.violations ||= {})[state] = violations;
        };
        try {
            await run({...fixture,assert,site,width,theme,touch,one,click,press,visible,hidden,focused,frame,check});
            assert.deepEqual(errors,[]);
            assert.deepEqual([...failed],[]);
            assert(!row.violations, 'Accessibility issues in '+Object.keys(row.violations||{}).join(', '));
            row.ok = true;
            console.log('PASS',key);
        } catch (error) {
            row.ok = false;
            row.url = page.url();
            row.error = error.stack?.slice(0,1350) || error.message;
            if (errors.length || failed.size) row.errors = [...errors,...failed];
            console.error('FAIL',key,row.url,row.error.slice(0,380));
            await page.screenshot({path:out+'/'+key+'-error.jpg',quality:83,timeout:5000}).catch(()=>{});
            process.exitCode = 1;
        } finally {
            results.push(row);
            writeFileSync(out+'/'+label+'-controls.json',JSON.stringify(results,null,2)+'\n');
            await context.close();
        }
    }
} finally {
    await browser.close();
}
console.log(results.filter(r=>r.ok).length+'/'+results.length+' journeys passed');
