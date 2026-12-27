import {createRequire} from 'node:module';
import {readFileSync,writeFileSync, appendFileSync} from 'node:fs';
import {engine, launch, openPage, out, routes, pathKey, locales, prefix} from './context.mjs';

const require = createRequire(import.meta.url);
const axeSource = require('node:fs').readFileSync(require.resolve('axe-core/axe.min.js'),'utf8');
const options = process.env;
// Inspect the browser's computed accessibility tree. Unlike a query of the
// source HTML this also checks what is exposed after enhancement and layout.
if (options.AX_TREE==='1' && engine!=='chromium') throw Error('AX_TREE needs Chromium');
const namedRoles=new Set(['link','button','heading','textbox','searchbox','switch','radio',
    'checkbox','slider','tab','menuitem','combobox','DisclosureTriangle']);
async function inspectTree(context,page,errors) {
    const client=await context.newCDPSession(page);
    try {
        const {nodes}=await client.send('Accessibility.getFullAXTree');
        const roles={};
        const missing=[];
        let levelOne=0, named=0;
        for (const node of nodes) {
            if(node.ignored) continue;
            const role=node.role.value;
            roles[role]=(roles[role] || 0)+1;
            if(role==='heading' && node.properties?.some(p=>p.name==='level' && p.value.value===1)) levelOne++;
            if(!namedRoles.has(role)) continue;
            if(node.name?.value?.trim()) named++;
            else missing.push(node);
        }
        for(const role of ['main','banner','contentinfo']) {
            if(roles[role]!==1) errors.push('Exposed '+role+' landmarks: '+(roles[role]||0));
        }
        if(levelOne!==1) errors.push('Exposed level-one headings: '+levelOne);
        for(const node of missing.slice(0,3)) {
            const {node:dom}=await client.send('DOM.describeNode',{backendNodeId:node.backendDOMNodeId});
            errors.push('Unnamed '+node.role.value+' '+dom.nodeName+' '+(dom.attributes||[]).join(' ').slice(0,160));
        }
        return {named,missing:missing.length,headings:roles.heading,links:roles.link};
    } finally { await client.detach(); }
}

const widths = (options.WIDTHS || '1440,390').split(',').map(Number);
const themes = (options.THEMES || 'light,dark').split(',');
const translations = JSON.parse(readFileSync(new URL('../../data/translations.json',import.meta.url),'utf8')).paths;
const full = options.ALL_PAGES==='1';
if(full && (process.argv.length>2 || options.LOCALES || options.OMIT))
    throw Error('Choose the entire published collection or a selection of routes');
// Repeat a layout change confined to the reading pages without opening
// thousands of unchanged source records again. Derive the exact records
// from the bibliography so the catalogue and tradition essays still run.
const skipRecords=options.OMIT_SOURCE_RECORDS==='1';
if(skipRecords && !full) throw Error('OMIT_SOURCE_RECORDS requires ALL_PAGES=1');
const records=skipRecords?new Set(JSON.parse(readFileSync(
    new URL('../../data/sources.json',import.meta.url),'utf8')).sources.map(item=>'sources/'+item.id)):new Set();
