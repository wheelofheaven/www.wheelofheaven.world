/**
 * Knowledge graph — /graph/ (templates/graph.html).
 *
 * Draws static/graph/view.json on a canvas, no libraries. Positions are worked
 * out at build time (www scripts/layout_graph.mjs), so the graph opens settled
 * and nothing is laid out here; static/graph/detail.json (descriptions, other
 * names, icon outlines) follows once the first frame is up.
 *
 *   drag            move the view            wheel / pinch   zoom
 *   tap a dot       card + its neighbourhood lit; back and forward step through
 *   drag a dot      pull it (mouse); its neighbours lean after it, then all spring back
 *   double click    open the page; on empty ground, zoom in
 *   Show            the kinds: switch one off, or rest on one to light it
 *   search          by title or another name, with the arrow keys
 *   #node=<id>      deep link to a dot
 *
 * Sources only one page cites start hidden: they appear around a page when it is
 * selected, or all at once with the "Every source" switch. Colours come from the
 * CSS custom properties on the figure (--kg-<kind>), so themes stay in the sheet.
 */
(function () {
    'use strict';

    const fig = document.querySelector('[data-knowledge-graph]');
    if (!fig) return;
    const $ = (sel, root = fig) => root.querySelector(sel);
    const $$ = (sel, root = fig) => [...root.querySelectorAll(sel)];
    const canvas = $('canvas'), screen = canvas.getContext('2d');
    const card = $('.kg__card'), status = $('.kg__status'), starts = $('.kg__starts');
    const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const make = (tag, props = {}, ...kids) => { const el = Object.assign(document.createElement(tag), props); el.append(...kids); return el; };

    // Use the same translations as the accessible topic index and the graph key.
    // IDs, dataset downloads and selection hashes stay identical across languages.
    const { ui, pages, terms } = JSON.parse(document.getElementById('kg-local').textContent);
    const { lang, dir } = document.documentElement;
    const prefix = lang === 'en' ? '' : '/' + lang;
    const rtl = dir === 'rtl';
    const topics = new Map($$('.graph-index__list li', document).map((item) => {
        const link = $('a', item);
        return [item.id, { name: link.textContent, desc: $('small', item).textContent, url: link.href,
            group: item.closest('[data-topic-kind]').dataset.topicKind }];
    }));
    // Which labels win when there is not room for all.
    const RANK = { topic: 6, article: 4, timeline: 4, wiki: 3, news: 2, dataset: 2, book: 2, claim: 1, source: 0 };
    const KIND_NAME = {}, ONE = {}, RELATION = {};
    $$('[data-kind]').forEach(({ dataset: d }) => { KIND_NAME[d.kind] = d.kindName; ONE[d.kind] = d.one; });
    $$('[data-relation]', document).forEach((li) => {
        RELATION[li.dataset.relation] = [$('strong', li).textContent, li.dataset.back];
    });
    const GROUP_ORDER = [
        ...RELATION.defines.slice().reverse(), ...RELATION.broader, ...RELATION.precedes.slice().reverse(),
        KIND_NAME.topic, KIND_NAME.article, KIND_NAME.timeline, KIND_NAME.wiki, KIND_NAME.book, KIND_NAME.news, KIND_NAME.dataset,
        RELATION.see_also[0], ...RELATION.links, ...RELATION.quotes, RELATION.binds[0], ...RELATION.depends_on,
        RELATION.binds[1], ...RELATION.cites.slice().reverse(),
    ];

    let nodes = [], links = [], icons = [], detail = null, upright = false;
    const byId = new Map();
    const hidden = new Set();
    let everySource = false, selected = null, hovered = null, spotlight = null;
    const cam = { x: 0, y: 0, k: 1 };
    let W = 0, H = 0, dpr = 1, userMoved = false, colors = {};

    // ---- data ---------------------------------------------------------------------
    const getJson = (url, opts) => fetch(url, opts).then((r) => { if (!r.ok) throw new Error(r.status); return r.json(); });
    const ready = getJson(fig.dataset.view).then(init);
    ready.catch(() => { status.textContent = status.dataset.error; status.hidden = false; });

    function destination(id) {
        if (topics.has(id)) return topics.get(id).url;
        const [head, tail] = id.split(':');
        if (head === 'source') return prefix + '/sources/' + tail + '/';
        if (head === 'claim') return 'https://github.com/wheelofheaven/core/blob/main/model/claims/' + tail + '.json';
        return pages[id] ? prefix + id : id;
    }

    function init(data) {
        nodes = data.nodes.map(([id, kind, label, meta, claim, px, py, r, satellite, icon], i) => {
            const n = { i, id, kind: data.kinds[kind], label, meta, claim, px, py, r, satellite: !!satellite, icon, x: 0, y: 0, dx: 0, dy: 0, near: new Set(), links: [] };
            const topic = topics.get(id), page = pages[id];
            n.url = destination(id);
            n.fallback = !!prefix && !page && !topic && n.kind !== 'source';
            n.english = label;
            n.label = topic?.name || page?.[0] || label;
            n.summary = topic?.desc || page?.[1];
            n.group = topic?.group;
            if (n.kind === 'wiki') n.group = terms[meta];
            if (n.kind === 'book') {
                const [tradition, ...credits] = meta.split(' · ');
                n.group = terms[tradition];
                if (n.group) n.meta = credits.join(' · ');
            }
            byId.set(id, n);
            return n;
        });
        for (let i = 0; i < data.links.length; i += 3) {
            const l = { s: nodes[data.links[i]], t: nodes[data.links[i + 1]], type: data.types[data.links[i + 2]] };
            links.push(l);
            l.s.links.push(l); l.t.links.push(l);
            l.s.near.add(l.t); l.t.near.add(l.s);
        }
        readColors();
        fillStarts();
        if (search.value && document.activeElement === search) find();
        status.hidden = true;
        new ResizeObserver(resize).observe(canvas);
        resize();
        const first = fromHash();
        if (first) {
            fig.scrollIntoView({ block: 'center' });
            focusOn(first, { history: false, animate: false });
        }
        fig.classList.add('is-ready');
        (window.requestIdleCallback || ((f) => setTimeout(f, 200)))(() => loadDetail(data.build));
    }

    // The two files are cached apart; a pair from different builds would put the wrong
    // description on a dot, so the second one is fetched afresh when the stamps differ.
    function loadDetail(build) {
        getJson(fig.dataset.detail)
            .then((d) => (d.build === build ? d : getJson(fig.dataset.detail, { cache: 'reload' })))
            .then((d) => {
                if (d.build !== build) return;
                detail = d;
                icons = d.icons.map((o) => o && { ...o, path: new Path2D(o.d) });
                if (selected) updateDetails(selected);
                redraw();
            })
            .catch(() => {});
    }

    // ---- what is shown --------------------------------------------------------------
    function visible(n) {
        if (n === selected) return true;
        if (hidden.has(n.kind)) return false;
        return !n.satellite || everySource || (selected !== null && selected.near.has(n));
    }

    // The dots to keep bright, and how far the rest have dimmed (eased, so a hover breathes).
    let bright = new Set(), dim = 0, dimTo = 0;
    function relight() {
        const focus = selected || hovered;
        if (focus) bright = new Set([focus, ...focus.near]);
        else if (spotlight) bright = new Set(nodes.filter((n) => n.kind === spotlight));
        dimTo = focus || spotlight ? 1 : 0;
        redraw();
    }

    // ---- frames ----------------------------------------------------------------------
    let queued = false, flight = null, glide = null, pulled = null;
    function redraw() { if (!queued) { queued = true; requestAnimationFrame(frame); } }
    function frame(now) {
        queued = false;
        let more = false;
        if (dim !== dimTo) {
            dim = still || Math.abs(dimTo - dim) < 0.03 ? dimTo : dim + (dimTo - dim) * 0.22;
            more = true;
        }
        if (flight) {
            const t = Math.min(1, (now - flight.t0) / flight.ms), e = 1 - Math.pow(1 - t, 3);
            // Zoom by ratio, so far and near feel the same speed.
            cam.k = flight.from.k * Math.pow(flight.to.k / flight.from.k, e);
            cam.x = flight.from.x + (flight.to.x - flight.from.x) * e;
            cam.y = flight.from.y + (flight.to.y - flight.from.y) * e;
            if (t === 1) flight = null;
            more = true;
        }
        if (glide) {
            cam.x -= glide.vx / cam.k; cam.y -= glide.vy / cam.k;
            glide.vx *= 0.93; glide.vy *= 0.93;
            if (Math.hypot(glide.vx, glide.vy) < 0.2) glide = null;
            more = true;
        }
        if (pulled) more = spring() || more;
        paint(screen, cam, { W, H, dpr });
        if (more) redraw();
    }

    // A pulled dot goes with the pointer and its neighbours lean after it; let go, and
    // everything returns to its stored place.
    function spring() {
        const { node, tx, ty, held } = pulled;
        let moving = held;
        for (const n of [node, ...node.near]) {
            const lean = n === node ? 1 : n.near.size === 1 ? 0.85 : 0.28;
            const gx = held ? tx * lean : 0, gy = held ? ty * lean : 0;
            const ease = n === node && held ? 1 : 0.18;
            n.dx += (gx - n.dx) * ease; n.dy += (gy - n.dy) * ease;
            if (!held && Math.hypot(n.dx, n.dy) < 0.3) n.dx = n.dy = 0; else moving = true;
            place(n);
        }
        if (!moving) pulled = null;
        return moving;
    }
    function settle() {
        if (!pulled) return;
        for (const n of [pulled.node, ...pulled.node.near]) { n.dx = n.dy = 0; place(n); }
        pulled = null;
    }
    // On an upright canvas (a phone) the wide plane is turned on its side to fill it.
    function place(n) { n.x = (upright ? n.py : n.px) + n.dx; n.y = (upright ? n.px : n.py) + n.dy; }

    // ---- view -------------------------------------------------------------------------
    const ZOOM = [0.12, 6];
    const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
    const toWorld = (px, py) => [(px - W / 2) / cam.k + cam.x, (py - H / 2) / cam.k + cam.y];
    // Follow the responsive controls even with a larger root font.
    const narrow = () => getComputedStyle($('.kg__view')).flexDirection === 'column';

    function resize() {
        const box = canvas.getBoundingClientRect();
        if (!box.width || !box.height) return;
        if (W !== box.width) fitted.clear();
        W = box.width; H = box.height;
        dpr = Math.min(window.devicePixelRatio || 1, 2);
        canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
        survey();
        const turn = W < H * 0.9;
        if (turn !== upright || !nodes[0].x) { upright = turn; nodes.forEach(place); }
        if (selected && !userMoved) frameNode(selected, false);
        else if (!userMoved) fit(false, opening);
        paint(screen, cam, { W, H, dpr });      // at once: a resized canvas is blank until drawn
    }

    // Where the controls lie, so that no name is written under one.
    let controls = [];
    function survey() {
        const o = canvas.getBoundingClientRect();
        controls = $$('.kg__show-strip, .kg__search, .kg__zoom, .kg__full, .kg__starts .kg__link, .kg__starts-label, .kg__card').map((el) => el.getBoundingClientRect())
            .filter((b) => b.width).map((b) => [b.left - o.left, b.top - o.top, b.right - o.left, b.bottom - o.top]);
    }

    function extent(list) {
        const b = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
        for (const n of list) { b.x0 = Math.min(b.x0, n.x - n.r); b.y0 = Math.min(b.y0, n.y - n.r); b.x1 = Math.max(b.x1, n.x + n.r); b.y1 = Math.max(b.y1, n.y + n.r); }
        return b;
    }

    /** Centre a box in the part of the canvas the controls leave free. */
    function aim(b, pad, kMin, kMax, size = { W, H }) {
        const k = clamp(Math.min((size.W - pad.left - pad.right) / (b.x1 - b.x0 || 1), (size.H - pad.top - pad.bottom) / (b.y1 - b.y0 || 1)), kMin, kMax);
        return { k, x: (b.x0 + b.x1) / 2 - (pad.left - pad.right) / 2 / k, y: (b.y0 + b.y1) / 2 - (pad.top - pad.bottom) / 2 / k };
    }

    // It opens a step closer than the whole, where more names fit; the fit button shows it all.
    let opening = 1.22;
    function fit(animate, closer = 1) {
        const shown = nodes.filter(visible);
        if (!shown.length) return;
        const to = aim(extent(shown), narrow() ? { top: 108, right: 12, bottom: 60, left: 12 } : { top: 60, right: 40, bottom: 44, left: 40 }, ZOOM[0], 2.5);
        fly({ ...to, k: to.k * closer }, animate);
    }

    /** Bring a dot and what it touches into view, clear of the card. */
    function frameNode(n, animate) {
        const b = extent([n, ...[...n.near].filter(visible)]);
        // Keep the dot itself in the middle: the box grows evenly around it.
        const hw = Math.max(n.x - b.x0, b.x1 - n.x, 60), hh = Math.max(n.y - b.y0, b.y1 - n.y, 60);
        const pad = narrow() ? { top: 100, right: 20, bottom: H * 0.48, left: 20 } : { top: 64, right: 64, bottom: 36, left: Math.min(400, W * 0.4) };
        if (rtl) [pad.left, pad.right] = [pad.right, pad.left];
        fly(aim({ x0: n.x - hw, x1: n.x + hw, y0: n.y - hh, y1: n.y + hh }, pad, narrow() ? 0.75 : 0.95, 2), animate);
    }

    function fly(to, animate) {
        glide = null;
        if (!animate || still) { flight = null; Object.assign(cam, to); redraw(); return; }
        flight = { from: { ...cam }, to, t0: performance.now(), ms: 480 };
        redraw();
    }

    function zoomAt(px, py, factor, animate) {
        const base = flight ? flight.to : cam;
        const k = clamp(base.k * factor, ...ZOOM);
        const wx = (px - W / 2) / base.k + base.x, wy = (py - H / 2) / base.k + base.y;
        userMoved = true;
        fly({ k, x: wx - (px - W / 2) / k, y: wy - (py - H / 2) / k }, animate);
    }

    // ---- painting ----------------------------------------------------------------------
    function readColors() {
        const css = getComputedStyle(fig), get = (name) => css.getPropertyValue('--kg-' + name).trim();
        colors = { font: get('font'), ground: css.backgroundColor, kind: {}, claim: {} };
        for (const k of Object.keys(RANK)) colors.kind[k] = get(k);
        for (const k of ['direct', 'framework', 'inferred', 'speculative']) colors.claim[k] = get('claim-' + k);
        for (const k of ['link', 'link-mid', 'label', 'halo']) colors[k] = get(k);
    }
    const screenR = (n, k) => Math.max(n.r * Math.min(k, 2.6), n.kind === 'source' ? 1.1 : 1.8);

    // `c` is a 2D context, or the recorder below that writes the same calls as SVG.
    function paint(c, view, { W, H, dpr, ground }) {
        const { k } = view, X = (n) => (n.x - view.x) * k + W / 2, Y = (n) => (n.y - view.y) * k + H / 2;
        c.setTransform(dpr, 0, 0, dpr, 0, 0);
        c.clearRect(0, 0, W, H);
        if (ground) { c.fillStyle = ground; c.fillRect(0, 0, W, H); }
        const focus = selected || hovered, faded = 1 - 0.86 * dim;

        // Links at rest, one path per strength. Filing and citing stay faint; what one
        // page says about another, and the order of the topics, carries the picture.
        const tiers = { faint: [], mid: [], spine: [] };
        for (const l of links) {
            if (!visible(l.s) || !visible(l.t) || (focus && (l.s === focus || l.t === focus))) continue;
            const ax = X(l.s), ay = Y(l.s), bx = X(l.t), by = Y(l.t);
            if ((ax < 0 && bx < 0) || (ay < 0 && by < 0) || (ax > W && bx > W) || (ay > H && by > H)) continue;
            tiers[l.type === 'broader' ? 'spine' : l.type === 'see_also' || l.type === 'precedes' || l.type === 'quotes' || l.type === 'defines' ? 'mid' : 'faint'].push(ax, ay, bx, by);
        }
        for (const [tier, style, width] of [['faint', colors.link, 0.7], ['mid', colors['link-mid'], 0.8], ['spine', colors.kind.topic, 1.1]]) {
            c.globalAlpha = (tier === 'spine' ? 0.38 : 1) * (1 - 0.75 * dim);
            c.strokeStyle = style; c.lineWidth = width * clamp(Math.sqrt(k), 0.75, 1.5);
            c.beginPath();
            const t = tiers[tier];
            for (let i = 0; i < t.length; i += 4) { c.moveTo(t[i], t[i + 1]); c.lineTo(t[i + 2], t[i + 3]); }
            c.stroke();
        }
        // The focused dot's own links, each in the colour of what it leads to.
        if (focus) {
            c.lineWidth = 1.3;
            for (const l of focus.links) {
                const m = l.s === focus ? l.t : l.s;
                if (!visible(m)) continue;
                c.globalAlpha = (focus.near.size > 60 ? 0.4 : 0.62) * Math.max(dim, 0.2);
                c.strokeStyle = colors.kind[m.kind];
                c.beginPath(); c.moveTo(X(focus), Y(focus)); c.lineTo(X(m), Y(m)); c.stroke();
            }
        }

        // Dots: the kind's colour, with the icon cut out of it once there is room.
        for (const n of nodes) {
            if (!visible(n)) continue;
            const x = X(n), y = Y(n), r = screenR(n, k);
            if (x < -r || y < -r || x > W + r || y > H + r) continue;
            const alpha = bright.has(n) ? 1 : faded;
            // A ring of ground keeps each dot clear of the lines that pass behind it.
            c.globalAlpha = 1; c.fillStyle = colors.ground;
            c.beginPath(); c.arc(x, y, r + (r > 4 ? 1.75 : 0.6), 0, Math.PI * 2); c.fill();
            c.globalAlpha = alpha; c.fillStyle = colors.kind[n.kind];
            c.beginPath(); c.arc(x, y, r, 0, Math.PI * 2); c.fill();
            const icon = r >= 6.5 && icons[n.icon];
            if (icon) glyph(c, icon, x, y, r * 1.3, colors.ground);
            if (n.kind === 'claim' && r > 5 && colors.claim[n.claim]) ring(c, x, y, r + 1.6, 1.3, colors.claim[n.claim]);
            if (n === selected || n === hovered) { c.globalAlpha = 1; ring(c, x, y, r + 3.5, 1.75, colors.label); }
        }
        c.globalAlpha = 1;
        labels(c, X, Y, k, W, H);
    }

    function ring(c, x, y, r, width, style) {
        c.lineWidth = width; c.strokeStyle = style;
        c.beginPath(); c.arc(x, y, r, 0, Math.PI * 2); c.stroke();
    }

    function glyph(c, icon, x, y, size, style) {
        if (c.outline) { c.outline(icon, x, y, size, style); return; }
        const s = size / icon.size;
        c.save();
        c.translate(x - size / 2, y - size / 2); c.scale(s, s);
        if (icon.stroke) { c.strokeStyle = style; c.lineWidth = icon.stroke * 1.15; c.lineCap = c.lineJoin = 'round'; c.stroke(icon.path); } else { c.fillStyle = style; c.fill(icon.path); }
        c.restore();
    }

    // Names under their dots, the most telling first; one that would cover another name,
    // or a topic's dot, waits until the view is closer.
    const fitted = new Map();
    const segments = Intl.Segmenter && new Intl.Segmenter(lang);
    function canvasTitle(c, title, limit) {
        // Keep the complete title in the card and the search option. Measure
        // the canvas label in the active font, since scripts vary in width.
        const key = c.font + '|' + limit + '|' + title;
        if (fitted.has(key)) return fitted.get(key);
        let text = title, width = c.measureText(text).width;
        if (width > limit) {
            const chars = segments ? Array.from(segments.segment(title), part => part.segment) : Array.from(title);
            let lo = 0, hi = chars.length;
            while (hi - lo > 1) {
                const mid = (lo + hi) >> 1;
                if (c.measureText(chars.slice(0, mid).join('') + '…').width <= limit) lo = mid;
                else hi = mid;
            }
            text = chars.slice(0, lo).join('').trimEnd() + '…';
            width = c.measureText(text).width;
        }
        const result = { text, width };
        fitted.set(key, result);
        return result;
    }

    function labels(c, X, Y, k, W, H) {
        const focus = selected || hovered;
        const floor = k > 2 ? 0 : k > 1.45 ? 1 : k > 1.05 ? 2 : k > 0.8 ? 4 : 6;
        const list = nodes.filter((n) => visible(n) && (focus ? bright.has(n) : spotlight ? n.kind === spotlight : RANK[n.kind] >= floor))
            .sort((a, b) => (b === focus) - (a === focus) || RANK[b.kind] - RANK[a.kind] || b.near.size - a.near.size);
        const boxes = c === screen ? controls.slice() : [], discs = [];
        const over = (b, others) => others.some((o) => b[0] < o[2] && b[2] > o[0] && b[1] < o[3] && b[3] > o[1]);
        for (const n of list) {
            if (n.kind !== 'topic' && n !== focus) continue;
            const x = X(n), y = Y(n), r = screenR(n, k) * 0.7;
            discs.push([x - r, y - r, x + r, y + r]);
        }
        c.textAlign = 'center'; c.textBaseline = 'alphabetic'; c.lineJoin = 'round';
        let shown = 0;
        for (const n of list) {
            if (shown > 140) break;
            const x = X(n), y = Y(n);
            if (x < 0 || y < -20 || x > W || y > H) continue;
            const big = n.kind === 'topic' || n === focus, size = big ? 13 : 12;
            const font = `${big ? 600 : 450} ${size}px ${colors.font}`;
            c.direction = /^[^\p{L}]*[\u0590-\u08ff]/u.test(n.label) ? 'rtl' : 'ltr';
            c.font = font;
            const { text, width } = canvasTitle(c, n.label, n === focus ? W - 16 : Math.min(W - 16, 220));
            const r = screenR(n, k), half = width / 2;
            // Under the dot by choice; above or beside it when that is where there is room.
            const spots = [[x, y + r + 4], [x, y - r - size - 6], [x + r + 5 + half, y - size / 2 - 1], [x - r - 5 - half, y - size / 2 - 1]];
            const seat = (cx, top) => { const lx = clamp(cx, half + 6, Math.max(half + 6, W - half - 6)); return [lx, top, [lx - half - 3, top - 1, lx + half + 3, top + size + 2]]; };
            const seats = (big ? spots : spots.slice(0, 1)).map(([cx, top]) => seat(cx, top));
            let spot = seats.find(([, , box]) => !over(box, boxes) && !over(box, discs));
            // The busiest topics are named even where a neighbouring dot is in the way.
            if (!spot && (n === focus || (n.kind === 'topic' && shown < 10))) spot = seats.find(([, , box]) => !over(box, boxes)) || (n === focus && seats[0]);
            if (!spot) continue;
            boxes.push(spot[2]);
            const [lx, top] = spot;
            c.lineWidth = 3.5; c.strokeStyle = colors.halo; c.strokeText(text, lx, top + size * 0.82);
            c.fillStyle = colors.label;
            c.globalAlpha = big ? 1 : 0.86;
            c.fillText(text, lx, top + size * 0.82);
            c.globalAlpha = 1;
            shown++;
        }
    }

    // ---- selection ------------------------------------------------------------------------
    function fromHash() {
        const m = location.hash.match(/node=([^&]+)/);
        if (!m) return null;
        try { return byId.get(decodeURIComponent(m[1])); } catch { return null; }
    }

    function select(n, { history: keep = true } = {}) {
        if (n === selected) return;
        selected = n;
        hovered = null;
        if (!n && card.contains(document.activeElement)) search.focus({ preventScroll: true });
        card.hidden = !n;
        fig.classList.toggle('has-card', !!n);
        if (n) { fillCard(n); card.scrollTop = $('.kg__card-body').scrollTop = 0; }
        survey();
        // Each selection is a step in the history, so Back returns to the one before.
        if (keep) history.pushState(null, '', n ? '#node=' + encodeURIComponent(n.id).replace(/%2F/g, '/').replace(/%3A/g, ':') : location.pathname + location.search);
        relight();
    }
    function focusOn(n, opts = {}) {
        settle();
        select(n, opts);
        userMoved = false;
        frameNode(n, opts.animate !== false);
    }

    // A dot's own icon as SVG, for the card, the search and the pills.
    const SVG = 'http://www.w3.org/2000/svg';
    function iconOf(n) {
        const el = make('span', { className: 'kg__icon' }), o = icons[n.icon];
        el.setAttribute('aria-hidden', 'true');
        el.style.setProperty('--dot', `var(--kg-${n.kind})`);
        if (o) {
            const svg = document.createElementNS(SVG, 'svg'), path = document.createElementNS(SVG, 'path');
            svg.setAttribute('viewBox', `0 0 ${o.size} ${o.size}`);
            path.setAttribute('d', o.d);
            for (const [k, v] of Object.entries(o.stroke ? { fill: 'none', stroke: 'currentColor', 'stroke-width': o.stroke, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' } : { fill: 'currentColor' })) path.setAttribute(k, v);
            svg.append(path); el.append(svg);
        } else el.classList.add('kg__icon--dot');
        return el;
    }

    const enBadge = () => make('small', { lang: 'en', dir: 'ltr', textContent: 'EN', className: 'kg__en' });
    function nodeLabel(n, className = '') {
        return make('span', { className, textContent: n.label, dir: 'auto', lang: n.fallback ? 'en' : lang });
    }
    function kindLine(n, line) {
        line.replaceChildren(ONE[n.kind]);
        if (n.fallback) line.append(' ', enBadge());
        if (n.group) line.append(' · ', n.group);
        if (n.meta && (!n.group || n.kind === 'book')) line.append(' · ', make('bdi', { textContent: n.meta, lang: 'en' }));
        return line;
    }

    function nodeButton(n) {
        const b = make('button', { type: 'button', className: 'kg__link', title: n.label }, nodeLabel(n));
        if (n.fallback) b.append(enBadge());
        b.style.setProperty('--dot', 'var(--kg-' + n.kind + ')');
        b.addEventListener('click', () => {
            focusOn(n);
            $('.kg__card-open').focus();
        });
        return b;
    }

    // Loading descriptions and icons must not replace an expanded or focused list.
    function updateDetails(n) {
        $('.kg__card-disc').replaceChildren(iconOf(n));
        const desc = $('.kg__card-desc');
        desc.textContent = n.summary || detail?.desc[n.i] || '';
        desc.lang = n.summary ? lang : 'en';
        desc.hidden = !desc.textContent;
    }

    function fillCard(n) {
        kindLine(n, $('.kg__card-kind'));
        card.style.setProperty('--dot', 'var(--kg-' + n.kind + ')');
        $('.kg__card-title').replaceChildren(nodeLabel(n));
        updateDetails(n);
        const open = $('.kg__card-open');
        open.href = n.url;
        open.hreflang = n.fallback ? 'en' : lang;
        open.replaceChildren(ui[n.kind] || ui.page);
        if (n.fallback) open.append(enBadge());
        open.append(make('span', { textContent: n.kind === 'claim' ? '↗' : rtl ? '←' : '→', ariaHidden: 'true' }));

        const groups = new Map();
        for (const l of n.links) {
            const out = l.s === n, m = out ? l.t : l.s;
            const name = RELATION[l.type][out ? 0 : 1] || KIND_NAME[m.kind];
            if (!groups.has(name)) groups.set(name, []);
            groups.get(name).push(m);
        }
        const rank = (g) => { const i = GROUP_ORDER.indexOf(g); return i < 0 ? 99 : i; };
        $('.kg__card-groups').replaceChildren(...[...groups].sort((a, b) => rank(a[0]) - rank(b[0])).flatMap(([name, list]) => {
            list.sort((a, b) => b.near.size - a.near.size || a.label.localeCompare(b.label, lang));
            const FEW = 6, ul = make('ul', { className: 'kg__links' });
            const add = (part) => part.forEach((m) => ul.append(make('li', {}, nodeButton(m))));
            add(list.slice(0, list.length > FEW + 1 ? FEW : list.length));
            if (list.length > FEW + 1) {
                const more = make('button', { type: 'button', className: 'kg__link kg__link--more', textContent: ui.more.replace('{n}', list.length - FEW) });
                const li = make('li', {}, more);
                more.addEventListener('click', () => { li.remove(); add(list.slice(FEW)); ul.children[FEW].firstChild.focus({ preventScroll: true }); });
                ul.append(li);
            }
            return [make('p', { className: 'kg__card-label' }, name, ' ', make('span', { textContent: list.length })), ul];
        }));
    }
    $('.kg__card-close').addEventListener('click', () => select(null));
    addEventListener('popstate', () => {
        const n = fromHash();
        if (n) focusOn(n, { history: false }); else select(null, { history: false });
    });

    // Somewhere to begin: the themes with the most filed under them.
    function fillStarts() {
        nodes.filter((n) => n.kind === 'topic' && n.meta === 'Theme').sort((a, b) => b.near.size - a.near.size).slice(0, 5)
            .forEach((n) => starts.append(nodeButton(n)));
        starts.hidden = false;
    }

    // ---- pointer -----------------------------------------------------------------------------
    function nodeAt(px, py, reach) {
        let best = null, near = Infinity;
        for (const n of nodes) {
            if (!visible(n)) continue;
            const d = Math.hypot((n.x - cam.x) * cam.k + W / 2 - px, (n.y - cam.y) * cam.k + H / 2 - py) - screenR(n, cam.k);
            if (d < reach && d < near) { near = d; best = n; }
        }
        return best;
    }
    const pointers = new Map();
    const at = (e) => { const b = canvas.getBoundingClientRect(); return { x: e.clientX - b.left, y: e.clientY - b.top }; };
    let press = null, pinch = null;

    canvas.addEventListener('pointerdown', (e) => {
        if (!nodes.length || e.button > 0) return;
        const p = at(e);
        canvas.setPointerCapture(e.pointerId);
        pointers.set(e.pointerId, p);
        flight = glide = null;
        if (pointers.size === 2) {
            const [a, b] = [...pointers.values()];
            pinch = { d: Math.hypot(a.x - b.x, a.y - b.y), k: cam.k, mid: toWorld((a.x + b.x) / 2, (a.y + b.y) / 2) };
            press = null;
            return;
        }
        const mouse = e.pointerType === 'mouse', node = nodeAt(p.x, p.y, mouse ? 5 : 14);
        press = { ...p, cx: cam.x, cy: cam.y, node, pull: mouse && node, moved: false, trail: [] };
    });
    canvas.addEventListener('pointermove', (e) => {
        if (!nodes.length) return;
        const p = at(e);
        if (pointers.has(e.pointerId)) pointers.set(e.pointerId, p);
        if (pinch && pointers.size === 2) {
            // Both fingers stay on the ground they touched: zoom and move at once.
            const [a, b] = [...pointers.values()];
            cam.k = clamp(pinch.k * Math.hypot(a.x - b.x, a.y - b.y) / pinch.d, ...ZOOM);
            cam.x = pinch.mid[0] - ((a.x + b.x) / 2 - W / 2) / cam.k;
            cam.y = pinch.mid[1] - ((a.y + b.y) / 2 - H / 2) / cam.k;
            userMoved = true;
            redraw();
            return;
        }
        if (press) {
            const dx = p.x - press.x, dy = p.y - press.y;
            if (!press.moved && Math.hypot(dx, dy) < (e.pointerType === 'mouse' ? 4 : 8)) return;
            press.moved = true;
            canvas.classList.add('is-dragging');
            if (press.pull) {
                if (!pulled || pulled.node !== press.node) { settle(); pulled = { node: press.node }; }
                Object.assign(pulled, { tx: dx / cam.k, ty: dy / cam.k, held: true });
            } else {
                cam.x = press.cx - dx / cam.k; cam.y = press.cy - dy / cam.k;
                userMoved = true;
                press.trail.push({ ...p, t: e.timeStamp });
                if (press.trail.length > 5) press.trail.shift();
            }
            redraw();
            return;
        }
        if (e.pointerType === 'mouse') hover(nodeAt(p.x, p.y, 5));
    });
    function hover(n) {
        if (n === hovered) return;
        hovered = n;
        canvas.classList.toggle('is-on-node', !!n);
        relight();
    }
    function release(e, cancelled) {
        pointers.delete(e.pointerId);
        canvas.classList.remove('is-dragging');
        if (pinch) { if (pointers.size < 2) pinch = null; return; }
        if (!press) return;
        const was = press;
        press = null;
        if (pulled) { pulled.held = false; redraw(); return; }
        if (cancelled) return;
        if (!was.moved) { if (was.node) { if (was.node !== selected) focusOn(was.node); } else select(null); return; }
        // A flick keeps going and slows down.
        const a = was.trail[0], b = was.trail[was.trail.length - 1];
        if (!still && a && b && e.timeStamp - b.t < 60 && b.t > a.t) {
            const f = 16 / (b.t - a.t);
            glide = { vx: (b.x - a.x) * f, vy: (b.y - a.y) * f };
            redraw();
        }
    }
    canvas.addEventListener('pointerup', (e) => release(e));
    canvas.addEventListener('pointercancel', (e) => release(e, true));
    canvas.addEventListener('pointerleave', () => hover(null));
    canvas.addEventListener('dblclick', (e) => {
        const p = at(e), n = nodeAt(p.x, p.y, 5);
        if (!n) zoomAt(p.x, p.y, 1.8, true);
        else if (n === selected) location.href = n.url;
    });
    // A plain wheel scrolls the page; ⌘/Ctrl + wheel and a trackpad pinch (which arrives
    // as ctrlKey) zoom, as does any wheel in full screen.
    let hintTimer = 0;
    canvas.addEventListener('wheel', (e) => {
        if (!(e.ctrlKey || e.metaKey || isFull())) {
            fig.classList.add('kg--hint');
            clearTimeout(hintTimer);
            hintTimer = setTimeout(() => fig.classList.remove('kg--hint'), 1400);
            return;
        }
        e.preventDefault();
        if (!nodes.length) return;
        flight = null;
        const p = at(e), delta = e.deltaY * (e.deltaMode === 1 ? 16 : 1);
        zoomAt(p.x, p.y, Math.exp(-clamp(delta, -120, 120) * (e.ctrlKey && Math.abs(delta) < 40 ? 0.01 : 0.0025)), false);
    }, { passive: false });

    // ---- controls --------------------------------------------------------------------------------
    const step = (dir) => zoomAt(W / 2, H / 2, dir === 'in' ? 1.5 : 1 / 1.5, true);
    const whole = () => { userMoved = false; opening = 1; fit(true); };
    $$('[data-zoom]').forEach((b) => b.addEventListener('click', () => {
        if (!nodes.length) return;
        if (b.dataset.zoom === 'fit') whole(); else step(b.dataset.zoom);
    }));

    // Full screen: the browser's own where there is one; elsewhere (iPhone) the figure covers the page.
    const fullBtn = $('[data-fullscreen]');
    const isFull = () => document.fullscreenElement === fig || fig.classList.contains('kg--cover');
    function syncFull() {
        const on = isFull(), label = on ? ui.leave : ui.full;
        fullBtn.setAttribute('aria-pressed', String(on));
        fullBtn.setAttribute('aria-label', label);
        fullBtn.title = label;
        $('span', fullBtn).textContent = label;
        fig.classList.toggle('kg--full', on);
        document.documentElement.classList.toggle('kg-full-open', fig.classList.contains('kg--cover'));
        userMoved = false;                       // the resize that follows frames the view again
    }
    const cover = (on) => { fig.classList.toggle('kg--cover', on); syncFull(); };
    fullBtn.addEventListener('click', () => {
        if (document.fullscreenElement === fig) document.exitFullscreen();
        else if (fig.classList.contains('kg--cover')) cover(false);
        else if (fig.requestFullscreen) fig.requestFullscreen().catch(() => cover(true));
        else cover(true);
    });
    document.addEventListener('fullscreenchange', syncFull);

    document.addEventListener('keydown', (e) => {
        if (e.defaultPrevented || e.isComposing) return;
        if (e.key === 'Escape') {
            const menu = document.querySelector('.kg-tools details[open]');
            if (menu) { menu.open = false; $('summary', menu).focus(); }
            else if (strip.getAttribute('aria-expanded') === 'true') openShow(false);
            else if (selected) select(null);
            else if (fig.classList.contains('kg--cover')) cover(false);
            return;
        }
        if (e.metaKey || e.ctrlKey || e.altKey || !nodes.length || e.target.closest('input, textarea, select')) return;
        if (!isFull() && !fig.contains(document.activeElement)) return;
        if (e.key === '+' || e.key === '=') step('in');
        else if (e.key === '-') step('out');
        else if (e.key === '0') whole();
    });

    // What is shown. The strip opens its list for a resting mouse, a click, a tap or Enter.
    const show = $('.kg__show'), strip = $('.kg__show-strip'), panel = $('.kg__show-panel');
    let showTimer = 0, pinned = false;
    function openShow(on) {
        clearTimeout(showTimer);
        if (!on) { pinned = false; if (panel.contains(document.activeElement)) strip.focus({ preventScroll: true }); }
        panel.hidden = !on;
        strip.setAttribute('aria-expanded', String(on));
        if (!on && spotlight) { spotlight = null; relight(); }
    }
    strip.addEventListener('click', () => { const on = panel.hidden || !pinned; openShow(on); pinned = on; });
    show.addEventListener('pointerenter', (e) => { if (e.pointerType === 'mouse') { clearTimeout(showTimer); if (panel.hidden) showTimer = setTimeout(() => openShow(true), 90); } });
    show.addEventListener('pointerleave', (e) => { if (e.pointerType === 'mouse') { clearTimeout(showTimer); if (!pinned) showTimer = setTimeout(() => openShow(false), 260); } });
    show.addEventListener('focusout', (e) => { if (e.relatedTarget && !show.contains(e.relatedTarget)) openShow(false); });
    document.addEventListener('pointerdown', (e) => { if (!panel.hidden && !show.contains(e.target)) openShow(false); });
    $$('[data-kind]').forEach((b) => {
        const kind = b.dataset.kind;
        b.addEventListener('click', () => {
            const on = hidden.has(kind);
            if (on) hidden.delete(kind); else hidden.add(kind);
            b.setAttribute('aria-pressed', String(on));
            $(`[data-strip="${kind}"]`).classList.toggle('is-off', !on);
            spotlight = null;
            relight();
        });
        b.addEventListener('pointerenter', (e) => { if (e.pointerType === 'mouse' && !selected && !hidden.has(kind)) { spotlight = kind; relight(); } });
        b.addEventListener('pointerleave', () => { if (spotlight) { spotlight = null; relight(); } });
    });
    const everyBtn = $('[data-every-source]');
    everyBtn.addEventListener('click', () => {
        everySource = !everySource;
        everyBtn.setAttribute('aria-pressed', String(everySource));
        redraw();
    });

    // ---- search ------------------------------------------------------------------------------------
    const search = $('.kg__search-input'), results = $('.kg__results'), clear = $('.kg__search-clear');
    // Strip Latin accents and Hebrew pointing. Compose Hangul and Japanese
    // again so a typed syllable and its highlighted span stay aligned.
    const fold = (t) => t.toLowerCase().normalize('NFD')
        .replace(/[\u0300-\u036f\u0591-\u05bd\u05bf\u05c1\u05c2\u05c4\u05c5\u05c7]/g, '')
        .normalize('NFC').replace(/[’ʼʿʾ]/g, "'");
    const cjk = (q) => /[\p{Script=Han}\p{Script=Katakana}\p{Script=Hiragana}\p{Script=Hangul}]/u.test(q);
    const searchable = (q) => q.length > 1 || cjk(q);
    let hits = [], cursor = -1;
    function score(n, q) {
        const rate = (text) => {
            const words = fold(text), at = words.indexOf(q);
            if (at < 0) return 0;
            if (words === q) return 5;
            return at === 0 ? 4 : /[\s\-('":,.]/.test(words[at - 1]) ? 3 : q.length > 2 || cjk(q) ? 1 : 0;
        };
        const also = detail?.aliases[n.i] || [];
        const alias = n.label !== n.english ? rate(n.english) - 0.25 : 0;
        return Math.max(rate(n.label), alias, ...also.map((a) => rate(a) - 0.5), n.kind === 'source' || n.kind === 'book' ? rate(n.meta) - 2 : 0);
    }
    function showHits() {
        const q = fold(search.value.trim());
        results.replaceChildren(...hits.map((n, i) => {
            const name = nodeLabel(n, 'kg__hit-name'), title = fold(n.label), at = title.indexOf(q);
            if (at >= 0 && title.length === n.label.length) name.replaceChildren(n.label.slice(0, at), make('mark', { textContent: n.label.slice(at, at + q.length) }), n.label.slice(at + q.length));
            const li = make('li', { id: 'kg-hit-' + i, role: 'option' }, iconOf(n), make('span', { className: 'kg__hit' }, name, kindLine(n, make('small'))));
            li.setAttribute('aria-selected', String(i === cursor));
            li.addEventListener('pointerdown', (e) => e.preventDefault());      // keep the field's focus until the click
            li.addEventListener('click', () => pick(i));
            return li;
        }));
        const empty = !hits.length && searchable(q);
        if (empty) results.append(make('li', { className: 'kg__results-none', role: 'option', ariaDisabled: 'true', textContent: ui.empty }));
        results.hidden = !hits.length && !empty;
        search.setAttribute('aria-expanded', String(!results.hidden));
        if (cursor >= 0) {
            const hit = results.children[cursor];
            search.setAttribute('aria-activedescendant', hit.id);
            hit.scrollIntoView({ block: 'nearest' });
        } else search.removeAttribute('aria-activedescendant');
    }
    function find() {
        const q = fold(search.value.trim());
        clear.hidden = !search.value;
        cursor = -1;
        hits = !searchable(q) ? [] : nodes.map((n) => [n, score(n, q)]).filter(([, s]) => s > 0)
            .sort((a, b) => b[1] - a[1] || RANK[b[0].kind] - RANK[a[0].kind] || b[0].near.size - a[0].near.size).slice(0, 8).map(([n]) => n);
        showHits();
    }
    function closeHits() { hits = []; cursor = -1; results.hidden = true; search.setAttribute('aria-expanded', 'false'); search.removeAttribute('aria-activedescendant'); }
    function pick(i) {
        const n = hits[i];
        if (!n) return;
        closeHits();
        search.value = '';
        clear.hidden = true;
        focusOn(n);
        $('.kg__card-open').focus();
    }
    search.addEventListener('input', find);
    clear.addEventListener('pointerdown', (e) => e.preventDefault());
    clear.addEventListener('click', () => { search.value = ''; find(); search.focus(); });
    search.addEventListener('focus', () => { if (search.value) find(); });
    search.addEventListener('blur', closeHits);
    search.addEventListener('keydown', (e) => {
        if (e.isComposing) return;
        if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && hits.length) {
            e.preventDefault();
            cursor = (cursor + (e.key === 'ArrowDown' ? 1 : hits.length + (cursor < 0 ? 0 : -1))) % hits.length;
            showHits();
        } else if (e.key === 'Enter') { e.preventDefault(); pick(Math.max(cursor, 0)); } else if (e.key === 'Escape') {
            e.preventDefault();
            if (!results.hidden) closeHits(); else { search.value = ''; clear.hidden = true; search.blur(); }
        }
    });

    // ---- export -------------------------------------------------------------------------------------
    // The graph as filtered and selected now, whole, at 1600 × 1000.
    const SHEET = { W: 1600, H: 1000 };
    function sheet(c, scale) {
        const turned = upright;
        settle();
        if (turned) { upright = false; nodes.forEach(place); }
        const view = aim(extent(nodes.filter(visible)), { top: 36, right: 36, bottom: 64, left: 36 }, 0.05, 2.5, SHEET);
        paint(c, view, { ...SHEET, dpr: scale, ground: colors.ground });
        c.direction = 'ltr'; c.textAlign = 'left'; c.font = `500 13px ${colors.font}`; c.fillStyle = colors.label;
        c.globalAlpha = 0.6;
        c.fillText(`Wheel of Heaven · ${location.host}${location.pathname} · ${new Date().toISOString().slice(0, 10)} · CC0`, 28, SHEET.H - 24);
        c.globalAlpha = 1;
        if (turned) { upright = true; nodes.forEach(place); }
    }
    function save(blob, ext) {
        const a = make('a', { href: URL.createObjectURL(blob), download: `wheel-of-heaven-graph.${ext}` });
        document.body.append(a); a.click(); a.remove();
        setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    }
    /** Just enough of a 2D context to write the same drawing as SVG. */
    function recorder() {
        const out = [], esc = (s) => String(s).replace(/[&<>"]/g, (ch) => `&#${ch.charCodeAt(0)};`), f = (v) => Math.round(v * 100) / 100;
        let d = '';
        const put = (body) => out.push(body);
        const rec = {
            globalAlpha: 1, out,
            setTransform() {}, clearRect() {}, beginPath() { d = ''; },
            moveTo(x, y) { d += `M${f(x)} ${f(y)}`; }, lineTo(x, y) { d += `L${f(x)} ${f(y)}`; },
            arc(x, y, r) { d += `M${f(x - r)} ${f(y)}a${f(r)} ${f(r)} 0 1 0 ${f(2 * r)} 0a${f(r)} ${f(r)} 0 1 0 ${f(-2 * r)} 0z`; },
            fillRect(x, y, w, h) { put(`<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${rec.fillStyle}"/>`); },
            fill() { put(`<path d="${d}" fill="${rec.fillStyle}" opacity="${f(rec.globalAlpha)}"/>`); },
            stroke() { if (d) put(`<path d="${d}" fill="none" stroke="${rec.strokeStyle}" stroke-width="${f(rec.lineWidth)}" opacity="${f(rec.globalAlpha)}"/>`); },
            measureText(t) { screen.save(); screen.font = rec.font; const m = screen.measureText(t); screen.restore(); return m; },
            text(t, x, y, paintAs) {
                const [, weight, size, family] = rec.font.match(/^(\d+) ([\d.]+)px (.*)$/);
                put(`<text x="${f(x)}" y="${f(y)}" direction="${rec.direction}" font-family="${esc(family)}" font-size="${size}" font-weight="${weight}" text-anchor="${rec.textAlign === 'center' ? 'middle' : 'start'}" ${paintAs} opacity="${rec.globalAlpha}">${esc(t)}</text>`);
            },
            fillText(t, x, y) { rec.text(t, x, y, `fill="${rec.fillStyle}"`); },
            strokeText(t, x, y) { rec.text(t, x, y, `fill="none" stroke="${rec.strokeStyle}" stroke-width="${rec.lineWidth}" stroke-linejoin="round"`); },
            outline(icon, x, y, size, style) {
                const how = icon.stroke ? `fill="none" stroke="${style}" stroke-width="${icon.stroke * 1.15}" stroke-linecap="round" stroke-linejoin="round"` : `fill="${style}"`;
                put(`<path transform="translate(${f(x - size / 2)} ${f(y - size / 2)}) scale(${(size / icon.size).toFixed(4)})" d="${icon.d}" ${how}/>`);
            },
        };
        return rec;
    }
    document.querySelectorAll('[data-kg-export]').forEach((b) => b.addEventListener('click', () => {
        if (!nodes.length) return;
        if (b.dataset.kgExport === 'png') {
            const off = make('canvas', { width: SHEET.W * 2, height: SHEET.H * 2 });
            sheet(off.getContext('2d'), 2);
            off.toBlob((blob) => blob && save(blob, 'png'), 'image/png');
        } else {
            const rec = recorder();
            sheet(rec, 1);
            save(new Blob([`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${SHEET.W} ${SHEET.H}" width="${SHEET.W}" height="${SHEET.H}">${rec.out.join('\n')}</svg>\n`], { type: 'image/svg+xml' }), 'svg');
        }
        const menu = b.closest('details');
        menu.open = false;
        $('summary', menu).focus({ preventScroll: true });
    }));
    document.addEventListener('pointerdown', (e) => document.querySelectorAll('.kg-tools details[open]').forEach((d) => { if (!d.contains(e.target)) d.open = false; }));
    document.querySelectorAll('[data-copy-url]').forEach((b) => b.addEventListener('click', () => {
        if (!navigator.clipboard) return;
        const label = b.textContent;
        navigator.clipboard.writeText(b.dataset.copyUrl).then(() => { b.textContent = ui.copied; setTimeout(() => { b.textContent = label; }, 1600); });
    }));

    // A theme switch recolours everything drawn.
    new MutationObserver(() => { readColors(); if (selected) updateDetails(selected); redraw(); }).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
    // Names measured before the web font arrived are measured again.
    document.fonts?.addEventListener('loadingdone', () => { fitted.clear(); if (nodes.length) { survey(); redraw(); } });
})();
