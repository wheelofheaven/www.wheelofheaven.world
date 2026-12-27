#!/usr/bin/env node
/**
 * Lay out the knowledge graph once, at build time, for /graph/.
 *
 * Reads static/graph/graph.json (scripts/build_graph.py, which runs this at its
 * end) and writes the two files the page draws from:
 *
 *   static/graph/view.json    everything the first frame needs: nodes with their
 *                             positions and radii, links as index pairs.
 *   static/graph/detail.json  what a reader needs a moment later: descriptions,
 *                             other names (for the search) and the icon outlines.
 *
 * The browser does no layout work, so the graph opens settled, and every visitor
 * sees the same picture. Steps:
 *
 *   1. Topics alone, spread by how many pages they share: the skeleton.
 *   2. Pages, claims and sources cited twice or more settle around it.
 *   3. Overlapping dots are pushed apart.
 *   4. Anything with a single link is set around its one neighbour, and sources
 *      only one page cites around that page. Those sources are hidden until asked
 *      for, and showing them moves nothing.
 *
 * Deterministic: no randomness, so an unchanged graph gives an unchanged file.
 * No dependencies. Run: node scripts/layout_graph.mjs
 */
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => JSON.parse(readFileSync(join(ROOT, p), 'utf8'));
const graph = read('static/graph/graph.json');

const WIDE = 1.55;                      // the plane is wider than tall; the page turns it on a phone
const GOLDEN = Math.PI * (3 - Math.sqrt(5));
const RADIUS = {                        // [base, growth with √degree]
    topic: [9, 1.15], article: [5.2, 0.5], timeline: [5.6, 0.5], wiki: [4, 0.5], news: [4.2, 0.4],
    dataset: [4.8, 0.45], book: [3.8, 0.45], claim: [3.6, 0.4], source: [2, 0.35],
};
// Link rest length and strength by relation: filing and citing hold loosely,
// an entry sits close to the topic it defines.
const SPRING = {
    defines: [30, 0.7], broader: [150, 0.1], about: [85, 0.32], cites: [40, 0.35], links: [75, 0.16],
    see_also: [70, 0.2], binds: [70, 0.16], depends_on: [45, 0.25], quotes: [90, 0.1], precedes: [60, 0.5],
};
const CHARGE = { topic: 620, article: 150, timeline: 150, wiki: 125, news: 110, dataset: 120, book: 90, claim: 80, source: 45 };

const nodes = graph.nodes.map((n, i) => ({ ...n, i, nb: [], x: 0, y: 0, vx: 0, vy: 0 }));
const byId = new Map(nodes.map((n) => [n.id, n]));
const links = graph.links.map(([a, b, type]) => ({ s: byId.get(a), t: byId.get(b), type }));
for (const l of links) { l.s.nb.push(l.t); l.t.nb.push(l.s); }
const PAGE = new Set(['wiki', 'article', 'timeline', 'news', 'book', 'dataset']);
const round = (v) => Math.round(v * 10) / 10;
for (const n of nodes) {
    const [base, grow] = RADIUS[n.kind];
    n.r = base + Math.sqrt(n.nb.length) * grow;
    n.satellite = n.kind === 'source' && n.nb.filter((m) => PAGE.has(m.kind)).length < 2;
}