const paths = full ? Object.entries(translations).flatMap(([slug,langs])=>
    records.has(slug)?[]:langs.map(lang=>prefix(lang)+'/'+(slug==='_root'?'':slug+'/'))
) : process.argv.length > 2 ? process.argv.slice(2) : [
    ...routes, '/articles/monotheism-is-the-wrong-question/',
    '/news/library-hebrew-bible-nine-languages/', '/timeline/preamble/', '/timeline/the-wheel-keeps-turning/'
];
const pages = options.LOCALES ? options.LOCALES.split(',').flatMap(lang => {
    if (!locales.includes(lang)) throw Error('Unrecognized locale '+lang);
    return paths.filter(p => {
        // Each representative with a translation must actually load in that
        // language. English-only links are checked in the rendered-page crawl.
        const key = p.split(/[?#]/)[0].replace(/^\/+|\/+$/g,'') || '_root';
        if (lang === 'en') return true;
        if (!translations[key] && p !== '/404.html') throw Error('No published route for '+p);
        return translations[key]?.includes(lang);
    }).map(p => prefix(lang) + p);
}) : paths;
const zoom = Number(options.ZOOM || 1);
// Simulate a reader increasing text spacing throughout the document.
// This is an overflow test. Inspect screenshots for overlap and clipping.
const spacing = options.SPACING==='1';
const name = options.RUN || 'survey';
// For the full survey, ten language editions often reuse the same poster.
// Retain public CDN image bytes after an actual browser load. No document,
// script, API data or error response is reused between browser contexts.
const images = new Map();
const imageOrigin='https://assets.wheelofheaven.world/images/';
let imageBytes=0;
async function reuseImages(page) {
    await page.route(imageOrigin+'**',route=>{
        const image=images.get(route.request().url());
        return image && route.request().resourceType()==='image' ?
            route.fulfill(image) : route.continue();
    });
    page.on('response',async response=>{
        const url=response.url();
        if (!url.startsWith(imageOrigin) || response.request().resourceType()!=='image' ||
            images.has(url) || response.status()!==200 || imageBytes>180_000_000) return;
        const headers=response.headers();
        if (!headers['content-type']?.startsWith('image/') ||
            /private|no-store/.test(headers['cache-control'] || '') || headers['set-cookie']) return;
        try {
            const body=await response.body();
            if(images.has(url) || !body.length) return;
            delete headers['content-length'];
            delete headers['content-encoding'];
            delete headers['transfer-encoding'];
            images.set(url,{body,headers});
            imageBytes+=body.length;
        } catch {
            // A page closing can cancel an offscreen lazy image. A later
            // request for that URL will fetch it from the CDN as usual.
        }
    });
}
const concurrency=Number(options.CONCURRENCY || 1);
if (!Number.isInteger(concurrency) || concurrency<1 || concurrency>6) throw Error('Choose 1 to 6 contexts');
const browser = await launch();
const output = out + '/' + name + '.jsonl';
writeFileSync(output, '');
let count = 0, issues = 0;
function* cases(){
    for (const width of widths) for (const theme of themes) for (const path of pages)
        yield {width,theme,path};
}
const queue=cases();
async function worker(){
    for (const {width,theme,path} of queue) {
        if (options.OMIT?.split(',').some(suffix => path.endsWith(suffix))) continue;
        const id = (engine === 'chromium' ? '' : engine+'-') + [pathKey(path),width,theme,zoom].join('-') + (spacing?'-spaced':'');
        const started = Date.now();
        const row = {path,engine,width,theme,zoom};
        if (spacing) row.spacing=true;
        const {page, context, visit, errors, failed} = await openPage(browser,{width, height:width>850?960:844, theme, zoom});
        try {
            if(full) await reuseImages(page);
            await visit(path);
            if (path.endsWith('/timeline/chronology/')) {
                await page.locator('.wheel[data-ready] .wheel__player canvas').waitFor({state:'visible', timeout:5000});
            }
            const destination = new URL(page.url());
            if (destination.origin !== new URL(options.MERIDIAN_ORIGIN || 'http://127.0.0.1:18348').origin) {
                throw Error('Unexpected destination '+page.url());
            }
            if (spacing) {
                await page.addStyleTag({content:`
                    html body,html body *:not(svg,svg *) {
                        line-height:1.5 !important; letter-spacing:.12em !important; word-spacing:.16em !important;
                    }
                    html body p { margin-block-end:2em !important; }
                `});
                await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r(true)))));
            }
            if (options.SHOTS) {
                await page.evaluate(async () => {
                    const images = [...document.images].filter(img=>img.getBoundingClientRect().top < innerHeight + 350);
                    await Promise.race([Promise.allSettled(images.map(img=>img.decode())),new Promise(r=>setTimeout(r,3200))]);
                });
                await page.screenshot({path:out+'/'+id+'.jpg',quality:85,animations:'disabled',fullPage:options.SHOTS==='full'});
            }
            Object.assign(row,await page.evaluate(target=>{
                // Some mobile engines expand innerWidth to fit overflowing
                // descendants. Use the original screen as an upper bound.
                const view = Math.min(target, document.documentElement.clientWidth);
                const title=document.querySelector('main h1');
                const visible = el => el && el.getClientRects().length && getComputedStyle(el).visibility!=='hidden';
                const titleBox = title?.getBoundingClientRect();
                const logo = document.querySelector('.mast .m-brand');
                const over = [...document.querySelectorAll('body *')].filter(el=>{
                    if (!visible(el) || el.closest('svg,.visually-hidden,.skip-links,[inert],[aria-hidden=true]')) return false;
                    const box=el.getBoundingClientRect();
                    if (box.right<=view+1 && box.left>=-1) return false;
                    for(let e=el.parentElement; e && e!==document.body; e=e.parentElement){
                        const s=getComputedStyle(e);
                        if (['auto','hidden','scroll','clip'].includes(s.overflowX)) return false;
                    }
                    return true;
                }).slice(0,6).map(el=>[el.tagName,el.className,Math.round(el.getBoundingClientRect().left),Math.round(el.getBoundingClientRect().right)]);
                const titleOK = !!title && visible(title);
                const nav = document.querySelector('.mast__inner');
                const mastOverflow = nav.scrollWidth - nav.clientWidth;
                const logoBox = logo.getBoundingClientRect();
                // The section links can sit on either side of the wordmark.
                // Check every visible group, including the compact toggle.
                const boxes = [...nav.children].filter(visible).map(el=>el.getBoundingClientRect());
                const navOverlap = boxes.some((a,i)=>boxes.slice(i+1).some(b=>
                    Math.min(a.right,b.right)>Math.max(a.left,b.left)+1 &&
                    Math.min(a.bottom,b.bottom)>Math.max(a.top,b.top)+1));
                return {
                    lang:document.documentElement.lang,dir:document.dir,title:title?.textContent.trim().slice(0,120),
                    titleOK, x:Math.round(titleBox?.x), y:Math.round(titleBox?.y),logo: Math.round(logo?.getBoundingClientRect().x),
                    overflow:Math.max(0,document.documentElement.scrollWidth-view),
                    brandWidth:Math.round(logoBox.width),brandHeight:Math.round(logoBox.height),
                    over, mastOverflow, navOverlap, bodyHeight:document.body.scrollHeight,
                    layout:document.body.dataset.layout, elements:document.getElementsByTagName('*').length
                };
            },width));
            if(row.brandWidth<44 || row.brandHeight<44) errors.push('Small home link '+row.brandWidth+'×'+row.brandHeight);
            const edition = locales.find(lang => path.startsWith('/'+lang+'/')) || 'en';
            if (row.lang !== edition || row.dir !== (edition === 'he' ? 'rtl' : 'ltr')) {
                errors.push('Unexpected lang or direction at '+path);
            }
            if (options.AX_TREE==='1') row.tree=await inspectTree(context,page,errors);
            if (options.AXE !== '0') {
                await page.evaluate(axeSource);
                row.axe = await page.evaluate(async () => {
                    const result=await window.axe.run(document, {runOnly:{type:'tag',values:['wcag2a','wcag2aa','wcag21a','wcag21aa','wcag22aa','best-practice']},resultTypes:['violations']});
                    return result.violations.map(rule=>({
                        id:rule.id, impact:rule.impact, count:rule.nodes.length,
                        examples: rule.nodes.slice(0,3).map(n=>[n.target.join(' '),n.failureSummary])
                    }));
                });
            }
        } catch (e) {
            errors.push(e.message.slice(0,450));
        } finally {
            row.ms=Date.now()-started;
            row.errors=errors;
            row.failed=[...failed].slice(0,10);
            const problem = !row.titleOK || row.overflow || row.mastOverflow>1 || row.navOverlap || row.errors.length || row.failed.length || row.axe?.length || row.over?.length;
            row.ok = !problem;
            if(problem) {
                issues++;
                if (!options.SHOTS) await page.screenshot({path:out+'/'+id+'-flag.jpg',quality:80,timeout:3500}).catch(()=>{});
            }
            count++;
            appendFileSync(output,JSON.stringify(row)+'\n');
            if(problem || count%10===0) console.log(count,id,row.overflow,row.axe?.map(a=>a.id).join(',')||'-',errors.length,row.failed.length);
            await context.close();
        }
    }
}
try {
    await Promise.all(Array.from({length:concurrency},()=>worker()));
} finally { await browser.close(); }
console.log('Tested', count, 'views.', issues, 'flagged for review.', output);
if (full && count!==pages.length*widths.length*themes.length) throw Error('Incomplete publication sweep');
if (issues) process.exitCode = 1;
