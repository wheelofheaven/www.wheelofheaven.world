// A static, local-only record of completed runs. Keep the data and the date
// from each run. Only include completed runs when preparing a snapshot.
import {readFileSync,statSync,writeFileSync,mkdirSync} from 'node:fs';
import {resolve} from 'node:path';
import {parseArgs} from 'node:util';
import {gzipSync} from 'node:zlib';
import {site,locales,out,prefix} from './context.mjs';
import {passagePaths} from './throttle.mjs';

const safe = value => String(value).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
const number = n => n.toLocaleString('en-US');
const seconds = ms => (ms / 1000).toFixed(2)+' s';
const stamp = at => new Date(at).toISOString().slice(0,16).replace('T',' ')+' UTC';
const read = name => JSON.parse(readFileSync(name,'utf8'));
const external = (path,label) => {
    const target = new URL(path,site);
    if(target.origin !== site) throw Error('Expected a local preview link');
    return '<a href="'+safe(target.href)+'">'+safe(label)+'</a>';
};
const total = rows => Object.values(rows).reduce((sum,items)=>sum+items.length,0);
const maximum = rows => Math.max(...Object.keys(rows).map(Number));
const names = list => (list || '').split(',').filter(Boolean).map(name=>{
    if(!/^[a-zA-Z0-9_-]+$/.test(name)) throw Error('Invalid run name');
    return name;
});
const viewsPassed = row => row.ok ?? (row.titleOK && !row.overflow && row.mastOverflow<=1 &&
    !row.navOverlap && !row.errors.length && !row.failed.length && !row.axe?.length && !row.over?.length);
const groups = rows => {
    const map = new Map();
    for(const row of rows) {
        const key = row.engine || 'chromium';
        if(!map.has(key)) map.set(key,[]);
        map.get(key).push(row);
    }
    return [...map];
};
const table = (title,headings,rows) => '<div class="results" role="region" aria-label="'+safe(title)+'" tabindex="0">'+
    '<table><caption>'+safe(title)+'</caption><thead><tr>'+headings.map(h=>'<th scope="col">'+safe(h)+'</th>').join('')+
    '</tr></thead><tbody>'+rows.map(cells=>'<tr><th scope="row">'+cells[0]+'</th>'+cells.slice(1).map(cell=>'<td>'+cell+'</td>').join('')+'</tr>').join('')+
    '</tbody></table></div>';
const stat = (value,label) => '<div><dt>'+safe(label)+'</dt><dd>'+safe(value)+'</dd></div>';
const metrics = (...pairs) => '<dl class="totals">'+pairs.map(([n,label])=>stat(number(n),label)).join('')+'</dl>';
const heading = (id,label) => '<h2 id="'+id+'">'+label+'</h2>';
const note = text => '<p class="guide">'+text+'</p>';
const countPassed = (rows,test) => {
    const n = rows.filter(test).length;
    return '<span'+(n < rows.length ? ' class="inspect"' : '')+'>'+number(n)+' / '+number(rows.length)+'</span>';
};
const linkPage = path => external(path,path);
const labels = {chromium:'Chrome',firefox:'Firefox',webkit:'WebKit'};

// A check may have been repeated after a correction or a machine sleep.
// Use the last supplied result per case, even if it is a regression.
// Keep repetitions of Lighthouse measurements as individual observations.
function latest(rows, keys) {
    const selected = new Map();
    for (const row of rows) {
        const id = JSON.stringify(keys.map(k=>row[k]));
        selected.set(id, row);
    }
    return [...selected.values()];
}

function browserResults(views,journeys) {
    const lines = [];
    for(const [name,rows] of groups(views)) {
        const widths = [...new Set(rows.map(r=>r.width))].sort((a,b)=>a-b);
        const withAxe = rows.filter(r=>Array.isArray(r.axe));
        const trees = rows.filter(r=>r.tree);
        const tasks = journeys.filter(r=>r.engine===name);
        lines.push([safe(labels[name] || name),safe(widths.join(', ')),countPassed(rows,viewsPassed),
            withAxe.length ? countPassed(withAxe,r=>!r.axe.length) : '—',
            trees.length ? countPassed(trees,r=>!r.tree.missing && !r.errors.length) : '—',
            tasks.length ? countPassed(tasks,r=>r.ok) : '—']);
    }
    const trees=views.filter(r=>r.tree);
    const named=trees.reduce((n,row)=>n+row.tree.named,0);
    return table('Completed checks by browser',['Browser','Screen width in px','Page views','axe scans','Accessibility trees','Journeys'],lines)+
        (trees.length?note('Chrome exposed '+number(named)+' named headings, links and controls across '+number(trees.length)+
            ' views. The checks also looked for one page heading and a single banner, main region and footer. '+
            (journeys.some(r=>r.engine==='chromium' && r.name==='skip-links' && r.ok) ?
                'A keyboard test checked that search hid background landmarks and restored them on closing.':'')):'');
}

