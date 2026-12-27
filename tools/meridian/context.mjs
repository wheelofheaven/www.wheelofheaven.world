import {existsSync, mkdirSync} from 'node:fs';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {chromium,firefox,webkit} from 'playwright-core';

export const site = process.env.MERIDIAN_ORIGIN || 'http://127.0.0.1:18348';
const target = new URL(site);
if (target.protocol !== 'http:' || !['localhost','127.0.0.1'].includes(target.hostname)) {
    throw new Error('Run browser checks only on the local preview.');
}
export const out = resolve(process.env.MERIDIAN_REPORTS || fileURLToPath(new URL('./reports',import.meta.url)));
mkdirSync(out, {recursive: true});

// Browser binaries for the alternative engines are installed explicitly
// in a Playwright cache. Never attach to the user's running browser.
export const engine = process.env.MERIDIAN_ENGINE || 'chromium';
if (!['chromium','firefox','webkit'].includes(engine)) throw Error('Unknown browser engine '+engine);

const executablePath = [
    process.env.CHROME_PATH, '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser'
].find(path => path && existsSync(path));

export async function launch() {
    // A separate, disposable browser instance with no saved login state.
    if (engine === 'webkit') return webkit.launch({headless:true});
    if (engine === 'firefox') return firefox.launch({headless:true});
    return chromium.launch({executablePath, headless: true, args: [
        '--disable-background-networking', '--disable-component-update', '--disable-extensions',
        '--disable-sync', '--no-first-run', '--no-default-browser-check'
    ]});
}

// Allow touch journeys on a tablet or desktop-sized viewport too.
export const useTouch = width => width<=600 || process.env.TOUCH==='1';
export const locales = ['en','de','es','fr','he','ja','ko','ru','zh','zh-Hant'];
export const prefix = code => code === 'en' ? '' : '/' + code;
export const routes = [
    '/', '/start/', '/library/', '/library/genesis-woh/', '/library/genesis-woh/lenses/',
    '/library/genesis-woh/lenses/1/', '/listen/', '/articles/', '/articles/the-reporter-at-the-razors-edge/',
    '/news/', '/news/library-genesis-in-four-lenses/', '/wiki/', '/wiki/elohim/', '/wiki/precession/',
    '/timeline/', '/timeline/age-of-aquarius/', '/timeline/chronology/', '/read/', '/map/', '/graph/',
    '/topics/', '/topics/abraham-and-moses/', '/sources/', '/sources/hamlets-mill/',
    '/sources/tradition/', '/sources/tradition/hebrew/', '/datasets/', '/datasets/flood-myths/',
    '/sheets/', '/sheets/the-first-human/', '/ref/', '/gallery/', '/about/', '/method/',
    '/author/zara-zinsfuss/', '/contributors/', '/contributors/zara-zinsfuss/', '/contributing/',
    '/contact/', '/press/', '/forums/', '/code-of-conduct/', '/privacy-policy/', '/cookie-policy/',
    '/faq/', '/offline/', '/404.html'
];
export const pathKey = path => path.replace(/^\//,'').replace(/\/$/,'').replace(/[^a-z0-9.-]/gi, '_') || 'home';
export async function openPage(browser, {width=1440, height=940, theme='light', motion='reduce', scripts=true, workers=false, zoom=1}={}) {
    const context = await browser.newContext({
        viewport: {width, height}, colorScheme: theme, deviceScaleFactor: 1, reducedMotion: motion,
        // Firefox has no Playwright mobile emulation. Use viewport and
        // touch input there without changing the browser's user agent.
        ...(engine === 'firefox' ? {} : {isMobile: width <= 600}),
        hasTouch: useTouch(width), javaScriptEnabled: scripts,
        serviceWorkers: workers ? 'allow' : 'block'
    });
    if (zoom !== 1) await context.addInitScript(scale => {
        addEventListener('DOMContentLoaded',()=>document.documentElement.style.fontSize = scale*100+'%');
    },zoom);
    const page = await context.newPage();
    const errors = [];
    const failed = new Set();
    page.on('pageerror', error => errors.push(error.message));
    page.on('console', message => {
        if (message.type() === 'error' && !message.text().includes('Failed to load resource')) {
            errors.push(message.text().slice(0,310));
        }
    });
    page.on('requestfailed', request => {
        const code = request.failure()?.errorText;
        // Chrome can classify the speculative fetches at the end of a
        // streamed document as CSP-blocked when scripts are deliberately
        // disabled. Check every script request again with JavaScript enabled.
        if (!scripts && code === 'csp' && request.resourceType() === 'script' &&
            request.url().startsWith(site+'/js/')) return;
        if (code !== 'net::ERR_ABORTED') failed.add(code + ' ' + request.url());
    });
    page.on('response', response => {
        if (response.status() >= 400) failed.add(response.status() + ' ' + response.url());
    });
    const visit = async path => {
        // Firefox may start another font load when a deferred passage or
        // disclosure is measured after first paint. Let it finish before
        // replacing this document. Aborted and failed requests still fail.
        if (scripts && engine === 'firefox' && page.url() !== 'about:blank') {
            await page.waitForFunction(()=>document.fonts.status === 'loaded');
        }
        const response = await page.goto(site + path,{waitUntil: 'domcontentloaded', timeout: 30000});
        if (!response?.ok() && !(response?.status() === 404 && path === '/404.html')) {
            throw new Error('Unexpected ' + response?.status() + ' at ' + path);
        }
        if (!scripts) {
            // A no-script page may never service a window timer or an
            // asynchronous decode() in Firefox. Use a browser load event.
            await page.waitForLoadState('load',{timeout:15000});
            // In Firefox a no-script gallery can still be fetching
            // thumbnails at load. Let those requests finish before the
            // next visit cancels them. Errors still reach requestfailed.
            if (engine === 'firefox') await page.waitForLoadState('networkidle',{timeout:15000});
            return;
        }
        if (engine === 'webkit' || engine === 'firefox') {
            // Finish loading document assets before a journey immediately
            // follows another link and cancels an in-flight image or font.
            await page.waitForLoadState('load',{timeout:15000});
            // A visible loading=lazy image may start after the load event.
            // Allow its decode to complete before following the next link.
            await page.evaluate(async()=>{
                const aboveFold = [...document.images].filter(img=>{
                    const box = img.getBoundingClientRect();
                    return box.width && box.height && box.top<innerHeight && box.bottom>0;
                });
                await Promise.race([
                    Promise.allSettled(aboveFold.map(el=>el.decode())),
                    new Promise(resolve=>setTimeout(resolve,4000))
                ]);
            });
        }
        await page.evaluate(() => Promise.race([document.fonts.ready, new Promise(resolve => setTimeout(resolve, 3000))]));
    };
    return {page, context, visit, errors, failed};
}
