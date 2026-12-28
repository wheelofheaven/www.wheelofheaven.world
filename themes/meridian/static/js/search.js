// The site search: its data, the ranking, and the dialog.
//
// Data: one file per language, /search-index/ and /<language>/search-index/
// (templates/search-index.html), fetched when somebody opens the search.
// Ranking: every word must occur, and where it occurs decides the order
// (title, heading, description, text). A word that occurs nowhere is taken as
// a misspelling of the closest one that does.

let currentLanguage = document.documentElement.lang || "en";
let activeFilters = new Set();
let searchInitPromise = null;
const RECENT_SEARCHES_KEY = 'woh-recent-searches';
const MAX_RECENT_SEARCHES = 5;

// Localized labels injected by `partials/search-i18n.html`. The script
// tag emitting it is included before this bundle, so the object exists
// by the time we run. Fallbacks keep the modal usable if the partial
// somehow doesn't run (e.g. during template-edit dev cycles).
const I18N = (typeof window !== 'undefined' && window.__searchI18n) || {};
const t = (key, fallback) => (I18N[key] || fallback);
// Tools and standalone pages supply their own localized title in the index.
const sectionTitles = {};
const localSection = key => I18N.sectionLabels?.[key] || sectionTitles[currentLanguage]?.[key];
const sectionLabel = key => localSection(key) || sectionTitles.en?.[key] || key;
const englishTag = '<small lang="en" dir="ltr">EN</small>';

