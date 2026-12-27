/**
 * Library Study Tools - Bookmarks, Highlights, and Notes
 *
 * Features:
 * - Bookmark paragraphs with optional notes
 * - Highlight text with colors
 * - Add notes to paragraphs
 * - Study panel showing all annotations
 * - Export/import study data
 *
 * Requires: library-storage.js
 */

const LibraryStudyTools = (function() {
    'use strict';

    const L = window.wohLabel; // library-labels.js

    // Configuration
    const CONFIG = {
        highlightColors: [
            { id: 'yellow', name: 'Yellow', color: '#fef08a' },
            { id: 'green', name: 'Green', color: '#bbf7d0' },
            { id: 'blue', name: 'Blue', color: '#bfdbfe' },
            { id: 'pink', name: 'Pink', color: '#fbcfe8' }
        ]
    };

    // State
    let state = {
        bookSlug: null,
        bookCode: null,
        bookTitle: '',
        isInitialized: false,
        isPanelOpen: false
    };

    // DOM elements cache
    let elements = {};

    /**
     * Initialize study tools
     */
    function init(options = {}) {
        if (state.isInitialized) return;

        const bookContainer = document.querySelector('.library-book');
        if (!bookContainer || !window.LibraryStorage) {
            console.log('[LibraryStudyTools] Not on a book page or storage unavailable');
            return;
        }

        state.bookSlug = options.bookSlug || bookContainer.dataset.bookSlug || getBookSlugFromUrl();
        state.bookCode = options.bookCode || bookContainer.dataset.bookCode || '';
        state.bookTitle = options.bookTitle
            || bookContainer.dataset.bookTitle
            || document.getElementById('book-title')?.textContent?.trim()
            || '';

        // Create study tools UI
        createStudyToolsUI();

        // Cache DOM elements
        cacheElements();

        // Set up event listeners
        setupEventListeners();

        // Render existing annotations
        renderExistingAnnotations();

        state.isInitialized = true;
    }

    function paragraphByRef(refId) {
        const exact = document.querySelector(`.library-book__paragraph[data-ref-id="${cssEscape(refId)}"]`);
        if (exact) return exact;
        const direct = document.getElementById(refId)?.closest('.library-book__paragraph');
        if (direct) return direct;
        const {chapter, paragraph} = window.LibraryStorage.parseRefId(refId);
        if (chapter == null || paragraph == null) return null;
        return document.getElementById(`c${chapter}p${paragraph}`)?.closest('.library-book__paragraph');
    }

    /**
     * Collect the displayable passage text and structural numbers for a
     * given refId from the live DOM. Returns null if the paragraph is
     * not on this page (i.e. the user is in a different book). Trims
     * whitespace and collapses internal runs so the quote round-trips
     * cleanly into Markdown and JSON.
     */
    function captureParagraphMeta(refId) {
        const para = paragraphByRef(refId);
        if (!para) return null;

        const quote = window.LibraryReader.quoteText(para);

        const parsed = window.LibraryStorage.parseRefId(refId);
        const address = para.id.match(/^c(\d+)p(\d+)?/);
        return {
            quote,
            anchor: para.id,
            chapter: address ? Number(address[1]) : parsed.chapter,
            paragraph: address?.[2] ? Number(address[2]) : parsed.paragraph,
            bookTitle: state.bookTitle
        };
    }

    /**
     * Minimal CSS.escape shim — newer browsers ship it natively, but
     * refIds contain ":" which would otherwise break attribute selectors.
     */
    function cssEscape(s) {
        if (typeof CSS !== 'undefined' && CSS.escape) return CSS.escape(s);
        return String(s).replace(/[^a-zA-Z0-9_-]/g, ch => '\\' + ch);
    }

    /**
     * Get book slug from URL
     */
    function getBookSlugFromUrl() {
        const path = window.location.pathname;
        const match = path.match(/\/library\/([^/]+)/);
        return match ? match[1] : '';
    }

    /**
     * Create study tools UI elements
     */
    function createStudyToolsUI() {
        // Bookmark and note buttons join a paragraph's actions when it is selected
        document.addEventListener('woh:para-actions', e => addParagraphTools(e.detail));
        document.querySelectorAll('.library-book__paragraph--selected').forEach(addParagraphTools);

        // Create study panel (sidebar for viewing all annotations)
        createStudyPanel();

        // Create highlight color picker popup
        createHighlightPicker();
    }

    /**
     * Add bookmark/note buttons to a paragraph. Buttons are inserted
     * into the dedicated .library-book__para-actions column (alongside
     * the share button) so they stack vertically in their own gutter
     * and never overlap the paragraph text. Falls back to appending to
     * the paragraph itself if no actions column is present.
     */
    function addParagraphTools(para) {
        const refId = para.dataset.refId || para.id;
        const existingToolbar = para.querySelector('.study-tools__para-toolbar');
        if (existingToolbar) return;

        const toolbar = document.createElement('div');
        toolbar.className = 'study-tools__para-toolbar';
        toolbar.innerHTML = `
            <button class="study-tools__btn study-tools__btn--bookmark"
                    data-action="bookmark"
                    data-ref="${escapeHtml(refId)}"
                    title="${L('Bookmark')} (b)"
                    aria-label="${L('Bookmark this paragraph')}">
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                    <path d="M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z"></path>
                </svg>
            </button>
            <button class="study-tools__btn study-tools__btn--note"
                    data-action="note"
                    data-ref="${escapeHtml(refId)}"
                    title="${L('Add note')}"
                    aria-label="${L('Add note to this paragraph')}">
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                    <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"></path>
                    <polyline points="14 2 14 8 20 8"></polyline>
                    <line x1="16" y1="13" x2="8" y2="13"></line>
                    <line x1="16" y1="17" x2="8" y2="17"></line>
                    <line x1="10" y1="9" x2="8" y2="9"></line>
                </svg>
            </button>
        `;

        const actions = para.querySelector('.library-book__para-actions');
        if (actions) {
            actions.appendChild(toolbar);
        } else {
            para.appendChild(toolbar);
        }

        setBookmarkState(toolbar.querySelector('[data-action="bookmark"]'),
            window.LibraryStorage.isBookmarked(state.bookSlug, refId));

        // Check if has note
        if (window.LibraryStorage.getNote(state.bookSlug, refId)) {
            toolbar.querySelector('[data-action="note"]').classList.add('has-note');
        }
    }

    /**
     * Create the study panel (for viewing all annotations)
     */
    function createStudyPanel() {
        const panel = document.createElement('dialog');
        panel.id = 'study-panel';
        panel.setAttribute('aria-labelledby', 'study-panel-title');
        panel.className = 'study-panel hidden';
        panel.innerHTML = `
            <div class="study-panel__header">
                <h2 class="study-panel__title" id="study-panel-title">${L('My Study Notes')}</h2>
                <button class="study-panel__close" aria-label="${L('Close panel')}">
                    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                        <line x1="18" y1="6" x2="6" y2="18"></line>
                        <line x1="6" y1="6" x2="18" y2="18"></line>
                    </svg>
                </button>
            </div>
            <div class="study-panel__tabs" role="tablist" aria-labelledby="study-panel-title">
                <button class="study-panel__tab study-panel__tab--active" data-tab="bookmarks" role="tab"
                        id="study-tab-bookmarks" aria-controls="study-panel-bookmarks" aria-selected="true">
                    ${L('Bookmarks')}
                </button>
                <button class="study-panel__tab" data-tab="notes" role="tab"
                        id="study-tab-notes" aria-controls="study-panel-notes" aria-selected="false" tabindex="-1">
                    ${L('Notes')}
                </button>
            </div>
            <div class="study-panel__content">
                <div class="study-panel__list" id="study-panel-bookmarks" role="tabpanel" tabindex="0" aria-labelledby="study-tab-bookmarks"></div>
                <div class="study-panel__list hidden" id="study-panel-notes" role="tabpanel" tabindex="0" aria-labelledby="study-tab-notes" hidden></div>
            </div>
            <div class="study-panel__footer">
                <button class="study-panel__export" data-action="export-notes">
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                        <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"></path>
                        <polyline points="7 10 12 15 17 10"></polyline>
                        <line x1="12" y1="15" x2="12" y2="3"></line>
                    </svg>
                    ${L('Export notes')}
                </button>
                <button class="study-panel__import" data-action="import">
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                        <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"></path>
                        <polyline points="17 8 12 3 7 8"></polyline>
                        <line x1="12" y1="3" x2="12" y2="15"></line>
                    </svg>
                    ${L('Import')}
                </button>
            </div>
            <div class="study-panel__footer-secondary">
                <button type="button" class="study-panel__secondary-link" data-action="export-all">
                    ${L('Export full backup (all study data)')}
                </button>
            </div>
        `;

        document.body.appendChild(panel);

        // Add toggle button to controls
        const controlsActions = document.querySelector('.library-book__actions');
        if (controlsActions) {
            const toggleBtn = document.createElement('button');
            toggleBtn.id = 'study-panel-toggle';
            toggleBtn.className = 'library-book__btn library-book__btn--secondary';
            toggleBtn.title = L('My Notes');
            toggleBtn.type = 'button';
            toggleBtn.setAttribute('aria-controls', panel.id);
            toggleBtn.setAttribute('aria-expanded', 'false');
            toggleBtn.setAttribute('aria-haspopup', 'dialog');
            toggleBtn.innerHTML = `
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                    <path d="M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z"></path>
                </svg>
                <span class="study-panel__toggle-label">${L('Notes')}</span>
                <span class="study-panel__badge hidden" id="study-badge">0</span>
            `;
            controlsActions.appendChild(toggleBtn);
        }
    }

    /**
     * Create highlight color picker popup
     */
    function createHighlightPicker() {
        const picker = document.createElement('div');
        picker.id = 'highlight-picker';
        picker.className = 'highlight-picker hidden';
        picker.innerHTML = `
            <div class="highlight-picker__colors">
                ${CONFIG.highlightColors.map(c => `
                    <button class="highlight-picker__color"
                            data-color="${c.id}"
                            style="background-color: ${c.color}"
                            title="${L(c.name)}" aria-label="${L(c.name)}">
                    </button>
                `).join('')}
                <button class="highlight-picker__remove" data-action="remove-highlight" title="${L('Remove')}">
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                        <line x1="18" y1="6" x2="6" y2="18"></line>
                        <line x1="6" y1="6" x2="18" y2="18"></line>
                    </svg>
                </button>
            </div>
            <div class="highlight-picker__sharing"></div>
        `;

        document.body.appendChild(picker);
    }

    /**
     * Cache DOM elements
     */
    function cacheElements() {
        elements = {
            panel: document.getElementById('study-panel'),
            panelToggle: document.getElementById('study-panel-toggle'),
            bookmarksList: document.getElementById('study-panel-bookmarks'),
            notesList: document.getElementById('study-panel-notes'),
            badge: document.getElementById('study-badge'),
            highlightPicker: document.getElementById('highlight-picker'),
            paragraphs: document.querySelectorAll('.library-book__paragraph')
        };
    }

    /**
     * Set up event listeners
     */
    function setupEventListeners() {
        // Panel toggle
        if (elements.panelToggle) {
            elements.panelToggle.addEventListener('click', togglePanel);
        }

        // Panel close
        const closeBtn = elements.panel?.querySelector('.study-panel__close');
        if (closeBtn) {
            closeBtn.addEventListener('click', closePanel);
        }

        elements.panel?.addEventListener('close', () => {
            if (elements.panel.open) return;
            elements.panel.classList.add('hidden');
            elements.panelToggle?.setAttribute('aria-expanded', 'false');
            state.isPanelOpen = false;
        });
        elements.panel?.addEventListener('click', event => {
            if (event.target !== elements.panel) return;
            const box = elements.panel.getBoundingClientRect();
            if (event.clientX < box.left || event.clientX > box.right ||
                event.clientY < box.top || event.clientY > box.bottom) closePanel();
        });

        // Keep only the active tab in the keyboard sequence, respecting RTL.
        const tabs = Array.from(elements.panel?.querySelectorAll('.study-panel__tab') || []);
        tabs.forEach((tab, index) => {
            tab.addEventListener('click', () => switchTab(tab.dataset.tab));
            tab.addEventListener('keydown', event => {
                const forward = document.dir === 'rtl' ? -1 : 1;
                let next;
                if (event.key === 'Home') next = 0;
                else if (event.key === 'End') next = tabs.length - 1;
                else if (event.key === 'ArrowLeft') next = index - forward;
                else if (event.key === 'ArrowRight') next = index + forward;
                else return;
                event.preventDefault();
                const target = tabs[(next + tabs.length) % tabs.length];
                switchTab(target.dataset.tab);
                target.focus();
            });
        });

        // Paragraph toolbar buttons
        document.addEventListener('click', handleToolbarClick);

        // Pointer, touch and keyboard selections all use the same Range.
        let selectionTimer;
        document.addEventListener('selectionchange', () => {
            clearTimeout(selectionTimer);
            selectionTimer = setTimeout(handleTextSelection, 125);
        });
        elements.highlightPicker?.addEventListener('click', handleHighlightPick);
        elements.highlightPicker?.addEventListener('mousedown', e => e.preventDefault());
        document.addEventListener('keydown', event => {
            if (!selectionInfo) return;
            if (event.key === 'Escape') {
                event.preventDefault();
                hideHighlightPicker();
            } else if (event.key === 'Tab' && !event.shiftKey &&
                !elements.highlightPicker.contains(document.activeElement)) {
                event.preventDefault();
                elements.highlightPicker.querySelector('button').focus({ preventScroll: true });
            }
        }, true);
        elements.highlightPicker?.addEventListener('focusout', event => {
            if (!elements.highlightPicker.contains(event.relatedTarget)) hideHighlightPicker(false);
        });

        // Export/Import
        elements.panel?.querySelector('[data-action="export-notes"]')?.addEventListener('click', exportNotesOnly);
        elements.panel?.querySelector('[data-action="export-all"]')?.addEventListener('click', exportStudyData);
        elements.panel?.querySelector('[data-action="import"]')?.addEventListener('click', importStudyData);

        document.addEventListener('pointerdown', (e) => {
            if (!e.target.closest('.highlight-picker') && !e.target.closest('.study-tools__btn--highlight')) {
                hideHighlightPicker();
            }
        });
    }

    /**
     * Handle toolbar button clicks
     */
    function handleToolbarClick(e) {
        const btn = e.target.closest('[data-action]');
        if (!btn) return;

        const action = btn.dataset.action;
        const ref = btn.dataset.ref;

        switch (action) {
            case 'bookmark':
                toggleBookmark(ref, btn);
                break;
            case 'note':
                openNoteEditor(ref, btn);
                break;
        }
    }

    function setBookmarkState(button, active) {
        if (!button) return;
        button.classList.toggle('active', active);
        button.setAttribute('aria-pressed', String(active));
    }

    function toggleBookmark(refId, btn) {
        const active = !window.LibraryStorage.isBookmarked(state.bookSlug, refId);
        const changed = active
            ? window.LibraryStorage.addBookmark(state.bookSlug, refId, '', captureParagraphMeta(refId))
            : window.LibraryStorage.removeBookmark(state.bookSlug, refId);
        if (!changed) {
            showToast(L('Could not save changes. Your text is still here; please try again.'));
            return;
        }
        setBookmarkState(btn, active);
        showToast(active ? L('Bookmark added') : L('Bookmark removed'));
        updateBadge();
        renderBookmarksList();
    }

    /**
     * Mobile note workspace. Native dialog provides top-layer rendering,
     * background inertness and focus containment; the two panes scroll alone.
     */
    function openMobileNoteEditor(refId, btn, returnTarget = btn) {
        if (document.querySelector('.study-note-dialog[open]')) return;
        const para = btn.closest('.library-book__paragraph');
        if (!para) return;
        const existingNote = window.LibraryStorage.getNote(state.bookSlug, refId);
        const originalContent = existingNote?.content || '';
        const fromPanel = !!returnTarget.closest('.study-panel');
        const dialog = document.createElement('dialog');
        dialog.className = 'study-note-dialog';
        dialog.setAttribute('aria-labelledby', 'study-note-title');
        dialog.innerHTML = `
            <div class="study-note-dialog__header">
                <div class="study-note-dialog__heading">
                    <h2 id="study-note-title"></h2>
                    <p class="study-note-dialog__book"></p>
                </div>
                <button type="button" class="study-note-dialog__close" aria-label="${L('Close note editor')}" autofocus>
                    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18"/></svg>
                </button>
            </div>
            <div class="study-note-dialog__passage">
                <h3 id="study-note-passage-label">${L('Passage')}</h3>
                <div class="study-note-dialog__quote" tabindex="0" role="region" aria-labelledby="study-note-passage-label"></div>
            </div>
            <div class="study-note-dialog__writing">
                <label for="study-note-input">${L('Your note')}</label>
                <textarea id="study-note-input" class="study-note-dialog__input" placeholder="${L('Write your thoughts…')}" dir="auto" aria-describedby="study-note-storage"></textarea>
            </div>
            <div class="study-note-dialog__footer">
                <p id="study-note-storage" class="study-note-dialog__hint">${L('Stored only in this browser.')}</p>
                <p class="study-note-dialog__error" role="alert" hidden></p>
                <div class="study-note-dialog__actions">
                    <button type="button" class="study-note-dialog__delete" ${existingNote ? '' : 'hidden'}>${L('Delete note')}</button>
                    <button type="button" class="study-note-dialog__save">${L('Save note')}</button>
                </div>
                <div class="study-note-dialog__confirmation" hidden>
                    <p class="study-note-dialog__question" role="status"></p>
                    <div class="study-note-dialog__actions">
                        <button type="button" class="study-note-dialog__keep">${L('Keep editing')}</button>
                        <button type="button" class="study-note-dialog__confirm"></button>
                    </div>
                </div>
            </div>
        `;
        dialog.querySelector('h2').textContent = refId.replace(`${state.bookCode}-`, `${state.bookCode} `);
        dialog.querySelector('.study-note-dialog__book').textContent = state.bookTitle;
        const quote = dialog.querySelector('.study-note-dialog__quote');
        const translation = para.querySelector('.library-book__para-translation');
        quote.textContent = window.LibraryReader.quoteText(para);
        quote.lang = translation?.lang || document.documentElement.lang;
        quote.dir = 'auto';
        const input = dialog.querySelector('textarea');
        input.value = originalContent;
        const save = dialog.querySelector('.study-note-dialog__save');
        const actions = dialog.querySelector('.study-note-dialog__footer > .study-note-dialog__actions');
        const confirmation = dialog.querySelector('.study-note-dialog__confirmation');
        const confirm = dialog.querySelector('.study-note-dialog__confirm');
        const keep = dialog.querySelector('.study-note-dialog__keep');
        const error = dialog.querySelector('.study-note-dialog__error');
        let pendingAction = null;
        let confirmationTrigger = null;

        function reportStorageError() {
            error.textContent = L('Could not save changes. Your text is still here; please try again.');
            error.hidden = false;
        }
        function askConfirmation(action, trigger) {
            pendingAction = action;
            confirmationTrigger = trigger;
            dialog.querySelector('.study-note-dialog__question').textContent = action === 'delete'
                ? L('Delete this saved note?') : L('Discard your unsaved changes?');
            confirm.textContent = action === 'delete' ? L('Delete note') : L('Discard changes');
            actions.hidden = true;
            confirmation.hidden = false;
            keep.focus({ preventScroll: true });
        }
        function keepEditing() {
            confirmation.hidden = true;
            actions.hidden = false;
            pendingAction = null;
            (confirmationTrigger || input).focus({ preventScroll: true });
        }
        function requestClose() {
            if (input.value !== originalContent) {
                askConfirmation('discard', dialog.querySelector('.study-note-dialog__close'));
            } else {
                dialog.close();
            }
        }
        input.addEventListener('input', () => { save.disabled = !input.value.trim(); });
        save.disabled = !input.value.trim();
        save.addEventListener('click', () => {
            const content = input.value.trim();
            if (!content) return;
            if (!window.LibraryStorage.addNote(state.bookSlug, refId, content, captureParagraphMeta(refId))) {
                reportStorageError();
                return;
            }
            btn.classList.add('has-note');
            updateBadge();
            renderNotesList();
            dialog.close();
            showToast(L('Note saved'));
        });
        dialog.querySelector('.study-note-dialog__delete').addEventListener('click', e => askConfirmation('delete', e.currentTarget));
        keep.addEventListener('click', keepEditing);
        confirm.addEventListener('click', () => {
            if (pendingAction === 'delete') {
                if (!window.LibraryStorage.removeNote(state.bookSlug, refId)) {
                    keepEditing();
                    reportStorageError();
                    return;
                }
                btn.classList.remove('has-note');
                updateBadge();
                renderNotesList();
            }
            dialog.close();
        });
        dialog.querySelector('.study-note-dialog__close').addEventListener('click', requestClose);
        dialog.addEventListener('cancel', e => {
            e.preventDefault();
            if (pendingAction) keepEditing();
            else requestClose();
        });
        // Reader shortcuts must not act on the book while this dialog is up.
        dialog.addEventListener('keydown', e => { e.stopPropagation(); });
        dialog.addEventListener('click', e => { e.stopPropagation(); });

        // Pin the underlying book on iOS as well as desktop browsers. Keep
        // its exact reading position and restore existing page styles.
        const scrollPosition = { x: window.scrollX, y: window.scrollY };
        document.body.style.setProperty('--study-note-scroll-top', `${-scrollPosition.y}px`);
        document.body.classList.add('study-note-open');
        document.body.appendChild(dialog);
        const viewport = window.visualViewport;
        function fitViewport() {
            dialog.style.setProperty('--note-viewport-height', `${viewport?.height || window.innerHeight}px`);
            dialog.style.setProperty('--note-viewport-width', `${viewport?.width || window.innerWidth}px`);
            dialog.style.setProperty('--note-viewport-top', `${viewport?.offsetTop || 0}px`);
            dialog.style.setProperty('--note-viewport-left', `${viewport?.offsetLeft || 0}px`);
        }
        fitViewport();
        viewport?.addEventListener('resize', fitViewport);
        viewport?.addEventListener('scroll', fitViewport);
        window.addEventListener('resize', fitViewport);
        dialog.addEventListener('close', () => {
            viewport?.removeEventListener('resize', fitViewport);
            viewport?.removeEventListener('scroll', fitViewport);
            window.removeEventListener('resize', fitViewport);
            dialog.remove();
            document.body.classList.remove('study-note-open');
            document.body.style.removeProperty('--study-note-scroll-top');
            window.scrollTo({ left: scrollPosition.x, top: scrollPosition.y, behavior: 'instant' });
            const panelTarget = fromPanel && elements.notesList.querySelector(`[data-action="edit-note"][data-ref="${cssEscape(refId)}"]`);
            const focusTarget = panelTarget || (fromPanel ? elements.panel.querySelector('.study-panel__close') : returnTarget);
            if (focusTarget?.isConnected) focusTarget.focus({ preventScroll: true });
        }, { once: true });
        dialog.showModal();
        // Start on Close so opening a note doesn't immediately summon the
        // phone keyboard and hide the passage the reader came to consult.
        dialog.querySelector('.study-note-dialog__close').focus({ preventScroll: true });
    }

    /**
     * Open note editor for a paragraph
     */
    function openNoteEditor(refId, btn) {
        if (window.matchMedia('(max-width: 999px)').matches) {
            openMobileNoteEditor(refId, btn);
            return;
        }
        const existingNote = window.LibraryStorage.getNote(state.bookSlug, refId);
        const para = btn.closest('.library-book__paragraph');

        // Remove any existing editor
        document.querySelectorAll('.study-tools__note-editor').forEach(e => e.remove());

        const editor = document.createElement('div');
        editor.className = 'study-tools__note-editor';
        editor.innerHTML = `
            <textarea class="study-tools__note-input" aria-label="${L('Your note')}" placeholder="${L('Add your note...')}"></textarea>
            <div class="study-tools__note-actions">
                <button class="study-tools__note-save" data-action="save-note" data-ref="${refId}">${L('Save')}</button>
                <button class="study-tools__note-cancel" data-action="cancel-note">${L('Cancel')}</button>
                ${existingNote ? '<button class="study-tools__note-delete" data-action="delete-note" data-ref="' + refId + '">' + L('Delete') + '</button>' : ''}
            </div>
        `;

        para.appendChild(editor);

        const textarea = editor.querySelector('textarea');
        textarea.value = existingNote?.content || '';
        textarea.focus();

        // Handle save
        editor.querySelector('[data-action="save-note"]').addEventListener('click', () => {
            const content = textarea.value.trim();
            if (content) {
                const meta = captureParagraphMeta(refId);
                if (!window.LibraryStorage.addNote(state.bookSlug, refId, content, meta)) {
                    showToast(L('Could not save changes. Your text is still here; please try again.'));
                    textarea.focus();
                    return;
                }
                btn.classList.add('has-note');
                showToast(L('Note saved'));
            }
            editor.remove();
            updateBadge();
            renderNotesList();
        });

        // Handle cancel
        editor.querySelector('[data-action="cancel-note"]').addEventListener('click', () => {
            editor.remove();
        });

        // Handle delete
        const deleteBtn = editor.querySelector('[data-action="delete-note"]');
        if (deleteBtn) {
            deleteBtn.addEventListener('click', () => {
                window.LibraryStorage.removeNote(state.bookSlug, refId);
                btn.classList.remove('has-note');
                showToast(L('Note deleted'));
                editor.remove();
                updateBadge();
                renderNotesList();
            });
        }
    }

    // Keep offsets relative to the reading, never relative to an HTML string.
    // One mark can span several nodes (an em, link or timed word).
    const painted = new WeakMap();
    let selectionInfo = null;
    let shareAnchor;

    function handleTextSelection() {
        const picker = elements.highlightPicker;
        if (!picker || picker.contains(document.activeElement)) return;
        const selection = window.getSelection();
        if (!selection?.rangeCount || selection.isCollapsed || document.querySelector('dialog[open]')) {
            hideHighlightPicker();
            return;
        }
        const range = selection.getRangeAt(0);
        const origin = range.startContainer.nodeType === Node.ELEMENT_NODE ?
            range.startContainer : range.startContainer.parentElement;
        const line = origin?.closest('.library-book__para-translation');
        const para = line?.closest('.library-book__paragraph');
        const raw = range.toString();
        const text = raw.trim();
        if (!para || !line.contains(range.endContainer) || text.length < 3) {
            hideHighlightPicker();
            return;
        }
        const before = range.cloneRange();
        before.selectNodeContents(line);
        before.setEnd(range.startContainer, range.startOffset);
        const offset = before.toString().length + raw.indexOf(text);
        const refId = para.dataset.refId || para.id;
        const lang = line.closest('[lang]')?.lang;
        const previous = painted.get(origin.closest('mark.study-highlight') ||
            Array.from(line.querySelectorAll('mark.study-highlight')).find(el => range.intersectsNode(el)));
        const mark = previous && offset >= previous.offset &&
            offset + text.length <= previous.offset + previous.item.text.length ? previous.item : null;
        selectionInfo = { para, refId, text, offset, lang, mark };
        picker.querySelector('[data-action="remove-highlight"]').disabled = !mark;
        picker.classList.remove('hidden');
        // The reader and the site's quote controls both follow the same
        // selection. Dock the existing quote controls on a second row so
        // each button remains usable by pointer and keyboard.
        const share = document.getElementById('highlightShare');
        if (share && !shareAnchor) {
            shareAnchor = document.createComment('quote controls');
            share.before(shareAnchor);
            picker.querySelector('.highlight-picker__sharing').append(share);
        }
        const box = range.getBoundingClientRect();
        const half = picker.offsetWidth / 2 + 6;
        const x = Math.max(half, Math.min(innerWidth - half, box.left + box.width / 2));
        const top = (document.querySelector('.mast')?.getBoundingClientRect().bottom || 0) + 6;
        const bottom = innerHeight - 6;
        const extra = share?.offsetHeight ? share.offsetHeight + 6 : 0;
        const height = picker.offsetHeight + extra;
        const above = box.top - top >= height + 10 || box.top - top > bottom - box.bottom;
        const start = above ? box.top - height - 10 : box.bottom + 10;
        const y = Math.max(top, Math.min(start, bottom - height)) + (above ? extra : 0);
        picker.classList.toggle('highlight-picker--above', above);
        picker.style.left = x + window.scrollX + 'px';
        picker.style.top = y + window.scrollY + 'px';
    }

    function handleHighlightPick(event) {
        const choice = event.target.closest('[data-color]');
        const remove = event.target.closest('[data-action="remove-highlight"]');
        if (!selectionInfo || (!choice && !remove)) return;
        const { para, refId, mark } = selectionInfo;
        const record = mark || selectionInfo;
        const store = window.LibraryStorage;
        const changed = choice
            ? store.addHighlight(state.bookSlug, refId, choice.dataset.color, record.text, record)
            : mark && store.removeHighlight(state.bookSlug, mark.id || refId, mark.text);
        hideHighlightPicker();
        if (!changed) {
            showToast(L('Could not save changes. Your text is still here; please try again.'));
            return;
        }
        window.getSelection()?.removeAllRanges();
        clearPaint(para);
        store.getHighlights(state.bookSlug).filter(item => item.refId === refId).forEach(paintHighlight);
        if (choice) showToast(L('Text highlighted'));
    }

    function clearPaint(root) {
        root.querySelectorAll('mark.study-highlight').forEach(mark => {
            const parent = mark.parentNode;
            mark.replaceWith(...mark.childNodes);
            parent.normalize();
        });
    }

    function paintHighlight(item) {
        if (!item?.refId || typeof item.text !== 'string' || !item.text) return;
        const line = paragraphByRef(item.refId)?.querySelector('.library-book__para-translation');
        if (!line || (item.lang && line.closest('[lang]')?.lang !== item.lang)) return;
        const color = CONFIG.highlightColors.find(c => c.id === item.color)?.color;
        if (!color) return;
        const text = line.textContent;
        let offset = item.offset;
        // Older notes had no offsets. If a passage has changed, only move
        // a saved mark when its quotation still has a unique exact match.
        if (!Number.isInteger(offset) || offset < 0 || !text.startsWith(item.text, offset)) {
            offset = text.indexOf(item.text);
            if (offset < 0 || (item.offset != null && text.lastIndexOf(item.text) !== offset)) return;
        }
        const end = offset + item.text.length;
        const walker = document.createTreeWalker(line, NodeFilter.SHOW_TEXT);
        let pos = 0;
        const parts = [];
        while (pos < end && walker.nextNode()) {
            const node = walker.currentNode;
            const start = Math.max(0, offset - pos);
            const stop = Math.min(node.length, end - pos);
            if (stop > start && !node.parentElement.closest('button, sup')) parts.push({ node, start, stop });
            pos += node.length;
        }
        for (const {node, start, stop} of parts) {
            if (stop < node.length) node.splitText(stop);
            const selected = start ? node.splitText(start) : node;
            const mark = document.createElement('mark');
            mark.className = 'study-highlight';
            mark.style.backgroundColor = color;
            painted.set(mark, { item, offset });
            selected.replaceWith(mark);
            mark.appendChild(selected);
        }
    }

    function hideHighlightPicker(restore = true) {
        const picker = elements.highlightPicker;
        // Moving a focused quote button can fire focusout synchronously.
        // Only the first call owns the selection and restores its focus.
        if (!picker || !selectionInfo) return;
        const returnTo = restore && picker.contains(document.activeElement) &&
            selectionInfo?.para.querySelector('.library-book__para-num');
        selectionInfo = null;
        picker.classList.add('hidden');
        if (shareAnchor) {
            shareAnchor.replaceWith(picker.querySelector('#highlightShare'));
            shareAnchor = null;
        }
        if (returnTo) returnTo.focus({ preventScroll: true });
    }

    /**
     * Toggle study panel
     */
    function togglePanel() {
        if (state.isPanelOpen) {
            closePanel();
        } else {
            openPanel();
        }
    }

    /**
     * Open study panel
     */
    function openPanel() {
        if (elements.panel && !elements.panel.open) {
            elements.panel.classList.remove('hidden');
            state.isPanelOpen = true;
            elements.panelToggle?.setAttribute('aria-expanded', 'true');
            renderBookmarksList();
            renderNotesList();
            elements.panel.showModal();
            elements.panel.querySelector('[aria-selected="true"]')?.focus();
        }
    }

    /**
     * Close study panel
     */
    function closePanel() {
        elements.panel?.close();
    }

    /**
     * Switch tabs in study panel
     */
    function switchTab(tabId) {
        // Update tab buttons
        elements.panel?.querySelectorAll('.study-panel__tab').forEach(tab => {
            const active = tab.dataset.tab === tabId;
            tab.classList.toggle('study-panel__tab--active', active);
            tab.setAttribute('aria-selected', String(active));
            tab.tabIndex = active ? 0 : -1;
        });

        // Show/hide content
        elements.panel?.querySelectorAll('[role="tabpanel"]').forEach(list => {
            list.hidden = list.id !== 'study-panel-' + tabId;
            list.classList.toggle('hidden', list.hidden);
        });
    }

    /**
     * Render bookmarks list in panel
     */
    function renderBookmarksList() {
        if (!elements.bookmarksList) return;

        const bookmarks = window.LibraryStorage.getBookmarks(state.bookSlug);

        if (bookmarks.length === 0) {
            elements.bookmarksList.innerHTML = `
                <div class="study-panel__empty">
                    <p>${L('No bookmarks yet')}</p>
                    <p class="study-panel__hint">${L('Click the bookmark icon on any paragraph to save it.')}</p>
                </div>
            `;
            return;
        }

        elements.bookmarksList.innerHTML = bookmarks.map(bookmark => {
            const para = paragraphByRef(bookmark.refId);
            const words = Array.from(window.LibraryReader.quoteText(para) || bookmark.quote || '');
            const preview = words.slice(0, 100).join('').trimEnd() + (words.length > 100 ? '…' : '');

            return `
                <div class="study-panel__item" data-ref="${escapeHtml(bookmark.refId)}">
                    <div class="study-panel__item-ref">${escapeHtml(bookmark.refId)}</div>
                    <div class="study-panel__item-preview" dir="auto">${escapeHtml(preview)}</div>
                    ${bookmark.note ? `<div class="study-panel__item-note">${escapeHtml(bookmark.note)}</div>` : ''}
                    <div class="study-panel__item-actions">
                        <button class="study-panel__item-goto" data-action="goto" data-ref="${escapeHtml(bookmark.refId)}">${L('Go to')}</button>
                        <button class="study-panel__item-remove" data-action="remove-bookmark" data-ref="${escapeHtml(bookmark.refId)}">${L('Remove')}</button>
                    </div>
                </div>
            `;
        }).join('');

        // Add event listeners
        elements.bookmarksList.querySelectorAll('[data-action="goto"]').forEach(btn => {
            btn.addEventListener('click', () => goToRef(btn.dataset.ref));
        });

        elements.bookmarksList.querySelectorAll('[data-action="remove-bookmark"]').forEach(btn => {
            btn.addEventListener('click', () => {
                const ref = btn.dataset.ref;
                window.LibraryStorage.removeBookmark(state.bookSlug, ref);
                const paraBtn = document.querySelector(`[data-ref="${cssEscape(ref)}"][data-action="bookmark"]`);
                setBookmarkState(paraBtn, false);
                renderBookmarksList();
                elements.bookmarksList.focus();
                updateBadge();
                showToast(L('Bookmark removed'));
            });
        });
    }

    /**
     * Render notes list in panel
     */
    function renderNotesList() {
        if (!elements.notesList) return;

        const notes = window.LibraryStorage.getNotes(state.bookSlug);

        if (notes.length === 0) {
            elements.notesList.innerHTML = `
                <div class="study-panel__empty">
                    <p>${L('No notes yet')}</p>
                    <p class="study-panel__hint">${L('Click the note icon on any paragraph to add a note.')}</p>
                </div>
            `;
            return;
        }

        elements.notesList.innerHTML = notes.map(note => `
            <div class="study-panel__item" data-ref="${escapeHtml(note.refId)}">
                <div class="study-panel__item-ref">${escapeHtml(note.refId)}</div>
                <div class="study-panel__item-note" dir="auto">${escapeHtml(note.content)}</div>
                <div class="study-panel__item-date">${new Date(note.updatedAt).toLocaleDateString(document.documentElement.lang || undefined)}</div>
                <div class="study-panel__item-actions">
                    <button class="study-panel__item-goto" data-action="goto" data-ref="${escapeHtml(note.refId)}">${L('Go to')}</button>
                    <button class="study-panel__item-edit" data-action="edit-note" data-ref="${escapeHtml(note.refId)}">${L('Edit')}</button>
                    <details class="study-panel__item-export">
                        <summary class="study-panel__item-export-toggle" title="${L('Export this note')}">${L('Export')}</summary>
                        <div class="study-panel__item-export-menu">
                            <button type="button" data-action="export-note-json" data-ref="${escapeHtml(note.refId)}">${L('Download .json')}</button>
                            <button type="button" data-action="export-note-md" data-ref="${escapeHtml(note.refId)}">${L('Download .md')}</button>
                        </div>
                    </details>
                    <button class="study-panel__item-remove" data-action="remove-note" data-ref="${escapeHtml(note.refId)}">${L('Remove')}</button>
                </div>
            </div>
        `).join('');

        // Add event listeners
        elements.notesList.querySelectorAll('[data-action="goto"]').forEach(btn => {
            btn.addEventListener('click', () => goToRef(btn.dataset.ref));
        });

        elements.notesList.querySelectorAll('[data-action="remove-note"]').forEach(btn => {
            btn.addEventListener('click', () => {
                const ref = btn.dataset.ref;
                window.LibraryStorage.removeNote(state.bookSlug, ref);
                const paraBtn = document.querySelector(`[data-ref="${cssEscape(ref)}"][data-action="note"]`);
                if (paraBtn) paraBtn.classList.remove('has-note');
                renderNotesList();
                elements.notesList.focus();
                updateBadge();
                showToast(L('Note removed'));
            });
        });

        elements.notesList.querySelectorAll('[data-action="export-note-json"]').forEach(btn => {
            btn.addEventListener('click', () => {
                exportSingleNote(btn.dataset.ref, 'json');
                btn.closest('details')?.removeAttribute('open');
            });
        });

        elements.notesList.querySelectorAll('[data-action="export-note-md"]').forEach(btn => {
            btn.addEventListener('click', () => {
                exportSingleNote(btn.dataset.ref, 'md');
                btn.closest('details')?.removeAttribute('open');
            });
        });

        elements.notesList.querySelectorAll('[data-action="edit-note"]').forEach(btn => {
            btn.addEventListener('click', () => {
                const ref = btn.dataset.ref;
                if (window.matchMedia('(max-width: 999px)').matches) {
                    window.fillParagraphActions?.(document.querySelector(`.library-book__paragraph[data-ref-id="${cssEscape(ref)}"]`) || document.getElementById(ref));
                    const paraBtn = document.querySelector(`[data-ref="${cssEscape(ref)}"][data-action="note"]`);
                    if (paraBtn) openMobileNoteEditor(ref, paraBtn, btn);
                    return;
                }
                goToRef(ref);
                setTimeout(() => {
                    const paraBtn = document.querySelector(`[data-ref="${cssEscape(ref)}"][data-action="note"]`);
                    if (paraBtn) openNoteEditor(ref, paraBtn);
                }, 350);
            });
        });
    }

    /**
     * Escape a string for safe insertion as text inside HTML built via
     * template literals. The previous render injected note.content
     * verbatim, which is fine for trusted local input but breaks if a
     * user pastes "<" into a note.
     */
    function escapeHtml(s) {
        const div = document.createElement('div');
        div.textContent = s == null ? '' : String(s);
        return div.innerHTML.replaceAll('"', '&quot;');
    }

    /**
     * Build a Markdown rendering of a single note in the
     * "quote-above, note-below" layout. The attribution line is an
     * em-dash followed by a Markdown link to the deep paragraph URL so
     * the export round-trips into any Markdown reader.
     */
    function noteToMarkdown(record) {
        const bookTitle = record.bookTitle || record.bookSlug || '';
        const refLabel = bookTitle ? `${bookTitle}, ${record.refId}` : record.refId;
        const lines = [];
        lines.push(`# Note — ${record.refId}`);
        lines.push('');
        if (record.quote) {
            const quoteLines = record.quote.split(/\n+/).map(l => `> ${l}`);
            lines.push(...quoteLines);
            lines.push('>');
            const linkPart = record.link ? `[${refLabel}](${record.link})` : refLabel;
            lines.push(`> — ${linkPart}`);
            lines.push('');
        } else if (record.link) {
            lines.push(`Source: [${refLabel}](${record.link})`);
            lines.push('');
        }
        lines.push(record.content || '');
        lines.push('');
        lines.push('---');
        const created = record.createdAt ? new Date(record.createdAt).toLocaleDateString() : '';
        const updated = record.updatedAt ? new Date(record.updatedAt).toLocaleDateString() : '';
        if (created || updated) {
            lines.push(`*Created ${created}${updated && updated !== created ? ` · Updated ${updated}` : ''}*`);
        }
        return lines.join('\n');
    }

    /**
     * Build a single-note export record (same shape as one entry in
     * the bulk woh-notes-export). Pulls live DOM context if the note's
     * paragraph happens to be on the current page so the export
     * benefits from any newly-rendered text.
     */
    function buildNoteRecord(refId) {
        const note = window.LibraryStorage.getNote(state.bookSlug, refId);
        if (!note) return null;
        const live = captureParagraphMeta(refId);
        const parsed = window.LibraryStorage.parseRefId(refId);
        const chapter = note.chapter != null ? note.chapter : (live?.chapter ?? parsed.chapter);
        const paragraph = note.paragraph != null ? note.paragraph : (live?.paragraph ?? parsed.paragraph);
        return {
            bookSlug: state.bookSlug,
            bookTitle: note.bookTitle || live?.bookTitle || state.bookTitle || '',
            refId: note.refId,
            chapter,
            paragraph,
            quote: note.quote || live?.quote || '',
            anchor: live?.anchor || note.anchor || '',
            link: window.LibraryStorage.buildParagraphLink(state.bookSlug, chapter, paragraph, live?.anchor || note.anchor, note.refId),
            content: note.content || '',
            createdAt: note.createdAt,
            updatedAt: note.updatedAt
        };
    }

    function exportSingleNote(refId, format) {
        const record = buildNoteRecord(refId);
        if (!record) {
            showToast(L('Note not found'));
            return;
        }
        const safeRef = String(refId).replace(/[^A-Za-z0-9-]+/g, '_');
        if (format === 'md') {
            downloadBlob(noteToMarkdown(record), 'text/markdown', `woh-note-${safeRef}.md`);
        } else {
            const payload = {
                kind: 'woh-notes-export',
                version: 1,
                exportedAt: new Date().toISOString(),
                notes: [record]
            };
            downloadBlob(JSON.stringify(payload, null, 2), 'application/json', `woh-note-${safeRef}.json`);
        }
        showToast(L('Note exported'));
    }

    function downloadBlob(contents, mime, filename) {
        const blob = new Blob([contents], { type: mime });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = filename;
        a.click();
        URL.revokeObjectURL(url);
    }

    /**
     * Go to a specific reference
     */
    function goToRef(refId) {
        const para = paragraphByRef(refId);
        if (!para) return;
        closePanel();
        window.LibraryReader.jumpToParagraph(para);
        para.querySelector('.library-book__para-num')?.focus({ preventScroll: true });
    }

    /**
     * Update badge count
     */
    // Bookmarked and annotated paragraphs carry a small mark by their number.
    function markParagraphs() {
        const mark = (entries, name) => {
            const refs = new Set(entries.map(entry => entry.refId));
            elements.paragraphs.forEach(p => p.classList.toggle(name, refs.has(p.dataset.refId || p.id)));
        };
        mark(window.LibraryStorage.getBookmarks(state.bookSlug), 'library-book__paragraph--bookmarked');
        mark(window.LibraryStorage.getNotes(state.bookSlug), 'library-book__paragraph--noted');
    }

    function updateBadge() {
        markParagraphs();
        if (!elements.badge) return;

        const bookmarks = window.LibraryStorage.getBookmarks(state.bookSlug);
        const notes = window.LibraryStorage.getNotes(state.bookSlug);
        const count = bookmarks.length + notes.length;

        if (count > 0) {
            elements.badge.textContent = count;
            elements.badge.classList.remove('hidden');
        } else {
            elements.badge.classList.add('hidden');
        }
    }

    /**
     * Render existing annotations on page load
     */
    function renderExistingAnnotations() {
        // Mark bookmarked paragraphs and lazy-backfill any meta we can
        // observe from the current DOM (older annotations created
        // before the metadata-capture upgrade).
        const bookmarks = window.LibraryStorage.getBookmarks(state.bookSlug);
        bookmarks.forEach(bookmark => {
            const btn = document.querySelector(`[data-ref="${cssEscape(bookmark.refId)}"][data-action="bookmark"]`);
            setBookmarkState(btn, true);
            if (!bookmark.quote || !bookmark.bookTitle || !bookmark.anchor) {
                const meta = captureParagraphMeta(bookmark.refId);
                if (meta) {
                    window.LibraryStorage.backfillBookmarkMeta(state.bookSlug, bookmark.refId, meta);
                }
            }
        });

        // Mark paragraphs with notes (same lazy backfill)
        const notes = window.LibraryStorage.getNotes(state.bookSlug);
        notes.forEach(note => {
            const btn = document.querySelector(`[data-ref="${cssEscape(note.refId)}"][data-action="note"]`);
            if (btn) btn.classList.add('has-note');
            if (!note.quote || !note.bookTitle || !note.anchor) {
                const meta = captureParagraphMeta(note.refId);
                if (meta) {
                    window.LibraryStorage.backfillNoteMeta(state.bookSlug, note.refId, meta);
                }
            }
        });

        // Apply highlights
        clearPaint(document);
        window.LibraryStorage.getHighlights(state.bookSlug).forEach(paintHighlight);

        // Update badge
        updateBadge();
    }

    /**
     * Primary export: notes only (all books), in the portable
     * woh-notes-export schema. Use the "Export full backup" link for
     * the legacy whole-library blob (preferences, progress, history).
     */
    function exportNotesOnly() {
        const data = window.LibraryStorage.exportNotes();
        downloadBlob(
            JSON.stringify(data, null, 2),
            'application/json',
            `woh-notes-${new Date().toISOString().split('T')[0]}.json`
        );
        showToast(L('Notes exported: {n}', data.notes.length));
    }

    /**
     * Full-backup export — kept for users who relied on the prior
     * behavior. Includes preferences, progress, bookmarks, highlights,
     * notes, and history.
     */
    function exportStudyData() {
        const data = window.LibraryStorage.exportData();
        downloadBlob(
            JSON.stringify(data, null, 2),
            'application/json',
            `woh-study-backup-${new Date().toISOString().split('T')[0]}.json`
        );
        showToast(L('Full backup exported'));
    }

    /**
     * Import accepts both the notes-only schema and the legacy
     * whole-library blob. We sniff by the `kind` field: presence ⇒
     * notes-only; absence ⇒ legacy whole-library import.
     */
    function importStudyData() {
        const input = document.createElement('input');
        input.type = 'file';
        input.accept = '.json';

        input.addEventListener('change', (e) => {
            const file = e.target.files[0];
            if (!file) return;

            const reader = new FileReader();
            reader.onload = (event) => {
                let data;
                try {
                    data = JSON.parse(event.target.result);
                } catch (err) {
                    showToast(L('Import failed — not valid JSON'));
                    return;
                }

                if (data && data.kind === 'woh-notes-export') {
                    const touched = window.LibraryStorage.importNotes(data);
                    if (touched < 0) {
                        showToast(L('Import failed — unsupported notes export'));
                        return;
                    }
                    showToast(L('Notes imported: {n}', touched));
                } else if (data && data.kind === 'woh-bookmarks-export') {
                    showToast(L('That looks like a Reading List file — use the Reading List panel to import it.'));
                    return;
                } else if (window.LibraryStorage.importData(data)) {
                    showToast(L('Full backup imported'));
                } else {
                    showToast(L('Import failed — invalid data'));
                    return;
                }

                renderExistingAnnotations();
                renderBookmarksList();
                renderNotesList();
            };
            reader.readAsText(file);
        });

        input.click();
    }

    /**
     * Show toast notification
     */
    function showToast(message) {
        if (window.LibraryReader && window.LibraryReader.showToast) {
            window.LibraryReader.showToast(message);
        } else {
            console.log('[StudyTools]', message);
        }
    }

    // Public API
    return {
        init,
        togglePanel,
        openPanel,
        closePanel,
        toggleBookmark,
        goToRef,
        exportNotesOnly,
        exportStudyData,
        importStudyData
    };
})();

// Auto-initialize on DOM ready
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => LibraryStudyTools.init());
else LibraryStudyTools.init();

// Make available globally
window.LibraryStudyTools = LibraryStudyTools;
