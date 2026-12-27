// Compact reading options in the masthead and the chapter sheet.
(function () {
    "use strict";

    document.addEventListener("DOMContentLoaded", function () {
        const fab = document.getElementById("readerFab");
        const toggle = document.getElementById("readerFabToggle");
        const panel = document.getElementById("readerFabPanel");
        if (!fab || !toggle || !panel) return;
        toggle.disabled = false;

        const tocSheet = document.getElementById("readerFabToc");
        const tocList = document.getElementById("readerFabTocList");
        const progressEl = fab.querySelector("[data-reader-fab-progress]");

        const bookEl = document.querySelector(".library-book");
        const wikiSidebar = document.querySelector(".wiki__sidebar");
        const articleEl = document.querySelector(".article, .dispatch");
        const timelineEl = document.querySelector(".timeline-page");
        const isBookPage = !!bookEl;
        const isWikiPage = !!wikiSidebar && !isBookPage;
        const isArticlePage = !!articleEl && !isBookPage && !isWikiPage;
        const isTimelinePage = !!timelineEl && !isBookPage && !isWikiPage && !isArticlePage;

        if (isBookPage) fab.setAttribute("data-context", "book");
        else if (isWikiPage) fab.setAttribute("data-context", "wiki");
        else if (isArticlePage) fab.setAttribute("data-context", "article");
        else if (isTimelinePage) fab.setAttribute("data-context", "timeline");

        // ── Open / close ────────────────────────────────────────────
        function setExpanded(open) {
            // This figure is inside the closed mobile menu. Measure
            // the document only when the reader can see it.
            if (open && isBookPage) updateProgress();
            if (!open && panel.contains(document.activeElement)) {
                toggle.focus({ preventScroll: true });
            }
            fab.setAttribute("data-state", open ? "expanded" : "collapsed");
            toggle.setAttribute("aria-expanded", String(open));
            panel.setAttribute("aria-hidden", String(!open));
            panel.inert = !open;
        }

        toggle.addEventListener("click", function (e) {
            setExpanded(fab.getAttribute("data-state") !== "expanded");
        });

        document.addEventListener("focusin", function (e) {
            if (!fab.contains(e.target) && fab.dataset.state === "expanded") setExpanded(false);
        });
        matchMedia("(min-width: 1000px)").addEventListener("change", () => setExpanded(false));

        // Click outside collapses the panel.
        document.addEventListener("click", function (e) {
            if (fab.getAttribute("data-state") !== "expanded") return;
            if (fab.contains(e.target)) return;
            setExpanded(false);
        });

        // Esc collapses (and dismisses the TOC sheet first if open).
        document.addEventListener("keydown", function (e) {
            if (e.key !== "Escape") return;
            if (tocSheet && tocSheet.open) {
                e.preventDefault();
                closeToc();
                return;
            }
            if (fab.getAttribute("data-state") === "expanded") {
                e.preventDefault();
                setExpanded(false);
                // A tap on WebKit can leave focus on the document body.
                // Escape should always return to the reading trigger.
                toggle.focus({ preventScroll: true });
            }
        });

        // ── Reading progress ────────────────────────────────────────
        function updateProgress() {
            if (!progressEl) return;
            const doc = document.documentElement;
            const scrollTop = window.scrollY || doc.scrollTop;
            const viewport = window.innerHeight;
            const scrollable = Math.max(1, doc.scrollHeight - viewport);
            const pct = Math.min(100, Math.max(0, Math.round((scrollTop / scrollable) * 100)));
            if (progressEl.textContent !== pct + "%") progressEl.textContent = pct + "%";
        }

        if (isBookPage) {
            let ticking = false;
            function scheduleProgress() {
                if (ticking || fab.dataset.state !== "expanded") return;
                ticking = true;
                requestAnimationFrame(function () {
                    ticking = false;
                    if (fab.dataset.state === "expanded") updateProgress();
                });
            }
            window.addEventListener("scroll", scheduleProgress, { passive: true });
            window.addEventListener("resize", scheduleProgress);
        }

        // ── Theme toggle ────────────────────────────────────────────
        const themeBtn = panel.querySelector('[data-action="theme"]');
        const moonIcon = panel.querySelector('[data-theme-icon="dark"]');
        const sunIcon = panel.querySelector('[data-theme-icon="light"]');

        function syncThemeIcon() {
            const theme = document.documentElement.getAttribute("data-theme") || "dark";
            const isLight = theme === "light";
            if (moonIcon) moonIcon.hidden = isLight;
            if (sunIcon) sunIcon.hidden = !isLight;
        }
        syncThemeIcon();
        // Also follows system-driven changes made by theme-init.html.
        new MutationObserver(syncThemeIcon).observe(document.documentElement, {
            attributes: true,
            attributeFilter: ["data-theme"],
        });

        if (themeBtn) {
            themeBtn.addEventListener("click", function () {
                const current = document.documentElement.getAttribute("data-theme") || "dark";
                const next = current === "light" ? "dark" : "light";
                document.documentElement.setAttribute("data-theme", next);
                try { localStorage.setItem("theme", next); } catch (e) {}
                syncThemeIcon();
            });
        }

        // ── Listen (defers to #listenTrigger from listen-button.js) ─
        // On library-book pages the listen UI is gated on a successful
        // prerecorded-audio probe (see listen-button.js). Wait for the
        // `woh:listen-available` event before unhiding the FAB entry,
        // and skip it entirely if the probe never confirms. On other
        // pages the trigger is always available, so reveal immediately.
        const listenBtn = panel.querySelector('[data-action="listen"]');
        const listenTrigger = document.getElementById("listenTrigger");
        if (listenBtn && listenTrigger) {
            const isLibraryBook = !!document.querySelector(".library-book");
            const revealListen = function () { listenBtn.hidden = false; };
            if (!isLibraryBook) {
                revealListen();
            } else if (document.body.classList.contains("woh-audio-available")) {
                revealListen();
            } else {
                document.addEventListener("woh:listen-available", revealListen, { once: true });
            }
            listenBtn.addEventListener("click", function () {
                setExpanded(false);
                listenTrigger.click();
            });
        }

        // ── Back to top ─────────────────────────────────────────────
        const topBtn = panel.querySelector('[data-action="to-top"]');
        if (topBtn) {
            topBtn.addEventListener("click", function () {
                window.scrollTo({ top: 0, behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
                setExpanded(false);
            });
        }

        // ── Font size (book pages only) ─────────────────────────────
        // Call LibraryReader.setFontSize directly rather than dispatching
        // a click on the sidebar button — a bubbled click on an element
        // outside `.reader-fab` would trip the outside-click handler and
        // close the panel mid-tap.
        const fontSizes = ["small", "medium", "large", "x-large"];

        function currentFontSize() {
            const content = document.querySelector(".library-book__content");
            const fromDataset = content && content.dataset.fontSize;
            if (fromDataset && fontSizes.indexOf(fromDataset) >= 0) return fromDataset;
            return "medium";
        }

        function stepFontSize(delta) {
            const cur = currentFontSize();
            const idx = Math.max(0, Math.min(fontSizes.length - 1, fontSizes.indexOf(cur) + delta));
            const next = fontSizes[idx];
            if (window.LibraryReader && typeof window.LibraryReader.setFontSize === "function") {
                window.LibraryReader.setFontSize(next);
            }
        }

        const decBtn = panel.querySelector('[data-action="font-decrease"]');
        const incBtn = panel.querySelector('[data-action="font-increase"]');
        if (decBtn) decBtn.addEventListener("click", function () { stepFontSize(-1); });
        if (incBtn) incBtn.addEventListener("click", function () { stepFontSize(+1); });

        // ── Interlinear toggle (book pages only) ────────────────────
        // Both rows drive the sidebar's single interlinear state through
        // its globals: one source shows at a time, and neither by default.
        // A row appears only when the book has that layer to show, and the
        // class observer keeps the rows right however the state changes
        // (sidebar button, source menu, `o` shortcut).
        const sourceBtns = panel.querySelectorAll("[data-interlinear-source]");
        const sourceClass = {
            original: "library-book--interlinear",
            reference: "library-book--show-reference",
        };
        const sourceLayer = {
            original: ".library-book__para-original",
            reference: ".library-book__para-reference",
        };
        function syncInterlinearState() {
            sourceBtns.forEach(function (btn) {
                const on = bookEl.classList.contains(sourceClass[btn.dataset.interlinearSource]);
                btn.setAttribute("aria-pressed", on ? "true" : "false");
                btn.classList.toggle("reader-fab__option--active", on);
            });
        }
        if (sourceBtns.length && isBookPage) {
            sourceBtns.forEach(function (btn) {
                const source = btn.dataset.interlinearSource;
                btn.hidden = !document.querySelector(sourceLayer[source]);
                const name = document.querySelector('#interlinear-menu [data-source="' + source + '"]');
                const label = btn.querySelector("[data-interlinear-label]");
                if (name && label) label.textContent = name.textContent.trim();
                btn.addEventListener("click", function () {
                    if (bookEl.classList.contains(sourceClass[source])) {
                        window.toggleInterlinear();
                    } else {
                        window.selectInterlinearSource(source);
                    }
                });
            });
            new MutationObserver(syncInterlinearState).observe(bookEl, {
                attributes: true,
                attributeFilter: ["class"],
            });
            syncInterlinearState();
        }

        // ── Bookmarks shortcut ──────────────────────────────────────
        const bookmarksBtn = panel.querySelector('[data-action="bookmarks"]');
        if (bookmarksBtn) {
            bookmarksBtn.addEventListener("click", function () {
                setExpanded(false);
                if (window.LibraryStudyTools && typeof window.LibraryStudyTools.openPanel === "function") {
                    window.LibraryStudyTools.openPanel();
                } else if (window.LibraryStudyTools && typeof window.LibraryStudyTools.togglePanel === "function") {
                    window.LibraryStudyTools.togglePanel();
                }
            });
        }

        const metadataBtn = panel.querySelector('[data-action="metadata"]');
        const metadata = document.querySelector(".reading__meta, .library-book__sidebar");
        if (metadataBtn) {
            metadataBtn.hidden = !metadata;
            metadataBtn.addEventListener("click", function () {
                setExpanded(false);
                if (!metadata) return;
                if (metadata.matches("details")) metadata.open = true;
                const target = metadata.querySelector("summary") || metadata;
                if (!target.matches("summary")) target.tabIndex = -1;
                target.focus({preventScroll:true});
                target.scrollIntoView({block:"start"});
            });
        }

        // ── TOC sheet ───────────────────────────────────────────────
        // Built on first open by cloning the page's heading/chapter list,
        // so changes there flow through automatically: books
        // (.library-book__toc-list), and the heading lists of wiki
        // entries, articles and timeline ages.
        const HEADING_LINKS = ".reading__rail a[class*='__toc-link']";
        let tocBuilt = false;
        let tocOpener = null;

        const hasContents = !!document.querySelector(
            ".library-book__toc-list .library-book__toc-link, " + HEADING_LINKS
        );
        function buildToc() {
            if (tocBuilt || !tocList) return;

            if (isBookPage) {
                const source = document.querySelector(".library-book__toc-list");
                if (!source) return;
                source.querySelectorAll(".library-book__toc-item").forEach(function (item) {
                    const link = item.querySelector(".library-book__toc-link");
                    if (!link) return;
                    const num = item.querySelector(".library-book__toc-chapter-number");
                    const title = item.querySelector(".library-book__toc-chapter-title");
                    tocList.appendChild(buildTocLi({
                        href: link.getAttribute("href") || "#",
                        chapter: item.dataset.chapter || "",
                        num: num ? num.textContent.trim() : "",
                        title: title ? title.textContent.trim() : "",
                        onActivate: function (chRaw) {
                            const ch = parseInt(chRaw, 10);
                            if (!isNaN(ch) && typeof window.scrollToChapter === "function") {
                                window.scrollToChapter(ch);
                                return true;
                            }
                            return false;
                        }
                    }));
                });
            } else {
                document.querySelectorAll(HEADING_LINKS).forEach(function (link) {
                    // Depth = how many lists the link sits in, so
                    // subsections stay recognisable in the flat sheet.
                    let depth = 0;
                    for (let el = link.parentElement; el && el.tagName !== "NAV"; el = el.parentElement) {
                        if (el.tagName === "UL" || el.tagName === "OL") depth += 1;
                    }
                    tocList.appendChild(buildTocLi({
                        href: link.getAttribute("href") || "#",
                        chapter: "",
                        depth: depth,
                        num: "",
                        title: link.textContent.trim(),
                        lang: link.lang,
                        dir: link.dir,
                        onActivate: null
                    }));
                });
            }
            tocBuilt = true;
        }

        function buildTocLi(opts) {
            const li = document.createElement("li");
            li.className = "reader-fab-toc__item";

            const a = document.createElement("a");
            a.className = "reader-fab-toc__link";
            a.href = opts.href;
            if (opts.chapter) a.dataset.chapter = opts.chapter;
            if (opts.depth > 1) a.classList.add("reader-fab-toc__link--sub");

            if (opts.num) {
                const span = document.createElement("span");
                span.className = "reader-fab-toc__chapter-number";
                span.textContent = opts.num;
                a.appendChild(span);
            }
            if (opts.title) {
                const span = document.createElement("span");
                span.className = "reader-fab-toc__chapter-title";
                span.textContent = opts.title;
                if (opts.lang) span.lang = opts.lang;
                if (opts.dir) span.dir = opts.dir;
                a.appendChild(span);
            }

            a.addEventListener("click", function (e) {
                if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
                closeToc();
                if (opts.onActivate && opts.onActivate(a.dataset.chapter)) {
                    e.preventDefault();
                    return;
                }
                // Keep the native fragment jump, history and copyable URL.
                // Keyboard readers must continue from the chosen heading.
                if (a.hash) {
                    let id;
                    try { id = decodeURIComponent(a.hash.slice(1)); } catch { return; }
                    const target = document.getElementById(id);
                    if (target) {
                        if (!target.hasAttribute("tabindex")) target.tabIndex = -1;
                        target.focus({preventScroll:true});
                    }
                }
            });

            li.appendChild(a);
            return li;
        }

        function openToc(opener) {
            if (!tocSheet) return;
            buildToc();
            if (!tocList || !tocList.children.length) return;
            tocOpener = opener;
            tocSheet.showModal();
            tocSheet.classList.add("reader-fab-toc--open");
            highlightActiveTocItem();
            updateMinutesLeft();
            tocSheet.querySelector("button[data-reader-fab-toc-close]").focus({ preventScroll: true });
        }

        function closeToc() {
            tocSheet?.close();
        }

        function highlightActiveTocItem() {
            if (!tocList) return;
            const chapter = document.querySelector(".library-book__toc-item--active");
            const heading = document.querySelector(
                ".wiki__toc-link--active, .article__toc-link--active, .timeline-page__toc-link--active"
            );
            let current = null;
            tocList.querySelectorAll(".reader-fab-toc__link").forEach(function (a) {
                const on = chapter
                    ? a.dataset.chapter === chapter.dataset.chapter
                    : !!heading && a.getAttribute("href") === heading.getAttribute("href");
                a.classList.toggle("reader-fab-toc__link--active", on);
                if (on) {
                    a.setAttribute("aria-current", "location");
                    current = a;
                } else {
                    a.removeAttribute("aria-current");
                }
            });
            // Long lists open at the section being read, not at the top.
            if (current) {
                tocList.scrollTop = current.offsetTop - tocList.offsetTop - tocList.clientHeight / 3;
            }
        }

        // "12 min left", from the page's reading time and how far the
        // reader is through the text itself (not the references and
        // related cards below it).
        const leftEl = document.querySelector("[data-reader-fab-left]");
        const minutes = parseInt(fab.dataset.minutes, 10);
        const textEl = document.querySelector(
            ".article__content, .wiki__content, .timeline-page__content"
        );
        function updateMinutesLeft() {
            if (!leftEl || !minutes || !textEl || !fab.dataset.minutesLeft) return;
            const box = textEl.getBoundingClientRect();
            const read = Math.min(1, Math.max(0, (window.innerHeight * 0.5 - box.top) / Math.max(1, box.height)));
            const left = Math.ceil(minutes * (1 - read));
            leftEl.hidden = left < 1;
            leftEl.textContent = fab.dataset.minutesLeft.replace("{count}", left);
        }

        const tocBtn = panel.querySelector('[data-action="toc"]');
        if (tocBtn) {
            tocBtn.hidden = !hasContents;
            tocBtn.addEventListener("click", function () {
                setExpanded(false);
                openToc(toggle);
            });
        }

        if (tocSheet) {
            tocSheet.addEventListener("close", () => {
                tocSheet.classList.remove("reader-fab-toc--open");
                if (tocOpener && document.activeElement === document.body) tocOpener.focus({ preventScroll: true });
            });
            tocSheet.querySelectorAll("[data-reader-fab-toc-close]").forEach(function (el) {
                el.addEventListener("click", closeToc);
            });
        }
    });
})();