function lighthouse(rows) {
    const parts = [], summary = [];
    const fullBook=path=>/^\/(?:[a-z]{2}(?:-Hant)?\/)?library\/[^/]+\/$/.test(path);
    for(const method of ['simulate','devtools']) for(const preset of ['mobile','desktop']) {
        const group = rows.filter(r=>(r.throttlingMethod || 'simulate')===method && r.preset===preset);
        for(const books of [false,true]) {
            const matches=group.filter(r=>fullBook(r.path)===books);
            if(!matches.length) continue;
            const id=[preset,method,books?'books':'pages'].join('-');
            const label = (preset==='mobile'?'Mobile':'Desktop')+' · '+
                (method==='devtools'?'measured':'simulated')+' · '+(books?'full books':'other pages');
            const scores=matches.map(r=>r.scores.performance).sort((a,b)=>a-b);
            // Group repeat runs by URL and retain each individual score.
            const order=new Map([...new Set(matches.map(r=>r.path))].map((path,i)=>[path,i]));
            matches.sort((a,b)=>order.get(a.path)-order.get(b.path) || Date.parse(a.time)-Date.parse(b.time));
            const repeated=order.size!==matches.length;
            const mid=scores.length>>1;
            const median=(scores[mid]+scores[(scores.length-1)>>1])/2;
            summary.push(['<a href="#'+id+'">'+label+'</a>',number(matches.length),
                number(median),number(scores[0])+'–'+number(scores.at(-1)),
                countPassed(matches,r=>r.scores.performance>=90)]);
            parts.push('<div id="'+id+'">'+table(label,
                ['Page','Performance','Accessibility','Best practices','SEO','Agentic browsing','LCP','CLS','TBT'],matches.map(r=>{
                    const s=r.scores;
                    const time = repeated ? '<br><small>'+safe(stamp(r.time))+'</small>' : '';
                    return [linkPage(r.path)+time,...['performance','accessibility','best-practices','seo','agentic-browsing'].map(k=>{
                        if(s[k]===null || s[k]===undefined) return '—';
                        const deliberate = k==='seo' && r.intentionalNoindex;
                        return '<span'+(s[k]<90 && !deliberate?' class="inspect"':'')+'>'+number(s[k])+(deliberate?' <small>noindex</small>':'')+'</span>';
                    }),seconds(r.lcp),r.cls.toFixed(4),number(r.tbt)+' ms'];
                }))+'</div>');
        }
    }
    const indexed=rows.filter(r=>!r.intentionalNoindex);
    const scoresFor=(items,key)=>number(items.filter(r=>r.scores[key]===100).length)+' of '+number(items.length);
    return table('Performance by test',['Run','Tests','Median','Range','90 or higher'],summary)+
        note('Accessibility scored 100 in '+scoresFor(rows,'accessibility')+' tests. Best practices scored 100 in '+
             scoresFor(rows,'best-practices')+' tests. SEO scored 100 in '+scoresFor(indexed,'seo')+
             ' tests on pages open to indexing. The remaining '+number(rows.length-indexed.length)+
             ' tests include a deliberate noindex instruction.')+parts.join('');
}

