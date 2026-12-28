/**
 * Library edition reader. One controller owns the visible passage, the selection,
 * and both the keyboard and table-of-contents paths to the same anchors.
 */
const LibraryReader = (function () {
    'use strict';

    const FONT_SIZE = { small: '1rem', medium: '1.25rem', large: '1.42rem', 'x-large': '1.62rem' };
    const THEMES = ['auto', 'light', 'sepia', 'dark'];
    const SELECTED = 'library-book__paragraph--selected';
    const ACTIVE = 'library-book__paragraph--active';
    const L = window.wohLabel;
    const state = {
        bookSlug: '', bookCode: '', currentChapter: 1, currentParagraph: 1,
        currentAnchor: '', totalChapters: 0, isInitialized: false
    };

    let root, content, chapters, paragraphs, activeChapter, activeParagraph, selected, commentary;
    let chapterProgress, paragraphProgress, chapterLinks, editionLinks, currentRows, currentIndex;
    let stopTrackingJump, printPlace, glossary;
    let pendingSave = 0;
    let hasOriginal = false;
    let hasReference = false;
    let interlinearShown = false;
    let interlinearSource = 'original';
    const storage = window.LibraryStorage;

    function init(options = {}) {
        root = document.querySelector('.library-book');
        if (!root || state.isInitialized) return;
        content = root.querySelector('.library-book__content');
        glossary = root.querySelector('.book-glossary');
        chapters = [...content.querySelectorAll('.library-book__chapter')];
        paragraphs = [...content.querySelectorAll('.library-book__paragraph')];
        if (!chapters.length) return;
        chapterProgress = document.getElementById('chapter-progress');
        paragraphProgress = document.getElementById('paragraph-progress');
        editionLinks = document.querySelectorAll('[data-edition-link]');
        chapterLinks = new Map([...root.querySelectorAll('.library-book__toc-item')].map(
            item => [item.dataset.chapter, item]
        ));
        state.bookSlug = options.bookSlug || root.dataset.bookSlug || '';
        state.bookCode = options.bookCode || root.dataset.bookCode || '';
        state.totalChapters = chapters.length;
        state.isInitialized = true;

        placeSidebar();
        setupSettings();
        setupInterlinear();
        setupEvents();
        setPosition(chapters[0], paragraphs[0]);
        root.querySelectorAll('.library-book__reading-section, .library-book__settings')
            .forEach(control => { control.inert = false; });
        root.classList.add('library-book--enhanced');

        // Apply preferences before resolving a fragment. A saved reading
        // position must never override a link a reader followed.
        // Someone who already scrolled while the book was arriving keeps
        // that position. A different address still takes priority.
        const opening = content.querySelector('[data-arriving]');
        opening?.removeAttribute('data-arriving');
        if (location.hash && content.dataset.movedFrom === location.hash) {
            updatePosition();
            syncEditionLinks();
            holdReadingPosition();
        } else if (opening && location.hash === '#' + opening.id) {
            selectParagraph(opening.id);
            scrollToPassage(opening, 'start');
        } else if (location.hash) handleDeepLink();
        else if (storage) {
            const progress = storage.getProgress(state.bookSlug);
            if (progress) {
                const row = resolveParagraph(progress.anchor) || resolveParagraph(progress.refId)
                    || resolveParagraph(`c${progress.chapter}p${progress.paragraph}`);
                if (row && row !== paragraphs[0]) {
                    showResumeNotice(row);
                    jumpToParagraph(row);
                }
            }
        }
        if (storage) storage.addToHistory(state.bookSlug, getBookTitle(), getCurrentRef());
    }

    function placeSidebar() {
        const rail = root.querySelector('.library-book__rail');
        const sidebar = root.querySelector('.library-book__sidebar');
        const article = root.querySelector('.library-book__article');
        const contents = root.querySelector('.library-book__toc');
        if (!rail || !sidebar || !article) return;
        const small = window.matchMedia('(max-width: 999px)');
        function place() {
            // CSS already paints the right order. Match keyboard order too.
            if (small.matches) article.after(sidebar);
            else rail.append(sidebar);
        }
        place();
        small.addEventListener?.('change', () => {
            place();
            if (contents) contents.open = !small.matches;
        });
        contents?.addEventListener('click', event => {
            if (small.matches && event.target.closest('a')) contents.open = false;
        });
    }

    function setupSettings() {
        const prefs = storage?.getPreferences() || {};
        setFontSize(prefs.fontSize || 'medium', false);
        setReaderTheme(prefs.theme || 'auto', false);
        root.querySelectorAll('button[data-font-size]').forEach(button => {
            button.addEventListener('click', () => setFontSize(button.dataset.fontSize));
        });
        root.querySelectorAll('button[data-reader-theme]').forEach(button => {
            button.addEventListener('click', () => setReaderTheme(button.dataset.readerTheme));
        });
    }

    function pressed(button, active) {
        button.classList.toggle('active', active);
        button.setAttribute('aria-pressed', String(active));
    }

    function setFontSize(size, save = true) {
        if (!Object.prototype.hasOwnProperty.call(FONT_SIZE, size) || !content) return;
        function resize() {
            content.style.setProperty('--reader-font-size', FONT_SIZE[size]);
            content.dataset.fontSize = size;
        }
        if (save) keepReadingPlace(resize);
        else resize();
        root.querySelectorAll('button[data-font-size]').forEach(button => {
            pressed(button, button.dataset.fontSize === size);
        });
        if (save) storage?.setPreference('fontSize', size);
    }

    function setReaderTheme(theme, save = true) {
        if (!THEMES.includes(theme) || !root) return;
        THEMES.forEach(key => root.classList.toggle('library-book--theme-' + key, key === theme && theme !== 'auto'));
        root.dataset.readerTheme = theme;
        root.querySelectorAll('button[data-reader-theme]').forEach(button => {
            pressed(button, button.dataset.readerTheme === theme);
        });
        if (save) storage?.setPreference('theme', theme);
    }

    function setupEvents() {
        let queued = false;
        function onScroll() {
            if (printPlace || queued || document.body.classList.contains('study-note-open')) return;
            queued = true;
            requestAnimationFrame(() => {
                queued = false;
                if (printPlace || readingGlossary()) return;
                updatePosition();
                scheduleProgressSave();
            });
        }
        window.addEventListener('scroll', onScroll, { passive: true });
        window.addEventListener('resize', onScroll, { passive: true });
        window.addEventListener('hashchange', handleDeepLink);
        window.addEventListener('pagehide', saveProgress);
        // Print lays out every verse. Do not save its pagination as reading
        // progress or let its measured chapter heights move the current line.
        const paper = matchMedia('print');
        function returnToScreen() {
            if (paper.matches || !printPlace) return;
            const restore = printPlace;
            printPlace = null;
            restore();
            const y = scrollY;
            requestAnimationFrame(() => {
                if (!printPlace && scrollY === y) restore();
                onScroll();
            });
        }
        window.addEventListener('beforeprint', () => {
            if (printPlace) return;
            stopTrackingJump?.();
            printPlace = rememberReadingPlace();
            if (interlinearShown && interlinearSource === 'original') splitInterlinear(true);
        }, true);
        window.addEventListener('afterprint', () => {
            // Chrome can briefly report screen media between print passes.
            // Only the afterprint event confirms that pagination has ended.
            if (paper.matches) paper.addEventListener('change', returnToScreen, {once: true});
            else returnToScreen();
        });
        document.addEventListener('visibilitychange', () => {
            if (document.visibilityState === 'hidden') saveProgress();
        });
        document.addEventListener('keydown', onKey);
        document.addEventListener('click', onClick);
    }

    function onKey(event) {
        if (event.defaultPrevented || event.altKey || event.metaKey || event.ctrlKey ||
            event.target.isContentEditable || event.target.closest?.('input, textarea, select, [role="listbox"], dialog[open], .m-languages[open]') ||
            document.querySelector('.keyboard-shortcuts-modal--open, .search-modal--active, .study-panel[open]')) return;
        if (event.key === 'Escape') {
            const warning = event.target.closest?.('.library-book__cuneiform-badge[open]');
            if (warning) {
                warning.open = false;
                warning.querySelector('summary').focus({ preventScroll: true });
            } else if (commentary) closeCommentary(true);
            else if (selected) deselectParagraph(true);
            return;
        }
        if (event.isComposing || (event.key.length === 1 && window.wohSingleKeys === false)) return;
        if (commentary || event.target.closest?.('.library-book__para-actions')) return;
        const onNumber = event.target.closest?.('.library-book__para-num');
        if (onNumber && (event.key === 'ArrowDown' || event.key === 'ArrowUp')) {
            event.preventDefault();
            navigateParagraph(event.key === 'ArrowDown' ? 1 : -1, true);
        } else if (event.key === 'j' || event.key === 'k') {
            navigateParagraph(event.key === 'j' ? 1 : -1, true);
        } else if (event.key === 'n' || event.key === 'p') {
            const next = chapters[chapters.indexOf(activeChapter) + (event.key === 'n' ? 1 : -1)];
            if (next) scrollToChapter(next.id.slice(8));
        } else if (event.key === 'b') {
            toggleCurrentBookmark();
        } else if (event.key === 'o' || event.key === 's') {
            toggleInterlinear();
        }
    }

    function onClick(event) {
        if (event.defaultPrevented) return;
        const target = event.target;
        if (target.closest('.m-languages, [data-edition-link]')) {
            syncEditionLinks();
            return;
        }
        if (target.closest('.library-book__resume, .library-book__cuneiform-badge, [data-portrait-stack]')) return;
        const para = target.closest('.library-book__paragraph');
        const action = target.closest('[data-passage-action]')?.dataset.passageAction;
        if (para) {
            if (action === 'close-notes') closeCommentary(true);
            else if (action === 'notes') toggleCommentary(para, target.closest('button'));
            else if (action === 'listen') window.WohListen?.playFromParagraph?.(para.id);
            else if (action === 'share') shareParagraph(para);
            else if (action === 'close') deselectParagraph(true);
            else if (target.closest('.library-book__para-num')) {
                if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
                event.preventDefault();
                selectParagraph(para.id);
            } else if (!target.closest('a, button, summary, textarea, input, [role="dialog"]') &&
                       !window.getSelection()?.toString()) {
                selectParagraph(para.id);
            }
        } else if (selected && !target.closest('.library-book__toolbar, .study-panel, .study-note-dialog, .library-search-bar')) {
            deselectParagraph();
        }
    }

    function navigateParagraph(direction, focus) {
        if (!paragraphs.length) return;
        const index = selected ? paragraphs.indexOf(selected) : Math.max(0, currentIndex);
        const next = paragraphs[Math.max(0, Math.min(paragraphs.length - 1, index + direction))];
        jumpToParagraph(next);
        if (focus) next.querySelector('.library-book__para-num')?.focus({ preventScroll: true });
    }

    // A source chapter may be numbered 11, have gaps, include verse zero,
    // or restart line numbers in a new tablet column. Use the actual anchors.
    function resolveParagraph(value) {
        if (!value || typeof value !== 'string') return null;
        const anchor = document.getElementById(value)?.closest('.library-book__paragraph');
        if (anchor) return anchor;
        if (!value.includes(':')) return null;
        const exact = paragraphs.find(row => row.dataset.refId === value);
        if (exact) return exact;
        const parts = value.match(/^(.+)-(\d+):(\d+)$/);
        if (parts && [state.bookCode, root.dataset.catalogCode].includes(parts[1])) {
            return document.getElementById(`c${parts[2]}p${parts[3]}`)?.closest('.library-book__paragraph');
        }
        return null;
    }

    // After parsing, the browser can jump to the initial fragment again,
    // even after a manual scroll. Keep the visible line in place during
    // that transition only. Never rewrite a shared URL or block an input.
    function holdReadingPosition() {
        const marker = visible(activeParagraph) ? activeParagraph : null;
        const before = marker ? marker.getBoundingClientRect().top : scrollY;
        const address = location.hash;
        const controller = new AbortController();
        const { signal } = controller;
        const stop = () => controller.abort();
        function correct() {
            if (signal.aborted || address !== location.hash) return;
            const delta = marker ? marker.getBoundingClientRect().top - before : before - scrollY;
            if (Math.abs(delta) > 2) window.scrollBy({top:delta, behavior:'instant'});
        }
        for (const name of ['wheel','touchmove','pointerdown','keydown','hashchange']) {
            window.addEventListener(name, stop, {passive:true, signal});
        }
        window.addEventListener('scroll', correct, {passive:true, signal});
        window.addEventListener('load', () => { correct(); stop(); }, {once:true, signal});
        const timeout = setTimeout(stop, 1500);
        signal.addEventListener('abort', () => clearTimeout(timeout), {once:true});
    }

    // The glossary follows the final chapter in the document. Visiting a
    // term should not replace a saved verse with the last line of the book.
    function readingGlossary() {
        if (!glossary?.open) return false;
        const bounds = glossary.getBoundingClientRect();
        return bounds.top < innerHeight * .45 && bounds.bottom > 0;
    }

    function showTerm(target) {
        const source = commentary?.para;
        if (source) saveProgress();
        if (selected) deselectParagraph(false, true);
        glossary.open = true;
        if (source && target !== glossary) {
            const link = document.createElement('a');
            link.className = 'book-glossary__return';
            link.href = '#commentary-' + source.id;
            link.lang = document.documentElement.lang;
            link.dir = document.documentElement.dir || 'ltr';
            const address = document.createElement('bdi');
            address.dir = 'ltr';
            address.textContent = source.id.replace(/^c(\d+)p/, '$1:');
            link.append(glossary.dataset.returnLabel, address);
            target.querySelector('dd:last-child')?.appendChild(link);
        }
        const entry = target === glossary ? glossary.querySelector('summary') : target;
        entry.scrollIntoView({ block: 'start', behavior: 'instant' });
        entry.focus({ preventScroll: true });
        syncEditionLinks();
    }

    function handleDeepLink() {
        glossary?.querySelector('.book-glossary__return')?.remove();
        const id = safeFragment();
        if (!id) {
            if (selected) deselectParagraph(false, true);
            return;
        }
        const target = document.getElementById(id);
        if (target && glossary?.contains(target)) {
            showTerm(target);
        } else if (target?.classList.contains('library-book__chapter')) {
            scrollToChapter(id.slice(8), false);
        } else {
            const row = resolveParagraph(id);
            if (!row) return;
            jumpToParagraph(row);
            if (id.startsWith('commentary-') && commentary?.para !== row) {
                const trigger = row.querySelector('[data-passage-action="notes"]');
                if (trigger) toggleCommentary(row, trigger);
            }
        }
    }

    function jumpToParagraph(row) {
        if (!row) return;
        selectParagraph(row.id);
        scrollToPassage(row);
    }

    // A distant jump can activate several deferred chapters above the result.
    // WebKit may replace their estimated heights after scrolling. Correct only
    // that initial layout shift, never a reader's own scroll or a later jump.
    function scrollToPassage(target, block = 'center') {
        stopTrackingJump?.();
        target.scrollIntoView({ behavior: 'instant', block });
        if (!window.ResizeObserver) return;
        let y = window.scrollY;
        let top = target.getBoundingClientRect().top;
        let frame;
        const observer = new ResizeObserver(() => {
            // Scrolling can change the observed chapter heights in turn.
            // Write outside the observer's delivery cycle.
            cancelAnimationFrame(frame);
            frame = requestAnimationFrame(correct);
        });
        function correct() {
            if (y !== window.scrollY || matchMedia('print').matches ||
                !target.matches('.' + SELECTED + ', .library-book__paragraph--found, .library-book__chapter')) {
                stop();
                return;
            }
            if (Math.abs(target.getBoundingClientRect().top - top) > 1) {
                target.scrollIntoView({ behavior: 'instant', block });
                y = window.scrollY;
                top = target.getBoundingClientRect().top;
            }
        }
        function stop() {
            observer.disconnect();
            cancelAnimationFrame(frame);
            clearTimeout(timer);
            stopTrackingJump = null;
        }
        const timer = setTimeout(stop, 500);
        stopTrackingJump = stop;
        observer.observe(content);
    }

    function scrollToChapter(number, updateHash = true) {
        const chapter = document.getElementById('chapter-' + number);
        if (!chapter) return;
        if (selected) deselectParagraph(false, true);
        scrollToPassage(chapter, 'start');
        setPosition(chapter, chapter.querySelector('.library-book__paragraph'));
        if (updateHash) replaceFragment(chapter.id);
    }

    function replaceFragment(id) {
        const url = new URL(location.href);
        url.hash = id || '';
        if (url.href !== location.href) history.replaceState(history.state, '', url);
    }

    // replaceState emits no hashchange. Keep the sidebar and masthead ready
    // for a keyboard activation, middle click or copy-link at any point.
    function syncEditionLinks() {
        const term = glossary?.open && document.getElementById(safeFragment());
        const anchor = selected?.id || (term && glossary.contains(term) && visible(term) && term.id) || state.currentAnchor;
        const hash = anchor ? '#' + anchor : '';
        for (const link of editionLinks) if (link.hash !== hash) link.hash = hash;
    }

    function selectParagraph(id) {
        const para = resolveParagraph(id);
        if (!para || para === selected) return;
        if (selected) deselectParagraph(false, true);
        selected = para;
        fillParagraphActions(para);
        para.classList.add(SELECTED);
        para.querySelector('.library-book__para-num')?.setAttribute('aria-current', 'location');
        replaceFragment(para.id);
        const chapter = para.closest('.library-book__chapter');
        chapter.setAttribute('data-selection', '');
        setPosition(chapter, para);
        syncEditionLinks();
        scheduleProgressSave();
    }

    function deselectParagraph(restoreFocus = false, preserveHash = false) {
        if (!selected) return;
        closeCommentary();
        const number = selected.querySelector('.library-book__para-num');
        if (restoreFocus) number?.focus({ preventScroll: true });
        number?.removeAttribute('aria-current');
        selected.closest('.library-book__chapter')?.removeAttribute('data-selection');
        selected.classList.remove(SELECTED);
        if (!preserveHash && resolveParagraph(safeFragment()) === selected) replaceFragment('');
        selected = null;
        syncEditionLinks();
    }

    function safeFragment() {
        try { return decodeURIComponent(location.hash.slice(1)); } catch (_) { return ''; }
    }

    function toggleCommentary(para, trigger) {
        const panel = para.querySelector('.library-book__commentary-popover');
        if (!panel) return;
        if (commentary?.panel === panel) { closeCommentary(true); return; }
        closeCommentary();
        selectParagraph(para.id);
        commentary = { panel, para, trigger };
        if (!panel.querySelector('[data-passage-action="close-notes"]')) {
            const header = document.getElementById('library-note-header').content.cloneNode(true);
            header.querySelector('.library-book__commentary-popover-ref').textContent =
                para.querySelector('.library-book__para-num').getAttribute('aria-label');
            panel.prepend(header);
        }
        para.classList.add('library-book__paragraph--commentary-open');
        panel.classList.add('is-open');
        para.querySelectorAll('[data-passage-action="notes"]').forEach(button => button.setAttribute('aria-expanded', 'true'));
        panel.querySelector('[data-passage-action="close-notes"]')?.focus();
    }

    function closeCommentary(restoreFocus = false) {
        if (!commentary) return;
        const {panel, para, trigger} = commentary;
        commentary = null;
        para.classList.remove('library-book__paragraph--commentary-open');
        panel.classList.remove('is-open');
        para.querySelectorAll('[data-passage-action="notes"]').forEach(button => button.setAttribute('aria-expanded', 'false'));
        if (restoreFocus) trigger?.focus({ preventScroll: true });
    }

    function toggleCurrentBookmark() {
        if (!selected && activeParagraph) selectParagraph(activeParagraph.id);
        selected?.querySelector('.study-tools__btn--bookmark')?.click();
    }

    // Probe a logarithmic number of rows, once per frame. Scrolling used
    // to measure every line of every chapter and restyle them twice.
    function rowAt(rows, y) {
        let low = 0, high = rows.length;
        while (low < high) {
            const middle = (low + high) >>> 1;
            if (rows[middle].getBoundingClientRect().top <= y) low = middle + 1;
            else high = middle;
        }
        return rows[Math.max(0, low - 1)];
    }

    function visible(node) {
        if (!node) return false;
        const rect = node.getBoundingClientRect();
        return rect.bottom > 0 && rect.top < innerHeight;
    }

    // Looking inside an offscreen chapter would force layout of its entire
    // text. Search the uncontained section boxes first, then just one chapter.
    function rowInChapter(chapter, line) {
        if (!chapter) return null;
        const rows = chapter === activeChapter ? currentRows : chapter.querySelectorAll('.library-book__paragraph');
        if (!rows.length) return null;
        const bounds = chapter.getBoundingClientRect();
        if (bounds.top > line) return rows[0];
        if (bounds.bottom < line) return rows[rows.length - 1];
        return rowAt(rows, line);
    }

    function updatePosition() {
        if (document.body.classList.contains('study-note-open')) return;
        if (selected && visible(selected)) {
            setPosition(selected.closest('.library-book__chapter'), selected);
            return;
        }
        const line = Math.max(100, innerHeight * .34);
        const chapter = rowAt(chapters, line);
        setPosition(chapter, rowInChapter(chapter, line));
    }

    function setPosition(chapter, row) {
        if (!chapter || (chapter === activeChapter && row === activeParagraph)) return;
        if (chapter !== activeChapter) {
            const previous = chapterLinks.get(String(state.currentChapter));
            previous?.classList.remove('library-book__toc-item--active');
            previous?.querySelector('a')?.removeAttribute('aria-current');
            activeChapter = chapter;
            currentRows = [...chapter.querySelectorAll('.library-book__paragraph')];
            state.currentChapter = Number(chapter.id.slice(8));
            const item = chapterLinks.get(String(state.currentChapter));
            item?.classList.add('library-book__toc-item--active');
            item?.querySelector('a')?.setAttribute('aria-current', 'location');
            if (chapterProgress) chapterProgress.textContent = chapter.dataset.chapterLabel ||
                L('Chapter {n}', state.currentChapter);
        }
        activeParagraph?.classList.remove(ACTIVE);
        const previousNumber = activeParagraph?.querySelector('.library-book__para-num');
        if (previousNumber) previousNumber.tabIndex = -1;
        activeParagraph = row;
        state.currentAnchor = row?.id || '';
        if (!selected) syncEditionLinks();
        currentIndex = row ? paragraphs.indexOf(row) : -1;
        const position = currentRows.indexOf(row) + 1;
        const numeric = state.currentAnchor.match(/^c\d+p(\d+)$/);
        state.currentParagraph = numeric ? Number(numeric[1]) : position;
        if (row) {
            row.classList.add(ACTIVE);
            const link = row.querySelector('.library-book__para-num');
            if (link) link.tabIndex = 0;
        }
        if (paragraphProgress) paragraphProgress.textContent = row ? `¶ ${position} / ${currentRows.length}` : '';
    }

    function rememberReadingPlace() {
        const line = innerHeight * .34;
        const here = visible(selected) ? selected : rowInChapter(rowAt(chapters, line), line);
        const before = here?.getBoundingClientRect();
        if (!before || (here !== selected && (before.top > line || before.bottom < 0))) return () => {};
        return () => {
            const moved = here.getBoundingClientRect().top - before.top;
            if (Math.abs(moved) > 1) window.scrollBy({ top: moved, behavior: 'instant' });
        };
    }

    function keepReadingPlace(change) {
        const restore = rememberReadingPlace();
        change();
        restore();
    }

    function getCurrentRef() {
        return activeParagraph?.dataset.refId || state.currentAnchor ||
            `${state.bookCode}-${state.currentChapter}:${state.currentParagraph}`;
    }

    function getBookTitle() {
        return root?.querySelector('.library-book__title')?.textContent.trim() || root?.dataset.bookTitle || state.bookSlug;
    }

    function scheduleProgressSave() {
        if (!storage) return;
        clearTimeout(pendingSave);
        pendingSave = setTimeout(saveProgress, 900);
    }

    function saveProgress() {
        if (printPlace || !pendingSave || !storage || document.body.classList.contains('study-note-open')) return;
        clearTimeout(pendingSave);
        pendingSave = 0;
        if (!storage.getPreferences().autoSaveProgress || !activeParagraph) return;
        const refId = getCurrentRef();
        const bookTitle = getBookTitle();
        storage.updateProgress(state.bookSlug, {
            chapter: state.currentChapter,
            paragraph: state.currentParagraph,
            anchor: state.currentAnchor,
            refId, bookTitle, scrollPosition: scrollY,
            lang: document.documentElement.lang || 'en',
            langs: [...document.querySelectorAll('link[rel="alternate"][hreflang]')].map(link => link.hreflang)
        });
        storage.addToHistory(state.bookSlug, bookTitle, refId);
    }

    // Connections insert counts inline. They and the UI controls never
    // belong in a quote, a bookmark preview or an exported note.
    function quoteText(para) {
        const line = para?.querySelector('.library-book__para-translation') ||
            para?.querySelector('.library-book__para-original');
        if (!line) return '';
        const copy = line.cloneNode(true);
        copy.querySelectorAll('button, .library-book__cite, .library-book__cuneiform-badge')
            .forEach(node => node.remove());
        return copy.textContent.replace(/\s+/g, ' ').trim();
    }

    function shareParagraph(para) {
        const quote = quoteText(para);
        if (!quote) return;
        const title = getBookTitle();
        const ref = para.dataset.refId || para.id;
        const url = new URL(location.origin + location.pathname);
        url.hash = para.id;
        const text = `“${quote}”\n\n— ${title} · ${ref}`;
        const copy = () => copyToClipboard(text + '\n' + url.href);
        if (navigator.share && window.isSecureContext) {
            navigator.share({ title: title + ' · ' + ref, text, url: url.href }).catch(error => {
                if (error.name !== 'AbortError') copy();
            });
        } else copy();
    }

    const INTERLINEAR_SOURCE_KEY = 'library-book:interlinear-source';
    const INTERLINEAR_SHOWN_KEY = 'library-book:interlinear-shown';

    function persistInterlinearPrefs() {
        try {
            if (hasOriginal && hasReference) localStorage.setItem(INTERLINEAR_SOURCE_KEY, interlinearSource);
            localStorage.setItem(INTERLINEAR_SHOWN_KEY, interlinearShown ? '1' : '0');
        } catch (_) {}
    }

    function setViewMode(mode, save = true) {
        if (!hasOriginal && !hasReference) return;
        const enabled = ['interlinear', 'side-by-side', 'original'].includes(mode);
        interlinearShown = enabled;
        if (save) {
            keepReadingPlace(applyInterlinearState);
            persistInterlinearPrefs();
        } else applyInterlinearState();
    }

    function toggleInterlinear() {
        setViewMode(interlinearShown ? 'translation' : 'interlinear');
    }

    // The raw text and transliteration are always present. Construct the
    // word columns only when a reader requests the original script.
    let interlinearSplit = false;
    let nearbyRows;
    function splitInterlinear(all = false) {
        if (interlinearSplit && !all) return;
        interlinearSplit = true;
        const rows = root.querySelectorAll('.library-book__interlinear-row[data-pairs]');
        if (all) nearbyRows?.disconnect();
        if (all || rows.length < 150 || !('IntersectionObserver' in window)) {
            rows.forEach(splitRow);
            return;
        }
        // Keep long books light. There is no need to build tens of thousands
        // of word pairs for a single chapter in view. The two unsplit lines
        // remain valid, searchable text while their columns are off-screen.
        nearbyRows = new IntersectionObserver(entries => {
            for (const entry of entries) {
                if (!entry.isIntersecting) continue;
                nearbyRows.unobserve(entry.target);
                splitRow(entry.target);
            }
        }, {rootMargin: '120% 0px'});
        rows.forEach(row => nearbyRows.observe(row));
    }

    function splitRow(row) {
        if (!row.hasAttribute('data-pairs')) return;
        const [top, below] = row.children;
        const ugaritic = row.dataset.pairs === 'uga';
        const words = top.textContent.split(ugaritic ? '𐎟' : ' ');
        const translit = (ugaritic ? below.textContent.replaceAll(' . ', ' ') : below.textContent).split(' ');
        // A damaged tablet can preserve one run of signs and several
        // transcribed words. Pairing by position in that case both implies
        // a false alignment and silently drops the remaining transcription.
        if (words.length !== translit.length) {
            row.removeAttribute('data-pairs');
            row.setAttribute('data-whole-line', '');
            return;
        }
        const columns = document.createDocumentFragment();
        words.forEach((word, i) => {
            const column = document.createElement('span');
            column.className = 'library-book__interlinear-word';
            const sign = top.cloneNode(false);
            sign.textContent = word;
            // An empty slot is a gap in the tablet, drawn as a dot.
            if (!word && /-(Xsux|Ugar)$/.test(top.lang)) sign.setAttribute('aria-hidden', 'true');
            const reading = below.cloneNode(false);
            reading.textContent = translit[i] || '';
            column.append(sign, reading);
            columns.append(column, ' ');
        });
        top.remove();
        below.remove();
        row.prepend(columns);
        row.removeAttribute('data-pairs');
    }

    function applyInterlinearState() {
        if (interlinearShown && interlinearSource === 'original') splitInterlinear();
        if (root) {
            root.classList.toggle('library-book--interlinear',     interlinearShown && interlinearSource === 'original');
            root.classList.toggle('library-book--show-reference',  interlinearShown && interlinearSource === 'reference');
        }

        const mainBtn = document.getElementById('interlinear-toggle');
        if (mainBtn) {
            mainBtn.classList.toggle('library-book__btn--active', interlinearShown);
            mainBtn.setAttribute('aria-pressed', interlinearShown ? 'true' : 'false');
        }
        const caretBtn = document.getElementById('interlinear-menu-toggle');
        if (caretBtn) {
            caretBtn.classList.toggle('library-book__btn--active', interlinearShown);
        }
        const menu = document.getElementById('interlinear-menu');
        if (menu) {
            menu.querySelectorAll('[role="option"]').forEach(opt => {
                const isSelected = opt.dataset.source === interlinearSource;
                opt.setAttribute('aria-selected', isSelected ? 'true' : 'false');
            });
        }
    }

    function selectInterlinearSource(source) {
        if (source !== 'original' && source !== 'reference') return;
        interlinearSource = source;
        // Selecting from the menu both picks the source AND shows it; that
        // matches the user's intent ("show me this one") and saves a
        // second click. Re-selecting the already-active source while it's
        // shown is a no-op.
        interlinearShown = true;
        keepReadingPlace(applyInterlinearState);
        persistInterlinearPrefs();
        closeInterlinearMenu({ returnFocus: true });
    }

    function openInterlinearMenu() {
        const menu = document.getElementById('interlinear-menu');
        const caret = document.getElementById('interlinear-menu-toggle');
        if (!menu || !caret) return;
        menu.hidden = false;
        caret.setAttribute('aria-expanded', 'true');
        // Focus the currently-selected option so arrow keys feel natural.
        const selected = menu.querySelector(`[role="option"][data-source="${interlinearSource}"]`)
                      || menu.querySelector('[role="option"]');
        if (selected) selected.focus();
    }

    function closeInterlinearMenu(opts) {
        const menu = document.getElementById('interlinear-menu');
        const caret = document.getElementById('interlinear-menu-toggle');
        if (!menu || !caret) return;
        if (menu.hidden) return;
        menu.hidden = true;
        caret.setAttribute('aria-expanded', 'false');
        if (opts && opts.returnFocus) caret.focus();
    }

    function toggleInterlinearMenu(event) {
        if (event) event.stopPropagation();
        const menu = document.getElementById('interlinear-menu');
        if (!menu) return;
        if (menu.hidden) openInterlinearMenu();
        else closeInterlinearMenu();
    }

    function setupInterlinear() {
        const button = document.getElementById('interlinear-toggle');
        const menu = document.getElementById('interlinear-menu');
        const caret = document.getElementById('interlinear-menu-toggle');
        if (!button) return;
        hasOriginal = !!content.querySelector('.library-book__para-original');
        hasReference = !!content.querySelector('.library-book__para-reference');
        if (!hasOriginal && !hasReference) {
            button.parentElement.hidden = true;
            return;
        }
        try {
            if (localStorage.getItem(INTERLINEAR_SOURCE_KEY) === 'reference' && hasReference) interlinearSource = 'reference';
            interlinearShown = localStorage.getItem(INTERLINEAR_SHOWN_KEY) === '1';
        } catch (_) {}
        if (!hasOriginal) interlinearSource = 'reference';
        applyInterlinearState();
        button.addEventListener('click', toggleInterlinear);
        if (!menu || !caret || !hasOriginal || !hasReference) {
            if (caret) caret.hidden = true;
            return;
        }
        caret.addEventListener('click', toggleInterlinearMenu);
        menu.addEventListener('focusout', event => {
            if (event.relatedTarget && !menu.parentElement.contains(event.relatedTarget)) closeInterlinearMenu();
        });
        // Option clicks select the source and close the menu.
        menu.addEventListener('click', function (e) {
            const opt = e.target.closest('[role="option"]');
            if (!opt) return;
            selectInterlinearSource(opt.dataset.source);
        });

        // Keyboard nav within the listbox: ↑/↓ moves focus, Enter/Space
        // selects, Esc closes and returns focus to the caret. Home/End
        // jump to the ends.
        menu.addEventListener('keydown', function (e) {
            const opts = Array.from(menu.querySelectorAll('[role="option"]'));
            if (!opts.length) return;
            const currentIdx = opts.indexOf(document.activeElement);
            let nextIdx = currentIdx;
            switch (e.key) {
                case 'ArrowDown': nextIdx = currentIdx < 0 ? 0 : Math.min(currentIdx + 1, opts.length - 1); e.preventDefault(); break;
                case 'ArrowUp':   nextIdx = currentIdx < 0 ? opts.length - 1 : Math.max(currentIdx - 1, 0); e.preventDefault(); break;
                case 'Home':      nextIdx = 0; e.preventDefault(); break;
                case 'End':       nextIdx = opts.length - 1; e.preventDefault(); break;
                case 'Enter':
                case ' ':
                    if (currentIdx >= 0) { selectInterlinearSource(opts[currentIdx].dataset.source); e.preventDefault(); }
                    return;
                case 'Escape':
                    closeInterlinearMenu({ returnFocus: true });
                    e.preventDefault();
                    return;
                default: return;
            }
            if (nextIdx !== currentIdx && opts[nextIdx]) opts[nextIdx].focus();
        });

        // Click anywhere outside the control closes the menu.
        document.addEventListener('click', function (e) {
            if (menu.hidden) return;
            const wrapper = e.target.closest('.library-book__interlinear');
            if (!wrapper) closeInterlinearMenu();
        });
    }

    function fillParagraphActions(paragraph) {
        if (!paragraph || paragraph.querySelector('.library-book__para-actions')) return;
        const actions = document.createElement('div');
        actions.className = 'library-book__para-actions';
        actions.append(document.getElementById('library-para-actions').content.cloneNode(true));
        paragraph.querySelector('.library-book__para-content').after(actions);
        const notes = actions.querySelector('.library-book__para-commentary-btn');
        const primary = paragraph.querySelector('.library-book__commentary-link');
        if (primary) {
            for (const key of ['aria-controls', 'aria-haspopup', 'aria-label']) {
                notes.setAttribute(key, primary.getAttribute(key));
            }
        } else notes.remove();
        document.dispatchEvent(new CustomEvent('woh:para-actions', { detail: paragraph }));
    }

    async function copyToClipboard(text) {
        const button = root.querySelector('[data-book-json]');
        try {
            if (navigator.clipboard?.writeText) {
                await navigator.clipboard.writeText(text);
            } else {
                const field = document.createElement('textarea');
                field.value = text;
                field.readOnly = true;
                field.style.cssText = 'position:fixed;inset:0;opacity:0';
                const focus = document.activeElement;
                document.body.append(field);
                try {
                    field.select();
                    if (!document.execCommand('copy')) throw new Error('Clipboard unavailable');
                } finally {
                    field.remove();
                    focus?.focus({ preventScroll: true });
                }
            }
            if (button) showToast(button.dataset.ok);
        } catch (_) {
            if (button) showToast(button.dataset.error);
        }
    }

    // The return action stays beside the resumed paragraph, without
    // covering any text or taking focus from the browser on page load.
    function showResumeNotice(row) {
        const template = document.getElementById('library-resume');
        if (!template) return;
        const notice = template.content.firstElementChild.cloneNode(true);
        const block = row.closest('.library-book__reading-paragraph') || row;
        block.before(notice);
        notice.querySelector('[data-restart]').addEventListener('click', () => {
            notice.remove();
            deselectParagraph();
            clearTimeout(pendingSave);
            pendingSave = 0;
            storage?.clearProgress(state.bookSlug);
            setPosition(chapters[0], paragraphs[0]);
            root.querySelector('.library-book__title')?.focus({ preventScroll: true });
            window.scrollTo({ top: 0, behavior: 'instant' });
        });
        notice.querySelector('[data-dismiss]').addEventListener('click', () => {
            notice.remove();
            row.querySelector('.library-book__para-num')?.focus({ preventScroll: true });
        });
    }

    function showToast(message, duration = 2000) {
        const existing = document.querySelector('.library-reader__toast');
        if (existing) existing.remove();

        const toast = document.createElement('div');
        toast.className = 'library-reader__toast';
        toast.setAttribute('role', 'status');
        toast.textContent = message;
        document.body.appendChild(toast);

        setTimeout(() => toast.classList.add('library-reader__toast--visible'), 10);
        setTimeout(() => {
            toast.classList.remove('library-reader__toast--visible');
            setTimeout(() => toast.remove(), 300);
        }, duration);
    }

    return {
        init, setFontSize, setReaderTheme, setViewMode, cycleViewMode: toggleInterlinear,
        selectParagraph, deselectParagraph, jumpToParagraph, scrollToPassage, scrollToChapter, toggleCurrentBookmark,
        fillParagraphActions, toggleInterlinear, selectInterlinearSource, splitInterlinear, showToast, getCurrentRef, quoteText,
        getState: () => ({ ...state })
    };
})();

window.LibraryReader = LibraryReader;
// Public hooks used by search, notes, the connections panel and mobile controls.
for (const name of ['selectParagraph', 'deselectParagraph', 'scrollToChapter', 'fillParagraphActions', 'toggleInterlinear', 'selectInterlinearSource', 'splitInterlinear']) {
    window[name] = LibraryReader[name];
}
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => LibraryReader.init());
else LibraryReader.init();
