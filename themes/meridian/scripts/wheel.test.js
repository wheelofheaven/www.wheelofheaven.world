const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { runInNewContext } = require('node:vm');

// Exercise the two production controllers with a manual animation clock.
// No drawing surface: these tests cover the controls and shared selection.
function mount(search = '', scene, mode) {
    const elements = new Map();
    const frames = new Map();
    let now = 100, id = 0;
    function element(key) {
        if (!elements.has(key)) elements.set(key, {
            dataset: {}, style: {setProperty() {}}, classList: {toggle() {}},
            querySelector: element,
            querySelectorAll: selector => groups[selector] || [],
            getAttribute(attr) { return this[attr] ?? null; },
            setAttribute(attr, value) { this[attr] = value; },
            getBoundingClientRect() { return {top: 100, width: 400, height: 300}; },
            getContext: () => ({setTransform(){}, clearRect(){}}),
            addEventListener(event, fn) { this['on'+event] = fn; },
            dispatchEvent(event) { this['on'+event.type]?.(event); },
            click() { this.onclick(); },
            setPointerCapture(){}, hasPointerCapture: () => true,
            focus() { this.focused = true; },
            scrollIntoView() { this.scrolled = true; }
        });
        return elements.get(key);
    }
    const list = (name, n) => Array.from({length:n}, (_, i) => element(name+i));
    const groups = {
        '[data-node]': list('age',13), 'button': list('sign',12),
        '[name="wheel-view"]': list('view',5), 'article': list('article',5)
    };
    groups['[name="wheel-view"]'].forEach((radio,i) => {
        radio.parentElement = {querySelector: () => ({textContent: 'View '+i})};
    });
    groups['[data-node]'].forEach((node,i) => Object.assign(node, {
        'data-name': 'Age '+i, 'data-span': 'Dates '+i, 'data-start-year': -23970+2160*i,
        'data-end-year': -21810+2160*i, 'data-href': '/age/'+i
    }));
    class Observer {
        constructor(callback) { this.callback = callback; }
        observe(target) { target.intersect = this.callback; }
        disconnect() {}
    }
    const root = element('[data-chronology]');
    const copy = JSON.parse(readFileSync(join(__dirname,'../../../data/meridian-observatory.json'),'utf8')).en;
    root.dataset = {instrument:JSON.stringify(copy.controls), bce:'# BCE', ce:'# CE'};
    element('.wheel__player').dataset = {runPlay:'Play',runPause:'Pause',exploreLabel:copy.explore};
    element('[data-motion-description]').dataset = {rotation:copy.spin,precession:copy.precession};
    Object.assign(element('.chronology__cinema'), {
        appendChild(player) { this.player = player; },
        showModal() { this.open = true; },
        close() { this.open = false; this.onclose(); },
        after(player) { this.restored = player; }
    });
    const preview = mode === 'preview';
    const wiki = mode && !preview;
    if (preview) {
        root.dataset.preview = 'true';
        elements.set('dialog',element('.chronology__cinema'));
        Object.assign(element('[data-sky-preview]'), {content:root,replaceWith(){}});
    }
    if (wiki) {
        const slot = element('[data-wheel-embed]');
        slot.dataset.wheelEmbed = mode;
        slot.dataset.instrument = root.dataset.instrument;
        slot.dataset.skyUrl = 'stars';
        slot.closest = element;
        element('[data-open-guide]').href = '/timeline/chronology/';
        element('[data-static-figure]').appendChild = function (child) { this.diagram = child; };
        groups['[name="wheel-view"]'].length = mode === 'precession' ? 2 : 0;
        groups['button'].length = mode === 'ages' ? 12 : 0;
        groups['.wheel__ring button'] = groups['button'];
        groups['button'].forEach((button,i) => {
            button.title = 'Age '+(i+1);
            button.dataset.href = '/age/'+(i+1);
        });
        for (const key of ['.wheel__nav','[data-next]','[data-prev]']) elements.set(key,null);
    }
    const requests = [];
    const motion = element('motion');
    class ThemeObserver {
        constructor(fn) { scene.repaint = fn; }
        observe() {}
    }
    if (scene) {
        motion.matches = true;
        for (const key of ['canvas','[data-sky]','surface']) {
            Object.assign(element(key), {
                clientWidth: 1280, clientHeight: 320,
                getContext: () => scene.context
            });
        }
    }
    const env = {
        window: {ResizeObserver:Observer, IntersectionObserver:Observer, matchMedia:()=>motion,
            MutationObserver: scene && ThemeObserver},
        MutationObserver: ThemeObserver,
        ResizeObserver: Observer, IntersectionObserver: Observer,
        CustomEvent: class { constructor(type, {detail}) {this.type=type;this.detail=detail;} },
        document: Object.assign(element('document'), {documentElement:{lang:'en'}, createElement:()=>element('surface')}),
        fetch: url => {
            requests.push(url);
            return scene ? Promise.resolve({ok:url==='stars',json:()=>scene.sky}) : new Promise(()=>{});
        },
        location: {search}, URLSearchParams,
        getComputedStyle:()=>({getPropertyValue:key=>scene?.tokens[key] || ''}), performance:{now:()=>now},
        requestAnimationFrame(fn) { frames.set(++id,fn); return id; },
        cancelAnimationFrame(key) { frames.delete(key); }
    };
    for (const script of ['wheel',wiki ? 'wheel-embed' : 'chronology']) {
        runInNewContext(readFileSync(join(__dirname,'../static/js/'+script+'.js'),'utf8'),env);
    }
    function tick() {
        now += 50;
        const callbacks = [...frames.values()];
        frames.clear();
        callbacks.forEach(fn=>fn(now));
    }
    function view(i) {
        const radio = element('view'+i);
        radio.checked = true;
        radio.onchange();
    }
    return {element, view, tick, root, requests};
}