// ---- forces -------------------------------------------------------------------
/** Barnes–Hut repulsion: distant groups act as one body. */
function repel(list, alpha, reach) {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const n of list) { x0 = Math.min(x0, n.x); y0 = Math.min(y0, n.y); x1 = Math.max(x1, n.x); y1 = Math.max(y1, n.y); }
    const cell = (x, y, size) => ({ x, y, size, kids: null, own: [], q: 0, cx: 0, cy: 0 });
    const root = cell(x0, y0, Math.max(x1 - x0, y1 - y0) + 1);
    const add = (c, n, depth) => {
        c.q += n.charge; c.cx += n.x * n.charge; c.cy += n.y * n.charge;
        if (!c.kids && (!c.own.length || depth > 22)) { c.own.push(n); return; }
        if (!c.kids) { const held = c.own; c.own = []; c.kids = new Map(); held.forEach((m) => sink(c, m, depth)); }
        sink(c, n, depth);
    };
    const sink = (c, n, depth) => {
        const half = c.size / 2, right = n.x >= c.x + half, low = n.y >= c.y + half, key = (right ? 1 : 0) | (low ? 2 : 0);
        if (!c.kids.has(key)) c.kids.set(key, cell(c.x + (right ? half : 0), c.y + (low ? half : 0), half));
        add(c.kids.get(key), n, depth + 1);
    };
    for (const n of list) add(root, n, 0);
    const limit = reach * reach;
    const visit = (c, n) => {
        const dx = c.cx / c.q - n.x, dy = c.cy / c.q - n.y, d2 = dx * dx + dy * dy;
        if (c.kids) {
            if (c.size * c.size > 0.7 * d2) { for (const k of c.kids.values()) visit(k, n); return; }
            if (d2 < limit) { const f = (alpha * c.q) / Math.max(d2, 60); n.vx -= dx * f; n.vy -= dy * f; }
            return;
        }
        for (const m of c.own) {
            if (m === n) continue;
            let ex = m.x - n.x, ey = m.y - n.y;
            if (!ex && !ey) { ex = Math.cos(n.i) * 0.5; ey = Math.sin(n.i) * 0.5; }
            const e2 = ex * ex + ey * ey;
            if (e2 < limit) { const f = (alpha * m.charge) / Math.max(e2, 60); n.vx -= ex * f; n.vy -= ey * f; }
        }
    };
    for (const n of list) visit(root, n);
}

function settle(list, springs, { steps, reach, pull, hold = 0 }) {
    for (let step = 0, alpha = 1; step < steps; step++, alpha = Math.pow(0.002, step / steps)) {
        repel(list, alpha, reach);
        for (const { s, t, rest, k } of springs) {
            const dx = t.x - s.x, dy = t.y - s.y, d = Math.hypot(dx, dy) || 0.01;
            const f = ((d - rest) / d) * k * alpha, share = s.pullers / (s.pullers + t.pullers);   // the busier end moves less
            t.vx -= dx * f * share; t.vy -= dy * f * share;
            s.vx += dx * f * (1 - share); s.vy += dy * f * (1 - share);
        }
        for (const n of list) {
            n.vx -= (n.x * pull * alpha) / (WIDE * WIDE); n.vy -= n.y * pull * alpha * WIDE * WIDE;
            if (hold && n.home) { n.vx += (n.home.x - n.x) * hold * alpha; n.vy += (n.home.y - n.y) * hold * alpha; }
            n.vx *= 0.6; n.vy *= 0.6;
            const v = Math.hypot(n.vx, n.vy), cap = v > 30 ? 30 / v : 1;
            n.x += n.vx * cap; n.y += n.vy * cap;
        }
    }
}

/** Push overlapping discs apart until each has its own ground. */
function separate(list, gap, rounds) {
    const size = 2 * Math.max(...list.map((n) => n.r)) + gap;
    for (let round = 0; round < rounds; round++) {
        const grid = new Map();
        const key = (x, y) => x * 73856 + y;
        for (const n of list) { n.gx = Math.floor(n.x / size); n.gy = Math.floor(n.y / size); const k = key(n.gx, n.gy); if (!grid.has(k)) grid.set(k, []); grid.get(k).push(n); }
        let clashes = 0;
        for (const n of list) for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) {
            for (const m of grid.get(key(n.gx + a, n.gy + b)) || []) {
                if (m.i <= n.i) continue;
                let dx = m.x - n.x, dy = m.y - n.y, d = Math.hypot(dx, dy);
                const need = n.r + m.r + gap;
                if (d >= need) continue;
                if (d < 0.01) { dx = Math.cos(n.i * GOLDEN); dy = Math.sin(n.i * GOLDEN); d = 1; }
                const push = (need - d) / d / 2, nw = (2 * m.r) / (n.r + m.r), mw = 2 - nw;
                n.x -= dx * push * nw; n.y -= dy * push * nw; m.x += dx * push * mw; m.y += dy * push * mw;
                clashes++;
            }
        }
        if (!clashes) break;
    }
}

