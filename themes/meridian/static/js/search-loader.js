// Fetch the full search only on intent or when a site tool asks for it.
(function () {
    const url = document.querySelector('[data-search-src]').dataset.searchSrc;
    let loadPromise = null;

    // Returns a promise that settles when the bundle has run, so callers
    // other than the UI (webmcp.js) can wait for window.wohSearch.
    function loadSearchBundle() {
        if (loadPromise) return loadPromise;
        loadPromise = new Promise(function (resolve, reject) {
            const s = document.createElement("script");
            s.src = url;
            s.async = true;
            // When the bundle finishes loading, re-fire focus on the input
            // if the user is already there, so the modal opens without a
            // second click.
            s.onload = function () {
                const input = document.querySelector(".navbar__search-input");
                if (input && document.activeElement === input) {
                    input.dispatchEvent(new Event("focus"));
                    if (input.value) input.dispatchEvent(new Event("input"));
                }
                resolve();
            };
            s.onerror = function () {
                loadPromise = null;
                reject(new Error("search bundle failed to load"));
            };
            document.head.appendChild(s);
        });
        return loadPromise;
    }

    window.wohLoadSearchBundle = loadSearchBundle;

    // Opens the site search with these words already in it.
    window.wohSearchFor = function (words) {
        const field = document.querySelector(".navbar__search-input");
        const toggle = document.querySelector("[data-search-toggle]");
        if (!field || !toggle) return;
        toggle.click();
        loadSearchBundle().then(function () {
            field.value = words;
            field.dispatchEvent(new Event("input", { bubbles: true }));
        });
    };

    const input = document.querySelector(".navbar__search-input");
    if (input) {
        input.addEventListener('focus', function (event) {
            if (event.relatedTarget && !event.relatedTarget.closest('#search-modal') && !event.relatedTarget.matches('body')) {
                window.WheelOfHeaven.search.opener = event.relatedTarget;
            }
        });
        ["focus", "click", "input"].forEach(function (evt) {
            input.addEventListener(evt, loadSearchBundle, { once: false });
        });
    }

    // Global ⌘/ or Ctrl+/ chord — same as in search.js, kept here so the
    // shortcut works before the bundle has loaded.
    document.addEventListener("keydown", function (e) {
        if ((e.ctrlKey || e.metaKey) && e.key === "/" && !e.defaultPrevented &&
            !document.querySelector('dialog[open], .reading-list-panel--open, [aria-modal="true"]:not([hidden]):not([inert]):not([aria-hidden="true"])')) {
            e.preventDefault();
            input?.focus({ preventScroll: true });
            loadSearchBundle();
        }
    });

})();