function measured(transfer,stream,opening,direct) {
    const heading = cfg => number(cfg.downloadThroughput*8/1000)+' kb/s down, '+number(cfg.latency)+' ms of latency';
    const network = transfer.bounds;
    for(const run of [stream,opening,direct].filter(Boolean)) {
        if(transfer.cpu!==run.cpu || JSON.stringify(network)!==JSON.stringify(run.network))
            throw Error('Use matching network and CPU settings');
    }
    if(!transfer.results.length || stream.results.length!==3 || opening.results.length!==5)
        throw Error('Incomplete transfer test. Run transfer, stream and open-book before including these measurements.');
    if([...transfer.results,...stream.results,...opening.results].some(r=>r.failed.length || r.errors.length))
        throw Error('Transfer test reported an error');
    if (direct && (direct.results.length!==passagePaths.length ||
        passagePaths.some(path=>!direct.results.some(r=>r.path===path && r.passed)) ||
        direct.movement?.length!==2 || direct.movement.some(r=>!r.passed)))
        throw Error('Complete all direct passage checks before including them.');
    const links=direct ?
        note('Chrome followed '+number(direct.results.length)+' direct links to verses and dialogue. It checked that the words stayed on screen and that the reader selected the right passage. A later passage can only appear once that part of the book arrives.')+
        table('Links to individual passages',['Address','Text in document','Passage on screen','HTML received','Correct final selection'],direct.results.map(r=>[
            linkPage(r.path),seconds(r.parsed),seconds(r.readable),seconds(r.lastByte),r.selected===r.anchor && r.stillVisible?'Yes':'No'
        ]))+
        note('In two further visits, Chrome moved past Genesis 1:26 while the book was still downloading. After Page Down and a wheel scroll, the passage stayed within '+number(Math.max(...direct.movement.map(r=>Math.abs(r.after.top-r.moved.top))))+' pixels of the reader’s chosen position when loading finished.') : '';
    return note('These separate Chrome tests used '+heading(network)+' and a '+number(transfer.cpu)+'× CPU slowdown. All times start at navigation. In the first test the browser tapped the reading link, checked that the first passage was in view and checked its position again after loading.')+
        table('Opening a book',['Page','Tapped Read','First passage visible','HTML received','Still in view'],opening.results.map(r=>[
            linkPage(r.path),seconds(r.tap),seconds(r.readable),seconds(r.lastByte),r.stillVisible?'Yes':'No'
        ]))+
        links+table('Page display',['Page','First contentful paint','Largest paint','HTML received','Page loaded'],transfer.results.map(r=>[
            linkPage(r.path),seconds(r.fcp),seconds(r.lcp),seconds(r.lastByte),seconds(r.load)
        ]))+table('Using the site during a download',['Page','Menu open','Search open','HTML received'],stream.results.map(r=>[
            linkPage(r.path),seconds(r.menu),seconds(r.search),seconds(r.lastByte)
        ]));
}