test('direct navigation preserves the sky clock separately from daily rotation', () => {
    const {element,view} = mount();
    const range = element('[type=range]');
    range.value = '360';
    range.oninput();
    view(1);
    range.value = '8200';
    range.oninput();
    view(3);
    assert.equal(range.value, 8200);
    element('[data-reset]').click();
    view(2);
    assert.equal(range.value, 0);
    view(0);
    assert.equal(range.value, 360);
});

test('a tap toggles playback, a vertical gesture does not start it', () => {
    const {element,tick} = mount();
    const canvas = element('canvas');
    const e = {clientX:10, clientY:10, pointerId:1, isPrimary:true, button:0};
    canvas.onpointerdown(e);
    canvas.onpointermove({...e,clientY:60});
    canvas.onpointerup(e);
    assert.equal(element('[data-run-label]').textContent,'Play');
    canvas.onpointerdown(e);
    canvas.onpointerup(e);
    tick();
    assert.equal(element('[data-run-label]').textContent,'Pause');
    canvas.onpointerdown(e);
    canvas.onpointerup(e);
    assert.equal(element('[data-run-label]').textContent,'Play');
});

test('the native age picker, wheel, desktop stops and chapter links agree', () => {
    const {element,view} = mount();
    view(4);
    const picker = element('[data-age-picker]');
    picker.value = '6';
    picker.onchange();
    assert.equal(element('[data-chapter]').href, '/age/6');
    element('sign8').click();
    assert.equal(picker.value,'9');
    assert.equal(element('age9')['aria-pressed'],'true');
    element('age2').click();
    assert.equal(picker.value,'2');
    assert.equal(element('[data-chapter]').href,'/age/2');
    assert.equal(element('[data-readout-cta]').href,'/age/2');
    assert.equal(element('[data-deck-cta]').href,'/age/2');
});

test('pausing the chronology preserves its position on resume', () => {
    const {element,tick} = mount();
    const play = element('[data-play]');
    play.click();
    for(let i=0;i<200;i++) tick();
    const picker = element('[data-age-picker]');
    const before = picker.value;
    assert.ok(Number(before)>0);
    play.click();
    for(let i=0;i<100;i++) tick();
    play.click();
    tick();
    assert.equal(picker.value,before);
});

test('chapter links open the requested age with its timeline dates', () => {
    const {element,view} = mount('?age=6');
    assert.equal(element('#observatory').scrolled,true);
    assert.equal(element('#observatory').hidden,false);
    assert.equal(element('#age-list').hidden,true);
    assert.equal(element('[data-hud-span]').textContent,'Dates 6');
    view(4);
    assert.equal(element('[data-chapter]').href,'/age/6');
    assert.equal(element('[data-explore]').hidden,true);
    assert.equal(mount('?age=99').element('#observatory').scrolled,undefined);
});

