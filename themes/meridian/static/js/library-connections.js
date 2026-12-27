/**
 * Library reader: passage links and the connections panel.
 *
 * Each unit gets a "Copy link" action that copies its passage address
 * (https://www.wheelofheaven.world/ref/GEN-WOH-1:26). Units that something
 * points to (a parallel, a canon citation, a page on this site, a note in
 * another book, a source sheet) get a small connections marker after the
 * translated line; it opens one shared panel listing them.
 *
 * Data: /data/connections/{slug}.json (scripts/build_connections.py).
 * Rendering helpers: passage-refs.js (window.WohRefs).
 */
(function () {
    'use strict';

    const L = window.wohLabel; // library-labels.js

    const LINK_ICON = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"></path><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"></path></svg>';
    const NODES_ICON = '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="6" cy="6" r="2.5"></circle><circle cx="18" cy="6" r="2.5"></circle><circle cx="12" cy="18" r="2.5"></circle><path d="M8 7.5l3 8M16 7.5l-3 8M8.5 6h7"></path></svg>';

    let panel = null;
    let doc = null;
    let openRef = null;

    function init() {
        const root = document.querySelector('.library-book[data-book-slug]');
        const R = window.WohRefs;
        if (!root || !R) return;
        const code = root.dataset.catalogCode || root.dataset.bookCode;
        const slug = root.dataset.bookSlug;
        if (!code) return;
        const lang = R.lang();

        const multiChapter = root.querySelectorAll('.library-book__chapter').length > 1;
        const passageReference = p => {
            const section = p.closest('.library-book__chapter');
            const chapterN = section ? section.id.replace('chapter-', '') : null;
            return p.dataset.refId && R.canonical(code, p.dataset.refId, chapterN, multiChapter);
        };

        const addLink = p => {
            const actions = p.querySelector('.library-book__para-actions');
            const ref = passageReference(p);
            if (!ref || !actions || actions.querySelector('.library-book__para-link-btn')) return;
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.className = 'library-book__para-link-btn';
            btn.title = L('Copy link to this passage');
            btn.setAttribute('aria-label', L('Copy link to this passage'));
            btn.innerHTML = LINK_ICON;
            btn.addEventListener('click', e => {
                e.stopPropagation();
                R.copy(R.refUrl(ref, true));
            });
            const share = actions.querySelector('.library-book__share-btn');
            actions.insertBefore(btn, share ? share.nextSibling : actions.firstChild);
        };
        document.addEventListener('woh:para-actions', e => addLink(e.detail));
        root.querySelectorAll('.library-book__paragraph--selected').forEach(addLink);

        if (!root.hasAttribute('data-connections')) return;
        R.connections(slug).then(data => {
            if (!data || !data.refs) return;
            doc = data;
            root.querySelectorAll('.library-book__paragraph[data-ref-id]').forEach(p => {
                const ref = passageReference(p);
                const entries = data.refs[ref];
                if (!entries || !entries.length) return;
                const line = p.querySelector('.library-book__para-translation');
                if (!line) return;
                const marker = document.createElement('button');
                marker.type = 'button';
                marker.className = 'library-book__connections-link';
                marker.title = L('Connections: {n}', entries.length);
                marker.setAttribute('aria-label', `${L('Connections: {n}', entries.length)} · ${ref}`);
                marker.setAttribute('aria-haspopup', 'dialog');
                marker.innerHTML = `${NODES_ICON}<span class="library-book__connections-count">${entries.length}</span>`;
                marker.addEventListener('click', e => {
                    e.stopPropagation();
                    toggle(ref, marker, lang);
                });
                line.appendChild(document.createTextNode(' '));
                line.appendChild(marker);
            });
        });
    }

    function ensurePanel() {
        if (panel) return panel;
        panel = document.createElement('aside');
        panel.className = 'passage-connections passage-connections--panel';
        panel.setAttribute('role', 'dialog');
        panel.setAttribute('aria-modal', 'false');
        panel.setAttribute('aria-labelledby', 'passage-connections-title');
        panel.hidden = true;
        panel.innerHTML = `
            <header class="passage-connections__header">
                <div>
                    <div class="passage-connections__title" id="passage-connections-title">${L('Connections')}</div>
                    <div class="passage-connections__ref-id"></div>
                </div>
                <button type="button" class="passage-connections__close" aria-label="${L('Close connections')}">
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M18 6L6 18M6 6l12 12"></path></svg>
                </button>
            </header>
            <div class="passage-connections__body"></div>
            <footer class="passage-connections__footer">
                <a class="passage-connections__open" href="#">${L('Open passage page')}</a>
                <button type="button" class="passage-connections__copy">${L('Copy link')}</button>
            </footer>`;
        panel.querySelector('.passage-connections__close').addEventListener('click', close);
        panel.querySelector('.passage-connections__copy').addEventListener('click', () => {
            if (openRef) window.WohRefs.copy(window.WohRefs.refUrl(openRef, true));
        });
        panel.addEventListener('click', e => e.stopPropagation());
        document.addEventListener('keydown', e => { if (e.key === 'Escape') close(); });
        document.addEventListener('click', e => {
            if (!panel.hidden && !e.target.closest('.library-book__connections-link')) close();
        });
        document.body.appendChild(panel);
        return panel;
    }

    function toggle(ref, trigger, lang) {
        if (openRef === ref && panel && !panel.hidden) { close(); return; }
        const R = window.WohRefs;
        const el = ensurePanel();
        openRef = ref;
        el.querySelector('.passage-connections__ref-id').textContent = ref;
        el.querySelector('.passage-connections__body').innerHTML = R.renderConnections(doc, ref, lang);
        el.querySelector('.passage-connections__open').href = R.localRefUrl(ref);
        el.hidden = false;
        document.querySelectorAll('.library-book__connections-link[aria-expanded="true"]')
            .forEach(b => b.setAttribute('aria-expanded', 'false'));
        trigger.setAttribute('aria-expanded', 'true');
        el.querySelector('.passage-connections__close').focus({ preventScroll: true });
        el._trigger = trigger;
    }

    function close() {
        if (!panel || panel.hidden) return;
        panel.hidden = true;
        if (panel._trigger) {
            panel._trigger.setAttribute('aria-expanded', 'false');
            panel._trigger.focus({ preventScroll: true });
        }
        openRef = null;
    }

    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
    else init();
})();
