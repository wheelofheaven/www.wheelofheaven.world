(() => {
    const link = document.getElementById('toTopBtn');
    if (!link) return;
    // The footer contains a normal link back to the top. Keep the
    // floating button clear of footer targets, even on short screens.
    const footer = document.getElementById('footer');
    let atFooter = false;
    const update = () => link.classList.toggle('to-top--visible', scrollY > 300 &&
        (!atFooter || document.activeElement === link));
    if (footer && 'IntersectionObserver' in window) {
        new IntersectionObserver(([entry]) => {
            atFooter = entry.isIntersecting;
            update();
        }).observe(footer);
        link.addEventListener('blur', update);
        // The observer already delivers the initial state after layout.
        addEventListener('pageshow', event => { if (event.persisted) update(); });
    } else addEventListener('pageshow', update);
    addEventListener('scroll', update, {passive:true});
    link.addEventListener('click', () => {
        document.getElementById('main-content')?.focus({preventScroll:true});
        window.scrollTo({top:0, behavior:matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth'});
    });
})();
