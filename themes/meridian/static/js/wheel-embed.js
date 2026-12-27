// A reading page mounts one figure when it approaches the viewport.
(function () {
    'use strict';
    const root = document.querySelector('[data-wheel-embed]');
    if (!root || !window.mountWheel || !window.IntersectionObserver || !window.ResizeObserver) return;
    const wheel = root.querySelector('.wheel');
    const mode = root.dataset.wheelEmbed;
    const observer = new IntersectionObserver(entries => {
        if (!entries.some(entry => entry.isIntersecting)) return;
        observer.disconnect();
        mount();
    }, {rootMargin:'300px'});
    observer.observe(root);

    async function mount() {
        const palette = {};
        let redraw;
        function updateTheme() {
            const style = getComputedStyle(wheel);
            for (const key of ['axis','grid','cool','warm','star']) {
                palette[key] = style.getPropertyValue('--sky-'+key).trim();
            }
            palette.light = style.getPropertyValue('--sky-light').trim() === '1';
            if (redraw) redraw();
        }
        let data;
        if (mode !== 'ages') {
            try {
                const response = await fetch(root.dataset.skyUrl);
                if (!response.ok) throw Error();
                data = await response.json();
            } catch {
                if (mode !== 'precession') return;
            }
        }
        updateTheme();
        const signs = [...wheel.querySelectorAll('.wheel__ring button')];
        const ages = [null, ...signs.map(el => ({name:el.title, href:el.dataset.href}))];
        redraw = window.mountWheel(root, Promise.resolve(data), ages, signs.length,
            window.matchMedia('(prefers-reduced-motion: reduce)'), palette);
        if (!redraw) return;
        new MutationObserver(updateTheme).observe(document.documentElement,
            {attributes:true, attributeFilter:['data-theme']});
        window.matchMedia('(prefers-color-scheme: light)').addEventListener('change', updateTheme);

        // Only collapse a static plate once its interactive companion works.
        const diagram = root.closest('article').querySelector('.diagram--hero');
        if (diagram) {
            const details = wheel.querySelector('[data-static-figure]');
            details.hidden = false;
            details.appendChild(diagram);
        }
    }
})();