// Section definitions with icons. Order matches the navbar IA:
// Timeline, Newsroom, then the Knowledge group (Articles, Library,
// Wiki, Sources). Icons mirror the canonical set in
// `partials/icons/` used by the navbar Knowledge dropdown, Read panel,
// and homepage path cards — keep these in sync if those partials change.
const SECTIONS = {
    Timeline: {
        // partials/icons/game-star-cycle.html
        icon: `<svg width="16" height="16" viewBox="0 0 512 512" aria-hidden="true"><path fill="currentColor" d="M197.666 22.36c-37.354 0-67.637 30.284-67.637 67.64c0 11.57 2.908 22.46 8.03 31.982c-41.127 38.07-75.686 84.545-97.312 134.717c-55.608 129.01-4.667 233.597 113.78 233.597c118.446 0 259.545-104.586 315.154-233.598S474.352 23.1 355.904 23.1c-34.222 0-70.334 8.745-105.73 24.273c-12.402-15.26-31.313-25.014-52.508-25.014zm-6.7 14.083l13.288 27.666l30.496-7.065l-15.695 24.07C214.683 77.09 208.6 74.9 202.207 75.4c-12.196.954-21.35 11.656-20.398 23.852c.167 2.03.958 3.905 1.618 5.732l-28.75 6.932l17.93-25.418l-21.702-22.908l31.223 2.25l8.835-29.397zm129.49 16.44q4.397-.012 8.753.242c74.362 4.336 116.098 66.005 108.73 147.703c-13.446 90.524-69.506 168.88-165.03 199.758c18.422 3.867 35.72 4.313 51.713 1.797c-44.73 36.55-96.58 57.906-144.285 55.125c-24.947-1.455-46.217-9.37-63.2-22.32c18.472 2.268 40.657-1.352 65.132-12.37C122.06 410.5 80 368.245 88.89 297.358c-7.795 11.485-13.765 22.637-18.103 33.308c-.356-26.225 4.678-55.082 15.75-85.158c6.296-17.1 14.182-33.6 23.348-49.264c13.746-19.44 29.697-36.908 47.365-52.037c11.277 8.425 25.256 13.43 40.416 13.43c37.354 0 67.64-30.283 67.64-67.637c0-.786-.033-1.563-.06-2.342c32.21-8.183 66.18-10.1 100.418-4.625c-16.914-15.152-34.966-24.902-53.45-29.894c2.756-.16 5.505-.25 8.24-.257z"/></svg>`
    },
    Newsroom: {
        // partials/icons/feather-newspaper.html (no canonical game-style
        // icon for the Newsroom; this matches the Press-link icon used
        // in the Community dropdown.)
        icon: `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <path d="M4 22h16a2 2 0 0 0 2-2V4a2 2 0 0 0-2-2H8a2 2 0 0 0-2 2v16a2 2 0 0 1-2 2zm0 0a2 2 0 0 1-2-2v-9c0-1.1.9-2 2-2h2"/>
            <path d="M18 14h-8"/><path d="M15 18h-5"/><path d="M10 6h8v4h-8z"/>
        </svg>`
    },
    Articles: {
        // partials/icons/game-dna2.html
        icon: `<svg width="16" height="16" viewBox="0 0 512 512" aria-hidden="true"><path fill="currentColor" d="M415.03 17.563c-4.89 3.61-9.423 7.793-13.5 12.656c-13.096 15.624-20.828 37.513-21.436 66.78c-20.397-11.956-42.823-16.838-64.563-16.03c-22.81.845-44.876 7.946-63 19.655c-20.71 13.382-36.663 33-42.5 56.625c-4.722 19.12-2.484 40.57 8.44 62.188a260 260 0 0 0-16.907-.563c-1.642 0-3.265.027-4.875.063c-38.65.848-68.484 11.434-87.438 31.906c-22.476 24.275-27.11 60.72-14.28 104.406c-25.94-6.293-52.112-5.46-75.907 5.406v40.906c5.85-4.94 13.04-9.213 21.562-12.687h.03l81.22 55.094c.02.76.032 1.53.03 2.28c-.014 13.522-2.952 24.835-8.78 34.375l-94.063-65.03v22.717l78.907 54.532h29.374c8.707-13.213 13.23-29.072 13.25-46.563c.02-18.367-4.637-38.573-13.813-60.436c51.663 16.18 97.765 3.348 123.782-26.344c25.218-28.78 30.145-72.742 5.657-115.875c34.87 5.496 64.61 4.11 88.28-4.344l.22.314l1.092-.78c8.527-3.17 16.258-7.26 23.125-12.314c25.508-18.77 36.86-50.167 33.094-89.625c28.385 18.706 61.257 21.906 92.314 18.813V81.25l-23.25-63.688H415.03zm37.19 2.875l36.53 99.937c-8.585.79-17.944.76-28-.063l-33.938-88.218c7.333-5.274 15.906-9.045 25.407-11.657zM412.436 46.75l27.22 70.78c-12.692-2.245-26.26-5.58-40.657-10.155c-1.062-28.198 4.344-47.378 13.438-60.625zm-75.625 69.688c13.4.654 28.175 2.68 44.094 6.093c4.365 21.814 4.248 39.968.156 54.75zm-22.906.28l58.22 80.032c-3.88 5.663-8.634 10.555-14.25 14.688c-2.198 1.616-4.555 3.106-7.063 4.5l-66.625-93.313c8.662-3.01 18.59-5.016 29.718-5.906zm-46.812 14.126L333 223.188c-9.03 2.58-19.307 4.134-30.75 4.593L247.094 152c4.302-7.57 10.024-13.915 17.062-19.094c.95-.7 1.93-1.403 2.938-2.062zm-27.688 42.406l39.313 54.03c-10.835-.848-22.472-2.53-34.876-5.093l-.063-.156l-1.53-.186c-.314-.067-.623-.12-.938-.188c-.203-.305-.394-.6-.593-.906c-3.555-18.387-3.9-34.173-1.314-47.5zm-38.25 64.406c8.99-.016 18.71.588 28.938 1.688c5.57 15.795 8.692 29.98 9.594 42.625l-46.625-44.126c1.414-.063 2.832-.123 4.28-.156c1.254-.03 2.53-.03 3.813-.032zm-32.312 2.97l69.5 65.78c-2.33 11.467-7.14 21.086-14.156 28.875l-86.532-83.405c8.55-5.023 18.955-8.837 31.188-11.25m-45.938 22.968l86.625 83.53c-7.925 4.71-17.485 8.373-28.655 10.813l-71.03-67.25l-1.47 1.563c2.475-11.374 7.402-20.933 14.53-28.656m-16.312 49.78l50.437 47.75c-12.246.736-25.866.352-40.81-1.28c-6.097-17.403-9.2-32.877-9.626-46.47zm-3.78 65.126c7.247 14.534 12.34 28.058 15.436 40.438l-54.375-36.844c11.462-2.273 24.45-3.53 38.938-3.594zm-83.75 91.563l-.002 22.03l1.22.75h35.437l-36.657-22.78z"/></svg>`
    },
    Library: {
        // partials/icons/game-wax-tablet.html
        icon: `<svg width="16" height="16" viewBox="0 0 512 512" aria-hidden="true"><path fill="currentColor" d="m436.992 30.271l-94.19 3.489l-35.874 39.347l-23.596-34.214l-187.894.859l-5.778 252.535l52.742 48.498l114.059 1.383l-.219 17.996l-94.004-1.139l13.25 12.184l160.268 16.852l54.121-3.733l1.238 17.955l-45.183 3.117l-2.606 25.493l94.756 24.796l-.512-200.06l-28.111-12.621l28.004-29.17zM280.85 96.351l.166 17.997l-152.407 1.406l-.166-17.998l152.407-1.404zm120.046 0l.27 17.997l-94.113 1.404l-.268-17.996l94.111-1.404zm-2.91 38.631l.473 17.993l-53.377 1.404l-.475-17.992zm-77.822.7l.2 17.998l-191.036 2.105l-.2-17.996zm-188.678 41.44l42.139.7l-.299 17.996l-42.14-.703l.3-17.994zm262.317 0l.41 17.993l-153.81 3.512l-.41-17.994l153.81-3.512zm-198.555 2.105h21.773v17.998h-21.773zm86.305 37.222l.164 17.998l-153.81 1.405l-.165-17.997l153.81-1.406zm24.664 0h89.898v17.998h-89.898zm-44.854 44.95l132.74 1.406l-.19 17.996l-132.741-1.405zm-133.539.703H243.71V280.1H127.824zm32.81 40.736l.4 17.994l-31.604.703l-.4-17.994l31.605-.703zm233.735.006l.684 17.984l-55.485 2.108l-.683-17.987zm-68.53 2.802l.085 17.999l-151.703.7l-.084-17.997l151.703-.702zm-234.083 13.02l-.35 21.574l64.11 57.606l5.1-15.864zm302.139 24.906l.228 17.996l-110.266 1.407l-.23-17.998zM177.11 389.477l-5.195 16.162l154.508 13.613l1.424-13.926l-150.737-15.85zm158.977 58.127l-4.574 15.039l106.638 26.703c.27-5.17.572-10.058.877-14.805z"/></svg>`
    },
    Wiki: {
        // partials/icons/game-dragon-balls.html
        icon: `<svg width="16" height="16" viewBox="0 0 512 512" aria-hidden="true"><path fill="currentColor" d="M324.582 17.393c-93.624 0-169.723 76.094-169.723 169.72s76.098 169.725 169.722 169.725s169.725-76.098 169.725-169.725c0-93.624-76.1-169.72-169.725-169.72zm0 18.69c83.523 0 151.033 67.507 151.033 151.03c0 83.525-67.51 151.033-151.033 151.033s-151.03-67.508-151.03-151.033s67.507-151.03 151.03-151.03M356.54 62.01c-4.802-.08-9.63.392-14.448 1.474c-34.385 7.73-39.338 45.97.678 50.385c30.042 3.316 51.002 53.078 45.642 90.703c-6.692 46.976 45.08 44.456 59.164-2.53c18.33-61.148-34.38-139.084-91.037-140.032zm-33.093 65.316l-15.857 42.883l-31-5.303l22.71 27.352l-21.933 26.414l29.07-4.97l17.01 46.005l17.008-45.992l29.375 5.023l-21.988-26.48l22.765-27.418l-31.306 5.353l-15.853-42.866zm-297.633 67.56c-1.02.027-2.096.09-3.23.206h-.002v.002a53 53 0 0 0-3.193.437v19.075c1.79-.417 3.474-.755 5.108-.923c1.993-.206 4.99.048 8.97.048c48.645 0 88.188 39.026 88.188 87.602S82.11 388.936 33.47 388.936c-4.908 0-9.516-.402-14.08-1.172v18.896c4.576.628 9.247.965 14.08.965c58.69 0 106.874-47.533 106.874-106.293S92.16 195.042 33.469 195.042c-1.366 0-2.954-.105-4.767-.15a54 54 0 0 0-2.89-.007zM49.8 238.282c-3.21-.066-6.43.286-9.618 1.11c-18.975 4.897-24.602 31.424-2.22 32.938v-.004c17.73 1.2 23.966 21.076 22.374 41.6c-1.972 25.428 34.927 23.09 41.713-2.442c8.68-32.663-21.24-72.554-52.25-73.2zm146.815 115.413c-37.322 0-67.78 30.457-67.78 67.78s30.458 67.78 67.78 67.78s67.78-30.457 67.78-67.78s-30.458-67.78-67.78-67.78m0 18.69a48.95 48.95 0 0 1 49.09 49.09a48.95 48.95 0 0 1-49.09 49.09a48.95 48.95 0 0 1-49.09-49.09a48.95 48.95 0 0 1 49.09-49.09m3.627 17.55c-1.13 0-2.265.104-3.402.323c-10.146 1.957-13.307 13.24-2.44 17.844c6.05 2.562 13.452 9.213 10.127 23.478c-3.156 13.546 17.432 13.867 21.98.225c6.02-18.053-9.33-41.855-26.265-41.87"/></svg>`
    },
    Sources: {
        // partials/icons/game-fossil.html
        icon: `<svg width="16" height="16" viewBox="0 0 512 512" aria-hidden="true"><path fill="currentColor" d="M337.268 21.412L97.643 43.66L17.125 159.672l30.592 194.662l.25.088L60.9 439.168l166.438 56.05l119.598-10.36l127.832-60.915l5.377-84.605l7.605-85.133l-10.02-31.236l-35.45-10.642l.548-96.982l.276-.328l-.872-2.717zM221.338 58.39c27.232.292 53.762 7.89 75.67 21.313c26.706 16.363 46.742 41.84 51.01 73.23c2.406 17.697-1.08 35.415-9.15 51.063c24.128 7.656 41.976 13.968 55.943 25.027c16.303 12.91 25.883 31.77 34.08 62.31l1.483 5.534l-4.256 3.834c-35.05 31.564-81.466 52.728-131.297 58.57c-51.316 6.02-103.156-5.577-144.302-30.446c-41.147-24.87-71.802-63.446-78.82-110.922C60.755 143.87 116.99 68.67 203.38 59.264a150 150 0 0 1 17.958-.876zm-.215 18.702a134 134 0 0 0-4.78.027c-3.648.086-7.298.325-10.94.722c-20.212 2.2-38.422 8.412-54.114 17.515c4.263 22.597 19.14 36.716 41.003 46.123c9.088-7.047 20.425-11.79 33.28-12.925h.003a62 62 0 0 1 4.504-.225c-.274-17.968 4.715-33.666 11.166-49.455a135 135 0 0 0-20.123-1.783zm38.535 6.13c-7.05 16.748-11.816 30.916-10.82 47.737c5.064 1.534 9.877 3.708 14.264 6.487c5.04 3.194 9.55 7.294 13.09 12.127l48.736-11.43c-6.917-17.315-20.272-31.837-37.684-42.505c-8.4-5.148-17.72-9.33-27.586-12.417zM134.906 106.62c-33.29 26.87-50.667 68.3-44.72 108.548v.002c.183 1.24.39 2.472.61 3.7c28.092 10.36 52.05 12.284 85.534-3.616c-3.505-6.465-5.89-13.582-6.828-21.24c-1.658-13.547 1.935-27.047 9.443-38.258c-20.607-10.497-37.12-26.62-44.04-49.137zm289.108 31.18l-.39 68.927l-45.843-13.76zm-193.323 9.216q-1.742.004-3.473.156c-.523.046-1.033.114-1.547.176l14.02 20.65c8.896-1.71 18.57.49 25.402 6.56c.172-1.28.212-2.564.078-3.826c-.75-7.038-5.032-13.038-12.072-17.5c-5.28-3.346-12.004-5.54-18.932-6.084a43 43 0 0 0-3.475-.132zm-23.323 6.644c-13.68 8.462-21.077 23.678-19.314 38.082v.002a41 41 0 0 0 2.27 9.27l28.066-11.325c.303-4.362 1.994-8.657 5.05-12.356zm122.217 2.588l-46.068 10.805c.085.564.177 1.125.238 1.7c.645 6.055-.246 12.067-2.377 17.55l34.928 18.935c10.45-14.344 15.387-31.86 13.28-48.99zm-59.127 45.393c-.254.215-.518.416-.777.624c-1.303 2.125-3 4.114-5.096 5.88c-2.283 1.923-4.854 3.426-7.588 4.518l-2.793 24.46c1.878-.047 3.758-.13 5.63-.317c17.064-1.695 31.717-8.165 43.165-17.522l-32.54-17.642zm-45.07 5.38l-24.764 9.992c3.253 3.334 7.042 6.348 11.293 8.994c6.95 4.326 15.077 7.51 23.678 9.353l2.45-21.467c-4.424-1.106-8.586-3.194-12.02-6.272c-.218-.196-.427-.4-.637-.6m102.855 13.234c-15.41 18.853-38.614 32.373-66.562 35.148c-.73.073-1.46.116-2.192.172c8.186 18.072 10.37 32.67 6.744 46.588c-3.447 13.235-11.147 24.704-21.238 38.715c15.69 1.695 31.723 1.702 47.65-.166c43.894-5.146 84.95-23.416 116.46-50.16c-7.193-24.805-14.51-37.858-25.895-46.874c-11.237-8.897-28.577-15.043-54.968-23.422zm-140.53 10.22c-33.997 16.75-62.925 17.738-90.94 9.962c11.302 29.815 33.998 54.615 63.412 72.392c19.095 11.54 40.97 20 64.074 24.785c12.61-17.636 21.18-29.762 23.888-40.162c2.844-10.915 1.06-22.145-9.806-42.554c-13.078-1.858-25.54-6.326-36.3-13.023c-5.22-3.25-10.053-7.073-14.327-11.398zm272.32 130.657l-3.22 50.667l-97.4 46.414l14.133-62.933l86.488-34.146zm-392.083.352l143.605 50.743l6.398 60.113l-140.297-47.246l-9.707-63.61zm285.304 38.854l-14.936 66.51l-101.224 8.77l-6.54-61.454z"/></svg>`
    },
    Topics: {
        // partials/icons/lucide-tags.html
        icon: `<svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true"> <g fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="2"> <path d="M13.172 2a2 2 0 0 1 1.414.586l6.71 6.71a2.4 2.4 0 0 1 0 3.408l-4.592 4.592a2.4 2.4 0 0 1-3.408 0l-6.71-6.71A2 2 0 0 1 6 9.172V3a1 1 0 0 1 1-1z" /> <path d="M2 7v6.172a2 2 0 0 0 .586 1.414l6.71 6.71a2.4 2.4 0 0 0 3.191.193" /> <circle cx="10.5" cy="6.5" r=".5" fill="currentColor" /> </g> </svg>`
    },
    Datasets: {
        // partials/icons/feather-archive.html
        icon: `<svg width="16" height="16" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" > <polyline points="21 8 21 21 3 21 3 8" /> <rect x="1" y="3" width="22" height="5" /> <line x1="10" y1="12" x2="14" y2="12" /> </svg>`
    }
};