test('closing the full-screen sky restores its player, age and focus', () => {
    const {element} = mount();
    const expand = element('[data-expand]');
    const cinema = element('.chronology__cinema');
    const player = element('.chronology__player');
    const picker = element('[data-age-picker]');
    expand.click();
    assert.equal(cinema.player,player);
    assert.equal(cinema.open,true);
    assert.equal(expand['aria-expanded'],'true');
    expand.focused = false;
    picker.value = '5';
    picker.onchange();
    cinema.close();
    assert.equal(cinema.restored,player);
    assert.equal(expand.focused,true);
    assert.equal(expand['aria-expanded'],'false');
    assert.equal(element('[data-readout-cta]').href,'/age/5');
    expand.click();
    expand.click();
    assert.equal(cinema.open,false);
    assert.equal(picker.value,'5');
});

function makeScene() {
    return {
        tokens: {'--sky-axis':'#fbf8cc', '--sky-grid':'#90dbf4', '--sky-star':'#f8f9fa',
            '--sky-cool':'#d8e4fb', '--sky-warm':'#fde4cf', '--age-accent':'#a3c4f3'},
        sky: {stars:[[0,1,1,0]], zodiac:[{id:'leo',name:'Leo',center:0,lines:[[[0,1],[1,2]]]}]},
        context: {
            createImageData(w,h) { return {data:new Uint8ClampedArray(4*w*h)}; },
            createRadialGradient() { return {addColorStop(){}}; },
            createLinearGradient() { return {addColorStop(){}}; },
            strokeText() {},
            measureText: text => ({width: text.length*8}),
            setTransform(){}, clearRect(){}, beginPath(){}, setLineDash(){}, stroke(){},
            translate(){}, drawImage(){}, putImageData(){}, moveTo(){}, save(){}, restore(){},
            arc(){}, fill(){}, fillRect(){}, scale(){},
            lineTo(){}, fillText(){}
        }
    };
}

test('a paused globe reuses its pixels until the view, light or time changes', async () => {
    const scene = makeScene();
    const frames = [];
    scene.context.putImageData = img => frames.push(img.data.slice());
    const {element,view} = mount('?view=ages',scene);
    await new Promise(resolve=>setImmediate(resolve));
    assert.equal(frames.length,0);
    view(0);
    assert.equal(frames.length,1);
    scene.repaint();
    element('[data-reset]').click();
    assert.equal(frames.length,1);
    const range = element('[type=range]');
    range.value = '720';
    range.oninput();
    assert.equal(frames.length,2);
    element('[data-reset]').click();
    assert.deepEqual(frames[2],frames[0]);
    scene.tokens['--sky-light'] = '1';
    scene.repaint();
    assert.equal(frames.length,4);
    assert.ok(frames[3].some((pixel,i) => pixel !== frames[2][i]));
    view(1);
    assert.equal(frames.length,5);
});

test('a theme change repaints both paused canvases and preserves selection', async () => {
    const labels = new Map();
    let rightmost = 0;
    const scene = makeScene();
    scene.context.lineTo = x => { rightmost = Math.max(rightmost,x); };
    scene.context.fillText = function (text) { labels.set(text,this.fillStyle); };
    const {element,view,tick} = mount('?age=6',scene);
    await new Promise(resolve=>setImmediate(resolve));
    view(1);
    tick();
    assert.equal(labels.get('25,772 YR'),'#fbf8cc');
    assert.equal(labels.get('LEO'),'#f8f9fa');
    labels.clear();
    Object.assign(scene.tokens, {'--sky-axis':'#5f5722', '--sky-star':'#212529', '--sky-light':'1'});
    scene.repaint();
    tick();
    assert.equal(labels.get('25,772 YR'),'#5f5722');
    assert.equal(labels.get('LEO'),'#212529');
    assert.equal(element('[data-age-picker]').value,'6');
    assert.equal(element('[data-run]').hidden,true);
    view(2);
    assert.equal(labels.get('MARCH'),'#5f5722');
    view(3);
    assert.ok(rightmost >= 2000, 'sunrise reaches the edge on a 4:1 canvas');
    view(4);
    assert.equal(labels.get('30°'),'#5f5722');
});