const spiral = (list, spacing) => list.forEach((n, i) => {
    n.x = Math.cos(i * GOLDEN) * spacing * Math.sqrt(i + 0.5) * WIDE;
    n.y = Math.sin(i * GOLDEN) * spacing * Math.sqrt(i + 0.5);
});

// ---- 1. the topic skeleton -----------------------------------------------------
const topics = nodes.filter((n) => n.kind === 'topic').sort((a, b) => b.nb.length - a.nb.length || (a.id < b.id ? -1 : 1));
const filed = new Map(topics.map((t) => [t, new Set(t.nb.filter((m) => PAGE.has(m.kind)))]));
const kin = [];
topics.forEach((a, i) => topics.slice(i + 1).forEach((b) => {
    let shared = 0;
    for (const p of filed.get(a)) if (filed.get(b).has(p)) shared++;
    const likeness = shared / Math.sqrt(filed.get(a).size * filed.get(b).size || 1);
    const under = a.nb.includes(b);
    if (likeness > 0.12 || under) kin.push({ s: a, t: b, rest: 190 - 90 * Math.min(likeness * 2, 1), k: 0.06 + likeness * 0.5 + (under ? 0.12 : 0) });
}));
topics.forEach((t) => { t.charge = 1500 + 40 * t.r; t.pullers = t.nb.length; });
spiral(topics, 80);
settle(topics, kin, { steps: 500, reach: 900, pull: 0.02 });
topics.forEach((t) => { t.home = { x: t.x, y: t.y }; });

// ---- 2. everything else around it ------------------------------------------------
for (const n of nodes) n.leaf = !n.satellite && n.kind !== 'topic' && n.nb.filter((m) => !m.satellite).length === 1;
const shown = nodes.filter((n) => !n.satellite);
const core = shown.filter((n) => !n.leaf);
const springs = links.filter((l) => core.includes(l.s) && core.includes(l.t)).map((l) => ({ s: l.s, t: l.t, rest: SPRING[l.type][0], k: SPRING[l.type][1], type: l.type }));
const pulls = new Map(core.map((n) => [n, 0]));
for (const l of springs) { pulls.set(l.s, pulls.get(l.s) + 1); pulls.set(l.t, pulls.get(l.t) + 1); }
for (const n of core) { n.pullers = pulls.get(n) || 1; n.charge = n.kind === 'topic' ? CHARGE.topic + n.nb.length * 3 : CHARGE[n.kind] * Math.min(1, 0.3 + 0.1 * n.pullers); n.vx = n.vy = 0; }
// A node with few links carries little charge, so leaves stay by their topic.
// The springs on a busy node share its pull, or forty links would drown every other force.
for (const l of springs) l.k = Math.min(l.k, (l.k * 5) / Math.min(l.s.pullers, l.t.pullers));
// Start each node among the placed ones it belongs to (topics first, then pages).
const placed = new Set(topics);
for (const pass of [0, 1, 2]) {
    for (const n of core) {
        if (placed.has(n)) continue;
        const near = n.nb.filter((m) => placed.has(m));
        if (!near.length && pass < 2) continue;
        const a = n.i * GOLDEN, out = 25 + (n.i % 9) * 5;
        n.x = near.reduce((s, m) => s + m.x, 0) / (near.length || 1) + Math.cos(a) * out;
        n.y = near.reduce((s, m) => s + m.y, 0) / (near.length || 1) + Math.sin(a) * out;
    }
    core.forEach((n) => { if (n.x || n.y) placed.add(n); });
}
settle(core, springs, { steps: 620, reach: 520, pull: 0.011, hold: 0.06 });

