/* /timeline/chronology — "The Equinox Observatory".
 *
 * A cinematic orbital scene: a canvas star sky (real star positions and
 * zodiac constellation figures in ecliptic coordinates, from
 * /data/zodiac-sky.json), the Sun pinned at the vernal-equinox point above
 * the Earth's limb, and a precession pan that slides the zodiac band behind
 * the Sun as the active age changes. The constellation standing behind the
 * rising Sun IS the age — that is the whole visual argument of the page.
 *
 * The DOM carries the ages (scrubber buttons with data-* state), the Earth
 * limb (cross-fading texture layers) and the HUD; this script drives the
 * canvas, the year counter and the state transitions.
 */
(function (mount) {
    'use strict';

    var root = document.querySelector('[data-chronology]');
    if (!root) return;

    // The Timeline keeps its opening video. Instantiate the sky only when
    // requested so its catalogue and Earth textures stay off the initial load.
    if (root.dataset.preview) {
        var open = document.querySelector('[data-preview-open]');
        var dialog = root.querySelector('dialog');
        if (!open || !dialog.showModal) return;
        var template = dialog.querySelector('[data-sky-preview]');
        open.setAttribute('aria-haspopup', 'dialog');
        open.addEventListener('click', function (event) {
            if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
            if (template) {
                if (!template.content.querySelector('[data-sky]').getContext('2d')) return;
                template.replaceWith(template.content);
                template = null;
                dialog.showModal();
                mount(root, true);
            } else {
                dialog.showModal();
            }
            event.preventDefault();
            root.querySelector('[data-expand]').focus({preventScroll:true});
        });
        dialog.addEventListener('close', function () {
            if (root.getAttribute('data-play-state') === 'pause') root.querySelector('[data-play]').click();
            open.focus({preventScroll:true});
        });
        return;
    }
    mount(root, false);

})(function mount(root, preview) {
    'use strict';
    var copy = JSON.parse(root.dataset.instrument);
    var rtl = document.dir === 'rtl';
    var stage = root.querySelector('[data-stage]');
    var canvas = root.querySelector('[data-sky]');
    var ctx = canvas.getContext('2d');
    var nodes = Array.prototype.slice.call(root.querySelectorAll('[data-node]'));
    if (!nodes.length || !ctx) return;

    var earths = Array.prototype.slice.call(root.querySelectorAll('[data-earth]'));
    var hudGlyph = root.querySelector('[data-hud-glyph]');
    var hudName = root.querySelector('[data-hud-name]');
    var hudSpan = root.querySelector('[data-hud-span]');
    var hudYear = root.querySelector('[data-year]');
    var elEvent = root.querySelector('[data-readout-event]');
    var elArt = root.querySelector('[data-readout-art]');
    var elArtImg = root.querySelector('[data-readout-art-img]');
    var elArtAvif = root.querySelector('[data-readout-art-avif]');
    var elCta = root.querySelector('[data-readout-cta]');
    var deckCta = root.querySelector('[data-deck-cta]');
    var elToday = root.querySelector('[data-readout-today]');
    var picker = root.querySelector('[data-age-picker]');
    var playBtn = root.querySelector('[data-play]');
    var playLabel = root.querySelector('[data-play-label]');

    var preference = window.matchMedia('(prefers-reduced-motion: reduce)');
    var reduceMotion = preference.matches;
    preference.addEventListener('change', function () {
        reduceMotion = preference.matches;
        playBtn.hidden = reduceMotion;
        if (reduceMotion) stopPlay(false);
        requestDraw();
    });
    var todayIndex = Number(root.getAttribute('data-today-index')) || (nodes.length - 1);
    var todayYear = Number(root.getAttribute('data-today-year')) || 2026;
    var lang = document.documentElement.lang || 'en';
    var numFmt;
    try { numFmt = new Intl.NumberFormat(lang); } catch (e) { numFmt = new Intl.NumberFormat('en'); }

    var AGES = nodes.map(function (btn) {
        return {
            el: btn,
            color: btn.getAttribute('data-color'),
            name: btn.getAttribute('data-name'),
            event: btn.getAttribute('data-event'),
            startYear: Number(btn.getAttribute('data-start-year')),
            endYear: Number(btn.getAttribute('data-end-year')),
            constId: btn.getAttribute('data-const'),
            vignette: btn.getAttribute('data-vignette') || '',
            href: btn.getAttribute('data-href'),
            today: btn.getAttribute('data-today') === 'true',
            lon: 0
        };
    });
    var N = AGES.length;
    AGES.forEach(function (a) { a.midYear = (a.startYear + a.endYear) / 2; });

    var LABELS = {
        play: playBtn.getAttribute('data-label-play') || 'Play',
        pause: playBtn.getAttribute('data-label-pause') || 'Pause',
        replay: playBtn.getAttribute('data-label-replay') || 'Replay'
    };

    // ---- Sky data ------------------------------------------------
    var sky = null;          // { stars: [[lon,lat,mag,bv],...], zodiac: [...] }
    var highestLatitude = 0;
    var constMap = {};       // id -> constellation record (+ labelLat)
    var lonKeys = null;      // [{year, lon}] keyframes for year -> longitude

    var catalogue = fetch(root.getAttribute('data-sky-url'))
        .then(function (r) { return r.json(); })
        .then(function (data) {
            sky = data;
            data.zodiac.forEach(function (c) {
                // Label sits above the figure: use the max ecliptic latitude.
                var maxLat = -90;
                c.lines.forEach(function (seg) {
                    seg.forEach(function (p) { if (p[1] > maxLat) maxLat = p[1]; });
                });
                c.labelLat = maxLat;
                highestLatitude = Math.max(highestLatitude, maxLat);
                constMap[c.id] = c;
            });
            // Unwrap the per-age constellation centres into a strictly
            // decreasing longitude sequence — the retrograde precession
            // drift. One Great Year = one full turn of real sky.
            var prev = null;
            AGES.forEach(function (a) {
                var c = constMap[a.constId] ? constMap[a.constId].center : 0;
                if (prev !== null) {
                    while (c > prev) c -= 360;
                    while (prev - c > 360) c += 360;
                }
                a.lon = c;
                prev = c;
            });
            lonKeys = AGES.map(function (a) { return { year: a.midYear, lon: a.lon }; });
            skyLon = targetLon = AGES[active].lon;
            requestDraw();
            return data;
        })
        .catch(function () { /* the DOM scene still works without the sky */ });

    // Piecewise-linear year -> ecliptic longitude of the equinox backdrop,
    // extrapolated at both ends with the mean precession rate.
    var RATE = -360 / 25920; // degrees per year (retrograde)
    function lonForYear(y) {
        if (!lonKeys) return 0;
        var first = lonKeys[0], last = lonKeys[lonKeys.length - 1];
        if (y <= first.year) return first.lon + (y - first.year) * RATE;
        if (y >= last.year) return last.lon + (y - last.year) * RATE;
        for (var i = 0; i < lonKeys.length - 1; i++) {
            var a = lonKeys[i], b = lonKeys[i + 1];
            if (y >= a.year && y <= b.year) {
                var t = (y - a.year) / (b.year - a.year);
                return a.lon + (b.lon - a.lon) * t;
            }
        }
        return last.lon;
    }

    function indexForYear(y) {
        for (var i = 0; i < N; i++) {
            if (y >= AGES[i].startYear && y < AGES[i].endYear) return i;
        }
        return y < AGES[0].startYear ? 0 : N - 1;
    }

    // ---- State ---------------------------------------------------
    var active = todayIndex;
    var mode = 'idle';            // 'idle' | 'play'
    var skyLon = 0;               // current (unwrapped) longitude at the sun
    var targetLon = 0;
    var dispYear = AGES[todayIndex].startYear;
    var targetYear = AGES[todayIndex].startYear;
    var sunY = 0;                 // sun y in px, anchored to the orb limb
    var targetSunY = 0;
    var playElapsed = 0;
    var PLAY_MS = 34000;
    var running = false;
    var visible = true;
    var lastT = 0;

    // The sun rides just above the Earth's limb; for "In the beginning"
    // (pre-arrival) it waits below the horizon and rises with Capricorn.
    var earthEl = root.querySelector('[data-earth-orb]');
    var horizonY = 0;
    function sunYFor(index) {
        return index === 0
            ? horizonY + Math.max(24, H * 0.035)
            : horizonY - Math.max(42, H * 0.075);
    }

    function eraLabel(y) {
        var r = Math.round(y);
        var abs = Math.abs(r);
        // Group digits only for 5-digit years — "21,810 BCE" but "2026 CE".
        var num = abs >= 10000 ? numFmt.format(abs) : String(abs);
        return (r < 0 ? root.dataset.bce : root.dataset.ce).replace('#', num);
    }

    // ---- Rendering -----------------------------------------------
    var W = 0, H = 0, dpr = 1;
    function resize() {
        var rect = stage.getBoundingClientRect();
        var ratio = Math.min(window.devicePixelRatio || 1, 2);
        var width = Math.max(1, Math.round(rect.width));
        var height = Math.max(1, Math.round(rect.height));
        // Read both positions before changing the canvas. An initial
        // observer notification can repeat the manual measurement.
        var horizon = earthEl ? earthEl.getBoundingClientRect().top - rect.top : height * 0.72;
        if (W === width && H === height && dpr === ratio && horizonY === horizon) return;
        W = width;
        H = height;
        dpr = ratio;
        horizonY = horizon;
        canvas.width = W * dpr;
        canvas.height = H * dpr;
        canvas.style.width = W + 'px';
        canvas.style.height = H + 'px';
        targetSunY = sunYFor(active);
        sunY = targetSunY;
        requestDraw();
    }

    // Read the same Bifrost tokens for both canvases, including paused frames.
    var palette = {};
    var redrawGuide;
    function refreshPalette() {
        var style = getComputedStyle(root);
        ['axis', 'grid', 'star', 'cool', 'warm'].forEach(function (name) {
            palette[name] = style.getPropertyValue('--sky-' + name).trim();
        });
        palette.light = style.getPropertyValue('--sky-light').trim() === '1';
        palette.paper = style.getPropertyValue('--color-background').trim();
        palette.accent = style.getPropertyValue('--age-accent').trim();
        if (redrawGuide) redrawGuide();
        requestDraw();
    }

    function wrap180(d) {
        d = d % 360;
        if (d > 180) d -= 360;
        if (d < -180) d += 360;
        return d;
    }

    // The same label voice as the guide's drawings.
    var labelFont = getComputedStyle(root).getPropertyValue('--font-family-tech').trim() || 'monospace';

    function starColor(bv) {
        return bv < 0.1 ? palette.cool : bv < 0.7 ? palette.star : palette.warm;
    }

    function draw(now) {
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.clearRect(0, 0, W, H);
        if (!sky) return;

        var accent = palette.accent;
        var fov = Math.min(88, Math.max(52, W / 15));  // horizontal degrees
        // Fit the tallest figure plus its label in the sky above the Sun.
        // Keep a single scale for every age so the stars never jump on selection.
        var latitudeScale = 0.92;
        var heightLimit = Math.max(1, sunYFor(1) - 36) / (highestLatitude * latitudeScale);
        var ppd = Math.min(W / fov, heightLimit);
        var cx = W / 2;
        var t = now / 1000;

        function sx(lon) { return cx - wrap180(lon - skyLon) * ppd; }
        function sy(lat) { return sunY - lat * ppd * latitudeScale; }

        // Ecliptic line — a faint dotted guide through the sun.
        ctx.save();
        ctx.strokeStyle = palette.star;
        ctx.globalAlpha = 0.18;
        ctx.lineWidth = 1;
        ctx.setLineDash([1, 7]);
        ctx.beginPath();
        ctx.moveTo(0, sunY);
        ctx.lineTo(W, sunY);
        ctx.stroke();
        ctx.restore();

        // Stars.
        ctx.save();
        var margin = 30;
        for (var i = 0; i < sky.stars.length; i++) {
            var s = sky.stars[i];
            var x = sx(s[0]);
            if (x < -margin || x > W + margin) continue;
            var y = sy(s[1]);
            if (y < -margin || y > H + margin) continue;
            var mag = s[2];
            var r = Math.max(0.6, 2.5 - mag * 0.42);
            var a = Math.max(0.10, Math.min(0.95, 1.12 - mag * 0.185));
            if (!reduceMotion && mag > 1.8) {
                a *= 0.82 + 0.18 * Math.sin(t * 1.9 + i * 2.399);
            }
            ctx.beginPath();
            ctx.fillStyle = starColor(s[3]);
            ctx.globalAlpha = a;
            ctx.arc(x, y, r, 0, 6.2832);
            ctx.fill();
            if (mag < 1.6) {
                ctx.beginPath();
                ctx.globalAlpha = a * 0.16;
                ctx.arc(x, y, r * 3.2, 0, 6.2832);
                ctx.fill();
            }
        }

        ctx.restore();

        // Constellation figures. Labels wait until every line is drawn.
        var labels = [];
        var activeId = AGES[active].constId;
        for (var z = 0; z < sky.zodiac.length; z++) {
            var c = sky.zodiac[z];
            var isActive = c.id === activeId;
            var lx = sx(c.center);
            if (lx < -W * 0.6 || lx > W * 1.6) continue;

            ctx.save();
            if (isActive) {
                ctx.strokeStyle = accent;
                ctx.globalAlpha = 0.85;
                ctx.lineWidth = 1.4;
                ctx.shadowColor = accent;
                ctx.shadowBlur = palette.light ? 0 : 9;
            } else {
                ctx.strokeStyle = palette.star;
                ctx.globalAlpha = 0.25;
                ctx.lineWidth = 1;
            }
            ctx.lineJoin = 'round';
            ctx.lineCap = 'round';
            for (var l = 0; l < c.lines.length; l++) {
                var seg = c.lines[l];
                ctx.beginPath();
                for (var p = 0; p < seg.length; p++) {
                    var px = sx(seg[p][0]);
                    var py = sy(seg[p][1]);
                    if (p === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
                }
                ctx.stroke();
            }
            // Vertex dots on the active figure make the stick stars pop.
            if (isActive) {
                ctx.shadowBlur = palette.light ? 0 : 6;
                ctx.fillStyle = palette.star;
                for (var l2 = 0; l2 < c.lines.length; l2++) {
                    for (var p2 = 0; p2 < c.lines[l2].length; p2++) {
                        var vx = sx(c.lines[l2][p2][0]);
                        var vy = sy(c.lines[l2][p2][1]);
                        ctx.beginPath();
                        ctx.arc(vx, vy, 1.7, 0, 6.2832);
                        ctx.fill();
                    }
                }
            }
            ctx.restore();

            // Latin name above the figure.
            labels.push({ text: (copy.signs[c.id] || c.name).toLocaleUpperCase(lang), x: lx, y: Math.max(20, sy(c.labelLat) - 16), active: isActive });
        }

        // A halo in the page colour keeps names legible over lines. The active
        // name goes first; others give way to it and to the edges.
        labels.sort(function (a, b) { return b.active - a.active; });
        var placed = [];
        ctx.save();
        ctx.font = '500 11px ' + labelFont;
        try { ctx.letterSpacing = '2px'; } catch (e) { /* older engines */ }
        ctx.textAlign = 'center';
        ctx.lineJoin = 'round';
        ctx.lineWidth = 5;
        ctx.strokeStyle = palette.paper;
        labels.forEach(function (item) {
            var half = ctx.measureText(item.text).width / 2 + 12;
            if (item.x < 0 || item.x > W) return;
            var x = Math.max(half, Math.min(W - half, item.x));
            if (placed.some(function (p) {
                return Math.abs(p.x - x) < p.half + half && Math.abs(p.y - item.y) < 18;
            })) return;
            placed.push({ x: x, y: item.y, half: half });
            ctx.globalAlpha = 0.85;
            ctx.strokeText(item.text, x, item.y);
            ctx.globalAlpha = item.active ? 1 : 0.72;
            ctx.fillStyle = item.active ? accent : palette.star;
            ctx.fillText(item.text, x, item.y);
        });
        ctx.restore();

        // ---- The Sun at the vernal-equinox point ----
        var breath = reduceMotion ? 1 : 0.94 + 0.06 * Math.sin(t * 0.9);
        var coreR = Math.max(8, Math.min(W, H) * 0.012);

        // Accent-tinted corona, breathing slowly.
        ctx.save();
        ctx.globalCompositeOperation = palette.light ? 'source-over' : 'screen';
        var corona = ctx.createRadialGradient(cx, sunY, 0, cx, sunY, Math.min(W, H) * 0.34);
        corona.addColorStop(0, palette.light ? '#f3eaa0' : 'rgba(255,250,235,0.55)');
        corona.addColorStop(0.12, (palette.light ? 'rgba(247,169,156,' : 'rgba(255,242,205,') + (0.30 * breath).toFixed(3) + ')');
        corona.addColorStop(0.4, 'rgba(255,232,185,' + (0.10 * breath).toFixed(3) + ')');
        corona.addColorStop(1, 'rgba(255,230,180,0)');
        ctx.fillStyle = corona;
        ctx.fillRect(0, 0, W, H);

        // Horizontal lens streak hugging the ecliptic.
        ctx.translate(cx, sunY);
        ctx.scale(1, 0.045);
        var streak = ctx.createRadialGradient(0, 0, 0, 0, 0, W * 0.30);
        streak.addColorStop(0, 'rgba(255,248,225,0.55)');
        streak.addColorStop(0.35, 'rgba(255,240,200,0.16)');
        streak.addColorStop(1, 'rgba(255,235,190,0)');
        ctx.fillStyle = streak;
        ctx.beginPath();
        ctx.arc(0, 0, W * 0.30, 0, 6.2832);
        ctx.fill();
        ctx.restore();

        // Vertical diffraction spike, softer than the streak.
        ctx.save();
        ctx.globalCompositeOperation = palette.light ? 'source-over' : 'screen';
        ctx.translate(cx, sunY);
        ctx.scale(0.018, 1);
        var spike = ctx.createRadialGradient(0, 0, 0, 0, 0, coreR * 14);
        spike.addColorStop(0, 'rgba(255,248,225,0.5)');
        spike.addColorStop(0.5, 'rgba(255,240,200,0.12)');
        spike.addColorStop(1, 'rgba(255,235,190,0)');
        ctx.fillStyle = spike;
        ctx.beginPath();
        ctx.arc(0, 0, coreR * 14, 0, 6.2832);
        ctx.fill();
        ctx.restore();

        // Chromatic rim + crisp core.
        ctx.save();
        ctx.beginPath();
        ctx.fillStyle = palette.light ? palette.axis : 'rgba(255,236,190,0.85)';
        ctx.shadowColor = accent;
        ctx.shadowBlur = palette.light ? 0 : 34;
        ctx.arc(cx, sunY, coreR * 1.5, 0, 6.2832);
        ctx.fill();
        ctx.beginPath();
        ctx.fillStyle = '#fffdf6';
        ctx.shadowColor = 'rgba(255,244,210,0.95)';
        ctx.shadowBlur = palette.light ? 0 : 22;
        ctx.arc(cx, sunY, coreR, 0, 6.2832);
        ctx.fill();
        ctx.restore();

        // Equinox tick under the sun, pointing at the horizon.
        ctx.save();
        ctx.strokeStyle = accent;
        ctx.globalAlpha = 0.55;
        ctx.lineWidth = 1;
        ctx.setLineDash([3, 4]);
        ctx.beginPath();
        ctx.moveTo(cx, sunY + coreR + 10);
        ctx.lineTo(cx, sunY + Math.max(30, H * 0.06));
        ctx.stroke();
        ctx.restore();
    }

    // ---- State application ---------------------------------------
    function applyAge(i, opts) {
        opts = opts || {};
        active = i;
        picker.value = String(i);
        root.dataset.selectedAge = i;
        root.dispatchEvent(new CustomEvent('agechange', { detail: i }));
        var age = AGES[i];

        nodes.forEach(function (n, k) {
            n.classList.toggle('is-active', k === i);
            n.setAttribute('aria-pressed', String(k === i));
        });
        earths.forEach(function (e, k) { e.classList.toggle('is-active', k === i); });
        root.setAttribute('data-active-color', age.color);
        palette.accent = getComputedStyle(root).getPropertyValue('--age-accent').trim();

        if (hudGlyph) {
            var g = age.el.querySelector('[data-glyph-src]');
            if (g) hudGlyph.innerHTML = g.innerHTML;
        }
        if (hudName) hudName.textContent = age.name;
        if (hudSpan) hudSpan.textContent = age.el.getAttribute('data-span') || eraLabel(age.startYear) + ' – ' + eraLabel(age.endYear);
        if (elEvent) elEvent.textContent = age.event;
        if (elArt && elArtImg && age.vignette && elArtImg.getAttribute('src') !== age.vignette) {
            elArtImg.classList.add('is-swapping');
            var swapTo = age.vignette;
            var reveal = function () {
                if (elArtImg.getAttribute('src') === swapTo) elArtImg.classList.remove('is-swapping');
            };
            elArtImg.addEventListener('load', reveal, { once: true });
            if (elArtAvif) elArtAvif.srcset = swapTo.replace('.webp', '.avif');
            elArtImg.src = swapTo;
            elArtImg.alt = age.name;
            if (elArtImg.complete) reveal();
        }
        if (elCta) elCta.setAttribute('href', age.href);
        if (deckCta) deckCta.setAttribute('href', age.href);
        if (elToday) elToday.hidden = !age.today;

        targetLon = age.lon;
        targetSunY = sunYFor(i);
        if (!opts.keepYear) targetYear = age.startYear;
        requestDraw();
    }

    function setPlayState(state) {
        root.setAttribute('data-play-state', state);
        playBtn.setAttribute('data-play-state', state);
        var key = state === 'pause' ? 'pause' : (state === 'replay' ? 'replay' : 'play');
        if (playLabel) playLabel.textContent = LABELS[key];
        playBtn.setAttribute('aria-label', LABELS[key]);
    }

    function stopPlay(finished) {
        playElapsed = 0;
        mode = 'idle';
        setPlayState(finished ? 'replay' : 'play');
        if (finished) {
            applyAge(todayIndex);
            targetYear = todayYear;
        }
    }

    function startPlay() {
        mode = 'play';
        setPlayState('pause');
        lastT = performance.now();
        if (!playElapsed) {
            applyAge(0, { keepYear: true });
            dispYear = AGES[0].startYear;
        }
        requestDraw();
    }

    playBtn.addEventListener('click', function () {
        if (mode === 'play') {
            mode = 'idle';
            targetLon = skyLon;
            targetSunY = sunY;
            targetYear = dispYear;
            setPlayState('play');
            return;
        }
        startPlay();
    });

    nodes.forEach(function (node, i) {
        node.addEventListener('click', function () {
            stopPlay(false);
            applyAge(i);
        });
    });

    picker.addEventListener('change', function () {
        stopPlay(false);
        applyAge(Number(picker.value));
    });

    // Keyboard on the stage: arrows step through the ages.
    stage.setAttribute('tabindex', '0');
    stage.addEventListener('keydown', function (e) {
        if (e.target === picker) return;
        if (e.key === (rtl ? 'ArrowLeft' : 'ArrowRight') || e.key === 'ArrowDown') { e.preventDefault(); stopPlay(false); applyAge(Math.min(active + 1, N - 1)); }
        else if (e.key === (rtl ? 'ArrowRight' : 'ArrowLeft') || e.key === 'ArrowUp') { e.preventDefault(); stopPlay(false); applyAge(Math.max(active - 1, 0)); }
        else if (e.key === 'Home') { e.preventDefault(); stopPlay(false); applyAge(0); }
        else if (e.key === 'End') { e.preventDefault(); stopPlay(false); applyAge(todayIndex); }
    });

    // Horizontal drag on the stage scrubs through the ages.
    var dragging = false, dragStartX = 0, dragStartIdx = 0;
    stage.addEventListener('pointerdown', function (e) {
        if (!e.isPrimary || e.button !== 0) return;
        dragging = true;
        dragStartX = e.clientX;
        dragStartIdx = active;
        stage.setPointerCapture(e.pointerId);
    });
    stage.addEventListener('pointermove', function (e) {
        if (!dragging) return;
        var dx = e.clientX - dragStartX;
        // A quarter of the stage width sweeps one age; drag right = back in time.
        var step = Math.round((rtl ? dx : -dx) / (W / 4));
        var idx = Math.min(N - 1, Math.max(0, dragStartIdx + step));
        if (idx !== active) { stopPlay(false); applyAge(idx); }
    });
    ['pointerup', 'pointercancel'].forEach(function (ev) {
        stage.addEventListener(ev, function () { dragging = false; });
    });

    // One player, including its controls, for both the page and the cinema.
    // The modal keeps keyboard focus inside and provides a native Escape exit.
    var cinema = root.querySelector('.chronology__cinema');
    var expand = root.querySelector('[data-expand]');
    if (preview) {
        expand.hidden = false;
        expand.setAttribute('aria-label', copy.closeSky);
        expand.setAttribute('aria-expanded', 'true');
        expand.title = copy.closeSky;
        root.querySelector('[data-expand-label]').textContent = copy.closeSky;
        expand.addEventListener('click', function () { cinema.close(); });
    } else if (cinema && typeof cinema.showModal === 'function') {
        var player = root.querySelector('.chronology__player');
        function expanded(on) {
            var label = on ? copy.leave : copy.full;
            expand.setAttribute('aria-expanded', String(on));
            expand.setAttribute('aria-label', label);
            expand.title = label;
            root.querySelector('[data-expand-label]').textContent = label;
            expand.focus({ preventScroll: true });
            resize();
        }
        expand.hidden = false;
        expand.addEventListener('click', function () {
            if (cinema.open) return cinema.close();
            cinema.appendChild(player);
            cinema.showModal();
            expanded(true);
        });
        cinema.addEventListener('close', function () {
            cinema.after(player);
            expanded(false);
        });
    }

    // ---- Animation loop ------------------------------------------
    var rafId = null;
    function requestDraw() { ensureLoop(); }

    function tick(now) {
        rafId = null;
        var dt = Math.min(0.1, (now - (lastT || now)) / 1000);
        lastT = now;
        var needMore = false;

        if (mode === 'play') {
            // Count rendered time only. A hidden tab or a trip back to
            // the guide must not skip the intervening ages.
            playElapsed += Math.max(0, dt * 1000);
            var p = Math.min(1, playElapsed / PLAY_MS);
            // Ease only the ends; the long middle stays linear so the
            // precession reads as a steady drift.
            var e = p < 0.04 ? (p * p) / 0.04 : (p > 0.96 ? 1 - ((1 - p) * (1 - p)) / 0.04 : p);
            var year = AGES[0].startYear + (todayYear - AGES[0].startYear) * e;
            dispYear = year;
            targetYear = year;
            if (lonKeys) { skyLon = lonForYear(year); targetLon = skyLon; }
            var idx = indexForYear(year);
            if (idx !== active) applyAge(idx, { keepYear: true });
            targetSunY = sunYFor(idx);
            sunY += (targetSunY - sunY) * Math.min(1, dt * 3);
            if (p >= 1) stopPlay(true); else needMore = true;
        } else {
            var k = reduceMotion ? 1 : Math.min(1, dt * 3.2);
            skyLon += (targetLon - skyLon) * k;
            dispYear += (targetYear - dispYear) * (reduceMotion ? 1 : Math.min(1, dt * 4));
            sunY += (targetSunY - sunY) * k;
            if (Math.abs(targetLon - skyLon) > 0.01 || Math.abs(targetYear - dispYear) > 0.6 ||
                Math.abs(targetSunY - sunY) > 0.4) {
                needMore = true;
            } else {
                skyLon = targetLon;
                dispYear = targetYear;
                sunY = targetSunY;
            }
        }

        if (hudYear) hudYear.textContent = eraLabel(dispYear);
        root.style.setProperty('--sun-y', sunY.toFixed(1) + 'px');
        draw(now);

        // Twinkle keeps the sky alive while visible (unless reduced motion).
        if (!reduceMotion && visible && sky) needMore = true;
        if (needMore && visible) ensureLoop();
    }

    function ensureLoop() {
        if (rafId === null && visible) rafId = requestAnimationFrame(tick);
    }

    // Pause the loop when the stage is offscreen or the tab is hidden.
    function setVisible(v) {
        visible = v;
        if (v) { lastT = 0; ensureLoop(); }
        else if (rafId !== null) { cancelAnimationFrame(rafId); rafId = null; }
    }
    var inView = true;
    if ('IntersectionObserver' in window) {
        new IntersectionObserver(function (entries) {
            inView = entries[0].isIntersecting;
            setVisible(inView && !document.hidden);
        }, { threshold: 0.02 }).observe(stage);
    }
    document.addEventListener('visibilitychange', function () {
        setVisible(inView && !document.hidden);
    });

    if ('ResizeObserver' in window) {
        new ResizeObserver(resize).observe(stage);
    } else {
        window.addEventListener('resize', resize);
    }

    // Deep-link: /timeline/chronology/?age=N opens on that node.
    var qAge = new URLSearchParams(location.search).get('age');
    var hasAge = /^\d+$/.test(qAge) && Number(qAge) < N;
    var startIndex = hasAge ? Number(qAge) : todayIndex;

    if (!preview) {
        root.querySelector('#observatory').hidden = false;
        root.querySelector('#age-list').hidden = true;
        root.querySelector('[data-explore]').href = '#observatory';
    }
    playBtn.hidden = reduceMotion;
    refreshPalette();
    if (window.MutationObserver) {
        new MutationObserver(refreshPalette).observe(document.documentElement, {
            attributes: true, attributeFilter: ['data-theme']
        });
        window.matchMedia('(prefers-color-scheme: light)').addEventListener('change', refreshPalette);
    }
    if (!preview && window.mountWheel) {
        redrawGuide = window.mountWheel(root, catalogue, AGES, startIndex, preference, palette);
    }
    resize();
    setPlayState('play');
    applyAge(startIndex);
    if (!preview && ((hasAge && !location.hash) || location.hash === '#observatory')) {
        root.querySelector('#observatory').scrollIntoView({behavior: 'instant'});
    } else if (redrawGuide && location.hash === '#guide') {
        root.querySelector('#guide').scrollIntoView({behavior: 'instant'});
    }
    dispYear = targetYear = (startIndex === todayIndex) ? todayYear : AGES[startIndex].startYear;
    skyLon = targetLon;
    sunY = targetSunY;
    ensureLoop();
});
