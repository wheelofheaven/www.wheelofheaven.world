// A claim marker links to the method without JavaScript. With scripting,
// reuse one nonmodal dialog for all assertions on the page.
(() => {
    'use strict';
    const markers = document.querySelectorAll('.claim__marker');
    if (!markers.length) return;
    const records = 'https://github.com/wheelofheaven/core/blob/main/model/claims/';
    const compact = matchMedia('(max-width: 600px)');
    let note, method, record, dismiss, current, openedAt;

    function mount() {
        note = document.createElement('div');
        note.id = 'claim-note';
        note.setAttribute('role', 'dialog');
        note.setAttribute('aria-labelledby', 'claim-note-heading');
        note.setAttribute('aria-describedby', 'claim-note-details');
        note.hidden = true;
        note.innerHTML = `
            <p class="claim-note__label" id="claim-note-heading">
                <span class="claim-note__dot" aria-hidden="true"></span><span class="claim-note__name"></span>
            </p>
            <p class="claim-note__desc" id="claim-note-details"></p>
            <p class="claim-note__links">
                <a class="claim-note__method"></a>
                <a class="claim-note__record" dir="ltr" target="_blank" rel="noopener"></a>
            </p>
            <button type="button" class="claim-note__close m-icon">
                <svg aria-hidden="true" viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.7"><path d="m5 5 14 14M19 5 5 19"/></svg>
            </button>`;
        method = note.querySelector('.claim-note__method');
        record = note.querySelector('.claim-note__record');
        dismiss = note.querySelector('.claim-note__close');
        dismiss.addEventListener('click', () => close(true));
        document.body.append(note);
    }

    function place() {
        if (!current) return;
        note.classList.toggle('claim-note--docked', compact.matches);
        note.style.left = note.style.top = '';
        if (compact.matches) return;
        const marker = current.getBoundingClientRect();
        const width = note.offsetWidth;
        const height = note.offsetHeight;
        const left = marker.left + (marker.width - width) / 2;
        const top = marker.bottom + 10 + height <= innerHeight - 16 ? marker.bottom + 10 : marker.top - height - 10;
        note.style.left = Math.max(16, Math.min(left, innerWidth - width - 16)) + 'px';
        note.style.top = Math.max(16, Math.min(top, innerHeight - height - 16)) + 'px';
    }

    function open(marker) {
        if (!note) mount();
        close();
        const data = marker.dataset;
        note.className = 'claim-note claim-note--' + data.claimType;
        note.querySelector('.claim-note__name').textContent = data.claimLabel;
        note.querySelector('.claim-note__desc').textContent = data.claimDesc;
        method.href = marker.href;
        method.textContent = data.claimMethodLabel + (document.documentElement.dir === 'rtl' ? ' ←' : ' →');
        record.hidden = !data.claimId;
        if (data.claimId) {
            record.href = records + encodeURIComponent(data.claimId) + '.json';
            record.textContent = data.claimId + ' ↗';
        }
        dismiss.setAttribute('aria-label', data.claimClose);
        current = marker;
        openedAt = window.scrollY;
        marker.setAttribute('aria-expanded', 'true');
        marker.setAttribute('aria-controls', note.id);
        marker.closest('.claim').classList.add('claim--active');
        note.hidden = false;
        note.scrollTop = 0;
        place();
        method.focus({preventScroll: true});
        if (method.offsetTop + method.offsetHeight > note.clientHeight) {
            method.scrollIntoView({block: 'nearest'});
        }
        requestAnimationFrame(() => {
            if (current === marker) note.classList.add('claim-note--open');
        });
    }

    function close(restore = false) {
        if (!current) return;
        const marker = current;
        current = null;
        marker.setAttribute('aria-expanded', 'false');
        marker.removeAttribute('aria-controls');
        marker.closest('.claim').classList.remove('claim--active');
        note.classList.remove('claim-note--open');
        note.hidden = true;
        if (restore) marker.focus({preventScroll: true});
    }

    for (const marker of markers) {
        marker.setAttribute('role', 'button');
        marker.setAttribute('aria-label', marker.dataset.claimLabel);
        marker.setAttribute('aria-haspopup', 'dialog');
        marker.setAttribute('aria-expanded', 'false');
    }
    document.addEventListener('click', event => {
        const marker = event.target.closest?.('.claim__marker');
        if (marker) {
            if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey || event.defaultPrevented) return;
            event.preventDefault();
            if (marker === current) close(true);
            else open(marker);
        } else if (current && !note.contains(event.target)) close();
    });
    document.addEventListener('focusin', event => {
        if (!current || note.contains(event.target)) return;
        // WebKit can focus the marker's or dialog's ancestor mid-tap.
        // The outside-click handler still dismisses empty-area taps.
        if (!event.target.contains(current) && !event.target.contains(note)) close();
    });
    document.addEventListener('keydown', event => {
        if (event.key === ' ' && event.target.matches?.('.claim__marker')) {
            event.preventDefault();
            if (!event.repeat) event.target.click();
        } else if (current && event.key === 'Escape') {
            event.preventDefault();
            close(true);
        } else if (current && event.key === 'Tab') {
            // Return to the original sentence. Forward Tab from the last
            // action can continue naturally to its next focusable neighbour.
            if (event.shiftKey && event.target === method) {
                event.preventDefault();
                close(true);
            } else if (!event.shiftKey && event.target === dismiss) close(true);
        }
    });
    window.addEventListener('resize', place, {passive: true});
    window.addEventListener('scroll', () => {
        // An earlier scroll may still be queued when the marker is pressed.
        if (current && !compact.matches && window.scrollY !== openedAt) {
            close(note.contains(document.activeElement));
        }
    }, {passive: true});
})();
