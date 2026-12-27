// A local-only guide for reviewing the real build. No fixtures, frames,
// production URLs or changes to the published tree. The links are native.
import {readFileSync,writeFileSync,mkdirSync,copyFileSync,existsSync} from 'node:fs';
import {resolve,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {site,locales,prefix,out} from './context.mjs';
import {evidence} from './evidence.mjs';

const here=dirname(fileURLToPath(import.meta.url));
const root=resolve(here,'../..');
const publish=resolve(root,'public-meridian');
const tour=resolve(out,'review');
const read=name=>JSON.parse(readFileSync(resolve(root,'data',name+'.json'),'utf8'));
const routes=read('translations').paths;
const entries=new Map(read('meridian-directory').entries.map(b=>[b.p,b]));
const ui=read('meridian');
const names={en:'English',de:'Deutsch',es:'Español',fr:'Français',he:'עברית',ja:'日本語',ko:'한국어',ru:'Русский',zh:'简体中文','zh-Hant':'繁體中文'};
const safe=s=>String(s).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
const comma=number=>number.toLocaleString('en-US');
const count=Object.values(routes).reduce((a,l)=>a+l.length,0);
const arrow='<span class="arrow" aria-hidden="true">↗</span>';
const link=(href,text,attrs='')=>'<a href="'+safe(href)+'" '+attrs+'>'+text+'</a>';
const term=(word,locale)=>'<bdi lang="'+locale+'">'+safe(word)+'</bdi>';
const file=(url)=>resolve(publish,'.'+url.pathname+'index.html');
const groups=[
    ['First steps',[
        ['Home','/'],['Illustrated introduction','/#section-2'],['Getting started','/start/'],['Reading paths','/read/'],['Directory','/read/#index'],['Common questions','/faq/'],['Footer','/#footer']
    ]],
    ['Reading room',[
        ['Library','/library/'],['Passage','/ref/'],['Parallel reader','/library/genesis-woh/#c1p26'],['Genesis note','/library/genesis-woh/#commentary-c20p2'],['Glossary','/library/genesis-woh/#wife-sister-type-scene'],['Clay tablets','/library/enuma-elish-woh/'],['Manuscript note','/library/appu-woh/#commentary-c1p12'],['Four readings','/library/genesis-woh/lenses/'],['Verse view','/library/genesis-woh/lenses/1/?view=verse#v26'],['Audiobooks','/listen/']
    ]],
    ['Writing',[
        ['Archive','/articles/'],['Feature','/articles/the-reporter-at-the-razors-edge/'],['Essay','/articles/monotheism-is-the-wrong-question/'],['Newsroom','/news/'],['Dispatch','/news/library-hebrew-bible-nine-languages/'],['Author','/author/zara-zinsfuss/']
    ]],
    ['Time and place',[
        ['Timeline','/timeline/'],['Overture','/timeline/preamble/'],['Age','/timeline/age-of-aquarius/'],['Closing chapter','/timeline/the-wheel-keeps-turning/'],['Sky','/timeline/chronology/?view=ages&age=4#guide'],['Map','/map/'],['Gallery','/gallery/']
    ]],
    ['Ideas',[
        ['Wiki','/wiki/'],['Entry','/wiki/elohim/'],['Interactive figure','/wiki/precession/'],['Topic index','/topics/'],['Topic','/topics/elohim-hypothesis/'],['Graph','/graph/#node=topic:elohim-hypothesis']
    ]],
    ['Sources and data',[
        ['Sources','/sources/'],['Source','/sources/hamlets-mill/'],['Traditions','/sources/tradition/'],['Tradition','/sources/tradition/hebrew/'],['Datasets','/datasets/'],['Data and downloads','/datasets/flood-myths/'],['Source sheets','/sheets/'],['Sheet','/sheets/the-first-human/']
    ]],
    ['People and project',[
        ['About','/about/'],['Method','/method/'],['Contributors','/contributors/'],['Profile','/contributors/zara-zinsfuss/'],['Contributing','/contributing/'],['Discussions','/forums/'],['Press','/press/'],['Contact','/contact/']
    ]],
    ['Site information',[
        ['Conduct','/code-of-conduct/'],['Privacy','/privacy-policy/'],['Cookies','/cookie-policy/'],['Offline shelf','/offline/'],['Missing page','/404.html']
    ]]
];
const assets=[
    'brand/logomark.svg','brand/wordmark.svg','brand/favicon.svg',
    'fonts/vendor/firmament-sans/0.1/FirmamentSans-Regular.woff2',
    'fonts/vendor/ibm-plex-serif/ibm-plex-serif-v20-latin-regular.woff2',
    'fonts/vendor/space-grotesk/space-grotesk-v21-latin-regular.woff2',
    ...['sky','desk','observatory'].map(file=>'images/meridian/'+file+'.webp')
];
for (const name of assets) {
    const target=resolve(tour,name);
    mkdirSync(dirname(target),{recursive:true});
    copyFileSync(resolve(publish,name),target);
}
copyFileSync(resolve(here,'review.css'),resolve(tour,'review.css'));
const intro='<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex,nofollow"><meta name="referrer" content="no-referrer"><link rel="icon" href="/brand/favicon.svg"><link rel="stylesheet" href="/review.css">';
const logo='<img src="/brand/logomark.svg" width="38" height="38" alt=""><img src="/brand/wordmark.svg" width="177" height="19" alt="Wheel of Heaven">';
if(process.argv.length>2) evidence({tour,intro,logo,languageNames:names,entries,routes,production:resolve(root,'public')});
const tests = existsSync(resolve(tour,'checks/index.html')) ? link('/checks/','Test results') : '';
for(const locale of locales) {
    const dir=resolve(tour,locale==='en'?'.':locale);
    mkdirSync(dir,{recursive:true});
    const home=site+prefix(locale)+'/';
    const available=Array.from(entries.keys()).filter(k=>routes[k]?.includes(locale)).length;
    const pages=groups.map(([title,pairs])=>{
        const items=pairs.map(([label,path])=>{
            const address=new URL(path,site);
            const key=address.pathname.replace(/^\/|\/$/g,'') || '_root';
            const record=entries.get(key);
            const lang=routes[key]?.includes(locale)?locale:'en';
            let text=record?.i?.[lang] || record?.t;
            if (path==='/404.html') { text='404'; address.pathname='/missing-page-example/'; }
            else {
                if (!text) throw Error('Missing title '+key);
                address.pathname=prefix(lang)+address.pathname;
                if (!existsSync(file(address))) throw Error('Missing preview '+address.href);
            }
            if (path==='/#footer') text='Wheel of Heaven';
            if (path==='/#section-2') text=ui[lang].brief;
            if (path==='/read/#index') text=ui[lang].directory;
            const body='<span class="role">'+safe(label)+'</span>'+term(text,lang)+(locale!==lang?'<small>EN</small>':'')+arrow;
            return '<li>'+link(address.href,body,'hreflang="'+lang+'"')+'</li>';
        }).join('');
        return '<section><h3>'+title+'</h3><ul>'+items+'</ul></section>';
    }).join('');
    const choices=locales.map(l=>link(prefix(l)+'/','<bdi lang="'+l+'">'+names[l]+'</bdi>',l===locale?'aria-current="page"':'')).join('');
    const features=[
        ['sky','A line of Hebrew','Genesis 1:26',locale==='en'?'ref/GEN-WOH-1:26':'ref/?r=GEN-WOH-1:26'],
        ['desk','An illustrated essay','The Reporter at the Razor’s Edge','articles/the-reporter-at-the-razors-edge/'],
        ['observatory','Earth in motion','Equinox Observatory','timeline/chronology/?view=precession#guide']
    ].map(([img,label,title,path])=>link(home+path,
        '<img width="640" height="360" alt="" src="/images/meridian/'+img+'.webp"><span class="role">'+label+'</span><span class="title">'+title+arrow+'</span>')).join('');
    const html = intro+'<title>Meridian · '+names[locale]+' · Wheel of Heaven</title></head><body>'+
        '<a class="skip" href="#main">Skip to the tour</a>'+
        '<header>'+link(home,logo,'class="wordmark" aria-label="Wheel of Heaven"')+
        '<nav aria-label="Review">'+link('#directory','All page types','class="jump"')+tests+link(home+'read/#index','A–Z index '+arrow)+link(home,'Open site '+arrow,'class="button"')+'</nav></header>'+
        '<main id="main"><div class="opening"><div><p class="eyebrow">Wheel of Heaven &nbsp; / &nbsp; Local preview</p><h1>Meridian</h1></div>'+
        '<p class="lead">Choose a language and follow a passage, an essay or the night sky through Wheel of Heaven.</p></div>'+
        '<nav class="editions" aria-label="Review language">'+choices+'</nav>'+
        '<section aria-label="Three places to start" class="features">'+features+'</section>'+
        '<section id="directory"><div class="heading"><h2>All page types</h2>'+link(home+'read/#index','Browse all '+comma(entries.size)+' titles '+arrow)+'</div>'+
        '<p class="guide">The '+term(names[locale],locale)+' edition has '+comma(available)+' pages. '+(available<entries.size?'Links marked EN open the English original. ':'')+
        'Use the language menu on a page to switch editions.</p><div class="groups">'+pages+'</div></section></main>'+
        '<footer><span>'+comma(count)+' pages across ten editions</span>'+link(home,'Open '+term(names[locale],locale)+' '+arrow,'class="button"')+'</footer></body></html>';
    writeFileSync(resolve(dir,'index.html'),html+'\n');
}
console.log('Built local review pages for '+locales.length+' editions, '+groups.reduce((sum,[,p])=>sum+p.length,0)+' sample destinations each.');
