// Listen-to-this-page feature
//
// Three engines, tried in this order:
//   - "prerecorded": pre-rendered ElevenLabs audio play for the current
//                    library book + language + chapter, if a manifest is
//                    published at assets.wheelofheaven.world. Highest
//                    fidelity; paragraph highlight driven by a timing
//                    sidecar against audio.currentTime.
//   - "studio":      neural TTS generated in-browser, selected per-language:
//                       en, de, fr, es, ru, ko       → MMS-TTS via transformers.js v4
//                       zh, zh-Hant                  → Piper
//                       anything else / load failure → silently falls back to system
//   - "system":      browser SpeechSynthesis — instant, free, quality varies by OS
//
// The user toggle ("System" / "Studio") chooses between the two GENERATED
// engines. The prerecorded engine is preferred silently when available — no
// UI for it; if the manifest exists for this page, you get the audio play.
// Engine preference is persisted in localStorage under `woh:listen:engine`.
//
// Playback is unit-based: the page is split into an ordered list of reading
// units. On library-book pages each unit is one verse paragraph (carrying its
// DOM id `c{ch}p{n}`); elsewhere units are sentence-sized chunks of the page
// text with no id. All three engines report the index of the unit currently
// being read, which drives the reading highlight (library pages) and the
// progress bar.