// Popular search suggestions. Each is the title of a page: in another
// language the title of its translation is shown once the index is there.
const SUGGESTIONS = [
    { term: 'Elohim', path: '/wiki/elohim/', section: 'Wiki' },
    { term: 'Raëlism', path: '/wiki/raelism/', section: 'Wiki' },
    { term: 'Genesis', path: '/wiki/genesis/', section: 'Wiki' },
    { term: 'Age of Aquarius', path: '/timeline/age-of-aquarius/', section: 'Timeline' },
    { term: 'Precession', path: '/wiki/precession/', section: 'Wiki' },
    { term: 'Intelligent Design', path: '/wiki/intelligent-design/', section: 'Wiki' }
];

const LANG_PREFIX = /^\/(de|fr|es|he|ru|ja|zh-Hant|zh|ko)(?=\/|$)/;
const langOf = (uri) => (uri.match(LANG_PREFIX) || [])[1] || "en";
const localTitles = {}; // path without language → title, for SUGGESTIONS

// Keep the original script for display. Readers can omit Hebrew pointing and
// cantillation, and type an abbreviation like תנ״ך with a keyboard quote or none.
const hebrewMarks = /[\u0591-\u05bd\u05bf\u05c1\u05c2\u05c4\u05c5\u05c7]|([\u05d0-\u05ea])["'׳״](?=[\u05d0-\u05ea])/g;
const foldAccents = (text) => String(text || "")
    .replace(/[\u00c0-\u024f\u1e00-\u1eff]/g, c => c.normalize("NFD")[0])
    // One-to-one kana folding keeps offsets in the printed result intact.
    .replace(/[ァ-ヶ]/g, c => String.fromCharCode(c.charCodeAt(0) - 0x60))
    .replace(hebrewMarks, "$1");
const bareName = name => name.replace(/\s*\([^)]*\)\s*$/, "").replace(/^the /, "");

// Translate a match boundary back to the printed text, including any points
// that belong to the letter immediately before the boundary.
function originalIndex(text, index) {
    for (const mark of text.matchAll(hebrewMarks)) {
        if (mark.index + mark[0].length - 1 > index) break;
        index++;
    }
    return index;
}

const SITE_LANGS = ["en", "de", "fr", "es", "he", "ru", "ja", "zh", "zh-Hant", "ko"];
const files = {};    // language → promise of its records
const records = {};  // language → its records, once loaded
const localized = {}; // merged pool, built only once both editions have loaded
const vocabularies = {}; // pool → its words, for misspellings

// Adds what the matching needs: text folded once, not on every keystroke.
function prepare(r) {
    const item = { url: r.u, title: r.t, desc: r.d || "", year: r.y || "", heads: r.h || [], names: (r.a || []).map(name => name.replace(/\*/g, "")), body: r.b || "", section: extractSection(r.u) };
    if (r.bLang && r.bLang !== langOf(r.u)) item.bLang = r.bLang;
    item.ft = foldAccents(item.title).toLowerCase();
    item.fd = foldAccents(`${item.desc} ${item.year}`).toLowerCase();
    item.fh = item.heads.map(h => foldAccents(h[0]).toLowerCase());
    item.fb = foldAccents(item.body).toLowerCase();
    // "Avraham (Hebrew)" answers to "avraham" as well as to the whole.
    item.fa = item.names.map(name => foldAccents(name).toLowerCase());
    item.bare = item.fa.map(bareName);
    return item;
}

