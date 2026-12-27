// Confirm that the local HTTP layer serves each published document. The
// static audit checks the links, metadata, fragments and response contents.
import {readFileSync, writeFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {request} from 'node:http';
import {site,out,prefix,locales} from './context.mjs';

const {paths}=JSON.parse(readFileSync(new URL('../../data/translations.json',import.meta.url),'utf8'));
const entries=[];
for(const [slug,editions] of Object.entries(paths)) {
    for(const lang of editions) {
        const route = prefix(lang)+'/'+(slug==='_root'?'':slug+'/');
        entries.push({route,kind:'page',type:'text/html'});
    }
}
for(const lang of locales) {
    const base=prefix(lang)+'/';
    for(const group of ['', 'news/','articles/']) for(const flavor of ['rss','atom']){
        entries.push({route:base+group+flavor+'.xml',kind:'feed',type:'xml'});
    }
    entries.push({route:base+'wiki/zechariah/',kind:'formerArticle',to:'/library/zechariah-woh/'});
    entries.push({route:base+'index.xml',kind:'legacy',to:base+'rss.xml'});
    entries.push({route:base+'search-index/',kind:'search',type:'application/json',robots:'noindex'});
    entries.push({route:base+'site.webmanifest',kind:'app',type:'application/manifest+json'});
}
for(const [route,type] of [
    ['/robots.txt','text/plain'],['/sitemap.xml','xml'],['/llms.txt','text/plain'],['/llms-full.txt','text/plain'],
    ['/.well-known/api-catalog','application/linkset+json'],['/.well-known/agent-skills/index.json','application/json'],
    ['/.well-known/mcp/server-card.json','application/json'],['/sw.js','javascript'],
    ['/ref/GEN-WOH-1:26','text/html']
]) entries.push({route,kind:'resource',type});
entries.push({route:'/missing-page-example/',kind:'missing',type:'text/html',status:404});

function head(route) {
    const url=new URL(route,site);
    if(url.origin!==site) throw Error('Only loopback requests are allowed');
    return new Promise((done,fail)=>{
        const req=request(url,{method:'HEAD',headers:{'Accept-Encoding':'identity'},timeout:20000},res=>{
            res.on('end',()=>done(res));
            res.resume();
        });
        req.on('timeout',()=>req.destroy(Error('Timed out')));
        req.on('error',fail);
        req.end();
    });
}
const passed={},issues=[];
let next=0;
async function worker(){
    while(next<entries.length){
        const {route,type,status=200,kind,to,robots}=entries[next++];
        try{
            const {statusCode,headers}=await head(route);
            const mime=headers['content-type'] || '';
            if(to){
                if(![301,302,307,308].includes(statusCode) || new URL(headers.location,site).href!==site+to) throw Error('Redirect '+statusCode+' to '+headers.location);
            } else {
                if(statusCode!==status) throw Error('HTTP '+statusCode+' '+(headers.location||''));
                if(!mime.includes(type)) throw Error('MIME '+mime);
                if(!(Number(headers['content-length'])>0)) throw Error('Empty response');
                if(robots && headers['x-robots-tag']!==robots) throw Error('X-Robots-Tag mismatch');
                if(kind==='page' && !headers['content-security-policy']) throw Error('Missing preview CSP');
            }
            passed[kind]=(passed[kind]||0)+1;
        }catch(error){
            issues.push([route,error.message]);
        }
    }
}
await Promise.all(Array.from({length:4},worker));
const report = {time:new Date().toISOString(),tested:entries.length,passed,issues};
writeFileSync(resolve(out,'http.json'),JSON.stringify(report,null,2)+'\n');
console.log(report.tested,'HTTP checks',passed,issues.length,'issues.');
if(issues.length){
    console.log(issues.slice(0,10));
    process.exitCode=1;
}
