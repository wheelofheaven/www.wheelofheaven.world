// Refresh the real install previews from the signed-out, local front pages.
// No browser chrome, animation frames, cookies or personalized history.
import {mkdirSync} from 'node:fs';
import {resolve} from 'node:path';
import {launch,openPage,locales,prefix,out} from './context.mjs';

const browser=await launch();
const dir = resolve(process.env.SCREEN_DIR || out+'/install');
mkdirSync(dir,{recursive:true});
try {
    for (const locale of locales) {
        for (const [factor, width, height] of [['wide',1280,920],['narrow',412,900]]) {
            const {page,visit,context,errors,failed}=await openPage(browser,{width,height});
            await visit(prefix(locale)+'/');
            await page.evaluate(async()=>{
                await document.fonts.ready;
                await Promise.all([...document.images].filter(img=>img.getBoundingClientRect().top<innerHeight).map(img=>img.decode()));
            });
            if (errors.length || failed.size || !await page.locator('main h1').isVisible()) {
                throw Error(JSON.stringify({locale,errors,failed:[...failed]}));
            }
            // Encode each screenshot directly at browser resolution.
            const lang = locale === 'en' ? '' : '-'+locale;
            const path = resolve(dir,'screenshot-'+factor+lang+(lang ? '.jpg' : '.png'));
            const data=await page.screenshot({path,...(lang ? {quality:89} : {}),animations:'disabled'});
            console.log(locale,factor,Math.ceil(data.length/1024),'KiB');
            await context.close();
        }
    }
} finally {await browser.close();}
