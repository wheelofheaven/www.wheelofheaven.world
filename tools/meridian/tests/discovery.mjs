// Exercise the tools registered by the real page using an in-memory test
// registry. No user profile, external MCP session or tool calls to the server.
import {locales, prefix} from '../context.mjs';

async function registry(page) {
    await page.addInitScript(()=>{
        const tools = new Map();
        Object.defineProperty(document,'modelContext',{value:{
            registerTool(tool,{signal}) {
                if (tools.has(tool.name)) throw Error('Duplicate '+tool.name);
                tools.set(tool.name, tool);
                signal.addEventListener('abort',()=>tools.delete(tool.name));
            }
        }});
        window.testTools = tools;
    });
    return async (name,args={})=>{
        await page.waitForFunction(()=>window.wohWebMCP?.tools.length === 17);
        return page.evaluate(([tool,input])=>window.testTools.get(tool).execute(input),[name,args]);
    };
}

export default function discovery(test) {
    test('discovery',async ({page,visit,one,assert,site,width,theme})=>{
        const invoke = await registry(page);
        let sessions = 0;
        page.on('request', r=>{ if (r.url().startsWith('https://mcp.wheelofheaven.world/')) sessions++; });
        for (const lang of width===1440 && theme==='light' ? locales : ['he','fr']) {
            const base = site+prefix(lang);
            await visit(prefix(lang)+'/wiki/elohim/');
            const info = await invoke('get_current_page');
            const listing = await invoke('list_sections');
            assert.equal(info.canonical,base+'/wiki/elohim/');
            assert.equal(info.language,lang);
            assert.deepEqual(info.text_languages,[lang]);
            assert.equal(info.translations.ja,site+'/ja/wiki/elohim/');
            assert.equal(info.json_twin,'https://api.wheelofheaven.world/v1'+prefix(lang)+'/wiki/elohim/');
            assert(info.summary && info.headings.length);
            assert.equal(listing.languages.length,10);
            assert.equal(listing.language,lang);
            assert.equal(new Set(listing.sections.map(item=>item.key)).size,listing.sections.length);
            const sections = Object.fromEntries(listing.sections.map(s=>[s.key,s]));
            for (const key of ['library','ref','gallery','graph','timeline/chronology','topics','listen','sources','news','method','faq']) {
                assert.equal(sections[key].url,base+'/'+key+'/');
                assert.equal(sections[key].language,lang);
                assert(sections[key].title.length>0);
            }
            assert.equal(sections['read/#index'].url,base+'/read/#index');
            for (const key of ['datasets','sheets','library/genesis-woh/lenses','sources/tradition']) {
                assert.equal(sections[key].url,site+'/'+key+'/');
                assert.equal(sections[key].language,'en');
            }
            const citations = await invoke('cite_current_page');
            assert.deepEqual(Object.keys(citations.citations),['apa','mla','chicago','bibtex']);
            assert.equal(citations.citations.apa,await one('.cite__text').textContent());
            const body = await invoke('get_page_text',{max_chars:400});
            assert.equal(body.text.length,400);
            assert(body.truncated && !body.text.includes('function ('));
        }

        const sources = await invoke('search_site',{lang:'de',section:'sources',query:'Hamlet’s Mill'});
        assert(sources.results.some(item=>item.path.startsWith('/de/sources/hamlets-mill/') && item.lang==='de'));
        const faq = await invoke('search_site',{lang:'en',section:'faq',query:'questions'});
        assert(faq.results.some(item=>item.path.startsWith('/faq/')));
        await visit('/he/wiki/great-month/');
        const mixed = await invoke('get_current_page');
        assert.equal(mixed.language,'he');
        assert.deepEqual(mixed.text_languages,['en']);
        assert.deepEqual((await invoke('get_page_text')).text_languages,['en']);
        assert.equal(await one('.reading__prose').getAttribute('dir'),'ltr');
        await visit('/de/sources/hamlets-mill/');
        assert.deepEqual((await invoke('get_current_page')).text_languages,['en']);
        assert.equal((await invoke('get_current_page')).json_twin,'https://api.wheelofheaven.world/v1/sources/hamlets-mill/');
        await visit('/de/library/zephaniah/');
        assert.equal((await invoke('get_current_page')).json_twin,'https://api.wheelofheaven.world/v1/de/library/books/zephaniah/');
        assert.equal(sessions,0);
        assert.equal(await page.evaluate(()=>{window.wohWebMCP.dispose();return window.testTools.size;}),0);
    });

    test('passage-metadata',async ({page,visit,one,visible,click,assert,site})=>{
        const invoke = await registry(page);
        await visit('/fr/ref/');
        const original = await invoke('get_current_page');
        assert.equal(original.passage,null);
        await click('#passage-help a[href$="TBWTT-2:58"]');
        await visible('.passage__original[lang=fr]');
        const result = await invoke('get_current_page');
        assert.equal(result.license,'LicenseRef-All-Rights-Reserved');
        assert.equal(result.passage.id,'TBWTT-2:58');
        assert.equal(result.passage.original_language,'fr');
        assert.equal(result.passage.context,site+'/fr/library/the-book-which-tells-the-truth/#c2p58');
        assert.notEqual(result.summary,original.summary);
        assert.equal(result.canonical,await one('meta[property="og:url"]').getAttribute('content'));
        await page.goBack();
        await visible('#passage-help');
        const again = await invoke('get_current_page');
        assert.equal(again.license,original.license);
        assert.equal(again.canonical,original.canonical);
        assert.equal(again.summary,original.summary);
        assert.equal(again.passage,null);
        await visit('/he/ref/?r=GEN-WOH-1:26&lang=fr');
        await visible('.passage__translation[lang=fr]');
        const verse = await invoke('get_current_page');
        assert.equal(verse.passage.id,'GEN-WOH-1:26');
        assert.equal(verse.passage.translation_language,'fr');
        assert.equal(verse.passage.transliteration_language,'he-Latn');
        assert.equal(verse.passage.original_language,'he');
        assert.equal(verse.license,'CC0-1.0');
        assert.match(verse.summary,/Elohim/i);
        // Use the same ready-to-open link as the language switcher.
        const destination = site+'/ja/ref/?r=GEN-WOH-1:26&lang=fr';
        await Promise.all([page.waitForURL(destination), invoke('switch_language',{lang:'ja'})]);
        await visible('.passage__translation[lang=fr]');
        assert.equal((await invoke('get_current_page')).language,'ja');
    });
}
