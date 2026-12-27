// A local poster carries the first paint. The film is decorative and silent.
// Respect explicit playback intent even when the system requests less motion.
(() => {
    // Some engines do not reveal a fragment inside a closed disclosure.
    function revealIntroduction() {
        if (!/^#section-[2-69]$/.test(location.hash)) return;
        const passage = document.getElementById(location.hash.slice(1));
        const brief = passage?.closest('details.front__brief');
        if (!brief || brief.open) return;
        brief.open = true;
        passage.scrollIntoView({block:'start', behavior:'instant'});
    }
    revealIntroduction();
    addEventListener('hashchange', revealIntroduction);
    const sky = document.querySelector('[data-sky]');
    const video = sky.querySelector('video');
    const control = sky.querySelector('[data-play]');
    const reduce = matchMedia('(prefers-reduced-motion: reduce)');
    const automatic = () => !reduce.matches && !navigator.connection?.saveData &&
        !['slow-2g', '2g'].includes(navigator.connection?.effectiveType);
    let desired = automatic(), visible = false, ready = false, pending = false;
    let pausedByReader = false, allowAutomatic = desired;
    if (!video.canPlayType('video/webm')) return;
    function reflect() {
        if (video.hidden) return;
        const playing = !video.paused;
        control.setAttribute('aria-label', playing ? control.dataset.pause : control.dataset.play);
        control.dataset.playing = String(playing);
        control.hidden = false;
    }
    function update() {
        if (video.hidden) return;
        if (desired && visible && ready && !document.hidden) {
            if (!video.hasAttribute('src')) video.src = video.dataset.film;
            video.muted = true;
            video.playbackRate = 0.5;
            video.play().catch(reflect);
        } else {
            video.pause();
        }
        reflect();
    }
    function crop() {
        pending = false;
        const y = Math.max(0, scrollY);
        const height = Math.max(1, sky.getBoundingClientRect().top + y);
        const t = reduce.matches ? 0 : Math.min(1, y / height);
        sky.style.setProperty('--reveal', (t * t * (3 - 2 * t)).toFixed(4));
    }
    function frame() {
        if (!pending && visible) {
            pending = true;
            requestAnimationFrame(crop);
        }
    }
    control.addEventListener('click', () => {
        desired = video.paused;
        pausedByReader = !desired;
        ready = true;
        visible = true;
        update();
    });
    video.addEventListener('playing', () => { video.classList.add('is-ready'); reflect(); });
    video.addEventListener('pause', reflect);
    video.addEventListener('error', () => {
        // A rejected play() and late visibility callbacks may run after
        // the error. Keep the local still and leave a useful focus target.
        if (document.activeElement === control) {
            sky.querySelector('.front__actions a:last-child')?.focus({preventScroll: true});
        }
        video.hidden = true;
        control.hidden = true;
        video.pause();
    });
    document.addEventListener('visibilitychange', update);
    function preferenceChanged() {
        allowAutomatic = automatic();
        desired = !pausedByReader && allowAutomatic;
        update();
        frame();
    }
    reduce.addEventListener('change', preferenceChanged);
    navigator.connection?.addEventListener?.('change', () => {
        // Ignore ordinary fluctuations in estimated connection speed.
        if (automatic() !== allowAutomatic) preferenceChanged();
    });
    if ('IntersectionObserver' in window) {
        new IntersectionObserver(([entry]) => {
            visible = entry.isIntersecting;
            update();
            frame();
        }).observe(sky);
    } else visible = true;
    addEventListener('scroll', frame, {passive: true});
    addEventListener('resize', frame);
    reflect();
    // Start the optional movie after the first layout, never in competition
    // with the still, typefaces or navigation code.
    addEventListener('load', () => {
        const start = () => { ready = true; update(); };
        if ('requestIdleCallback' in window) requestIdleCallback(start, {timeout: 1500});
        else requestAnimationFrame(start);
    }, {once: true});
})();