(function () {
    const triggers = Array.from(document.querySelectorAll('.listen-trigger'));
    if (!triggers.length) return;
    const trigger = triggers[0];

    const player = document.getElementById('audioPlayer');
    if (!player) {
        // A page without the player cannot play: no button that does nothing.
        triggers.forEach((t) => { t.hidden = true; });
        return;
    }
    const playPauseBtn = document.getElementById('audioPlayPause');
    const closeBtn = document.getElementById('audioClose');
    const progressFill = document.getElementById('audioProgressFill');
    const progressHandle = document.getElementById('audioProgressHandle');
    const timeCurrent = document.getElementById('audioTimeCurrent');
    const timeTotal = document.getElementById('audioTimeTotal');
    const titleEl = document.querySelector('.audio-player__title-text');
    // v4.3 — chapter title + jump overlay
    const chapterTextEl = document.querySelector('.audio-player__chapter-text');
    // The chapter-jump trigger moved into the expanded panel; the title/
    // subtitle meta area is now the expand toggle instead.
    const titleButton = document.getElementById('audioChaptersBtn');
    const expandToggle = document.getElementById('audioExpandToggle');
    const audioPanel = document.getElementById('audioPanel');
    const chapterMenu = document.getElementById('audioChapterMenu');
    const citesOption = document.getElementById('audioCitesOption');
    const citesToggle = document.getElementById('audioCitesToggle');
    const titleBookRow = document.querySelector('.audio-player__title-row--book');
    const titleChapterRow = document.querySelector('.audio-player__title-row--chapter');
    const loadingEl = document.getElementById('audioLoading');
    const loadingLabel = document.getElementById('audioLoadingLabel');

    const STORAGE_KEY = 'woh:listen:engine';
    const hasWebSpeech = 'speechSynthesis' in window;

    if (!hasWebSpeech && !window.WebAssembly) {
        triggers.forEach((t) => { t.style.display = 'none'; });
        return;
    }

    // --- Listening position --------------------------------------------------
    //
    // Mirrors woh_library_progress / woh_page_progress so an interrupted
    // listen becomes an open item in the Continue surface rather than
    // vanishing when the tab closes. Keyed by locale-stripped path, so a
    // page listened to in French and then in English is one entry.
    //
    //   woh_listen_progress  { "<path>": { path, title, section, chapter,
    //                                      chapterTitle, percent, seconds,
    //                                      duration, lang, updatedAt } }
    //
    // Only the prerecorded engine has a real clock; the studio/system
    // engines report unit boundaries, which still give a usable percent.
    const listenProgress = (function () {
        const KEY = 'woh_listen_progress';
        const LOCALES = ['de', 'es', 'fr', 'ja', 'ko', 'ru', 'zh', 'zh-Hant', 'he'];
        // Past this the session is finished, not resumable.
        const DONE_PERCENT = 97;
        // A listen is a continuous write source; throttle so a 40-minute
        // chapter costs a handful of localStorage writes, not thousands.
        const SAVE_INTERVAL_MS = 5000;

        let lastWrite = 0;
        let chapter = null;
        let chapterTitle = '';
        let pending = null;

        function canonicalPath() {
            const parts = window.location.pathname.split('/').filter(Boolean);
            if (parts.length && LOCALES.includes(parts[0])) parts.shift();
            return parts.length ? `/${parts.join('/')}/` : '/';
        }

        function pageTitle() {
            const h1 = document.querySelector('main h1');
            const text = (h1?.textContent || '').trim();
            return text || (document.title || '').split('|')[0].trim();
        }

        function readStore() {
            try {
                const raw = localStorage.getItem(KEY);
                const parsed = raw ? JSON.parse(raw) : null;
                return parsed && typeof parsed === 'object' ? parsed : {};
            } catch (e) {
                return {};
            }
        }

        function writeStore(store) {
            try {
                localStorage.setItem(KEY, JSON.stringify(store));
            } catch (e) { /* quota or private mode — listening still works */ }
        }

        function announce() {
            document.dispatchEvent(new CustomEvent('woh:continue-changed'));
        }

        function commit(record) {
            const store = readStore();
            const path = canonicalPath();
            const existed = Object.prototype.hasOwnProperty.call(store, path);

            if (record.percent >= DONE_PERCENT) {
                if (!existed) return;
                delete store[path];
                writeStore(store);
                announce();
                return;
            }

            const parts = path.split('/').filter(Boolean);
            store[path] = {
                path,
                title: pageTitle(),
                section: parts[0] || '',
                chapter,
                chapterTitle,
                percent: Math.round(record.percent),
                seconds: record.seconds || 0,
                duration: record.duration || 0,
                lang: document.documentElement.lang || 'en',
                updatedAt: new Date().toISOString()
            };
            writeStore(store);
            if (!existed) announce();
        }

        return {
            setChapter(n, title) {
                chapter = n != null ? n : null;
                chapterTitle = title || '';
            },
            /**
             * @param {number} percent  0–100 through the current chapter
             */
            save(percent, seconds, duration) {
                if (typeof percent !== 'number' || Number.isNaN(percent)) return;
                pending = { percent, seconds, duration };
                const now = Date.now();
                if (now - lastWrite < SAVE_INTERVAL_MS) return;
                lastWrite = now;
                commit(pending);
            },
            /** Write whatever the last tick reported, ignoring the throttle. */
            flush() {
                if (!pending) return;
                lastWrite = Date.now();
                commit(pending);
            },
            clear() {
                const store = readStore();
                const path = canonicalPath();
                if (!store[path]) return;
                delete store[path];
                writeStore(store);
                pending = null;
                announce();
            }
        };
    })();

    window.addEventListener('pagehide', () => listenProgress.flush());
    document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'hidden') listenProgress.flush();
    });

    // --- Language routing ----------------------------------------------------

    // Returns the page's primary language tag as ['family', 'fullTag'].
    // e.g. zh-Hant → ['zh', 'zh-Hant'], en-US → ['en', 'en-US'].
    function detectPageLang() {
        const raw = (document.documentElement.lang || 'en').trim();
        const family = raw.split('-')[0].toLowerCase();
        return { family, tag: raw };
    }

    // MMS-TTS (Meta MMS / VITS) model per language family — the languages
    // transformers.js can synthesize directly with no romanization step.
    // Each model IS the language; output is { audio: Float32Array,
    // sampling_rate: 16000 }. Japanese and Chinese aren't in this set
    // (Chinese is handled by Piper below; Japanese falls back to system).
    const MMS_MODELS = {
        en: 'Xenova/mms-tts-eng',
        de: 'Xenova/mms-tts-deu',
        fr: 'Xenova/mms-tts-fra',
        es: 'Xenova/mms-tts-spa',
        ru: 'Xenova/mms-tts-rus',
        ko: 'Xenova/mms-tts-kor',
    };

    // Which studio sub-engine handles this language, or null if unsupported
    // (in which case studio silently falls back to the system voice).
    function studioEngineFor({ family, tag }) {
        if (MMS_MODELS[family]) return 'mms';
        if (family === 'zh') return 'piper';
        return null;
    }

    // Default Piper voice ID per language. These follow rhasspy's naming
    // convention; verify with `piper-tts-web` when testing.
    const PIPER_VOICES = {
        'zh-CN': 'zh_CN-huayan-medium',
        'zh-Hant': 'zh_CN-huayan-medium',     // no zh_TW voice in piper-voices as of writing; falls through to Mandarin
        'zh': 'zh_CN-huayan-medium',
    };

    function piperVoiceFor({ family, tag }) {
        return PIPER_VOICES[tag] || PIPER_VOICES[family] || 'zh_CN-huayan-medium';
    }

    // --- State ---------------------------------------------------------------

    let currentEngine = null;
    let engineName = localStorage.getItem(STORAGE_KEY) || 'system';
    let isPlaying = false;
    let isPaused = false;
    let estimatedDuration = 0;
    // Once a studio model fails/hangs in this session, route to the system
    // voice without flipping the user's saved preference. Reset when the user
    // explicitly toggles the engine, so they can retry.
    let studioFailedThisSession = false;

    // Unit-based playback state. playQueue holds the ordered reading units for
    // the current session; each is { id, text } where id is a paragraph DOM id
    // on library pages or null elsewhere. lastHighlightedId tracks the verse
    // currently carrying the reading highlight so we can clear it.
    let playQueue = [];
    let lastHighlightedId = null;

    // --- DOM helpers ---------------------------------------------------------

    // Flat page-text extraction, used as the non-library fallback and as the
    // basis for sentence chunking.
    function getContentText() {
        const selectors = [
            '.wiki__content',
            '.article__content',
            '.essentials__content',
            '.resources__content',
            '.library-book__content',
            '.library__content',
            'article .content',
            'article',
        ];
        for (const selector of selectors) {
            const el = document.querySelector(selector);
            if (!el) continue;
            const clone = el.cloneNode(true);
            clone
                .querySelectorAll(
                    'script, style, nav, .toc, .breadcrumbs, .listen-trigger, .audio-player, sup, .wiki-cite'
                )
                .forEach((n) => n.remove());
            return (clone.textContent || clone.innerText).replace(/\s+/g, ' ').trim();
        }
        return '';
    }

    // Build the ordered list of reading units for the current page.
    //   - Library books → one unit per verse paragraph, carrying its DOM id so
    //     the unit can be highlighted and scrolled to as it plays. Only the
    //     primary reading line is spoken (translation, or original when there
    //     is no translation); the inline commentary button, citation marks,
    //     interlinear and reference lines are excluded.
    //   - Everything else → sentence-sized chunks of the flat page text, with
    //     id null (no highlight, but still drives unit-based progress).
    function getReadingUnits() {
        const libContent = document.querySelector('.library-book__content');
        if (libContent) {
            const units = [];
            libContent.querySelectorAll('.library-book__paragraph').forEach((p) => {
                if (!p.id) return;
                let text = '';
                const translation = p.querySelector('.library-book__para-translation');
                if (translation) {
                    const clone = translation.cloneNode(true);
                    clone
                        .querySelectorAll('.library-book__commentary-link, .library-book__cite, button, sup')
                        .forEach((n) => n.remove());
                    text = (clone.textContent || '').replace(/\s+/g, ' ').trim();
                }
                if (!text) {
                    const original = p.querySelector('.library-book__para-original');
                    if (original) text = (original.textContent || '').replace(/\s+/g, ' ').trim();
                }
                if (text) units.push({ id: p.id, text });
            });
            if (units.length) return units;
        }

        const blob = getContentText();
        if (!blob) return [];
        return chunkText(blob).map((t) => ({ id: null, text: t }));
    }

    function formatTime(seconds) {
        const mins = Math.floor(seconds / 60);
        const secs = Math.floor(seconds % 60);
        return `${mins}:${secs.toString().padStart(2, '0')}`;
    }

    // Bar + current-time reflect the fraction of units completed. We don't know
    // real audio duration for the studio engines, so progress advances at unit
    // boundaries rather than via a wall-clock timer — honest, if stepwise.
    function setProgressFraction(fraction) {
        const percent = Math.max(0, Math.min(fraction, 1)) * 100;
        progressFill.style.width = `${percent}%`;
        progressHandle.style.left = `${percent}%`;
        const ap = document.getElementById('audioProgress');
        if (ap) { ap.setAttribute('aria-valuenow', Math.round(percent)); ap.setAttribute('aria-valuetext', `${Math.round(percent)}%`); }
        // v4.4 — keep the play-button progress ring in sync too.
        if (playPauseBtn) playPauseBtn.style.setProperty('--progress', percent.toFixed(2));
        timeCurrent.textContent = formatTime((fraction || 0) * estimatedDuration);
    }

    // --- Reading highlight (library pages) -----------------------------------

    function clearHighlight() {
        if (!lastHighlightedId) return;
        const prev = document.getElementById(lastHighlightedId);
        if (prev) prev.classList.remove('library-book__paragraph--reading');
        lastHighlightedId = null;
    }

    function highlightUnit(id) {
        clearHighlight();
        if (!id) return;
        const el = document.getElementById(id);
        if (!el) return;
        el.classList.add('library-book__paragraph--reading');
        lastHighlightedId = id;
        // Auto-scroll only when the verse isn't comfortably in view, so we
        // don't yank the page on every boundary while the reader is already
        // looking at the right place.
        const rect = el.getBoundingClientRect();
        const fullyVisible = rect.top >= 80 && rect.bottom <= window.innerHeight - 120;
        if (!fullyVisible) el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }

    function showPlayer() {
        player.classList.add('audio-player--visible');
        player.setAttribute('aria-hidden', 'false');
        // `inert` mirrors aria-hidden but also removes the panel from the
        // tab order. Without it, the play/pause/close buttons remain
        // focusable even while the player is visually offscreen.
        player.removeAttribute('inert');
        document.body.classList.add('has-audio-player');
    }

    function hidePlayer() {
        player.classList.remove('audio-player--visible');
        // Collapse the expanded panel so it reopens compact next time.
        expandPlayer(false);
        player.setAttribute('aria-hidden', 'true');
        player.setAttribute('inert', '');
        document.body.classList.remove('has-audio-player');
    }

    const labelPlay = player.dataset.labelPlay || 'Play';
    const labelPause = player.dataset.labelPause || 'Pause';
    const labelThisPage = player.dataset.labelThisPage || 'This page';

    // The buttons in the page say what a click will do now: play or pause.
    triggers.forEach((t) => {
        t.dataset.labelIdle = t.getAttribute('aria-label') || labelPlay;
        t.dataset.titleIdle = t.title || t.dataset.labelIdle;
        t.insertAdjacentHTML('beforeend', '<svg class="listen-trigger__pause" width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><rect x="6" y="4" width="4" height="16"/><rect x="14" y="4" width="4" height="16"/></svg>');
    });

    function updatePlayState(playing) {
        triggers.forEach((t) => {
            const label = playing ? labelPause : t.dataset.labelIdle;
            t.classList.toggle('listen-trigger--playing', playing);
            t.setAttribute('aria-label', label);
            t.title = playing ? labelPause : t.dataset.titleIdle;
            const caption = t.querySelector('[data-listen-label]');
            if (caption) caption.textContent = label;
        });
        if (playing) {
            player.classList.add('audio-player--playing');
            player.classList.remove('audio-player--paused');
            playPauseBtn.setAttribute('aria-label', labelPause);
        } else {
            player.classList.remove('audio-player--playing');
            player.classList.add('audio-player--paused');
            playPauseBtn.setAttribute('aria-label', labelPlay);
        }
    }

    function showLoading(message) {
        if (!loadingEl) return;
        loadingLabel.textContent = message;
        loadingEl.classList.add('audio-player__loading--visible');
        player.classList.add('audio-player--loading');
    }

    function hideLoading() {
        if (!loadingEl) return;
        loadingEl.classList.remove('audio-player__loading--visible');
        player.classList.remove('audio-player--loading');
    }

    // --- Shared chunker ------------------------------------------------------

    function chunkText(text, maxChars = 480) {
        const sentences = text.match(/[^.!?。！？]+[.!?。！？]+|\s*[^.!?。！？]+$/g) || [text];
        const chunks = [];
        let buf = '';
        for (const s of sentences) {
            const piece = s.trim();
            if (!piece) continue;
            if ((buf + ' ' + piece).trim().length > maxChars && buf) {
                chunks.push(buf.trim());
                buf = piece;
            } else {
                buf = buf ? buf + ' ' + piece : piece;
            }
        }
        if (buf.trim()) chunks.push(buf.trim());
        return chunks;
    }

    // --- Engine: System (Web Speech) -----------------------------------------
    //
    // Speaks one utterance per unit, chaining on `onend`, so the controller
    // learns which unit is playing (onUnitStart) and can highlight it.

    function createSystemEngine() {
        let units = [];
        let index = 0;
        let stopped = false;
        let cbs = null;

        function pickVoice(utterance) {
            const lang = detectPageLang();
            const voices = window.speechSynthesis.getVoices();
            const langMatch = voices.find((v) => v.lang.toLowerCase().startsWith(lang.family));
            if (langMatch) utterance.voice = langMatch;
            utterance.rate = 1.0;
            utterance.pitch = 1.0;
        }

        function speakNext() {
            if (stopped) return;
            if (index >= units.length) {
                cbs.onEnd();
                return;
            }
            const i = index++;
            const utterance = new SpeechSynthesisUtterance(units[i].text);
            pickVoice(utterance);
            utterance.onstart = () => {
                if (i === 0) cbs.onStart();
                cbs.onUnitStart(i);
            };
            utterance.onend = () => speakNext();
            utterance.onerror = (e) => {
                if (e.error === 'canceled' || e.error === 'interrupted') return;
                console.error('Speech synthesis error:', e);
                speakNext();
            };
            window.speechSynthesis.speak(utterance);
        }

        return {
            name: 'system',
            async load() {},
            speak(unitList, callbacks) {
                window.speechSynthesis.cancel();
                units = unitList;
                index = 0;
                stopped = false;
                cbs = callbacks;
                speakNext();
            },
            pause() { window.speechSynthesis.pause(); },
            resume() { window.speechSynthesis.resume(); },
            stop() {
                stopped = true;
                window.speechSynthesis.cancel();
            },
        };
    }

    // --- Shared chunked-playback runner --------------------------------------
    // Both studio engines share the same loop; only the per-unit generator
    // differs. Generation is *pipelined*: the moment a unit starts playing we
    // kick off generation of the next one, so its audio is ready when the
    // current unit ends. Without this, neural generation (seconds per verse)
    // serialized behind playback leaves an audible gap where the reading
    // highlight sits idle on a finished verse. Reports the index of each unit
    // as it begins via callbacks.onUnitStart.

    function createChunkedRunner({ generate, label }) {
        let audioEl = null;
        let units = [];
        let index = 0;            // next unit to play
        let callbacksRef = null;
        let stopped = false;
        let nextResultPromise = null; // prefetched generation for units[index]

        // Never rejects — resolves to { blob } or { error } so a prefetched
        // promise can sit unawaited for a moment without an unhandled rejection.
        function generateAt(i) {
            if (i < 0 || i >= units.length) return null;
            return generate(units[i].text).then(
                (blob) => ({ blob }),
                (error) => ({ error })
            );
        }

        async function playNext() {
            if (stopped) return;
            if (index >= units.length) {
                callbacksRef?.onEnd();
                return;
            }
            const i = index++;
            const resultPromise = nextResultPromise || generateAt(i);
            nextResultPromise = null;

            const result = await resultPromise;
            if (stopped) return;
            if (!result || result.error) {
                console.error(`${label} generation error:`, result && result.error);
                callbacksRef?.onEnd();
                return;
            }

            // Start generating the next unit while this one plays.
            nextResultPromise = generateAt(index);

            const url = URL.createObjectURL(result.blob);
            if (audioEl) {
                audioEl.pause();
                try { URL.revokeObjectURL(audioEl.src); } catch (_) {}
            }
            audioEl = new Audio(url);
            audioEl.onended = () => {
                URL.revokeObjectURL(url);
                playNext();
            };
            audioEl.onerror = (e) => {
                console.error(`${label} audio playback error:`, e);
                callbacksRef?.onEnd();
            };
            if (i === 0) callbacksRef?.onStart();
            callbacksRef?.onUnitStart(i);
            try {
                await audioEl.play();
            } catch (err) {
                console.error(`${label} playback start error:`, err);
                callbacksRef?.onEnd();
            }
        }

        return {
            start(unitList, callbacks) {
                callbacksRef = callbacks;
                stopped = false;
                units = unitList;
                index = 0;
                nextResultPromise = null;
                return playNext();
            },
            pause() { if (audioEl) audioEl.pause(); },
            resume() { if (audioEl) audioEl.play(); },
            stop() {
                stopped = true;
                nextResultPromise = null;
                if (audioEl) {
                    audioEl.pause();
                    try { URL.revokeObjectURL(audioEl.src); } catch (_) {}
                    audioEl = null;
                }
                units = [];
                index = 0;
            },
        };
    }

    // Reject if a model download/init doesn't settle in time, so a hung
    // studio load falls back to the system voice instead of spinning forever.
    function withTimeout(promise, ms, label) {
        return new Promise((resolve, reject) => {
            const t = setTimeout(
                () => reject(new Error(`${label} timed out after ${ms}ms`)),
                ms
            );
            promise.then(
                (v) => { clearTimeout(t); resolve(v); },
                (e) => { clearTimeout(t); reject(e); }
            );
        });
    }

    // --- Engine: MMS-TTS (Meta MMS / VITS via transformers.js v4) ------------

    function createMmsEngine() {
        let pipe = null;
        let runner = null;

        async function ensureLoaded() {
            if (pipe) return;
            const model = MMS_MODELS[detectPageLang().family];
            showLoading('Loading studio voice…');
            const { pipeline } = await import(
                /* @vite-ignore */ 'https://cdn.jsdelivr.net/npm/@huggingface/transformers@4/+esm'
            );
            // dtype 'q8' resolves to onnx/model_quantized.onnx (~36 MB) — much
            // smaller than the fp32 default, with no audible quality loss here.
            pipe = await pipeline('text-to-speech', model, {
                dtype: 'q8',
                progress_callback: (p) => {
                    if (p && p.status === 'progress' && typeof p.progress === 'number') {
                        showLoading(`Loading studio voice… ${Math.round(p.progress)}%`);
                    }
                },
            });
            hideLoading();
        }

        async function generate(text) {
            // MMS/VITS models are single-language and take no speaker embedding.
            const out = await pipe(text);
            return floatToWavBlob(out.audio, out.sampling_rate);
        }

        return {
            name: 'mms',
            async load() { await withTimeout(ensureLoaded(), 120000, 'studio voice'); },
            async speak(unitList, callbacks) {
                try {
                    await withTimeout(ensureLoaded(), 120000, 'studio voice');
                    runner = createChunkedRunner({ generate, label: 'MMS' });
                    await runner.start(unitList, callbacks);
                } catch (err) {
                    console.error('MMS engine failed:', err);
                    hideLoading();
                    callbacks.onEnd();
                    throw err;
                }
            },
            pause() { runner?.pause(); },
            resume() { runner?.resume(); },
            stop() { runner?.stop(); },
        };
    }

    // --- Engine: Piper (via @mintplex-labs/piper-tts-web) --------------------

    function createPiperEngine() {
        let piper = null;
        let runner = null;

        async function ensureLoaded() {
            if (piper) return;
            showLoading('Loading studio voice (Piper)…');
            piper = await import(
                /* @vite-ignore */ 'https://cdn.jsdelivr.net/npm/@mintplex-labs/piper-tts-web/+esm'
            );
            hideLoading();
        }

        async function generate(text) {
            const voiceId = piperVoiceFor(detectPageLang());
            // piper-tts-web's predict() resolves to a WAV Blob. (Older guesses
            // assumed a ReadableStream; normalize either way to be safe.)
            const out = await piper.predict({ text, voiceId });
            return out instanceof Blob ? out : await new Response(out).blob();
        }

        return {
            name: 'piper',
            async load() { await withTimeout(ensureLoaded(), 120000, 'studio voice'); },
            async speak(unitList, callbacks) {
                try {
                    await withTimeout(ensureLoaded(), 120000, 'studio voice');
                    runner = createChunkedRunner({ generate, label: 'Piper' });
                    await runner.start(unitList, callbacks);
                } catch (err) {
                    console.error('Piper engine failed:', err);
                    hideLoading();
                    callbacks.onEnd();
                    throw err;
                }
            },
            pause() { runner?.pause(); },
            resume() { runner?.resume(); },
            stop() { runner?.stop(); },
        };
    }

    // --- Engine: Prerecorded (ElevenLabs audio play served from assets CDN) ---
    //
    // Probes `{ASSETS_BASE}/audio/{lang}/{slug}/manifest.json` for the current
    // page; if a chapter listed in the manifest matches the units we're about
    // to speak, streams the MP3 and drives onUnitStart from the timing sidecar
    // against audio.currentTime. Returns null from probe() when no audio play
    // is published for this page — caller falls back to studio/system.

    const ASSETS_BASE = (window.WOH_ASSETS_BASE || 'https://assets.wheelofheaven.world').replace(/\/$/, '');

    // The audio language code matches data-library: en, fr, de, es, ru, ja,
    // ko, zh, zh-Hant. Most match family directly; zh-Hant is the one full-tag
    // form we keep distinct.
    function audioLangCode({ family, tag }) {
        if (tag === 'zh-Hant') return 'zh-Hant';
        return family;
    }

    // Reads the book slug from a `data-book-slug` attribute on .library-book
    // (set by the template) and the visible chapter range from the units the
    // controller is about to play.
    function detectBookContext(unitList) {
        const root = document.querySelector('[data-book-slug]');
        if (!root) return null;
        const slug = root.dataset.bookSlug;
        if (!slug) return null;
        // Collect chapter numbers from the unit IDs (c{ch}p{n}).
        const chapters = new Set();
        for (const u of unitList) {
            if (!u.id) continue;
            const m = u.id.match(/^c(\d+)p\d+$/);
            if (m) chapters.add(parseInt(m[1], 10));
        }
        return { slug, chapters: [...chapters].sort((a, b) => a - b) };
    }

    // Per-page manifest cache so the player doesn't refetch.
    let manifestCache = null;
    async function fetchManifest(slug, lang) {
        if (manifestCache && manifestCache.slug === slug && manifestCache.lang === lang) {
            return manifestCache.data;
        }
        const url = `${ASSETS_BASE}/audio/${lang}/${slug}/manifest.json`;
        try {
            const r = await fetch(url, { cache: 'no-cache' });
            if (!r.ok) {
                manifestCache = { slug, lang, data: null };
                return null;
            }
            const data = await r.json();
            manifestCache = { slug, lang, data };
            return data;
        } catch (e) {
            manifestCache = { slug, lang, data: null };
            return null;
        }
    }

    // Lazily wrap each whitespace-separated word in a paragraph's
    // translation text into <span class="library-book__word">. Returns the
    // ordered NodeList of word spans, or null if the paragraph DOM isn't
    // present. Idempotent: subsequent calls return the existing spans.
    // Skips text inside the commentary button so the wrap doesn't fight
    // the commentary popover.
    function wrapParagraphWords(unitId) {
        if (!unitId) return null;
        const para = document.getElementById(unitId);
        if (!para) return null;
        const target = para.querySelector('.library-book__para-translation') || para;
        const existing = target.querySelectorAll('.library-book__word');
        if (existing.length > 0) return existing;
        const walker = document.createTreeWalker(target, NodeFilter.SHOW_TEXT);
        const textNodes = [];
        let n;
        while ((n = walker.nextNode())) {
            if (n.parentElement && n.parentElement.closest('.library-book__commentary-link, .library-book__cite')) continue;
            textNodes.push(n);
        }
        textNodes.forEach((tn) => {
            const text = tn.nodeValue;
            if (!text || !text.trim()) return;
            const parts = text.split(/(\s+)/);
            const frag = document.createDocumentFragment();
            parts.forEach((p) => {
                if (!p) return;
                if (/^\s+$/.test(p)) {
                    frag.appendChild(document.createTextNode(p));
                } else {
                    const span = document.createElement('span');
                    span.className = 'library-book__word';
                    span.textContent = p;
                    frag.appendChild(span);
                }
            });
            tn.parentNode.replaceChild(frag, tn);
        });
        return target.querySelectorAll('.library-book__word');
    }

    // v4 — Immersive Mode: ambient bed on a second <audio> element, synced
    // to the voice track. Persisted across sessions in localStorage under
    // `woh:listen:immersive`. **On by default** during the v4 rollout so
    // chapters with an ambient_url surface it without hidden settings; a
    // user can disable per-session in DevTools via:
    //     localStorage.setItem('woh:listen:immersive', '0')
    // A first-class UI toggle in the audio player bar is planned but not
    // shipped yet.
    const IMMERSIVE_STORAGE_KEY = 'woh:listen:immersive';
    function isImmersiveEnabled() {
        try {
            const v = localStorage.getItem(IMMERSIVE_STORAGE_KEY);
            return v === null ? true : v === '1';
        } catch (e) { return true; }
    }
    function setImmersiveEnabled(v) {
        try { localStorage.setItem(IMMERSIVE_STORAGE_KEY, v ? '1' : '0'); }
        catch (e) {}
    }

    // Citation marks (TBWTT, ETTMTTP) are references kept outside the
    // prose; whether the audio reads them is the listener's setting, off
    // by default. Books that offer it carry a `cites` version per chapter
    // in the manifest (c{N}.cites.*): same words, citations added.
    const CITES_STORAGE_KEY = 'woh:listen:citations';
    function isCitesEnabled() {
        try { return localStorage.getItem(CITES_STORAGE_KEY) === '1'; }
        catch (e) { return false; }
    }
    function setCitesEnabled(v) {
        try { localStorage.setItem(CITES_STORAGE_KEY, v ? '1' : '0'); }
        catch (e) {}
    }

    // An address a merged quotation absorbed (#c5p6 inside unit 5–6) is a
    // zero-size anchor; resolve it to the unit that holds it.
    function unitIdFor(id) {
        const el = id && document.getElementById(id);
        const para = el && el.closest && el.closest('.library-book__paragraph');
        return para && para.id ? para.id : id;
    }

    function createPrerecordedEngine() {
        let audioEl = null;
        let ambientEl = null;               // v4: second <audio> for ambient bed
        let ambientDriftTimer = null;       // v4: setInterval handle for sync correction
        let timing = null;
        let stopped = false;
        let cbs = null;
        let unitIdxByParaN = null;
        let lastUnitIdx = -1;
        // Word-highlight state. Reset whenever the active paragraph changes.
        let currentParaSpans = null;        // NodeList of .library-book__word for the active paragraph
        let currentParaWords = null;        // timing words[] for the active paragraph
        let currentWordSpan = null;         // span currently carrying --reading
        let prevWordSpan = null;            // v4.3: span carrying --reading-prev (trail)
        let wordMismatchLogged = false;     // throttle the warn to once per session
        let currentCiteEl = null;           // citation mark being read (cites version)
        // v4.2: chapter sequencing — manifest + book context persist across
        // chapter swaps so onended can auto-advance to the next chapter.
        let manifestRef = null;
        let bookSlugRef = null;
        let bookLangRef = null;
        let unitListRef = null;
        let currentChapter = null;
        let chapterRequest = 0;

        function positionAudioAt(chapterAudio, seconds, request) {
            const setPosition = () => {
                if (!stopped && audioEl === chapterAudio && request === chapterRequest) {
                    chapterAudio.currentTime = seconds;
                }
            };
            if (chapterAudio.readyState >= 1) setPosition();
            else chapterAudio.addEventListener('loadedmetadata', setPosition, { once: true });
        }

        function playbackDuration() {
            // Streaming Opus may report Infinity until the entire file loads.
            // The timing sidecar already records its decoded, finite duration.
            const mediaDuration = audioEl ? audioEl.duration : 0;
            const duration = Number.isFinite(mediaDuration) && mediaDuration > 0
                ? mediaDuration : timing && timing.duration_seconds;
            return Number.isFinite(duration) && duration > 0 ? duration : 0;
        }

        async function probe(unitList) {
            const ctx = detectBookContext(unitList);
            if (!ctx) return null;
            const lang = audioLangCode(detectPageLang());
            const manifest = await fetchManifest(ctx.slug, lang);
            if (!Array.isArray(manifest?.chapters)) return null;
            // A cached manifest can predate a partial edition. Keep the
            // menu, automatic advancement and direct jumps on the same
            // chapter list as the text currently published in the reader.
            const published = new Set(ctx.chapters);
            const chapters = manifest.chapters.filter((c) => published.has(c?.n));
            const availableChapters = new Set(chapters.map((c) => c.n));
            const targetChapter = ctx.chapters.find((n) => availableChapters.has(n));
            if (!targetChapter) return null;
            return {
                chapter: targetChapter,
                manifest: { ...manifest, chapters },
                slug: ctx.slug,
                lang: lang,
            };
        }

        // v4.2: Load and play a specific chapter, swapping the audio + ambient
        // elements in place. Used by speak() for the initial chapter and by
        // the onended handler for auto-advance. Returns true if it started
        // playback, false if no manifest entry exists for the chapter (book
        // is finished).
        async function playChapter(chapterN, paragraphN = null) {
            if (stopped) return false;
            const request = ++chapterRequest;
            const chapEntry = manifestRef.chapters.find((c) => c.n === chapterN);
            if (!chapEntry) return false;
            // the version the listener chose: with citations read, or plain
            const version = isCitesEnabled() && chapEntry.cites ? chapEntry.cites : chapEntry;
            let chapterTiming;
            try {
                // Revalidate: timing sidecars keep stable, unhashed names and
                // are regenerated on every render. force-cache would pin a
                // stale sidecar against re-rendered audio (the ¶-seek drift
                // bug). no-cache => conditional GET, cheap 304 when unchanged.
                const r = await fetch(`${ASSETS_BASE}/${version.timing_url}`, { cache: 'no-cache' });
                if (!r.ok) return false;
                chapterTiming = await r.json();
            } catch (e) { return false; }
            if (stopped || request !== chapterRequest) return false;

            const targetParagraph = paragraphN === null ? null
                : chapterTiming.paragraphs.find((p) => p.n === paragraphN);
            if (paragraphN !== null && !targetParagraph) return false;
            timing = chapterTiming;

            currentChapter = chapterN;
            lastUnitIdx = -1;
            currentParaSpans = null;
            currentParaWords = null;
            if (currentWordSpan) {
                currentWordSpan.classList.remove('library-book__word--reading');
                currentWordSpan = null;
            }
            if (prevWordSpan) {
                prevWordSpan.classList.remove('library-book__word--reading-prev');
                prevWordSpan = null;
            }
            setReadingCite(null);
            unitIdxByParaN = {};
            unitListRef.forEach((u, i) => {
                if (!u.id) return;
                const m = u.id.match(/^c(\d+)p(\d+)$/);
                if (m && parseInt(m[1], 10) === chapterN) {
                    unitIdxByParaN[parseInt(m[2], 10)] = i;
                }
            });
            teardownAudio();
            wireAudio({
                audioUrl: `${ASSETS_BASE}/${version.audio_url}`,
                formats: version.formats || null,
                ambientUrl: version.ambient_url ? `${ASSETS_BASE}/${version.ambient_url}` : null,
            });
            if (targetParagraph) {
                // Seek as soon as metadata permits it, before playback can
                // begin. Starting first and seeking after play() briefly
                // voices the chapter opening on a slow connection.
                positionAudioAt(audioEl, targetParagraph.start, request);
            }
            // v4.3: notify the controller of the chapter change so it can
            // update the title row + chapter-menu highlight.
            if (cbs.onChapterChange) {
                cbs.onChapterChange({
                    n: chapterN,
                    title: chapEntry.title || `Chapter ${chapterN}`,
                });
            }
            try {
                await audioEl.play();
                return true;
            } catch (err) {
                console.error('prerecorded play failed:', err);
                return false;
            }
        }

        function setReadingCite(el) {
            if (el === currentCiteEl) return;
            if (currentCiteEl) currentCiteEl.classList.remove('library-book__cite--reading');
            if (el) el.classList.add('library-book__cite--reading');
            currentCiteEl = el;
        }

        // v4.2: Construct audioEl + ambientEl and wire all event handlers.
        // Extracted from speak() so playChapter() can call it per-chapter swap.
        function wireAudio(data) {
            audioEl = new Audio();
            if (data.formats && data.formats.length) {
                for (const f of data.formats) {
                    const s = document.createElement('source');
                    s.src = `${ASSETS_BASE}/${f.url}`;
                    s.type = f.type;
                    audioEl.appendChild(s);
                }
                // .load() ensures the browser actually picks a source.
                // Without it, .play() may work but currentTime / duration
                // stay degraded — breaking word-highlight and progress.
                audioEl.load();
            } else {
                audioEl.src = data.audioUrl;
            }
            audioEl.preload = 'auto';

            if (data.ambientUrl && isImmersiveEnabled()) {
                ambientEl = new Audio(data.ambientUrl);
                ambientEl.preload = 'auto';
                ambientEl.loop = false;
                ambientEl.onerror = () => {
                    console.warn('listen-button: ambient track failed; voice continues');
                    ambientEl = null;
                };
            }

            audioEl.onplay = () => {
                if (stopped) return;
                cbs.onStart && cbs.onStart();
            };
            audioEl.onplaying = () => {
                if (stopped) return;
                // `play` can fire before metadata and the initial seek.
                // Start ambience only once narration actually begins.
                if (ambientEl) {
                    ambientEl.currentTime = audioEl.currentTime;
                    ambientEl.play().catch(() => {});
                }
            };
            audioEl.onpause = () => {
                if (stopped || audioEl.ended) return;
                if (ambientEl) ambientEl.pause();
                cbs.onPause && cbs.onPause();
            };
            audioEl.onseeked = () => {
                if (ambientEl) ambientEl.currentTime = audioEl.currentTime;
            };
            audioEl.ontimeupdate = () => {
                if (stopped || !audioEl) return;
                const t = audioEl.currentTime;
                const duration = playbackDuration();
                if (duration && cbs.onProgress) {
                    cbs.onProgress(t / duration, t, duration);
                }
                let current = null;
                for (const p of timing.paragraphs) {
                    if (t >= p.start && t < p.end) { current = p; break; }
                }
                if (!current) return;
                // cites version: mark the citation being read
                let citeEl = null;
                if (current.cites) {
                    const ci = current.cites.findIndex((c) => t >= c.start && t < c.end);
                    const para = ci >= 0 && document.getElementById(`c${currentChapter}p${current.n}`);
                    if (para) citeEl = para.querySelectorAll('.library-book__cite')[ci] || null;
                }
                setReadingCite(citeEl);
                const idx = unitIdxByParaN[current.n];
                if (idx !== undefined && idx !== lastUnitIdx) {
                    cbs.onUnitStart && cbs.onUnitStart(idx);
                    lastUnitIdx = idx;
                    if (currentWordSpan) {
                        currentWordSpan.classList.remove('library-book__word--reading');
                        currentWordSpan = null;
                    }
                    // v4.3 trail: clear any --reading-prev when paragraph
                    // changes so we don't leave a stale span behind.
                    if (prevWordSpan) {
                        prevWordSpan.classList.remove('library-book__word--reading-prev');
                        prevWordSpan = null;
                    }
                    currentParaWords = current.words || null;
                    currentParaSpans = null;
                    if (currentParaWords && unitListRef[idx] && unitListRef[idx].id) {
                        const spans = wrapParagraphWords(unitListRef[idx].id);
                        if (spans && spans.length === currentParaWords.length) {
                            currentParaSpans = spans;
                        } else if (spans && !wordMismatchLogged) {
                            console.warn(
                                'listen-button: word count mismatch on',
                                unitListRef[idx].id,
                                '— display:', spans.length,
                                'audio:', currentParaWords.length,
                                '(falling back to paragraph-only highlight)'
                            );
                            wordMismatchLogged = true;
                        }
                    }
                }
                if (currentParaSpans && currentParaWords) {
                    let wIdx = -1;
                    for (let i = 0; i < currentParaWords.length; i++) {
                        const w = currentParaWords[i];
                        if (t >= w.start && t < w.end) { wIdx = i; break; }
                    }
                    const next = wIdx >= 0 ? currentParaSpans[wIdx] : null;
                    if (next !== currentWordSpan) {
                        // v4.3 trail: the word that was the leading word
                        // becomes the trailing word; the word that WAS
                        // trailing (if any) goes back to default colour.
                        if (prevWordSpan && prevWordSpan !== next) {
                            prevWordSpan.classList.remove('library-book__word--reading-prev');
                        }
                        if (currentWordSpan && currentWordSpan !== next) {
                            currentWordSpan.classList.remove('library-book__word--reading');
                            currentWordSpan.classList.add('library-book__word--reading-prev');
                            prevWordSpan = currentWordSpan;
                        }
                        if (next) {
                            // If `next` was the trailing word, remove that
                            // marker before promoting it to leading.
                            next.classList.remove('library-book__word--reading-prev');
                            next.classList.add('library-book__word--reading');
                        }
                        currentWordSpan = next;
                    }
                }
            };
            audioEl.onended = () => {
                if (stopped) return;
                if (ambientEl) ambientEl.pause();
                // v4.2: auto-advance to the next chapter if one exists.
                const next = manifestRef.chapters.find((c) => c.n > currentChapter);
                if (next) {
                    playChapter(next.n).then((ok) => {
                        if (!ok && !stopped) cbs.onEnd && cbs.onEnd();
                    });
                    return;
                }
                cbs.onEnd && cbs.onEnd();
            };
            audioEl.onerror = (e) => {
                console.error('prerecorded audio error:', e);
                if (ambientEl) ambientEl.pause();
                cbs.onEnd && cbs.onEnd();
            };

            if (ambientEl) {
                ambientDriftTimer = setInterval(() => {
                    if (stopped || !audioEl || !ambientEl) return;
                    if (audioEl.paused) return;
                    const dt = Math.abs(ambientEl.currentTime - audioEl.currentTime);
                    if (dt > 0.15) ambientEl.currentTime = audioEl.currentTime;
                }, 5000);
            }
        }

        function teardownAudio() {
            if (!audioEl) return;
            audioEl.pause();
            audioEl.onended = null;
            audioEl.ontimeupdate = null;
            audioEl.onerror = null;
            audioEl.onplay = null;
            audioEl.onplaying = null;
            audioEl.onpause = null;
            audioEl = null;
            // v4: tear down the ambient second track in lockstep.
            if (ambientDriftTimer) {
                clearInterval(ambientDriftTimer);
                ambientDriftTimer = null;
            }
            if (ambientEl) {
                ambientEl.pause();
                ambientEl.onerror = null;
                ambientEl = null;
            }
        }

        return {
            name: 'prerecorded',
            probe,
            async load() {},
            async speak(unitList, callbacks, probeData, paragraphN = null) {
                cbs = callbacks;
                stopped = false;
                const data = probeData || (await probe(unitList));
                if (!data) throw new Error('prerecorded: no audio available');
                manifestRef = data.manifest;
                bookSlugRef = data.slug;
                bookLangRef = data.lang;
                unitListRef = unitList;
                const ok = await playChapter(data.chapter, paragraphN);
                if (!ok) throw new Error('prerecorded: failed to load first chapter');
            },
            pause() {
                if (audioEl) audioEl.pause();
            },
            // v4.1 — drag-to-seek support. Controller passes a 0..1 ratio
            // from a click/drag on the progress bar; we map it directly to
            // audioEl.currentTime. Ambient track follows via onseeked.
            seek(ratio) {
                const duration = playbackDuration();
                if (!audioEl || !duration) return;
                const r = Math.max(0, Math.min(1, ratio));
                audioEl.currentTime = r * duration;
            },
            // v4.3 — direct jump to a chapter by manifest number. Used by
            // the chapter-jump overlay. Reuses the same playChapter() path
            // as initial speak() and auto-advance, so behavior stays uniform.
            jumpToChapter(n) {
                if (!manifestRef) return;
                playChapter(n);
            },
            // Seeks playback to the paragraph identified by `c{ch}p{n}`.
            // If the paragraph is in the currently-loaded chapter, sets
            // audio.currentTime directly; otherwise loads the right chapter
            // via playChapter(), positioned before playback. Returns true
            // when a seek was attempted, false if there's no engine context
            // or the id doesn't resolve. Used by the click-to-seek
            // paragraph handler wired below.
            async seekToParagraph(id) {
                if (!manifestRef || !id) return false;
                const m = unitIdFor(id).match(/^c(\d+)p(\d+)$/);
                if (!m) return false;
                const request = ++chapterRequest;
                const targetChap = parseInt(m[1], 10);
                const targetPara = parseInt(m[2], 10);
                if (targetChap !== currentChapter) {
                    return playChapter(targetChap, targetPara);
                }
                if (!audioEl || !timing) return false;
                const p = timing.paragraphs.find((p) => p.n === targetPara);
                if (!p) return false;
                positionAudioAt(audioEl, p.start, request);
                if (audioEl.paused) {
                    try { await audioEl.play(); } catch (_e) {}
                }
                return true;
            },
            // v4.3 — expose the manifest + current chapter so the controller
            // can populate the chapter-jump menu and mark the active row.
            getManifest() { return manifestRef; },
            // The listener switched the citations setting: reload the
            // current chapter in the chosen version, at the unit playing.
            switchVersion() {
                if (!manifestRef || currentChapter == null || !timing || !audioEl) return;
                const t = audioEl.currentTime;
                const p = timing.paragraphs.find((q) => t >= q.start && t < q.end);
                const wasPaused = audioEl.paused;
                playChapter(currentChapter, p && p.n > 0 ? p.n : null).then((ok) => {
                    if (ok && wasPaused && audioEl) audioEl.pause();
                });
            },
            getCurrentChapter() { return currentChapter; },
            resume() {
                if (audioEl) audioEl.play();
            },
            stop() {
                stopped = true;
                chapterRequest++;
                teardownAudio();
                unitIdxByParaN = null;
                lastUnitIdx = -1;
                if (currentWordSpan) {
                    currentWordSpan.classList.remove('library-book__word--reading');
                }
                if (prevWordSpan) {
                    prevWordSpan.classList.remove('library-book__word--reading-prev');
                }
                currentWordSpan = null;
                prevWordSpan = null;
                currentParaSpans = null;
                currentParaWords = null;
                // v4.2: clear chapter-sequencing state too.
                manifestRef = null;
                unitListRef = null;
                currentChapter = null;
            },
        };
    }

    // --- Engine resolver (studio = mms | piper, picked per language) ---------

    function getEngine() {
        if (currentEngine && currentEngine.name === engineDescriptor()) return currentEngine;
        if (currentEngine) currentEngine.stop();

        const sub = engineDescriptor();
        if (sub === 'mms') currentEngine = createMmsEngine();
        else if (sub === 'piper') currentEngine = createPiperEngine();
        else currentEngine = createSystemEngine();
        return currentEngine;
    }

    // Resolve which concrete engine should run right now. Studio routes to a
    // language-specific sub-engine, but once studio has failed this session we
    // pin to system so retries don't loop back into the broken studio load.
    function engineDescriptor() {
        if (engineName !== 'studio' || studioFailedThisSession) return 'system';
        return studioEngineFor(detectPageLang()) || 'system';
    }

    // --- Float32 PCM → WAV blob helper (MMS-TTS output) ----------------------

    function floatToWavBlob(samples, sampleRate) {
        const buffer = new ArrayBuffer(44 + samples.length * 2);
        const view = new DataView(buffer);
        const writeStr = (offset, s) => {
            for (let i = 0; i < s.length; i++) view.setUint8(offset + i, s.charCodeAt(i));
        };
        writeStr(0, 'RIFF');
        view.setUint32(4, 36 + samples.length * 2, true);
        writeStr(8, 'WAVE');
        writeStr(12, 'fmt ');
        view.setUint32(16, 16, true);
        view.setUint16(20, 1, true);
        view.setUint16(22, 1, true);
        view.setUint32(24, sampleRate, true);
        view.setUint32(28, sampleRate * 2, true);
        view.setUint16(32, 2, true);
        view.setUint16(34, 16, true);
        writeStr(36, 'data');
        view.setUint32(40, samples.length * 2, true);
        let offset = 44;
        for (let i = 0; i < samples.length; i++, offset += 2) {
            const s = Math.max(-1, Math.min(1, samples[i]));
            view.setInt16(offset, s < 0 ? s * 0x8000 : s * 0x7fff, true);
        }
        return new Blob([buffer], { type: 'audio/wav' });
    }

    // --- v5: Cinematic view --------------------------------------------------
    //
    // A fullscreen presentation mode for prerecorded audio plays: scene images
    // as a crossfading slideshow behind the current sentence, rendered as a
    // caption — so the page reads like a video. It is a pure *consumer* of the
    // prerecorded engine's existing callbacks (onChapterChange → which chapter,
    // onProgress → current second) plus a per-chapter `c{n}.cinematic.json`
    // sidecar built by data-cinematics/audiobook/build_timeline.py. No
    // playback path changes. When a scene image isn't published yet it falls
    // back to a gradient backdrop, so the whole mode works before any art
    // exists. Visual spec mirrors data-cinematics/audiobook/style/<book>.json.

    const CINEMATIC_IMG_BASE = `${ASSETS_BASE}/images/cinematic`;

    function createCinematicView() {
        const root = document.getElementById('cinematicView');
        const captionEl = document.getElementById('cinematicCaption');
        const speakerEl = document.getElementById('cinematicSpeaker');
        const textEl = document.getElementById('cinematicText');
        const barFill = document.getElementById('cinematicProgressFill');
        const barHandle = document.getElementById('cinematicProgressHandle');
        const barCur = document.getElementById('cinematicTimeCurrent');
        const barTotal = document.getElementById('cinematicTimeTotal');
        const layers = root ? Array.from(root.querySelectorAll('.cinematic__bg')) : [];
        if (!root || !captionEl || !textEl || layers.length < 2) {
            // Page has no cinematic overlay (non-library, or partial absent).
            const noop = () => {};
            return { enabled: false, isOpen: () => false, open: noop, close: noop,
                     toggle: noop, onChapter: async () => {}, onProgress: noop,
                     setProgress: noop, setPlaying: noop };
        }

        let open = false;
        let data = null;            // cinematic.json for the loaded chapter
        let slug = null;
        let lang = null;
        let fetchToken = 0;         // guards against out-of-order chapter loads
        let activeLayer = layers[0];
        let currentSceneKey = null;
        let currentCaptionIdx = -1;
        let chromeTimer = null;     // inactivity timer that hides the play bar

        // Live scene preview shown in the audio-player panel (the tile that
        // replaced the old cinematic button). Updated even while the
        // fullscreen view is closed, so the panel always reflects the
        // current scene. Tracked with its own key so it and the fullscreen
        // layers don't fight over `currentSceneKey`.
        const previewBtn = document.getElementById('audioCinematicToggle');
        const previewSceneEl = document.getElementById('audioCinematicScene');
        let previewSceneKey = null;

        function bookContext() {
            const el = document.querySelector('[data-book-slug]');
            return {
                slug: el ? el.dataset.bookSlug : null,
                lang: audioLangCode(detectPageLang()),
            };
        }

        async function loadChapter(n) {
            const ctx = bookContext();
            if (!ctx.slug) { data = null; return; }
            slug = ctx.slug;
            lang = ctx.lang;
            currentSceneKey = null;
            currentCaptionIdx = -1;
            const token = ++fetchToken;
            try {
                const url = `${ASSETS_BASE}/audio/${lang}/${slug}/c${n}.cinematic.json`;
                const r = await fetch(url, { cache: 'no-cache' });
                if (token !== fetchToken) return;   // superseded by a newer load
                data = r.ok ? await r.json() : null;
            } catch (e) {
                if (token === fetchToken) data = null;
            }
            syncPreviewVisibility();
        }

        function setLayerImage(layer, image) {
            layer.classList.remove('cinematic__bg--kenburns');
            // Probe each candidate so a missing still never flashes a broken
            // image. A named scene whose art isn't published yet falls back to
            // the book-wide `default` backdrop; if that's missing too, the
            // gradient. Lets the timeline go live while scene art is still
            // being generated (Phase 1b).
            const apply = (img, allowDefaultFallback) => {
                const url = `${CINEMATIC_IMG_BASE}/${slug}/${img}.jpg`;
                const probe = new Image();
                probe.onload = () => {
                    layer.classList.remove('cinematic__bg--fallback');
                    layer.style.backgroundImage = `url("${url}")`;
                    // Restart the Ken Burns drift for the new still.
                    layer.classList.remove('cinematic__bg--kenburns');
                    void layer.offsetWidth;
                    layer.classList.add('cinematic__bg--kenburns');
                };
                probe.onerror = () => {
                    if (allowDefaultFallback) { apply('default', false); return; }
                    layer.style.backgroundImage = '';
                    layer.classList.add('cinematic__bg--fallback');
                };
                probe.src = url;
            };
            const img = image || 'default';
            apply(img, img !== 'default');
        }

        function renderScene(t) {
            if (!data || !data.scenes) return;
            let scene = null;
            for (const s of data.scenes) {
                if (t >= s.start && t < s.end) { scene = s; break; }
            }
            const key = scene ? scene.scene : 'default';
            if (key === currentSceneKey) return;
            currentSceneKey = key;
            const incoming = activeLayer === layers[0] ? layers[1] : layers[0];
            // Default segments have image=null in the timeline; fall back to a
            // book-wide `default` still so the whole book has a backdrop, with
            // the gradient as the final fallback if that image isn't published.
            setLayerImage(incoming, (scene && scene.image) || 'default');
            incoming.classList.add('is-active');
            activeLayer.classList.remove('is-active');
            activeLayer = incoming;
        }

        // --- Panel scene preview (independent of the fullscreen layers) ---
        function setPreviewImage(image) {
            if (!previewSceneEl) return;
            const apply = (img, allowDefaultFallback) => {
                const url = `${CINEMATIC_IMG_BASE}/${slug}/${img}.jpg`;
                const probe = new Image();
                probe.onload = () => {
                    previewSceneEl.style.backgroundImage = `url("${url}")`;
                    previewSceneEl.classList.remove('audio-player__cinematic-scene--fallback');
                };
                probe.onerror = () => {
                    // Named scene art not published yet → book-wide default →
                    // finally the animated gradient placeholder.
                    if (allowDefaultFallback) { apply('default', false); return; }
                    previewSceneEl.style.backgroundImage = '';
                    previewSceneEl.classList.add('audio-player__cinematic-scene--fallback');
                };
                probe.src = url;
            };
            const img = image || 'default';
            apply(img, img !== 'default');
        }

        function renderPreview(t) {
            if (!previewBtn || !data || !data.scenes) return;
            let scene = null;
            for (const s of data.scenes) {
                if (t >= s.start && t < s.end) { scene = s; break; }
            }
            const key = scene ? scene.scene : 'default';
            if (key === previewSceneKey) return;
            previewSceneKey = key;
            setPreviewImage((scene && scene.image) || 'default');
        }

        // Reveal the preview tile once a chapter's cinematic timeline has
        // loaded (called from loadChapter); hide it when there's none.
        function syncPreviewVisibility() {
            if (!previewBtn) return;
            const has = !!(data && data.scenes && data.scenes.length);
            previewBtn.hidden = !has;
            if (has) { previewSceneKey = null; renderPreview(0); }
        }

        function renderCaption(t) {
            if (!data || !data.captions) return;
            let idx = -1;
            for (let i = 0; i < data.captions.length; i++) {
                const cap = data.captions[i];
                if (t >= cap.start && t < cap.end) { idx = i; break; }
            }
            if (idx === currentCaptionIdx) return;
            currentCaptionIdx = idx;
            const cap = idx >= 0 ? data.captions[idx] : null;
            if (!cap) {
                captionEl.classList.remove('is-visible');
                return;
            }
            textEl.textContent = cap.text;
            // Show the speaker label on a speaker change (not the intro), so
            // each new voice's run is announced once (NARRATOR / RAËL / YAHWEH).
            const prevCap = idx > 0 ? data.captions[idx - 1] : null;
            const showSpeaker = !!cap.speaker && cap.kind !== 'intro'
                && (!prevCap || prevCap.speaker !== cap.speaker);
            speakerEl.textContent = showSpeaker ? cap.speaker : '';
            speakerEl.hidden = !showSpeaker;
            // Re-trigger the fade-in transition for the new line.
            captionEl.classList.remove('is-visible');
            void captionEl.offsetWidth;
            captionEl.classList.add('is-visible');
        }

        // Reveal the play bar + exit on activity; auto-hide after a beat while
        // playing (kept visible when paused, where CSS reveals on
        // :not(.cinematic--playing)).
        function showChrome() {
            root.classList.add('cinematic--active');
            if (chromeTimer) clearTimeout(chromeTimer);
            chromeTimer = setTimeout(() => {
                if (root.classList.contains('cinematic--playing')) {
                    root.classList.remove('cinematic--active');
                }
            }, 2800);
        }
        root.addEventListener('pointermove', showChrome);
        root.addEventListener('pointerdown', showChrome);
        root.addEventListener('touchstart', showChrome, { passive: true });

        function setProgress(ratio, cur, total) {
            const pct = Math.max(0, Math.min(ratio || 0, 1)) * 100;
            if (barFill) barFill.style.width = `${pct}%`;
            if (barHandle) barHandle.style.left = `${pct}%`;
            const cp = document.getElementById('cinematicProgress');
            if (cp) { cp.setAttribute('aria-valuenow', Math.round(pct)); cp.setAttribute('aria-valuetext', `${Math.round(pct)}%`); }
            if (barCur && typeof cur === 'number') barCur.textContent = formatTime(cur);
            if (barTotal && typeof total === 'number' && total && !Number.isNaN(total)) {
                barTotal.textContent = formatTime(total);
            }
        }

        return {
            enabled: true,
            isOpen() { return open; },
            open() {
                if (open) return;
                open = true;
                root.classList.add('cinematic--open');
                root.setAttribute('aria-hidden', 'false');
                root.removeAttribute('inert');
                document.body.classList.add('has-cinematic');
                showChrome();
            },
            close() {
                if (!open) return;
                open = false;
                if (chromeTimer) clearTimeout(chromeTimer);
                root.classList.remove('cinematic--open', 'cinematic--active');
                root.setAttribute('aria-hidden', 'true');
                root.setAttribute('inert', '');
                document.body.classList.remove('has-cinematic');
            },
            toggle() { this.isOpen() ? this.close() : this.open(); },
            // Called from onChapterChange — fetch that chapter's timeline.
            async onChapter(n) { await loadChapter(n); },
            // Called from the engine's onProgress with the chapter-local clock.
            onProgress(ratio, cur, total) {
                // The panel preview tracks the scene even while the
                // fullscreen view is closed, so keep it outside the guard.
                if (typeof cur === 'number') renderPreview(cur);
                if (!open) return;
                if (typeof cur === 'number') {
                    renderScene(cur);
                    renderCaption(cur);
                }
                setProgress(ratio, cur, total);
            },
            // Exposed so the seek handler can paint the bar instantly on drag.
            setProgress,
            setPlaying(playing) {
                root.classList.toggle('cinematic--playing', !!playing);
                const btn = document.getElementById('cinematicPlayPause');
                if (btn) btn.setAttribute('aria-label', playing ? labelPause : labelPlay);
                if (playing) showChrome();
                else if (chromeTimer) clearTimeout(chromeTimer);
            },
        };
    }

    const cinematic = createCinematicView();

    // --- Playback control ----------------------------------------------------

    function onUnitStart(i) {
        const unit = playQueue[i];
        if (unit) highlightUnit(unit.id);
        // Fraction reflects the start of unit i; bar advances per unit.
        const total = playQueue.length || 1;
        setProgressFraction(i / total);
        // Studio/system engines have no clock, so the unit boundary is the
        // only position signal there is. The prerecorded engine overwrites
        // this with real seconds on its next onProgress tick.
        listenProgress.save((i / total) * 100, 0, 0);
    }

    // Cached prerecorded engine + probe result. Probe is async; we run it once
    // per session so the next speak() can route to it without re-fetching the
    // manifest. Falsy probeData means "not available — fall through to studio".
    let prerecordedEngine = null;
    let prerecordedProbed = false;
    let prerecordedData = null;

    async function tryPrerecorded(unitList) {
        if (!prerecordedEngine) prerecordedEngine = createPrerecordedEngine();
        if (!prerecordedProbed) {
            try {
                prerecordedData = await prerecordedEngine.probe(unitList);
            } catch (_e) {
                prerecordedData = null;
            }
            prerecordedProbed = true;
        }
        return prerecordedData;
    }

    const callbackBundle = {
        onStart: () => {
            isPlaying = true;
            isPaused = false;
            updatePlayState(true);
            startTitleCycle();
            cinematic.setPlaying(true);
        },
        onUnitStart,
        // v4.1 — onProgress is emitted by engines that have a real
        // continuous timeline (currently only the prerecorded engine).
        // Studio/system engines stay paragraph-discrete via onUnitStart.
        // We snap the visual progress bar to the real audio position
        // here, so it advances smoothly between paragraph boundaries
        // and reflects user seeks immediately.
        onProgress: (ratio, currentSeconds, totalSeconds) => {
            const percent = Math.max(0, Math.min(ratio, 1)) * 100;
            progressFill.style.width = `${percent}%`;
            progressHandle.style.left = `${percent}%`;
            // v4.4 — also drive the play button's circular progress ring.
            // The SVG fill's stroke-dashoffset reads --progress 0..100
            // from the .audio-player__play element.
            if (playPauseBtn) playPauseBtn.style.setProperty('--progress', percent.toFixed(2));
            if (typeof currentSeconds === 'number') {
                timeCurrent.textContent = formatTime(currentSeconds);
            }
            if (typeof totalSeconds === 'number' && totalSeconds && !Number.isNaN(totalSeconds)) {
                timeTotal.textContent = formatTime(totalSeconds);
            }
            // v5 — drive the cinematic scene/caption/seek-bar off the same clock.
            cinematic.onProgress(ratio, currentSeconds, totalSeconds);
            listenProgress.save(percent, currentSeconds, totalSeconds);
        },
        onPause: () => {
            isPaused = true;
            updatePlayState(false);
            cinematic.setPlaying(false);
            // Pausing is the clearest "I am stopping here" signal there is.
            listenProgress.flush();
        },
        onResume: () => {
            isPaused = false;
            updatePlayState(true);
            cinematic.setPlaying(true);
        },
        // v4.3 — prerecorded engine emits this when chapter changes (initial
        // load, auto-advance, or user jump). Update the chapter-title row +
        // re-render the chapter menu to reflect the new active row.
        onChapterChange: ({ n, title }) => {
            if (chapterTextEl) chapterTextEl.textContent = title;
            renderChapterMenu();
            // v5 — load the cinematic timeline for the new chapter.
            cinematic.onChapter(n);
            listenProgress.setChapter(n, title);
        },
        onEnd: () => {
            isPlaying = false;
            isPaused = false;
            setProgressFraction(1);
            clearHighlight();
            updatePlayState(false);
            stopTitleCycle();
            cinematic.setPlaying(false);
            // Heard to the end — no longer something to come back to.
            listenProgress.clear();
        },
    };

    // v4.3 — title row crossfade. Two stacked rows (book + chapter)
    // alternate visibility every 5 s during playback so both names
    // surface without competing for fixed space. Stops on engine end.
    let titleCycleTimer = null;
    function startTitleCycle() {
        if (!titleBookRow || !titleChapterRow) return;
        stopTitleCycle();
        let showingBook = true;
        titleCycleTimer = setInterval(() => {
            // Skip the swap if the chapter row has no text yet (initial load).
            if (chapterTextEl && !chapterTextEl.textContent) return;
            showingBook = !showingBook;
            titleBookRow.classList.toggle('is-active', showingBook);
            titleChapterRow.classList.toggle('is-active', !showingBook);
        }, 5000);
    }
    function stopTitleCycle() {
        if (titleCycleTimer) {
            clearInterval(titleCycleTimer);
            titleCycleTimer = null;
        }
        // Reset to book-title visible.
        if (titleBookRow) titleBookRow.classList.add('is-active');
        if (titleChapterRow) titleChapterRow.classList.remove('is-active');
    }

    // v4.3 — chapter jump overlay. Reads the active engine's manifest +
    // current chapter to render one button per chapter. Click → engine
    // jumps + closes the menu.
    // The citations switch shows only for a book with a citation version.
    function renderCitesOption() {
        if (!citesOption) return;
        const manifest = currentEngine && typeof currentEngine.getManifest === 'function'
            ? currentEngine.getManifest() : null;
        const offered = !!(manifest && manifest.chapters && manifest.chapters.some((c) => c.cites));
        citesOption.hidden = !offered;
        if (citesToggle) citesToggle.checked = isCitesEnabled();
    }
    if (citesToggle) {
        citesToggle.addEventListener('change', () => {
            setCitesEnabled(citesToggle.checked);
            if (currentEngine && typeof currentEngine.switchVersion === 'function') {
                currentEngine.switchVersion();
            }
        });
    }

    function renderChapterMenu() {
        renderCitesOption();
        if (!chapterMenu || !currentEngine) return;
        if (typeof currentEngine.getManifest !== 'function') {
            chapterMenu.hidden = true;
            return;
        }
        const manifest = currentEngine.getManifest();
        const cur = typeof currentEngine.getCurrentChapter === 'function'
            ? currentEngine.getCurrentChapter() : null;
        if (!manifest || !manifest.chapters || !manifest.chapters.length) {
            chapterMenu.hidden = true;
            return;
        }
        chapterMenu.innerHTML = '';
        manifest.chapters.forEach((c) => {
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.className = 'audio-player__chapter-item';
            if (c.n === cur) btn.classList.add('is-current');
            btn.setAttribute('role', 'menuitem');
            const num = document.createElement('span');
            num.className = 'audio-player__chapter-item-num';
            num.textContent = String(c.n);
            const name = document.createElement('span');
            name.className = 'audio-player__chapter-item-name';
            name.textContent = c.title || `Chapter ${c.n}`;
            const dur = document.createElement('span');
            dur.className = 'audio-player__chapter-item-dur';
            dur.textContent = formatTime(c.duration_seconds || 0);
            btn.appendChild(num);
            btn.appendChild(name);
            btn.appendChild(dur);
            btn.addEventListener('click', () => {
                if (currentEngine && typeof currentEngine.jumpToChapter === 'function') {
                    currentEngine.jumpToChapter(c.n);
                }
            });
            chapterMenu.appendChild(btn);
        });
        // The list is inline in the expanded panel now — reveal it and keep
        // the current chapter scrolled into view.
        chapterMenu.hidden = false;
        const current = chapterMenu.querySelector('.audio-player__chapter-item.is-current');
        if (current && current.scrollIntoView) current.scrollIntoView({ block: 'nearest' });
    }
    // (The chapter list is now inline in the expanded panel; the old
    // open/close popover helpers and their title-button trigger were
    // removed — renderChapterMenu() is driven directly by chapter changes
    // and by expanding the panel.)

    async function speak(startParagraphId = null) {
        playQueue = getReadingUnits();
        if (!playQueue.length) return;

        const totalWords = playQueue.reduce(
            (n, u) => n + u.text.split(/\s+/).length,
            0
        );
        estimatedDuration = (totalWords / 150) * 60;

        const pageTitle = document.title.split('|')[0].trim() || labelThisPage;
        titleEl.textContent = pageTitle;
        timeTotal.textContent = formatTime(estimatedDuration);
        setProgressFraction(0);

        showPlayer();

        // 1. Prerecorded first if available — highest fidelity, no generation
        // cost, paragraph highlight via timing sidecar.
        const probeData = await tryPrerecorded(playQueue);
        if (probeData) {
            currentEngine = prerecordedEngine;
            try {
                const target = startParagraphId && startParagraphId.match(/^c(\d+)p(\d+)$/);
                const playbackData = target
                    ? { ...probeData, chapter: parseInt(target[1], 10) } : probeData;
                await prerecordedEngine.speak(playQueue, callbackBundle, playbackData,
                    target ? parseInt(target[2], 10) : null);
                return true;
            } catch (err) {
                console.error('prerecorded failed, falling through:', err);
                // fall through to generated engines
            }
        }

        // 2. Studio/system as before.
        let engine = getEngine();
        try {
            await engine.speak(playQueue, callbackBundle);
        } catch (_err) {
            // Studio engine failed/timed out (CDN block, WASM unsupported,
            // incompatible model, slow link). Pin to system for the rest of
            // the session — without flipping the user's saved preference — and
            // replay. The session flag stops getEngine() from re-selecting the
            // broken studio engine on the retry.
            if (hasWebSpeech && engine.name !== 'system') {
                studioFailedThisSession = true;
                currentEngine = null;
                await speak();
            }
        }
    }

    function togglePlayPause() {
        if (!isPlaying && !isPaused) {
            speak();
        } else if (isPlaying && !isPaused) {
            (currentEngine || getEngine()).pause();
            isPaused = true;
            updatePlayState(false);
        } else if (isPaused) {
            (currentEngine || getEngine()).resume();
            isPaused = false;
            isPlaying = true;
            updatePlayState(true);
        }
    }

    function stop() {
        if (currentEngine) currentEngine.stop();
        isPlaying = false;
        isPaused = false;
        updatePlayState(false);
        clearHighlight();
        hidePlayer();
        hideLoading();
        setProgressFraction(0);
        timeCurrent.textContent = '0:00';
    }

    // --- Wire up -------------------------------------------------------------

    triggers.forEach((t) => {
        t.addEventListener('click', () => {
            if (isPlaying || isPaused) showPlayer();
            togglePlayPause();
        });
    });
    playPauseBtn.addEventListener('click', togglePlayPause);
    closeBtn.addEventListener('click', stop);

    // v4.1 — drag-to-seek on the progress bar. Click anywhere on the
    // progress strip (or drag the handle) and the engine seeks to the
    // corresponding position. Only works for engines that implement
    // .seek(ratio) — currently just prerecorded; studio/system silently
    // ignore (they have no real timeline to seek within).
    const progressBar = document.getElementById('audioProgress');
    if (progressBar) {
        let isDragging = false;
        const positionRatio = (clientX) => {
            const rect = progressBar.getBoundingClientRect();
            const x = clientX - rect.left;
            return Math.max(0, Math.min(1, x / rect.width));
        };
        const seekTo = (clientX) => {
            if (!currentEngine || typeof currentEngine.seek !== 'function') return;
            const ratio = positionRatio(clientX);
            currentEngine.seek(ratio);
            // Snap the visual fill immediately for tactile feedback —
            // the engine will catch up via onProgress on the next tick.
            const pct = ratio * 100;
            progressFill.style.width = `${pct}%`;
            progressHandle.style.left = `${pct}%`;
            progressBar.setAttribute('aria-valuenow', Math.round(pct));
            progressBar.setAttribute('aria-valuetext', `${Math.round(pct)}%`);
            if (playPauseBtn) playPauseBtn.style.setProperty('--progress', pct.toFixed(2));
        };
        // a11y — keyboard seek (arrows +/-5%, Home/End). #audioProgress is role=slider, focusable.
        progressBar.addEventListener('keydown', (e) => {
            if (!currentEngine || typeof currentEngine.seek !== 'function') return;
            const cur = (parseFloat(progressBar.getAttribute('aria-valuenow')) || 0) / 100;
            let next;
            switch (e.key) {
                case 'ArrowRight': case 'ArrowUp': next = cur + 0.05; break;
                case 'ArrowLeft': case 'ArrowDown': next = cur - 0.05; break;
                case 'Home': next = 0; break;
                case 'End': next = 1; break;
                default: return;
            }
            e.preventDefault();
            next = Math.max(0, Math.min(1, next));
            currentEngine.seek(next);
            const kp = next * 100;
            progressFill.style.width = `${kp}%`;
            progressHandle.style.left = `${kp}%`;
            progressBar.setAttribute('aria-valuenow', Math.round(kp));
            progressBar.setAttribute('aria-valuetext', `${Math.round(kp)}%`);
            if (playPauseBtn) playPauseBtn.style.setProperty('--progress', kp.toFixed(2));
        });
        progressBar.addEventListener('pointerdown', (e) => {
            e.preventDefault();
            isDragging = true;
            progressBar.setPointerCapture(e.pointerId);
            seekTo(e.clientX);
        });
        progressBar.addEventListener('pointermove', (e) => {
            if (!isDragging) return;
            seekTo(e.clientX);
        });
        const endDrag = (e) => {
            if (!isDragging) return;
            isDragging = false;
            try { progressBar.releasePointerCapture(e.pointerId); } catch (_) {}
        };
        progressBar.addEventListener('pointerup', endDrag);
        progressBar.addEventListener('pointercancel', endDrag);
    }

    // Expand/collapse the player. The compact bar shows play + title/
    // subtitle; tapping the meta area grows the bar upward to reveal the
    // tactile scrubber, the inline chapter list, and the cinematic preview.
    // Toggling `--expanded` drives the CSS; the chevron flips via the same
    // class. Render the chapter list on first expand so it's populated even
    // if the reader expands before a chapter-change has fired.
    function expandPlayer(expanded) {
        player.classList.toggle('audio-player--expanded', expanded);
        expandToggle?.setAttribute('aria-expanded', String(expanded));
        // The zero-height CSS transition alone leaves these controls tabbable.
        if (audioPanel) audioPanel.inert = !expanded;
        if (expanded) renderChapterMenu();
    }
    if (expandToggle) {
        expandToggle.addEventListener('click', event => {
            const expanded = !player.classList.contains('audio-player--expanded');
            expandPlayer(expanded);
            // The details precede their trigger in the compact bar's DOM.
            if (expanded && event.detail === 0) progressBar?.focus({preventScroll:true});
        });
        player.addEventListener('keydown', event => {
            if (event.key !== 'Escape' || !player.classList.contains('audio-player--expanded')) return;
            event.preventDefault();
            expandPlayer(false);
            expandToggle.focus({preventScroll:true});
        });
    }

    // v5 — cinematic view wiring. The toggle opens the fullscreen scene +
    // caption presentation; if nothing is playing yet it also starts playback
    // (the prerecorded engine's onChapterChange then loads the timeline). The
    // overlay's own play/pause reuses the main control path; exit / Escape
    // close it; Space toggles playback while it's open.
    if (cinematic.enabled) {
        const cinematicToggle = document.getElementById('audioCinematicToggle');
        const cinematicExit = document.getElementById('cinematicExit');
        const cinematicPlayPause = document.getElementById('cinematicPlayPause');
        if (cinematicToggle) {
            cinematicToggle.addEventListener('click', () => {
                showPlayer();
                cinematic.open();
                if (!isPlaying && !isPaused) speak();
            });
        }
        if (cinematicExit) {
            cinematicExit.addEventListener('click', () => cinematic.close());
        }
        if (cinematicPlayPause) {
            cinematicPlayPause.addEventListener('click', togglePlayPause);
        }
        // Drag-to-seek on the cinematic play bar (prerecorded engine only).
        const cinematicProgress = document.getElementById('cinematicProgress');
        if (cinematicProgress) {
            let dragging = false;
            const ratioAt = (clientX) => {
                const r = cinematicProgress.getBoundingClientRect();
                return Math.max(0, Math.min(1, (clientX - r.left) / r.width));
            };
            const seekAt = (clientX) => {
                if (!currentEngine || typeof currentEngine.seek !== 'function') return;
                const ratio = ratioAt(clientX);
                currentEngine.seek(ratio);
                cinematic.setProgress(ratio);   // instant visual feedback
            };
            cinematicProgress.addEventListener('pointerdown', (e) => {
                e.preventDefault();
                dragging = true;
                cinematicProgress.setPointerCapture(e.pointerId);
                seekAt(e.clientX);
            });
            cinematicProgress.addEventListener('pointermove', (e) => {
                if (dragging) seekAt(e.clientX);
            });
            const endCinematicDrag = (e) => {
                if (!dragging) return;
                dragging = false;
                try { cinematicProgress.releasePointerCapture(e.pointerId); } catch (_) {}
            };
            cinematicProgress.addEventListener('pointerup', endCinematicDrag);
            cinematicProgress.addEventListener('pointercancel', endCinematicDrag);
        }
        document.addEventListener('keydown', (e) => {
            if (!cinematic.isOpen()) return;
            if (e.key === 'Escape') {
                cinematic.close();
            } else if (e.key === ' ' || e.code === 'Space') {
                e.preventDefault();
                togglePlayPause();
            } else if (['ArrowRight', 'ArrowLeft', 'ArrowUp', 'ArrowDown', 'Home', 'End'].includes(e.key)) {
                if (!currentEngine || typeof currentEngine.seek !== 'function') return;
                const cp = document.getElementById('cinematicProgress');
                const cur = (parseFloat(cp && cp.getAttribute('aria-valuenow')) || 0) / 100;
                let next = cur;
                if (e.key === 'ArrowRight' || e.key === 'ArrowUp') next = cur + 0.05;
                else if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') next = cur - 0.05;
                else if (e.key === 'Home') next = 0;
                else if (e.key === 'End') next = 1;
                e.preventDefault();
                next = Math.max(0, Math.min(1, next));
                currentEngine.seek(next);
                cinematic.setProgress(next);
            }
        });
    }

    if (hasWebSpeech && speechSynthesis.onvoiceschanged !== undefined) {
        speechSynthesis.onvoiceschanged = () => {};
    }

    window.addEventListener('beforeunload', stop);

    // --- Library-book: eager audio probe + click-to-seek --------------------
    //
    // On book pages we hide the listen UI by default and reveal it only when
    // the manifest probe confirms a prerecorded audio play exists for this
    // book + language (CSS rule keyed on `body.woh-audio-available`). We
    // also wire a delegated click handler that seeks the player to the
    // paragraph the reader taps while playback is in flight.
    const libraryBookRoot = document.querySelector('.library-book');
    if (libraryBookRoot) {
        // Keep the triggers in the reading rail. The fixed controls need
        // their own stacking order above the text, even after the sidebar
        // moves between the sticky desktop rail and the mobile layout.
        const cinematicView = document.getElementById('cinematicView');
        libraryBookRoot.append(player);
        if (cinematicView) libraryBookRoot.append(cinematicView);
        (async () => {
            // The probe needs only the chapter numbers encoded in paragraph
            // IDs. Wait for playback before copying and cleaning the text.
            const rows = libraryBookRoot.querySelectorAll('.library-book__paragraph[id]');
            if (!rows.length) return;
            const data = await tryPrerecorded(rows);
            if (!data) return;
            document.body.classList.add('woh-audio-available');
            // Unhide any trigger explicitly carrying `hidden` (the featured
            // title-area button). Sidebar / FAB triggers reveal via CSS.
            triggers.forEach((t) => {
                if (t.hasAttribute('hidden')) t.removeAttribute('hidden');
            });
            document.dispatchEvent(new CustomEvent('woh:listen-available'));
        })();

        // Public entry point for the per-paragraph "play from here" button in
        // the actions pill (templates/macros/library.html). If the prerecorded
        // engine is already running, just seek; otherwise load the requested
        // chapter positioned at that paragraph. Resolves to true when a seek was
        // attempted.
        window.WohListen = {
            available() { return document.body.classList.contains('woh-audio-available'); },
            async playFromParagraph(id) {
                if (!id) return false;
                if ((isPlaying || isPaused) && currentEngine && currentEngine.name === 'prerecorded'
                    && typeof currentEngine.seekToParagraph === 'function') {
                    return currentEngine.seekToParagraph(id);
                }
                return (await speak(id)) === true;
            },
        };

        // Click-to-seek — when the player is open and the prerecorded engine
        // is driving playback, tapping a paragraph jumps audio to its start.
        // Plain selectParagraph keeps working underneath; we don't stop the
        // event so the verse still gets its selected-state highlight.
        document.addEventListener('click', (e) => {
            // Don't hijack clicks on the inline commentary button, share, or
            // anything inside an open commentary popover.
            if (e.target.closest('button, .library-book__commentary-popover')) return;
            const para = e.target.closest('.library-book__paragraph');
            if (!para || !para.id) return;
            if (!isPlaying && !isPaused) return;
            if (!currentEngine || currentEngine.name !== 'prerecorded') return;
            if (typeof currentEngine.seekToParagraph !== 'function') return;
            currentEngine.seekToParagraph(para.id);
        });
    }
})();
