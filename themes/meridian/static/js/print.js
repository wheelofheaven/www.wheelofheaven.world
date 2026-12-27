/**
 * Pages print in the light theme, whatever the reader uses on screen.
 *
 * The dark theme printed light grey text on white paper. The theme is
 * switched for the print only and nothing is saved. Folded answers and book
 * details open for the print and close again afterwards. The layout rules are
 * in sass/components/_print.scss.
 */
(() => {
    const root = document.documentElement;
    let theme = null;
    let opened = [];

    window.addEventListener("beforeprint", () => {
        if (theme !== null) return; // some browsers fire it twice
        theme = root.getAttribute("data-theme") || "";
        root.setAttribute("data-theme", "light");
        opened = Array.from(document.querySelectorAll(
            "details:is(.faq__item, .wiki__infobox, .library-book__licensing-note):not([open])"
        ));
        opened.forEach((item) => { item.open = true; });
    });

    window.addEventListener("afterprint", () => {
        if (theme === null) return;
        if (theme) root.setAttribute("data-theme", theme);
        else root.removeAttribute("data-theme");
        theme = null;
        opened.forEach((item) => { item.open = false; });
        opened = [];
    });
})();