// ---- 3. room for every dot --------------------------------------------------------
separate(core, 5, 160);

// Centre, and keep the far edge from shrinking everything: past the radius that holds
// 97% of the nodes, distance is compressed.
const mid = (f) => { const v = core.map(f).sort((a, b) => a - b); return (v[Math.floor(v.length * 0.02)] + v[Math.floor(v.length * 0.98)]) / 2; };
const cx = mid((n) => n.x), cy = mid((n) => n.y);
const spread = (axis) => { const v = core.map((n) => n[axis]).sort((a, b) => a - b); return v[Math.floor(v.length * 0.98)] - v[Math.floor(v.length * 0.02)]; };
const stretch = Math.min(1.3, Math.max(1, (WIDE * spread('y')) / spread('x')));
core.forEach((n) => { n.x = (n.x - cx) * stretch; n.y -= cy; });
const far = core.map((n) => Math.hypot(n.x / WIDE, n.y)).sort((a, b) => a - b)[Math.floor(core.length * 0.97)];
for (const n of core) {
    const d = Math.hypot(n.x / WIDE, n.y);
    if (d > far) { const f = (far + (d - far) * 0.25) / d; n.x *= f; n.y *= f; }
}
separate(core, 4, 160);

// ---- 4. leaves, then satellites ------------------------------------------------------------------
const taken = new Map();
const CELL = 14;
const occupy = (n) => { const k = `${Math.floor(n.x / CELL)},${Math.floor(n.y / CELL)}`; if (!taken.has(k)) taken.set(k, []); taken.get(k).push(n); };
const free = (x, y, r) => {
    const span = Math.ceil((r + 26) / CELL), gx = Math.floor(x / CELL), gy = Math.floor(y / CELL);
    for (let a = -span; a <= span; a++) for (let b = -span; b <= span; b++) {
        for (const m of taken.get(`${gx + a},${gy + b}`) || []) if (Math.hypot(m.x - x, m.y - y) < m.r + r + 2) return false;
    }
    return true;
};
core.forEach(occupy);
for (const n of [...nodes.filter((m) => m.leaf), ...nodes.filter((m) => m.satellite)]) {
    const host = (n.leaf ? n.nb.find((m) => !m.satellite) : n.nb.find((m) => PAGE.has(m.kind))) || n.nb[0];
    const start = Math.atan2(host.y, host.x / WIDE);          // outwards first
    search: for (let ring = 0; ; ring++) {
        const d = host.r + n.r + (n.leaf ? 12 : 5) + ring * 5, count = Math.max(8, Math.floor((2 * Math.PI * d) / 7));
        for (let j = 0; j < count; j++) {
            const a = start + (j % 2 ? 1 : -1) * Math.ceil(j / 2) * ((2 * Math.PI) / count);
            const x = host.x + Math.cos(a) * d, y = host.y + Math.sin(a) * d;
            if (free(x, y, n.r)) { n.x = x; n.y = y; occupy(n); break search; }
        }
    }
}