// Compare like-for-like production URLs. Redirect stubs are outside the
// publication manifest and the old /forums/ alias could mask a real page.
function documentSize(baseline,production,routes) {
    const page=(dir,path)=>resolve(dir,'.'+path,'index.html');
    const homeOrigin=dir=>new URL(readFileSync(page(dir,'/'),'utf8')
        .match(/<link rel="canonical" href="([^"]+)"/)[1]).origin;
    if(homeOrigin(baseline)!==homeOrigin(production)) throw Error('Compare builds with the same canonical origin.');
    let pages=0,before=0,after=0;
    for(const [path,langs] of Object.entries(routes)) for(const lang of langs) {
        const uri=prefix(lang)+'/'+(path==='_root'?'':path+'/');
        const older=page(baseline,uri);
        const oldFile=statSync(older,{throwIfNoEntry:false});
        if(!oldFile?.isFile()) continue;
        if(oldFile.size<4096 && /http-equiv=["']refresh/i.test(readFileSync(older,'utf8'))) continue;
        pages++;
        before+=oldFile.size;
        after+=statSync(page(production,uri)).size;
    }
    const bytes=n=>n>=1e9?(n/1e9).toFixed(2)+' GB':number(Math.round(n/1000))+' kB';
    const pct=(a,b)=>Math.round((a-b)*100/a);
    const samples=['/','/read/','/articles/','/wiki/elohim/','/timeline/','/library/',
        '/library/genesis-woh/','/sources/','/map/','/graph/','/gallery/'];
    const pack=data=>bytes(gzipSync(data,{level:5}).length);
    const rows=samples.map(path=>{
        const a=readFileSync(page(baseline,path)),b=readFileSync(page(production,path));
        const delta=pct(a.length,b.length);
        return [linkPage(path),bytes(a.length),bytes(b.length),
            '<span class="change"><span class="bar" aria-hidden="true" style="--saving:'+Math.max(0,delta)+'%"></span>'+delta+'%</span>',pack(a),pack(b)];
    });
    console.log('Matching documents',pages,'bytes',before,after,'reduction',pct(before,after)+'%');
    return heading('size','Document size')+
        note('Across '+number(pages)+' shared addresses, the uncompressed HTML fell from '+bytes(before)+' with Bifrost to '+bytes(after)+' with Meridian. The comparison excludes new addresses, redirects, images, fonts, stylesheets and scripts.')+
        note('The samples below compare the same English pages. Both estimates of compressed size use gzip level 5. The full Genesis reader includes the text of all 50 chapters.')+
        table('HTML per page',['Page','Bifrost','Meridian','Reduction','Bifrost · gzip','Meridian · gzip'],rows);
}

export function evidence({tour,intro,logo,languageNames,entries,routes,production}) {
    const {values:options}=parseArgs({options:{
        crawl:{type:'string'},views:{type:'string'},journeys:{type:'string'},lighthouse:{type:'string'},transfer:{type:'boolean'},http:{type:'boolean'},titles:{type:'boolean'},reader:{type:'boolean'},direct:{type:'boolean'},
        baseline:{type:'string'},anchors:{type:'boolean'}
    }});
    if(!options.crawl || !options.views || !options.lighthouse || !options.journeys) {
        throw Error('Pass --crawl FILE --views RUN[,RUN] --journeys RUN[,RUN] --lighthouse RUN[,RUN] [--transfer] [--http] [--titles] [--reader] [--direct] [--baseline DIR] [--anchors]');
    }
    const crawl = read(options.crawl);
    const {stats:s,languages} = crawl;
    if(s.families!==entries.size || s.reachable!==Object.values(languages).reduce((a,b)=>a+b,0)) throw Error('Crawl and tour page counts differ');
    const checkedViews = names(options.views).flatMap(name=>readFileSync(resolve(out,name+'.jsonl'),'utf8').trim().split('\n').map(row=>JSON.parse(row)));
    const checkedTasks = names(options.journeys).flatMap(name=>read(resolve(out,name+'-controls.json')));
    const views = latest(checkedViews,['engine','path','width','theme','zoom','spacing']);
    function covered(width, theme) {
        const passed = new Set(views.filter(row=>row.engine==='chromium' && row.width===width &&
            row.theme===theme && row.zoom===1 && !row.spacing && row.tree && Array.isArray(row.axe) && viewsPassed(row)).map(row=>row.path));
        return Object.entries(routes).every(([key,langs])=>
            langs.every(lang=>passed.has(prefix(lang)+'/'+(key==='_root'?'':key+'/'))));
    }
    const fullViews = [[390,'light'],[1440,'dark']].filter(([width,theme])=>covered(width,theme))
        .map(([width,theme])=>number(width)+' pixels in '+theme+' mode');
    const tasks = latest(checkedTasks,['engine','name','width','theme','touch']);
    const repeats = checkedViews.length + checkedTasks.length - views.length - tasks.length;
    const tests = names(options.lighthouse).flatMap(name=>read(resolve(out,'lighthouse',name,'summary.json')));
    if(!views.length || !tasks.length || !tests.length || tests.some(r=>r.error || !r.scores)) throw Error('Expected complete report rows');
    const http = options.http ? read(resolve(out,'http.json')) : null;
    if(http && (http.passed.page !== s.reachable || http.issues.length)){
        throw Error('HTTP report has errors or different coverage');
    }
    const titles = options.titles ? read(resolve(out,'titles.json')) : null;
    if(titles && (titles.tested!==s.search_effective_pages || titles.issues.length ||
        locales.some(code=>titles.editions[code]?.tested!==s.families-1))) {
        throw Error('Title queries have errors or different coverage');
    }
    if(options.direct && !options.transfer) throw Error('Use --direct with --transfer.');
    const direct = options.direct ? read(resolve(out,'direct.json')) : null;
    const parallel = options.reader ? read(resolve(out,'reader.json')) : null;
    if(parallel && (parallel.failures!==0 || !parallel.stats.lines || !parallel.stats.addresses))
        throw Error('Parallel text verification failed or found no lines.');
    const lines = parallel?.stats;
    const anchors = options.anchors ? read(resolve(out,'anchors.json')) : null;
    const restored = anchors?.stats;
    if(anchors && (anchors.issues.length || !restored?.linked || !restored.passages || !restored.headings))
        throw Error('Expected a complete comparison with the previous build.');
    const date = stamp(statSync(options.crawl).mtime);
    const dates = tests.map(r=>Date.parse(r.time));
    const editions = locales.map(code=>[
        '<a lang="'+code+'" href="'+prefix(code)+'/">'+safe(languageNames[code])+'</a>',
        number(languages[code]),number(s.families-languages[code]),
        external(prefix(code)+'/','Home'),external(prefix(code)+'/read/#index','A–Z')
    ]);
    const readingRows = crawl.readings && locales.map(code=>{
        const counts = crawl.readings[code];
        const values = ['all','some','other'].map(key=>counts[key]||0);
        return [
            '<a lang="'+code+'" href="'+safe(site+prefix(code)+'/library/')+'">'+safe(languageNames[code])+'</a>',
            number(values.reduce((n,value)=>n+value,0)),...values.map(number)
        ];
    });
    const inventory = readingRows ?
        note('A translated title does not guarantee a translated book. The crawl compared the language tags of '+number(s.reading_lines)+' main text lines across '+number(s.book_records)+' readers with the library data. The columns show how many books have all, some or none of those lines in the selected language. This excludes the original script, parallel editions and commentary shown alongside the main text. Each language links to its catalogue.')+
        table('Reading language by book',['Library','Readers','All lines','Some lines','No lines'],readingRows) : '';
    const html = intro+'<title>Test results · Meridian · Wheel of Heaven</title></head><body class="checks">'+
        '<a class="skip" href="#main">Skip to results</a><header><a class="wordmark" href="/" aria-label="Wheel of Heaven preview">'+logo+'</a>'+
        '<nav aria-label="Review"><a href="/">Tour</a><a href="#speed">Lighthouse</a><a href="'+safe(site)+'/" class="button">Open site ↗</a></nav></header>'+
        '<main id="main"><div class="opening"><div><p class="eyebrow">Meridian &nbsp; / &nbsp; Local preview</p><h1>Test results</h1></div>'+
        '<p class="lead">Follow a link to try the page yourself. These results describe a local build, with separate checks for the complete site and a sample of browser journeys.</p></div>'+
        '<nav class="check-links" aria-label="Sections in this report">'+
        '<a href="#coverage">Ten editions</a><a href="#discovery">Links</a><a href="#browsers">Browsers</a>'+
        (options.baseline?'<a href="#size">Document size</a>':'')+
        '<a href="#speed">Lighthouse</a>'+(options.transfer?'<a href="#stream">Book loading</a>':'')+'</nav>'+
        '<p class="role">Site crawl completed '+date+' · Snapshot</p>'+
        metrics([s.reachable,'pages reachable'],[s.families,'titles in each A–Z'],[maximum(crawl.depth_in_language),'links at most from an edition’s home'],[total(crawl.errors)+total(crawl.review),'crawl findings'])+
        (http?note('The local server also passed '+number(http.tested)+' HTTP checks. These include every page above, subscription feeds, search indexes and the response to a missing address.'):'')+
        heading('coverage','Ten editions')+note('The crawl follows HTML links. Opening a menu or filtering the directory may take more clicks. The directory lists each title once. When a translation is missing, the link is marked EN and opens the English version. Local pages can still show a source text in its original language.'+
            (s.translated_titles_english_text?' On '+number(s.translated_titles_english_text)+' wiki pages, the title and summary are translated and the body is marked as English.':''))+
        table('Coverage by edition',['Edition tour','Local pages','English fallbacks','Website','Index'],editions)+
        (titles?note('Chrome searched for '+number(titles.tested)+' titles taken from the ten A–Z indexes. Every destination appeared in the first '+number(titles.worstRank)+' results. The offline utility is available directly in the directory.'):'')+
        (s.wiki_entries?note('The site crawl compared the headings and order of '+number(s.wiki_entries)+' encyclopedia links with each edition’s A–Z.'):'')+
        (s.edition_links?note('The crawl found '+number(s.edition_links)+' internal links that lead to another page in the reader’s own non-English edition. It compared the wiki previews with '+number(s.wiki_previews)+' published definitions across the ten editions.'):'')+
        (s.glossary_terms?note('In all '+number(s.glossary_editions)+' editions of Genesis, the glossary contains the '+number(s.glossary_terms)+' English entries linked from the notes. Try the '+external('/library/genesis-woh/#commentary-c20p2','note on Genesis 20:2')+' and follow the link to the wife-sister type-scene.'):'')+
        inventory+heading('discovery','Links and metadata')+
        (restored?note('All '+number(restored.paths)+' previous HTML paths remain available, including redirects and search files. The new build adds '+number(restored.added)+'. We compared '+number(restored.linked)+' distinct working fragment links and '+number(restored.headings)+' heading IDs from the prior build. We also checked '+number(restored.chapters)+' chapter anchors and matched '+number(restored.passages)+' passage addresses and '+number(restored.notes)+' commentary addresses to their original manuscript references. '+(restored.manuscript_ids?'We verified '+number(restored.manuscript_ids)+' direct links for older notes with nonnumeric references. ':'')+'Try the '+external('/#section-4','cosmic clock')+' or the '+external('/library/appu-woh/#commentary-c1p12','note on Appu')+'.'):'')+
        note('The crawl checked '+number(s.href_targets)+' internal links, including '+number(s.fragments)+' fragment targets. It also checked '+number(s.hreflangs)+' language alternates and parsed '+number(s.jsonld)+' structured data blocks.'+
            (s.feed_entries?' It verified '+number(s.feed_entries)+' entries across '+number(s.feeds)+' advertised RSS and Atom feeds.':'')+
            (s.breadcrumbs?' It compared '+number(s.breadcrumbs)+' visible breadcrumb trails with their structured data.':'')+
            (s.cdn_audio_targets?' It checked '+number(s.cdn_image_targets)+' image, '+number(s.cdn_audio_targets)+' chapter audio and '+number(s.cdn_video_targets||0)+' film links against the asset catalogue.':'')+
            (s.audio_editions?' Only the '+number(s.audio_editions)+' recorded editions include the audio player and its assets. Each has a direct file link for every chapter when scripts are disabled.':'')+
            (s.markdown_controls?' For '+number(s.markdown_controls)+' readings, the copy button, Markdown link, history and editing links matched the corresponding content file and language.':'')+
            (s.book_records?' The JSON buttons and links in '+number(s.book_records)+' readers point to the matching record. In '+number(s.book_records_english)+' readers the English record is marked EN.':'')+
            (s.api_verified?' It matched '+number(s.api_verified)+' linked JSON records against a corresponding API build.':'')+
            ' The site’s indexing policy includes '+number(s.sitemap)+' pages in the sitemap. Translations and individual source records stay accessible on the site while carrying a noindex instruction.')+
        (lines?note('The library check compared '+number(lines.lines)+' reference lines at '+number(lines.addresses)+' verse addresses across '+number(lines.pages)+' readers. It used the published chapter and verse numbers, including '+number(lines.renumbered||0)+' changes of numbering. For '+number(lines['without counterpart']||0)+' addresses with no matching text, the reader correctly left the parallel line absent. This checks alignment and credits. Translation quality requires editorial review.'):'')+
        heading('browsers','Browser checks')+
        (fullViews.length?note('Chrome opened all '+number(s.reachable)+' published pages at '+fullViews.join(' and at ')+'. Each passed the layout checks, axe and a check of the browser’s accessibility tree.'):'')+
        note('Views include different widths, color schemes and text sizes. The axe scans check automated accessibility rules. Journeys exercise controls such as search, menus and the reader. WebKit journeys include touch input. A person still needs to review the language and try a screen reader. Playback and clipboard actions use test substitutes where needed.')+
        (views.some(row=>row.spacing)?note('In '+number(views.filter(row=>row.spacing).length)+' views the test increased line, paragraph, letter and word spacing to check for overflow.'):'')+
        (repeats?note('For repeated browser checks, the table shows the latest result for each case. The underlying reports include '+number(repeats)+' earlier attempts.'):'')+
        browserResults(views,tasks)+
        (options.baseline?documentSize(options.baseline,production,routes):'')+
        heading('speed','Lighthouse')+note('Lighthouse '+safe([...new Set(tests.map(t=>t.version))].join(', '))+' · '+stamp(Math.min(...dates))+' to '+stamp(Math.max(...dates))+'. Scores are out of 100. The SEO column includes the penalty for deliberate noindex instructions. Scroll sideways in a table for more detail.')+
        note('Largest contentful paint (LCP) measures when the largest visible item appears. Cumulative layout shift (CLS) tracks unexpected movement. Total blocking time (TBT) measures delays on the main thread.')+
        note('Long books include the entire text, parallel editions and notes in their HTML. Simulation can assign the download time to first paint. With measured throttling, Chrome can display the opening while it continues to download later chapters.')+
        lighthouse(tests)+(options.transfer?heading('stream','Reading while a book loads')+measured(read(resolve(out,'transfer.json')),read(resolve(out,'stream.json')),read(resolve(out,'open-book.json')),direct):'')+
        '</main><footer><a href="/">Back to the tour</a><a href="#main">Back to top ↑</a></footer></body></html>';
    const dir=resolve(tour,'checks');
    mkdirSync(dir,{recursive:true});
    writeFileSync(resolve(dir,'index.html'),html+'\n');
    console.log('Test snapshot:',views.length,'views,',tasks.length,'journeys,',tests.length,'Lighthouse runs.');
}
