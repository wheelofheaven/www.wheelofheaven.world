// Run with npm run lighthouse -- / /timeline/ /library/. Each CLI run
// launches a separate, signed-out profile with Lighthouse's default throttling.
// Set THROTTLING=devtools for separate measured browser runs.
import {mkdirSync, readFileSync, writeFileSync} from 'node:fs';
import {resolve, dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawn} from 'node:child_process';
import {site, out, pathKey, locales} from './context.mjs';

const cli = resolve(dirname(fileURLToPath(import.meta.url)), 'node_modules/lighthouse/cli/index.js');
const args = process.argv.slice(2);
const paths = args.length ? args : [
    '/', '/start/', '/read/', '/articles/', '/articles/the-reporter-at-the-razors-edge/',
    '/wiki/', '/wiki/elohim/', '/timeline/', '/timeline/chronology/',
    '/library/', '/library/genesis-woh/', '/library/genesis-woh/lenses/1/?view=verse#v26',
    '/listen/', '/sources/', '/topics/elohim-hypothesis/', '/map/', '/graph/', '/gallery/'
];
const presets = (process.env.PRESETS || 'mobile').split(',');
const method = process.env.THROTTLING || 'simulate';
if (!['simulate', 'devtools'].includes(method)) throw Error('Expected simulate or devtools throttling');
const repetitions = Number(process.env.REPEATS || 1);
const base = resolve(out, 'lighthouse', process.env.RUN || 'local');
mkdirSync(base, {recursive:true});
const rows = [];
let failed = false;
const flags = '--headless=new --disable-extensions --disable-sync --disable-background-networking --no-first-run --no-default-browser-check';

async function run(path, preset, iteration) {
    if (!['mobile','desktop'].includes(preset)) throw Error('Expected mobile or desktop preset');
    const url = new URL(path, site);
    if (url.origin !== new URL(site).origin || !path.startsWith('/')) throw Error('Only preview paths are allowed');
    const filename = resolve(base, pathKey(path) + '-' + preset + '-' + iteration + '.json');
    const options = [cli, url.href, '--quiet', '--output=json', '--output-path=' + filename, '--chrome-flags=' + flags];
    if (preset === 'desktop') options.push('--preset=desktop');
    options.push('--throttling-method=' + method);
    await new Promise((done, reject) => {
        const proc = spawn(process.execPath, options, {stdio:['ignore','ignore','pipe']});
        let message = '';
        proc.stderr.on('data', chunk => { message = (message + chunk).slice(-1600); });
        proc.on('error', reject);
        proc.on('exit', code=>code === 0 ? done() : reject(Error(message || 'Exited ' + code)));
    });
    const report = JSON.parse(readFileSync(filename, 'utf8'));
    if (report.runtimeError) throw Error(report.runtimeError.message);
    if (new URL(report.finalDisplayedUrl).origin !== url.origin) throw Error('Unexpected redirect');
    const scores = Object.fromEntries(Object.entries(report.categories).map(([k,v]) => [k, v.score === null ? null : Math.round(v.score * 100)]));
    const metric = key => Math.round(report.audits[key]?.numericValue || 0);
    const results = {
        path, preset, iteration, time:report.fetchTime, version:report.lighthouseVersion, scores,
        throttlingMethod:report.configSettings.throttlingMethod,
        fcp:metric('first-contentful-paint'), lcp:metric('largest-contentful-paint'),
        cls:+report.audits['cumulative-layout-shift'].numericValue.toFixed(4),
        tbt:metric('total-blocking-time'), bytes:metric('total-byte-weight')
    };
    const issues = Object.values(report.categories).flatMap(cat => cat.auditRefs
        .filter(ref => ref.weight && report.audits[ref.id]?.score !== null && report.audits[ref.id]?.score < .9)
        .map(ref => ref.id));
    // Report raw scores for every URL. Only the expected noindex audit
    // on a translated edition, a source record, or offline help is exempt
    // from the SEO threshold. The full crawl verifies config and robots.
    const slug = url.pathname.split('/')[1];
    const excluded = (slug !== 'en' && locales.includes(slug)) ||
        /^\/sources\/(?!tradition\/)[^/]+\/$/.test(url.pathname) || url.pathname === '/offline/';
    const intentionalNoindex = excluded && report.audits['is-crawlable']?.score === 0;
    const seoProblems = report.categories.seo.auditRefs.filter(ref => ref.weight &&
        (report.audits[ref.id]?.score ?? 1) < 1 && !(intentionalNoindex && ref.id === 'is-crawlable'));
    rows.push({...results, issues, intentionalNoindex});
    console.log(path,preset,iteration,Object.values(scores).join('/'), 'LCP',results.lcp, 'CLS',results.cls, 'TBT',results.tbt, 'kB',Math.round(results.bytes/1000), issues.join(','));
    if (!scores.performance || scores.performance < 90 || scores.accessibility !== 100 ||
        scores['best-practices'] !== 100 || scores.seo === null || seoProblems.length ||
        (!intentionalNoindex && scores.seo !== 100)) failed = true;
}
for (const preset of presets) for (const path of paths) for(let i=1; i<=repetitions; i++) {
    try { await run(path,preset,i); }
    catch (error) {
        console.error('FAILED',path,preset,i,error.message);
        failed = true;
        rows.push({path,preset,iteration:i,error:error.message});
    }
    writeFileSync(resolve(base,'summary.json'),JSON.stringify(rows,null,2)+'\n');
}
if (failed) process.exitCode = 1;