function loadLang(lang) {
    if (!files[lang]) {
        files[lang] = fetch(lang === "en" ? "/search-index/" : `/${lang}/search-index/`)
            .then(r => {
                if (!r.ok) throw new Error(`search index ${lang}: ${r.status}`);
                return r.json();
            })
            .then(data => {
                records[lang] = data.pages.filter(Boolean).map(prepare);
                sectionTitles[lang] = Object.fromEntries(records[lang]
                    .filter(item => /^\/(?:[^/#]+\/)?$/.test(item.url.replace(LANG_PREFIX, "")))
                    .map(item => [item.section, item.title]));
            })
            .catch(error => {
                delete files[lang]; // allow a retry on the next interaction
                throw error;
            });
    }
    return files[lang];
}

// What a reader of this language searches: its pages, and the English ones
// that have no translation. "all" is everything that has been loaded.
function recordsFor(lang) {
    if (lang === "all") return SITE_LANGS.flatMap(l => records[l] || []);
    const own = records[lang] || [];
    if (lang === "en" || !records.en) return own;
    if (!records[lang]) return records.en;
    if (localized[lang]) return localized[lang];
    // Index the English title as another name for the translated page. The
    // original, per-language records stay intact for all-language searches.
    const remaining = new Map(records.en.map(item => [item.url, item]));
    const translated = own.map(item => {
        const path = item.url.replace(LANG_PREFIX, "");
        const original = remaining.get(path);
        remaining.delete(path);
        if (!original || original.ft === item.ft) return item;
        const alias = item.fa.indexOf(original.ft);
        if (alias !== -1) return {...item, englishTitle:item.names[alias]};
        return {...item, englishTitle:original.title, names:[...item.names, original.title],
            fa:[...item.fa, original.ft], bare:[...item.bare, bareName(original.ft)]};
    });
    localized[lang] = translated.concat([...remaining.values()]);
    return localized[lang];
}

const CJK = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u;
const searchable = query => query.trim().length >= 2 || CJK.test(query);
const isLetter = ch => ch !== undefined && /[\p{L}\p{N}]/u.test(ch);

// 2 at the start of a word, 1 inside one, 0 absent.
function place(text, word) {
    let at = text.indexOf(word);
    if (at < 0) return 0;
    for (let n = 0; at >= 0 && n < 20; n++, at = text.indexOf(word, at + 1)) {
        if (at === 0 || !isLetter(text[at - 1])) return 2;
    }
    return 1;
}

// Not the same weight everywhere: an entry about a thing comes before a
// bibliography record that names it.
const SECTION_WEIGHT = { Wiki: 1.1, Timeline: 1.05, Library: 1, Articles: 1, Faq: 1, Topics: 0.95, Newsroom: 0.9, Datasets: 0.8, Sources: 0.55 };

// The other names of an entry count for less than its title, except when one
// of them is exactly what was typed.
// `weights` add up to 1: in "what is the flood" only the last word says
// much, so it decides.
function scoreItem(item, words, weights, phrase, partial) {
    let score = 0;
    let titled = 0;
    let missing = 0;
    item.head = null;
    item.via = null;
    words.forEach((word, n) => {
        const title = place(item.ft, word);
        let best = title === 2 ? 40 : title ? 18 : 0;
        if (!title && item.fa.length) {
            const name = Math.max(...item.fa.map(n => place(n, word)));
            best = name === 2 ? 22 : name ? 6 : 0;
        }
        if (title) titled += weights[n];
        if (item.fh.some(h => place(h, word) === 2)) best += 9;
        const desc = place(item.fd, word);
        best += desc === 2 ? 7 : desc ? 2 : 0;
        const body = place(item.fb, word);
        best += body === 2 ? 4 : body ? 1 : 0;
        if (!best) missing += weights[n];
        score += best * weights[n];
    });
    // Every word must occur; if no page has them all, most of what matters.
    // The entry named by one of the words stays: "raelian embassy" is about
    // the Embassy, whether or not its first lines say "Raëlian".
    const named = words.some((word, n) => item.ft === word && weights[n] >= 0.4);
    if (missing > (partial || named ? 0.5 : 0)) return 0;
    if (missing && named) score += 25;
    score *= 1 - missing;
    if (item.ft === phrase) score += 120;
    else if (titled > 0.8) score += 25 + 30 * Math.min(1, phrase.length / item.ft.length) + (item.ft.startsWith(phrase) ? 15 : 0);
    if (words.length > 1 && item.ft !== phrase) {
        if (item.ft.includes(phrase)) score += 25;
        else if (item.fd.includes(phrase)) score += 8;
        else if (item.fb.includes(phrase)) score += 6;
    }
    // Another name that answers: the result shows it.
    if (item.ft !== phrase && item.fa.length) {
        let i = item.bare.indexOf(phrase.replace(/^the /, ""));
        // A title containing its alias, like “1. Mose (Genesis)”, should
        // rank at least as well as an exact alias on its own.
        if (i >= 0) score = titled < 0.8 ? score + 90 : Math.max(score, 22 + 90);
        else if (titled < 0.8) {
            i = item.fa.findIndex(name => words.every(word => place(name, word) === 2));
            if (i >= 0) score += 20;
        }
        if (i >= 0) item.via = item.names[i];
    }
    // The heading that answers best, if the title does not already.
    if (titled < 0.8 && !item.via) {
        const i = item.fh.findIndex(h => words.every(word => place(h, word)));
        if (i >= 0) { item.head = item.heads[i]; score += 14; }
    }
    // A direct title or alias should survive the section weights. Otherwise
    // dozens of chapter titles can push the book's own record out of view.
    const direct = item.ft === phrase || (item.via && item.fa.includes(phrase));
    return score * (SECTION_WEIGHT[item.section] || 0.7) + (direct ? 55 : 0);
}

// How much each word tells the pages apart: rare words count for more.
function weigh(words, pool) {
    if (words.length === 1) return [1];
    const raw = words.map(word => {
        let n = 1;
        for (const item of pool) if (place(item.fb, word) === 2 || place(item.ft, word) === 2) n++;
        return Math.log(1 + pool.length / n);
    });
    const sum = raw.reduce((a, b) => a + b, 0);
    return raw.map(w => w / sum);
}

const wordsOf = query => foldAccents(query).toLowerCase().split(/[\s,;?!"“”«»「」()]+/).filter(w => w.length > 1 || CJK.test(w) || /\d/.test(w));

// Edit distance with swapped neighbours, given up beyond `max`.
function distance(a, b, max) {
    let before = [];
    let row = Array.from({ length: b.length + 1 }, (_, i) => i);
    for (let i = 1; i <= a.length; i++) {
        const next = [i];
        let least = i;
        for (let j = 1; j <= b.length; j++) {
            let d = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
            if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d = Math.min(d, before[j - 2] + 1);
            next.push(d);
            if (d < least) least = d;
        }
        if (least > max) return max + 1;
        before = row;
        row = next;
    }
    return row[b.length];
}

// One name, spelled as in different languages and transliterations. The site
// uses one of them; the others are read as that one.
const SPELLINGS = [
    "yahweh yahwe yahve yahveh jahwe jahweh jahve jahveh jehova jehovah yave",
    "quran qur'an koran coran alcoran",
    "enoch henoch henoc enoc hanokh",
    "muhammad mohammed mohammad muhammed mahomet mahoma",
    "gilgamesh gilgamesch gilgames",
    "noah noe noach",
    "moses mose moise moises moshe",
    "elohim eloim ielohim",
    "raelian raelien raeliano raelianisch",
    "atrahasis atra-hasis atramhasis"
].map(line => line.split(" "));

function respell(word, pool) {
    const same = SPELLINGS.find(group => group.includes(word));
    const titled = spelling => pool.some(item => item.section !== "Sources" && place(item.ft, spelling) === 2);
    return !same || titled(word) ? word : same.find(titled) || word;
}

// The word of the site closest to one that occurs nowhere, or null.
function correct(word, pool, key) {
    if (word.length < 4 || CJK.test(word) || /\d/.test(word)) return null;
    let words = vocabularies[key];
    if (!words) {
        words = vocabularies[key] = new Map();
        for (const item of pool) {
            for (const w of `${item.ft} ${item.fa.join(" ")} ${item.fh.join(" ")} ${item.fd} ${item.fb}`.match(/\p{L}{4,}/gu) || []) words.set(w, (words.get(w) || 0) + 1);
        }
    }
    const max = word.length > 6 ? 2 : 1;
    let best = null;
    let bestRank = Infinity;
    for (const [w, n] of words) {
        if (Math.abs(w.length - word.length) > max) continue;
        const d = distance(word, w, max);
        if (d > max) continue;
        // Same distance: the same first letter, then the commoner word.
        const rank = d * 10 + (w[0] === word[0] ? 0 : 5) - Math.min(4, Math.log10(n + 1));
        if (rank < bestRank) { best = w; bestRank = rank; }
    }
    return best;
}

// [{ item, score, head }], best first. `query` on the array is what was
// looked for in the end, which differs after a correction.
function find(lang, query) {
    let words = wordsOf(query);
    let hits = [];
    hits.query = query;
    if (!words.length) return hits;
    const pool = recordsFor(lang);
    const typed = words;
    const spelled = words.map(word => respell(word, pool));
    const other = spelled.some((w, i) => w !== words[i]);
    if (other) { words = spelled; query = words.join(" "); }
    const run = partial => {
        const phrase = words.join(" ");
        const weights = weigh(words, pool);
        hits = [];
        for (const item of pool) {
            const score = scoreItem(item, words, weights, phrase, partial);
            if (score) hits.push({ item, score, head: item.head, via: item.via });
        }
    };
    run(false);
    // Pages that use the other spelling follow, with what they scored.
    if (other) {
        const first = hits;
        const have = new Set(first.map(hit => hit.item));
        words = typed;
        run(false);
        if (!first.length && hits.length) query = words.join(" "); else words = spelled;
        hits = first.concat(hits.filter(hit => !have.has(hit.item)));
    }
    if (!hits.length) {
        const key = `${lang}:${pool.length}`;
        const known = word => pool.some(({ ft, fa, fd, fb, fh }) => ft.includes(word) || fa.some(n => n.includes(word)) || fb.includes(word) || fd.includes(word) || fh.some(h => h.includes(word)));
        const better = words.map(word => known(word) ? word : correct(word, pool, key) || word);
        const changed = better.some((w, i) => w !== words[i]);
        if (changed) { words = better; run(false); }
        // No page has them all: the ones that have most of them.
        if (!hits.length && words.length > 1) run(true);
        if (changed && hits.length) query = words.join(" ");
    }
    hits.sort((a, b) => b.score - a.score || a.item.title.length - b.item.title.length);
    hits.query = query;
    return hits;
}

// Load what this page's language needs. Idempotent; resolves when a search
// can be answered, and the English pages follow for the other languages.
let ready = false;
function initSearch(lang) {
    lang = lang || currentLanguage;
    const wanted = lang === "all" ? SITE_LANGS : [...new Set([lang, "en"])];
    const own = lang === "all" ? null : loadLang(lang);
    const all = Promise.all(wanted.map(loadLang));
    if (lang === currentLanguage) {
        own.then(() => {
            if (ready) return;
            ready = true;
            if (currentLanguage === "en") return;
            const wantedTitles = new Set(SUGGESTIONS.map(s => `/${currentLanguage}${s.path}`));
            records[currentLanguage].forEach(item => {
                if (wantedTitles.has(item.url)) localTitles[item.url.replace(LANG_PREFIX, "")] = item.title;
            });
            // Still on the opening view: show the suggestions again, translated.
            if (document.querySelector("#search-results .search-suggestion")) renderSearchResults([]);
        }, () => {});
    }
    return all;
}

// Get section icon
function getSectionIcon(section) {
    return SECTIONS[section]?.icon || '';
}

// Extract section from URL
function extractSection(url) {
    const uri = extractUri(url);
    const pathWithoutLang = uri.replace(/^\/(?:de|fr|es|he|ru|ja|zh-Hant|zh|ko)\//, "/");
    const segments = pathWithoutLang.split(/[/#]/).filter(Boolean);
    if (segments.length === 0) return "Home";

    const section = segments[0];
    // URL-segment → SECTIONS key. The Knowledge group's "Sources"
    // chip points at the `/sources/` content section — the URL was
    // renamed in the 2026-05 IA pass but the public label stayed as
    // "Sources" in the navbar, and we mirror that here.
    const sectionMap = {
        wiki: "Wiki",
        library: "Library",
        timeline: "Timeline",
        articles: "Articles",
        news: "Newsroom",
        sources: "Sources",
        topics: "Topics",
        datasets: "Datasets",
        faq: "Faq"
    };

    return sectionMap[section] || section.charAt(0).toUpperCase() + section.slice(1);
}

// Extract URI from full URL
function extractUri(url) {
    try {
        const urlObj = new URL(url);
        return urlObj.pathname;
    } catch (e) {
        return url.replace(/^https?:\/\/[^\/]+/, "");
    }
}

// Get navigation links. Order and URLs mirror the current navbar IA:
// Timeline + Newsroom as top-level, then the Knowledge dropdown
// (Articles, Library, Wiki, Sources).
function getNavigationLinks() {
    const baseUrl = currentLanguage === "en" ? "" : `/${currentLanguage}`;
    return [
        { title: sectionLabel("Timeline"), url: `${baseUrl}/timeline/`, section: "Timeline" },
        { title: sectionLabel("Newsroom"), url: `${baseUrl}/news/`, section: "Newsroom" },
        { title: sectionLabel("Articles"), url: `${baseUrl}/articles/`, section: "Articles" },
        { title: sectionLabel("Library"), url: `${baseUrl}/library/`, section: "Library" },
        { title: sectionLabel("Wiki"), url: `${baseUrl}/wiki/`, section: "Wiki" },
        { title: sectionLabel("Sources"), url: `${baseUrl}/sources/`, section: "Sources" },
        { title: sectionLabel("Topics"), url: `${baseUrl}/topics/`, section: "Topics" },
        { title: sectionLabel("Datasets"), url: "/datasets/", section: "Datasets" }
    ];
}

// Recent searches management
function getRecentSearches() {
    try {
        const stored = localStorage.getItem(RECENT_SEARCHES_KEY);
        return stored ? JSON.parse(stored) : [];
    } catch (e) {
        return [];
    }
}

function addRecentSearch(query) {
    if (!query || query.trim().length < 2) return;

    const recent = getRecentSearches();
    const normalized = query.trim().toLowerCase();

    // Remove if exists, add to front
    const filtered = recent.filter(s => s.toLowerCase() !== normalized);
    filtered.unshift(query.trim());

    // Keep only max items
    const updated = filtered.slice(0, MAX_RECENT_SEARCHES);

    try {
        localStorage.setItem(RECENT_SEARCHES_KEY, JSON.stringify(updated));
    } catch (e) {
        console.warn('Could not save recent search:', e);
    }
}

function clearRecentSearches() {
    try {
        localStorage.removeItem(RECENT_SEARCHES_KEY);
    } catch (e) {
        console.warn('Could not clear recent searches:', e);
    }
}

// Create filter chips HTML
function createFilterChips() {
    const chips = Object.entries(SECTIONS).map(([key, data]) => {
        const isActive = activeFilters.has(key);
        return `
            <button class="search-filter-chip ${isActive ? 'search-filter-chip--active' : ''}"
                    data-section="${key}"
                    aria-pressed="${isActive}">
                <span class="search-filter-chip__icon">${data.icon}</span>
                <span class="search-filter-chip__label">${escapeHtml(sectionLabel(key))}</span>
            </button>
        `;
    }).join('');

    return `
        <div class="search-filters">
            <div class="search-filters__header">
                <span class="search-filters__label">${t('filterLabel', 'Filter by section')}</span>
                ${activeFilters.size > 0 ? `<button class="search-filters__clear">${t('filterClearAll', 'Clear all')}</button>` : ''}
            </div>
            <div class="search-filters__chips">${chips}</div>
        </div>
    `;
}

// Create suggestions HTML
function createSuggestionsHTML() {
    const recent = getRecentSearches();

    let html = '';

    // Recent searches section
    if (recent.length > 0) {
        html += `
            <div class="search-suggestions">
                <div class="search-suggestions__header">
                    <span class="search-suggestions__label">${t('recentLabel', 'Recent searches')}</span>
                    <button class="search-suggestions__clear" id="clear-recent">${t('recentClear', 'Clear')}</button>
                </div>
                <div class="search-suggestions__list">
                    ${recent.map(term => `
                        <button class="search-suggestion" data-term="${escapeHtml(term)}">
                            <svg class="search-suggestion__icon" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                                <circle cx="12" cy="12" r="10"/>
                                <polyline points="12,6 12,12 16,14"/>
                            </svg>
                            <span class="search-suggestion__text">${escapeHtml(term)}</span>
                        </button>
                    `).join('')}
                </div>
            </div>
        `;
    }

    // Popular suggestions
    html += `
        <div class="search-suggestions">
            <div class="search-suggestions__header">
                <span class="search-suggestions__label">${t('popularLabel', 'Popular searches')}</span>
            </div>
            <div class="search-suggestions__list">
                ${SUGGESTIONS.slice(0, 6).map(s => `
                    <button class="search-suggestion" data-term="${escapeHtml(localTitles[s.path] || s.term)}">
                        <svg class="search-suggestion__icon" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                            <circle cx="11" cy="11" r="8"/>
                            <path d="m21 21-4.3-4.3"/>
                        </svg>
                        <span class="search-suggestion__text">${escapeHtml(localTitles[s.path] || s.term)}</span>
                        <span class="search-suggestion__section">${escapeHtml(sectionLabel(s.section))}</span>
                    </button>
                `).join('')}
            </div>
        </div>
    `;

    return html;
}

// Create navigation links HTML
function createNavigationLinks() {
    const links = getNavigationLinks().map(link => ({
        ...link, english:currentLanguage !== "en" && !LANG_PREFIX.test(link.url)
    }));
    return `
        <div class="search-modal__navigation">
            <h3 class="search-modal__navigation-title">${t('browseTitle', 'Browse sections')}</h3>
            ${links.map(link => `
                <a href="${link.url}" class="search-result search-result--nav"${link.english ? ' hreflang="en"' : ''}>
                    <div class="search-result__left">
                        <div class="search-result__title">${escapeHtml(link.title)}${link.english ? ' ' + englishTag : ''}</div>
                        <div class="search-result__url" dir="ltr">${link.url}</div>
                    </div>
                    <div class="search-result__right">
                        <div class="search-result__section">
                            <span class="search-result__section-icon">${getSectionIcon(link.section)}</span>
                            ${escapeHtml(sectionLabel(link.section))}
                        </div>
                    </div>
                </a>
            `).join('')}
        </div>
    `;
}

// Create initial state HTML (filters + suggestions + navigation)
function createInitialState() {
    return `
        ${createFilterChips()}
        ${createSuggestionsHTML()}
        ${createNavigationLinks()}
    `;
}

// Create modal HTML structure
function createSearchModal() {
    const modal = document.createElement("div");
    modal.id = "search-modal";
    modal.className = "search-modal";
    modal.setAttribute('role', 'dialog');
    modal.setAttribute('aria-modal', 'true');
    modal.setAttribute('aria-labelledby', 'search-modal-title');
    modal.inert = true;
    modal.innerHTML = `
        <div class="search-modal__backdrop"></div>
        <div class="search-modal__container">
            <div class="search-modal__header">
                <h2 class="search-modal__title" id="search-modal-title">${t('modalTitle', 'Search')}</h2>
                <div class="search-modal__shortcut">${t('closeHint', 'Press <kbd>Esc</kbd> to close')}</div>
                <button class="search-modal__close" aria-label="${t('closeLabel', 'Close search')}">
                    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                        <line x1="18" y1="6" x2="6" y2="18"></line>
                        <line x1="6" y1="6" x2="18" y2="18"></line>
                    </svg>
                </button>
            </div>
            <div class="search-modal__results" id="search-results">
                ${createInitialState()}
            </div>
        </div>
    `;

    document.body.appendChild(modal);

    // Setup filter and suggestion handlers
    setupFilterHandlers(modal);
    setupSuggestionHandlers(modal);

    return modal;
}

// Setup filter chip handlers
function setupFilterHandlers(modal) {
    modal.addEventListener('click', (e) => {
        const chip = e.target.closest('.search-filter-chip');
        if (chip) {
            const section = chip.dataset.section;
            if (activeFilters.has(section)) {
                activeFilters.delete(section);
            } else {
                activeFilters.add(section);
            }

            // Re-render filters
            const filtersContainer = modal.querySelector('.search-filters');
            if (filtersContainer) {
                filtersContainer.outerHTML = createFilterChips();
            }

            // Re-run search if there's a query
            const navbarInput = document.querySelector('.navbar__search-input');
            if (navbarInput && navbarInput.value.trim()) {
                performSearch(navbarInput.value);
            }
        }

        // Clear all filters
        const clearBtn = e.target.closest('.search-filters__clear');
        if (clearBtn) {
            activeFilters.clear();
            const filtersContainer = modal.querySelector('.search-filters');
            if (filtersContainer) {
                filtersContainer.outerHTML = createFilterChips();
            }

            const navbarInput = document.querySelector('.navbar__search-input');
            if (navbarInput && navbarInput.value.trim()) {
                performSearch(navbarInput.value);
            }
        }
    });
}

// Setup suggestion handlers
function setupSuggestionHandlers(modal) {
    modal.addEventListener('click', (e) => {
        const suggestion = e.target.closest('.search-suggestion');
        if (suggestion) {
            const term = suggestion.dataset.term;
            const navbarInput = document.querySelector('.navbar__search-input');
            if (navbarInput && term) {
                navbarInput.value = term;
                performSearch(term);
            }
        }

        // Clear recent searches
        const clearRecent = e.target.closest('#clear-recent');
        if (clearRecent) {
            clearRecentSearches();
            renderSearchResults([], '');
        }
    });
}

// Highlight matching text
function escapeHtml(str) {
    return String(str).replace(/[&<>"']/g, ch => (
        { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]
    ));
}

// Marks the words of the query, accents or not, in plain text.
function highlightText(text, query) {
    const words = wordsOf(query || "").sort((a, b) => b.length - a.length)
        .map(w => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
    if (!words.length) return escapeHtml(text);
    const folded = foldAccents(text);
    const regex = new RegExp(words.join("|"), "gi");
    let html = "";
    let last = 0;
    for (const m of folded.matchAll(regex)) {
        const start = text.length === folded.length ? m.index : originalIndex(text, m.index);
        const end = text.length === folded.length ? m.index + m[0].length : originalIndex(text, m.index + m[0].length);
        html += escapeHtml(text.slice(last, start)) + `<mark class="search-highlight">${escapeHtml(text.slice(start, end))}</mark>`;
        last = end;
    }
    return html + escapeHtml(text.slice(last));
}

// The lines under a result: the description when it holds the words or the
// text does not, otherwise the place in the text where they occur.
function excerpt(item, query, maxLength) {
    const words = wordsOf(query);
    const own = [item.desc, item.year].filter(Boolean).join(" · ");
    const lang = langOf(item.url);
    const hits = text => words.filter(w => text.includes(w)).length;
    if (!item.body || own && hits(item.fd) >= hits(item.fb)) {
        return {text:own.length > maxLength + 60 ? cut(own, 0, maxLength) : own, lang};
    }
    const at = Math.min(...words.map(w => item.fb.indexOf(w)).filter(i => i >= 0), item.fb.length);
    const start = at === item.fb.length ? 0 : originalIndex(item.body, at);
    return {text:cut(item.body, Math.max(0, start - 50), maxLength), lang:item.bLang || lang};
}

// A piece of a text, from word to word.
function cut(text, from, length) {
    if (from > 0 && text.lastIndexOf(" ", from) > from - 20) from = text.lastIndexOf(" ", from) + 1;
    let to = Math.min(text.length, from + length);
    if (to < text.length && text.lastIndexOf(" ", to) > to - 20) to = text.lastIndexOf(" ", to);
    return (from > 0 ? "… " : "") + text.slice(from, to) + (to < text.length ? " …" : "");
}

// Keep the sections chosen in the filter (the index already fits the language)
function filterResults(results) {
    if (!activeFilters.size) return results;
    return results.filter(result => activeFilters.has(result.item.section));
}

// Wrap the query in <strong> after substitution so locale-specific
// punctuation around the placeholder (e.g. JP 「…」, FR « … ») stays
// visually consistent with the emphasized term.
function formatEmptyBody(template, query) {
    const safeQuery = `<strong>${escapeHtml(query)}</strong>`;
    return template.replace('{query}', safeQuery);
}

// Create empty state HTML
function createEmptyState(query) {
    const tmpl = activeFilters.size > 0
        ? t('emptyBodyFiltered', 'No matches for "{query}" in selected sections. Try different keywords or clear filters.')
        : t('emptyBody', 'No matches for "{query}". Try different keywords.');
    return `
        ${createFilterChips()}
        <div class="search-modal__empty-state">
            <div class="search-modal__empty-icon">
                <svg width="48" height="48" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5">
                    <circle cx="11" cy="11" r="8"></circle>
                    <line x1="21" y1="21" x2="16.65" y2="16.65"></line>
                    <line x1="8" y1="11" x2="14" y2="11"></line>
                </svg>
            </div>
            <h3 class="search-modal__empty-title">${t('emptyTitle', 'No results found')}</h3>
            <p class="search-modal__empty-text">${formatEmptyBody(tmpl, query)}</p>
        </div>
        ${createNavigationLinks()}
    `;
}

// Create results count HTML
function createResultsCount(count, query) {
    const tmpl = count === 1
        ? t('resultsForOne', '1 result for "{query}"')
        : t('resultsForMany', '{count} results for "{query}"');
    const text = tmpl
        .replace('{count}', `<span class="search-results-count__number">${count}</span>`)
        .replace('{query}', escapeHtml(query));
    return `
        <div class="search-results-count">
            <span class="search-results-count__text">${text}</span>
        </div>
    `;
}

const PAGE = 15;
let shown = { results: [], query: "", count: 0 };

// The bibliography is one set of records; a translated site has its own
// page for each, which the English index does not list.
function resultUrl(item, language = currentLanguage) {
    if (language !== "all" && language !== "en" && item.url !== "/sources/tradition/" && /^\/sources\/[^/]+\/$/.test(item.url)) return `/${language}${item.url}`;
    return item.url;
}

function resultHTML({ item, head, via }, query) {
    const url = resultUrl(item);
    const english = currentLanguage !== "en" && !LANG_PREFIX.test(url);
    const lang = langOf(item.url);
    const snippet = excerpt(item, query, 150);
    const label = english ? englishTag
        : item.bLang === "en" ? `<small lang="${currentLanguage}" dir="auto">${escapeHtml(t('englishBody', 'Text in English'))}</small>` : "";
    const viaLang = via && via === item.englishTitle ? 'en' : head && item.bLang || lang;
    const detail = head || via
        ? `<bdi lang="${viaLang}">${highlightText(via || head[0], query)}</bdi>`
        : `<bdi dir="ltr">${escapeHtml(url)}</bdi>`;
    return `
        <a href="${escapeHtml(url + (head ? "#" + head[1] : ""))}" class="search-result"${english ? ' hreflang="en"' : ''}>
            <div class="search-result__left">
                <div class="search-result__title"><bdi lang="${lang}">${highlightText(item.title, query)}</bdi>${label ? ' ' + label : ''}</div>
                <div class="search-result__url">${detail}</div>
                <div class="search-result__section"${localSection(item.section) ? '' : ' lang="en"'}>
                    <span class="search-result__section-icon">${getSectionIcon(item.section)}</span>
                    ${escapeHtml(sectionLabel(item.section))}
                </div>
            </div>
            <div class="search-result__right">
                <div class="search-result__body" lang="${snippet.lang}" dir="auto">${highlightText(snippet.text, query)}</div>
            </div>
        </a>
    `;
}

function moreHTML() {
    const left = shown.results.length - shown.count;
    return left > 0 ? `<button type="button" class="search-modal__more" data-search-more>${t("showMore", "Show {count} more").replace("{count}", Math.min(left, PAGE))}</button>` : "";
}

// Render search results
// `query` is what was typed, `looked` what was found (after a correction).
function renderSearchResults(results, query = "", looked = query) {
    const container = document.getElementById("search-results");
    if (!container) return;

    if (!results || results.length === 0) {
        shown = { results: [], query, count: 0 };
        container.innerHTML = searchable(query) ? createEmptyState(query) : createInitialState();
        if (query) offerPassage(query);
        return;
    }

    shown = { results, query, looked, count: Math.min(PAGE, results.length) };
    container.innerHTML = `
        ${createFilterChips()}
        ${createResultsCount(results.length, looked)}
        ${results.slice(0, PAGE).map(r => resultHTML(r, looked)).join("")}
        ${moreHTML()}
    `;
    container.scrollTop = 0;
    offerPassage(query);
}

function showMore(button) {
    const next = shown.results.slice(shown.count, shown.count + PAGE);
    const last = button.previousElementSibling;
    shown.count += next.length;
    button.insertAdjacentHTML("beforebegin", next.map(r => resultHTML(r, shown.looked)).join(""));
    button.outerHTML = moreHTML();
    last?.nextElementSibling?.focus({ preventScroll: true });
}

// "Genesis 1:26", "1. Mose 1,26", "創世記 1:26", "TBWTT-2:58": offer the
// passage itself; "Ezekiel 1": the chapter. The library's own address
// resolver answers, so only real passages appear.
const PASSAGE = /^\s*(?:(?:[1-5]\.?\s*)?[\p{L}\p{M}ʾ'’\- .]*[\p{L}\p{M}.]\s*\d+(?:\s*[:.,]\s*\d+)?|[A-Za-z0-9]+(?:-woh)?-[\w.]*:?[\w]+)\s*$/iu;
let refsLoading = null;
function loadRefs() {
    if (window.WohRefs) return Promise.resolve(window.WohRefs);
    return refsLoading = refsLoading || new Promise((resolve, reject) => {
        const s = document.createElement("script");
        s.src = "/js/passage-refs.js?v=2"; // served for long: advance it with the file
        s.onload = () => resolve(window.WohRefs);
        s.onerror = () => { refsLoading = null; reject(); };
        document.head.appendChild(s);
    });
}

function offerPassage(query) {
    if (!PASSAGE.test(query)) return;
    loadRefs().then(async R => {
        const typed = query.trim();
        // Not every book has a page in every language: one that has comes
        // first, and the link to one that has not is the English one.
        const has = slug => (records[currentLanguage] || []).some(item => item.url === `${R.langPrefix(currentLanguage)}/library/${slug}/`);
        const ref = await R.fromCitation(typed, has) || (typed.includes("-") ? typed.toUpperCase() : null);
        const data = ref && await R.passage(ref) || await R.chapter(typed, has);
        const container = document.getElementById("search-results");
        if (!data || shown.query !== query || !container || container.querySelector(".search-result--passage")) return;
        const texts = data.unit.i18n || {};
        const language = texts[currentLanguage] ? currentLanguage : texts.en ? "en" : Object.keys(texts)[0];
        const text = String(texts[language] || "").replace(/[*_]/g, "");
        const titles = data.shard.titles || data.book.titles;
        const titleLang = titles?.[currentLanguage] ? currentLanguage : "en";
        const prefix = has(data.slug) ? R.langPrefix(currentLanguage) : "";
        const english = !prefix && currentLanguage !== "en";
        const html = `
            <a href="${prefix}/library/${escapeHtml(data.slug)}/#${escapeHtml(data.anchor)}" class="search-result search-result--passage"${english ? ' hreflang="en"' : ''}>
                <div class="search-result__left">
                    <div class="search-result__title"><bdi lang="${titleLang}">${escapeHtml(R.title(titles, currentLanguage))} ${escapeHtml(data.suffix)}</bdi>${english ? ' ' + englishTag : ''}</div>
                    <div class="search-result__section">
                        <span class="search-result__section-icon">${getSectionIcon("Library")}</span>
                        ${escapeHtml(data.ref)}
                    </div>
                </div>
                <div class="search-result__right">
                    <div class="search-result__body" dir="auto"${language ? ' lang="' + escapeHtml(language) + '"' : ''}>${escapeHtml(cut(text, 0, 180))}</div>
                </div>
            </a>`;
        const count = container.querySelector(".search-results-count");
        const empty = container.querySelector(".search-modal__empty-state");
        if (count) count.insertAdjacentHTML("beforebegin", html);
        else if (empty) empty.outerHTML = html;
    }).catch(() => {});
}

// Debounce function
function debounce(func, wait) {
    let timeout;
    return function executedFunction(...args) {
        const later = () => {
            clearTimeout(timeout);
            func(...args);
        };
        clearTimeout(timeout);
        timeout = setTimeout(later, wait);
    };
}

// Search function
function performSearch(query) {
    if (!ready || !searchable(query)) {
        renderSearchResults([]);
        return;
    }

    const found = find(currentLanguage, query);
    renderSearchResults(filterResults(found), query, found.query);

    // Save to recent searches (debounced separately to avoid saving partial queries)
    if (query.trim().length >= 3) {
        addRecentSearch(query);
    }
}

// Debounced search
const debouncedSearch = debounce(performSearch, 150);

// Scroll position captured at modal-open time and restored on close.
// The CSS-only `overflow: hidden` lock on body isn't enough — on the
// landing page <html> is the scroll container (scroll-snap lives on
// :root), and browsers also collapse scrollY when style changes
// invalidate the snap target. Pinning <body> with `position: fixed;
// top: -scrollY` parks the page visually where the user was and lets
// us restore the exact pixel offset on close.
let savedScrollY = 0;
let searchBackground = [];

function isolateSearch(modal, input) {
    function visit(parent) {
        [...parent.children].forEach(element => {
            if (element === modal || element === input) return;
            if (element.contains(modal) || element.contains(input)) {
                visit(element);
            } else if (!element.inert && !['SCRIPT', 'STYLE', 'LINK'].includes(element.tagName)) {
                element.inert = true;
                searchBackground.push(element);
            }
        });
    }
    visit(document.body);
}

// Only measure while the dialog is open. On iOS, focusing a field can
// shrink and pan the visual viewport without resizing the layout viewport.
function fitSearchViewport() {
    const viewport = window.visualViewport;
    if (!viewport || viewport.scale > 1.01) return;
    const modal = document.getElementById("search-modal");
    if (!modal?.classList.contains("search-modal--active")) return;
    const top = Math.max(0, viewport.offsetTop);
    modal.style.setProperty("--search-top", top + "px");
    modal.style.setProperty("--search-height", viewport.height + "px");
    modal.style.setProperty("--search-covered", Math.max(0, window.innerHeight - viewport.height - top) + "px");
}

// Show search modal
function showSearchModal() {
    const modal = document.getElementById("search-modal");
    const body = document.body;

    if (modal && !modal.classList.contains('search-modal--active')) {
        document.dispatchEvent(new CustomEvent('woh:search-open'));
        if (window.navbarDropdown) {
            window.navbarDropdown.closeAllDropdowns();
        }

        // Scroll lock lives in CSS on the root element
        // (`html:has(body.search-modal-open)`, layout/_search-grammar.scss),
        // like the burger menu and reading list. The old lock pinned <body>
        // with `position: fixed; top: -scrollY`, and iOS WebKit then painted
        // the fixed navbar — the search field — against the shifted body:
        // open search after scrolling and the field was invisible.
        savedScrollY = window.scrollY || window.pageYOffset || 0;

        modal.inert = false;
        modal.classList.add("search-modal--active");
        body.classList.add("search-modal-open");
        fitSearchViewport();
        window.visualViewport?.addEventListener("resize", fitSearchViewport);
        window.visualViewport?.addEventListener("scroll", fitSearchViewport);
        // Keep the field inside the dialog for screen readers and for
        // mobile keyboards. Its first focus also works before this file loads.
        const field = document.querySelector('.navbar__search');
        modal.querySelector('.search-modal__header').prepend(field);
        const input = field.querySelector('input');
        isolateSearch(modal, input);
        input.focus({preventScroll: true});
        ensureBlurOverlay();
    }
}

// Lazily inject the blur overlay the first time the modal opens.
// Visibility is driven by `body.search-modal-open` so we don't need to
// toggle it from JS on every show/hide.
function ensureBlurOverlay() {
    if (document.querySelector(".search-modal-blur")) return;
    const overlay = document.createElement("div");
    overlay.className = "search-modal-blur";
    overlay.setAttribute("aria-hidden", "true");
    document.body.appendChild(overlay);
}

// Hide search modal
function hideSearchModal() {
    const modal = document.getElementById("search-modal");
    const body = document.body;

    if (modal) {
        if (!modal.classList.contains("search-modal--active")) return;
        modal.classList.remove("search-modal--active");
        body.classList.remove("search-modal-open");
        window.visualViewport?.removeEventListener("resize", fitSearchViewport);
        window.visualViewport?.removeEventListener("scroll", fitSearchViewport);
        for (const prop of ["--search-top", "--search-height", "--search-covered"]) {
            modal.style.removeProperty(prop);
        }
        searchBackground.forEach(element => { element.inert = false; });
        searchBackground = [];

        // Nothing moved the page, but iOS can nudge it while the keyboard
        // rises; put the reader back where they were.
        if (Math.abs((window.scrollY || 0) - savedScrollY) > 2) {
            window.scrollTo(0, savedScrollY);
        }

        const navbarInput = document.querySelector(".navbar__search-input");
        if (navbarInput) {
            navbarInput.value = "";
            document.querySelector('.mast').append(navbarInput.parentElement);
        }

        // Reset to initial state
        activeFilters.clear();
        renderSearchResults([]);
        const opener = window.WheelOfHeaven.search.opener;
        const fallback = [...document.querySelectorAll('.mast [data-search-toggle]')]
            .find(element => element.getClientRects().length);
        const target = opener?.isConnected && opener.getClientRects().length &&
            !opener.closest('[inert]') && opener !== navbarInput && opener !== document.body ? opener : fallback;
        target?.focus({ preventScroll: true });
        modal.inert = true;
    }
}

// The masthead is ready, including while a long book is streaming.
function initSearchUI() {
    const modal = createSearchModal();
    const navbarSearchInput = document.querySelector(".navbar__search-input");

    // Wrap performSearch so a query typed before the index has loaded
    // re-runs once it does.
    const runQuery = (query) => {
        debouncedSearch(query);
        // Once for this language, again when the English pages are there too.
        const again = () => { if (navbarSearchInput?.value === query) debouncedSearch(query); };
        if (!ready) loadLang(currentLanguage).then(again, () => {});
        if (!records.en) initSearch().then(again, () => {});
    };

    if (navbarSearchInput) {
        navbarSearchInput.addEventListener("focus", () => {
            initSearch();
            showSearchModal();
        });
        navbarSearchInput.addEventListener("click", () => {
            initSearch();
            showSearchModal();
        });

        navbarSearchInput.addEventListener("input", e => {
            const query = e.target.value;
            if (query.trim() && !modal.classList.contains("search-modal--active")) {
                showSearchModal();
            }
            runQuery(query);
            if (!query.trim() && modal.classList.contains("search-modal--active")) {
                renderSearchResults([]);
            }
        });

        navbarSearchInput.addEventListener("keydown", e => {
            // Enter opens the first result of what is in the field.
            if (e.key === "Enter" && !e.isComposing) {
                e.preventDefault();
                if (shown.query === e.target.value || !ready) modal.querySelector(".search-result:not(.search-result--nav)")?.click();
            }
        });
    }

    // The index is not prefetched at idle: it is a few hundred KB that most
    // visits never need. It loads when the reader reaches for the search.

    const closeButton = modal.querySelector(".search-modal__close");
    const backdrop = modal.querySelector(".search-modal__backdrop");

    closeButton.addEventListener("click", hideSearchModal);
    backdrop.addEventListener("click", hideSearchModal);

    modal.addEventListener("click", e => {
        const more = e.target.closest("[data-search-more]");
        if (more) { showMore(more); return; }
        const resultLink = e.target.closest(".search-result");
        if (resultLink && resultLink.href) {
            hideSearchModal();
        }
    });

    document.addEventListener("keydown", e => {
        if (e.key === "Escape" && modal.classList.contains('search-modal--active')) {
            e.preventDefault();
            hideSearchModal();
        }
    });
}

initSearchUI();
if (document.readyState === "loading") {
    // The footer, dialogs and shortcuts can arrive after the search opened.
    const extras = new MutationObserver(() => {
        const modal = document.querySelector('.search-modal--active');
        if (modal) isolateSearch(modal, modal.querySelector('.navbar__search-input'));
    });
    extras.observe(document.body, { childList: true });
    document.addEventListener("DOMContentLoaded", () => extras.disconnect(), { once: true });
}

// Keyboard navigation in results
document.addEventListener("keydown", e => {
    const modal = document.getElementById("search-modal");
    if (!modal || !modal.classList.contains("search-modal--active")) return;

    const results = modal.querySelectorAll(".search-result");
    const suggestions = modal.querySelectorAll(".search-suggestion");
    const allFocusable = [...suggestions, ...results];
    const currentFocus = document.activeElement;
    const navbarInput = document.querySelector(".navbar__search-input");

    if (e.key === 'Tab') {
        const controls = [navbarInput, ...modal.querySelectorAll('button:not([disabled]), a[href], [tabindex="0"]')]
            .filter(element => element && element.getClientRects().length && !element.closest('[inert]'));
        const index = controls.indexOf(currentFocus);
        e.preventDefault();
        controls[(index + (e.shiftKey ? -1 : 1) + controls.length) % controls.length]?.focus();
        return;
    }

    if (e.key === "ArrowDown") {
        e.preventDefault();
        if (currentFocus === navbarInput) {
            allFocusable[0]?.focus();
        } else {
            const currentIndex = Array.from(allFocusable).indexOf(currentFocus);
            const nextIndex = Math.min(currentIndex + 1, allFocusable.length - 1);
            allFocusable[nextIndex]?.focus();
        }
    } else if (e.key === "ArrowUp") {
        e.preventDefault();
        const currentIndex = Array.from(allFocusable).indexOf(currentFocus);
        if (currentIndex > 0) {
            allFocusable[currentIndex - 1]?.focus();
        } else {
            navbarInput?.focus();
        }
    }
});

// Programmatic API for other modules: webmcp.js exposes it to in-browser
// agents as the `search_site` tool. Same data and ranking as the dialog, so
// an agent and a reader get the same order. `ready(lang)` resolves once that
// language (or "all") is loaded; `query()` is synchronous after that.
window.wohSearch = {
    ready: initSearch,
    query: function (query, opts) {
        opts = opts || {};
        if (!query || !query.trim()) return [];
        const limit = Math.max(1, Math.min(opts.limit || 8, 25));
        const wantLang = opts.lang || "en";
        const wantSection = opts.section ? String(opts.section).toLowerCase() : null;
        const out = [];
        const hits = find(wantLang, query);
        for (const { item, score, head } of hits) {
            const uri = resultUrl(item, wantLang);
            const sectionKey = uri.replace(LANG_PREFIX, "").split(/[/#]/).filter(Boolean)[0] || "home";
            if (wantSection && sectionKey !== wantSection) continue;
            const path = uri + (head ? "#" + head[1] : "");
            out.push({
                title: item.title,
                url: location.origin + path,
                path: path,
                section: item.section,
                lang: langOf(uri),
                snippet: excerpt(item, hits.query, 240).text,
                ...(item.bLang ? {bLang:item.bLang} : {}),
                score: Math.round(score / hits[0].score * 1000) / 1000
            });
            if (out.length >= limit) break;
        }
        return out;
    }
};