test('the sky tracks both globe views without distorting the angles between stars', async () => {
    const scene = makeScene();
    scene.sky.stars = [[330,-10,0,0],[338,-16,1,0],[180,0,0,0]];
    scene.sky.off_band = [[343,-36,2,0]];
    const points = [];
    scene.context.arc = (x,y,r) => {
        if (r > 2.7 && r < 4) points.push([x,y]);
    };
    const {element,view} = mount('',scene);
    await new Promise(resolve=>setImmediate(resolve));
    const range = element('[type=range]');
    function sample(t) {
        points.length = 0;
        range.value = String(t);
        range.oninput();
        return points.slice();
    }
    // Undo the perspective projection for the 1280 x 320 test surface.
    function separation(pair, centre) {
        const [a,b] = pair.slice(0,2).map(([x,y]) => {
            const d = Math.hypot(x, y-centre, 1080);
            return [x/d, (y-centre)/d, 1080/d];
        });
        return Math.acos(a.reduce((sum,n,i)=>sum+n*b[i],0));
    }
    const angle = separation(sample(0),0);
    for (const [index,period,centre] of [[0,1440,0],[1,25772,55]]) {
        view(index);
        const start = sample(0);
        assert.equal(start.length,index === 0 ? 2 : 3); // Off-band star enters on camera lift.
        const quarter = sample(period/4);
        assert.ok(Math.abs(quarter[0][0]-start[0][0]) > 20);
        assert.ok(Math.abs(separation(quarter,centre)-angle) < 1e-10);
        const half = sample(period/2);
        assert.ok(Math.abs(half[0][1]-start[0][1]) > 20);
        assert.deepEqual(sample(period/4),quarter);
        const end = sample(period);
        assert.equal(end.length,start.length);
        end.forEach(([x,y],i) => assert.ok(Math.hypot(x-start[i][0],y-start[i][1]) < 1e-8));
        points.length = 0;
        element('[data-reset]').click();
        assert.deepEqual(points,start);
    }
});


test('wiki figures load near the viewport and link to the same Observatory view', async () => {
    for (const mode of ['precession','sky','horizon','ages']) {
        const {element,view,requests} = mount('',makeScene(),mode);
        assert.equal(requests.length,0);
        element('[data-wheel-embed]').intersect([{isIntersecting:true}]);
        await new Promise(resolve=>setImmediate(resolve));
        const link = element('[data-open-guide]');
        assert.equal(link.href,'/timeline/chronology/?view='+mode+(mode==='ages'?'&age=12':'')+'#guide');
        assert.equal(element('.wheel__player').hidden,false);
        assert.equal(requests.length,mode === 'ages' ? 0 : mode === 'precession' ? 2 : 1);
        if (mode === 'precession') {
            view(0);
            assert.equal(link.href,'/timeline/chronology/?view=rotation#guide');
            assert.equal(element('[type=range]').max,1440);
        }
        if (mode === 'ages') {
            element('sign5').click();
            assert.equal(element('[data-chapter]').href,'/age/6');
            assert.equal(link.href,'/timeline/chronology/?view=ages&age=6#guide');
        }
    }
    const {element} = mount('?view=ages&age=6');
    assert.equal(element('view4').checked,true);
    assert.equal(element('[data-chapter]').href,'/age/6');
});

test('the Timeline sky opens on demand, pauses on close and preserves the selection', () => {
    const {element,requests,root} = mount('',null,'preview');
    const trigger = element('[data-preview-open]');
    const dialog = element('dialog');
    assert.equal(requests.length,0);
    trigger.onclick({preventDefault(){}});
    assert.equal(dialog.open,true);
    assert.equal(requests.length,1);
    element('[data-play]').click();
    element('[data-expand]').click();
    assert.equal(root['data-play-state'],'play');
    assert.equal(trigger.focused,true);
    trigger.onclick({preventDefault(){}});
    element('age6').click();
    dialog.close();
    trigger.onclick({preventDefault(){}});
    assert.equal(element('[data-age-picker]').value,'6');
    assert.equal(requests.length,1);
});