// ---- icons ---------------------------------------------------------------------------
// The site's own icons (data/icons.json → theme partials) as outlines for the canvas:
// a library book carries its tradition's, an entry its category's, a topic its own.
const ICONS = join(ROOT, 'themes/meridian/templates/partials/icons');
const bindings = read('data/icons.json').bindings;
const catalog = read('data/library/catalog.json');
const tradition = new Map(catalog.books.map((b) => [b.slug, b.tradition]));
const SECTION = { article: 'articles', timeline: 'timeline', news: 'news', wiki: 'wiki', book: 'library', source: 'sources' };
function iconOf(n) {
    const slug = n.id.split('/')[2] || '';
    if (n.kind === 'topic') return bindings.topic?.[n.id.slice(6)] || 'lucide-tags';
    if (n.kind === 'book') return bindings.tradition[tradition.get(slug) ?? tradition.get(slug.replace(/-woh$/, ''))] || bindings.section.library;
    if (n.kind === 'wiki') return bindings.wiki_category[n.meta] || bindings.section.wiki;
    if (n.kind === 'claim') return 'game-scales';
    if (n.kind === 'dataset') return 'feather-archive';
    return bindings.section[SECTION[n.kind]];
}
const num = (s, name) => parseFloat((s.match(new RegExp(`\\b${name}="([^"]+)"`)) || [0, '0'])[1]);
function outline(id) {
    const file = join(ICONS, `${id}.html`);
    if (!existsSync(file)) { console.error(`  no icon partial for ${id}`); return null; }
    const svg = readFileSync(file, 'utf8').replace(/<!--[\s\S]*?-->|\{#[\s\S]*?#\}/g, '');
    const d = [];
    for (const [tag, name] of svg.matchAll(/<(path|circle|ellipse|line|rect|polyline|polygon)\b[^>]*>/g)) {
        if (name === 'path') d.push(tag.match(/\bd="([^"]+)"/)[1]);
        else if (name === 'circle' || name === 'ellipse') {
            const x = num(tag, 'cx'), y = num(tag, 'cy'), rx = num(tag, name === 'circle' ? 'r' : 'rx'), ry = num(tag, name === 'circle' ? 'r' : 'ry');
            d.push(`M${x - rx} ${y}a${rx} ${ry} 0 1 0 ${2 * rx} 0a${rx} ${ry} 0 1 0 ${-2 * rx} 0z`);
        } else if (name === 'line') d.push(`M${num(tag, 'x1')} ${num(tag, 'y1')}L${num(tag, 'x2')} ${num(tag, 'y2')}`);
        else if (name === 'rect') d.push(`M${num(tag, 'x')} ${num(tag, 'y')}h${num(tag, 'width')}v${num(tag, 'height')}h${-num(tag, 'width')}z`);
        else d.push(`M${tag.match(/\bpoints="([^"]+)"/)[1].trim()}${name === 'polygon' ? 'z' : ''}`);
    }
    const box = svg.match(/viewBox="([^"]+)"/)[1].split(/\s+/).map(Number);
    return { size: box[2], stroke: /\bstroke="currentColor"/.test(svg) ? num(svg, 'stroke-width') || 1.5 : 0, d: d.join('') };
}

// ---- write ---------------------------------------------------------------------------
const kinds = Object.keys(RADIUS), types = Object.keys(SPRING), icons = [];
const iconIndex = (id) => { let i = icons.indexOf(id); if (i < 0) i = icons.push(id) - 1; return i; };
const view = {
    kinds, types,
    // [id, kind, label, meta, claim label, x, y, r, satellite, icon]
    nodes: nodes.map((n) => [n.id, kinds.indexOf(n.kind), n.label, n.meta || '', n.claim || '', Math.round(n.x), Math.round(n.y), round(n.r), n.satellite ? 1 : 0, iconIndex(iconOf(n))]),
    links: links.flatMap((l) => [l.s.i, l.t.i, types.indexOf(l.type)]),
};
const detail = {
    desc: nodes.map((n) => n.desc || ''),
    aliases: Object.fromEntries(nodes.filter((n) => n.aliases).map((n) => [n.i, n.aliases])),
    icons: icons.map(outline),
};
// The page checks that the two files it holds belong together.
const build = createHash('sha256').update(JSON.stringify([view, detail])).digest('hex').slice(0, 12);
for (const [name, data] of [['view', view], ['detail', detail]]) {
    const body = JSON.stringify({ build, ...data }) + '\n';
    writeFileSync(join(ROOT, `static/graph/${name}.json`), body);
    console.log(`wrote static/graph/${name}.json (${Math.round(body.length / 1024)} KB)`);
}
const xs = shown.map((n) => n.x), ys = shown.map((n) => n.y);
console.log(`layout: ${shown.length} nodes at first, ${nodes.length - shown.length} single-page sources as satellites; ${Math.round(Math.max(...xs) - Math.min(...xs))} × ${Math.round(Math.max(...ys) - Math.min(...ys))}`);
