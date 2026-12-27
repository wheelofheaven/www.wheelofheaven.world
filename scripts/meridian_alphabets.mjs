// Build-time collation for the A–Z and encyclopedia. Use the project's
// pinned Node with full ICU so the HTML also works without client scripts.
import {readFileSync} from 'node:fs';

const hints = JSON.parse(readFileSync(new URL('../data/meridian-ja-index.json',import.meta.url),'utf8'));
const prefixes = Object.keys(hints).sort((a,b)=>b.length-a.length);
const hangul = [...'ㄱㄱㄴㄷㄷㄹㅁㅂㅂㅅㅅㅇㅈㅈㅊㅋㅌㅍㅎ'];

function japanese(title) {
    // Only use a supplied title prefix as a sorting hint. A new title
    // without a known reading remains available in the Kanji group.
    const prefix = prefixes.find(word=>title.startsWith(word));
    const sort = prefix ? hints[prefix]+title.slice(prefix.length) : title;
    let first = sort.normalize('NFD')[0];
    if (first>='ァ' && first<='ヶ') first=String.fromCharCode(first.charCodeAt(0)-0x60);
    const rows = ['あ','か','さ','た','な','は','ま','や','ら','わ'];
    const key = first>='ぁ' && first<='ゖ' ?
        rows.findLast(row=>row<=first) || 'あ' : '漢字';
    return {key,sort};
}

// CLDR collation index boundaries. The leading noncharacter is only a
// sort key and never appears in the document or a generated link.
// https://www.unicode.org/reports/tr35/tr35-collation.html
function chinese(compare,traditional) {
    const boundaries = traditional ?
        Array.from({length:48},(_,i)=>[String.fromCharCode(0x2801+i),(i+1)+'劃']) :
        [...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'].map(letter=>[letter,letter]);
    const keys = boundaries.map(([marker,label])=>['\ufdd0'+marker,label])
        .filter(([marker])=>compare(marker,'A')<0);
    const label = first => keys.findLast(([marker])=>compare(marker,first)<=0)?.[1];
    if (label('一')!==(traditional?'1劃':'Y') || label('龍')!==(traditional?'16劃':'L'))
        throw Error('Build the directory with the full ICU data in mise’s Node distribution.');
    return label;
}

function alphabet(titles,language) {
    const traditional=language==='zh-Hant';
    const locale=traditional?'zh-Hant-u-co-stroke':language==='zh'?'zh-Hans-u-co-pinyin':language;
    const {compare}=new Intl.Collator(locale,{numeric:true,sensitivity:'base'});
    const chineseKey=traditional || language==='zh' ? chinese(compare,traditional) : null;
    function entry(title,index) {
        const sort=title.normalize('NFKC').replace(/^[^\p{L}\p{N}]+/u,'');
        const first=Array.from(sort)[0] || '#';
        const common={index,sort};
        if (/\p{N}/u.test(first)) return {...common,rank:2,key:'0–9'};
        if (/\p{Script=Latin}/u.test(first)) {
            const key=first.normalize('NFD')[0].toUpperCase();
            // Simplified Chinese shares initials with the Latin alphabet.
            // Within each heading, show the local titles first.
            return {...common,rank:language==='zh'?0:1,key,latin:true};
        }
        if (language==='ko' && first>='가' && first<='힣') {
            const lead=first.normalize('NFD').charCodeAt(0)-0x1100;
            return {...common,rank:0,key:hangul[lead]};
        }
        if (language==='ja') return {index,rank:0,...japanese(sort)};
        if (chineseKey && /\p{Script=Han}/u.test(first)) {
            return {...common,rank:0,key:chineseKey(first) || (traditional?'漢字':'汉字')};
        }
        const key=first.toUpperCase();
        return {...common,rank:0,key:language==='ru' && key==='Ё'?'Е':key};
    }
    const sections=new Map();
    const ordered=titles.map(entry).sort((a,b)=>a.rank-b.rank || compare(a.key,b.key) ||
        Number(!!a.latin)-Number(!!b.latin) || compare(a.sort,b.sort) || a.index-b.index);
    for(const {key,index} of ordered) {
        if (!sections.has(key)) sections.set(key,[]);
        sections.get(key).push(index);
    }
    return [...sections];
}

const titles=JSON.parse(readFileSync(0,'utf8'));
const groups=Object.entries(titles).map(([lang,names])=>[lang,alphabet(names,lang)]);
process.stdout.write(JSON.stringify(Object.fromEntries(groups))+'\n');
