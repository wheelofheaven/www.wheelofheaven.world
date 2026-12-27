/**
 * Labels of the small graphs on wiki, article and topic pages.
 *
 * The node positions are computed at build time and shared by all languages;
 * the labels are not, and in one or the other language they ran into each
 * other or out of the frame. Here each label is measured and takes the first
 * free place: below or above its node, then beside it. One that finds none is
 * left out; hovering or focusing the node shows its name.
 */
(function () {
    const VIEW = { left: 4, top: 4, right: 476, bottom: 336 };
    const GAP = 2;

    function place(svg) {
        const labels = [...svg.querySelectorAll('.relatedness-graph__label')];
        const items = labels.map((label) => {
            const dot = label.parentNode.querySelector('.relatedness-graph__dot');
            return { label, x: +dot.getAttribute('cx'), y: +dot.getAttribute('cy'), r: +dot.getAttribute('r'), centre: label.classList.contains('relatedness-graph__label--center') };
        });
        const dots = items.map(({ x, y, r }) => ({ left: x - r, right: x + r, top: y - r, bottom: y + r }));
        const taken = [];
        const hits = (a, b) => a.left < b.right + GAP && a.right > b.left - GAP && a.top < b.bottom + GAP && a.bottom > b.top - GAP;

        // The subject first, then from the edge inwards: the outer nodes have
        // the least choice.
        const far = (i) => Math.hypot(i.x - 240, i.y - 170);
        const order = [...items].sort((a, b) => b.centre - a.centre || far(b) - far(a));
        for (const item of order) {
            const { label, x, y, r } = item;
            label.removeAttribute('visibility');
            const { width, height } = label.getBBox();
            if (!width) return false;
            const up = [x - width / 2, y - r - 3 - height];
            const down = [x - width / 2, y + r + 3];
            const spots = [
                ...(y < 170 && !item.centre ? [up, down] : [down, up]),
                [x + r + 4, y - height / 2],
                [x - r - 4 - width, y - height / 2],
            ].map(([left, top]) => {
                // Slide along the edge rather than leave the frame.
                left = Math.max(VIEW.left, Math.min(VIEW.right - width, left));
                return { left, top, right: left + width, bottom: top + height };
            });
            const own = dots[items.indexOf(item)];
            const spot = spots.find((s) => s.top >= VIEW.top && s.bottom <= VIEW.bottom &&
                !hits(own, { left: s.left + GAP, right: s.right - GAP, top: s.top + GAP, bottom: s.bottom - GAP }) &&
                !taken.some((t) => hits(s, t)) && !dots.some((d) => d !== own && hits(s, d)));
            if (!spot && !item.centre) {
                label.setAttribute('visibility', 'hidden');
                continue;
            }
            const at = spot || spots[0];
            taken.push(at);
            label.setAttribute('x', (at.left + at.right) / 2);
            // The box hangs from the baseline by the font's ascent.
            label.setAttribute('y', +label.getAttribute('y') + at.top - label.getBBox().y);
        }
        return true;
    }

    const graphs = document.querySelectorAll('.relatedness-graph__svg');
    if (!graphs.length) return;
    const run = () => graphs.forEach(place);
    // Measured once the page's typeface is there, and again when the text size
    // steps at the phone width.
    (document.fonts?.ready || Promise.resolve()).then(run);
    window.matchMedia('(max-width: 600px)').addEventListener('change', run);
})();
