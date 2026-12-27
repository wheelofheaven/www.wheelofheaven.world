# Meridian

Meridian is the reading theme in the Wheel of Heaven site repository. It starts from the site’s pinned Bifrost components and carries its own templates, stylesheets, scripts and artwork. The Bifrost submodule remains independent. Zola 0.23.6 reads `theme = "meridian"` in the site configuration.

## Working on the theme

From the site root, use `mise run meridian` and `mise run preview-meridian`. Open [the full preview](http://127.0.0.1:18348/). Rebuild after edits. The last working preview stays available during compilation. Use [the browser test guide](../../tools/meridian/README.md) to check a change.

`mise run bundle` uses the locked esbuild dependency. Edit the source files under `static/js/` and the bundle lists in `scripts/bundle.js`. Keep `static/js/dist/` and `static/js/section-icons.js` synchronized with those sources. The production host can run Zola alone from a checkout. A public build needs the corresponding revisions of `content` and `data/library`.

For a comparison with the former reading experience, build the previous site revision and its pinned submodules in a separate checkout. Restoring that entire revision also restores the matching service worker, search settings and translation manifest. Bifrost has its own bundle task.

## Where to edit

| Area | Main entry points |
| --- | --- |
| Shared shell | `templates/base.html`, `templates/macros/meridian.html`, `templates/partials/navbar.html`, `templates/partials/footer.html` |
| Type and palette | `sass/meridian/_system.scss`, `sass/base/_typography.scss`, `sass/meridian/_frame.scss` |
| Home and chronology | `templates/index.html`, `templates/timeline-section.html`, `templates/partials/observatory.html` |
| Prose, claims and citations | `templates/partials/reading.html`, `templates/partials/reading-rail.html`, `templates/partials/reading-notes.html` |
| Library | `templates/library-section.html`, `templates/library-book.html`, `templates/macros/library.html` |
| A–Z and find | `templates/partials/directory.html`, `templates/search-index.html`, `static/js/meridian-directory.js`, `static/js/search.js` |
| Discovery | `templates/partials/seo.html`, `templates/partials/language-alternates.html`, `templates/partials/schema/`, `templates/sitemap.xml` |

The header puts the two principal activities, reading texts and reading the project’s writing, one link away. Explore contains the rest of the atlas and an alphabetical route into the whole collection. Footer shelves duplicate the important destinations, include publication policies and show breadcrumbs on interior pages. Browser-native disclosures, real links and visible focus keep these paths available without a pointer. Search loads when requested. Core navigation loads early on long books.

The home page and selected illustrated articles use the project’s own artwork. Preserve a still in the layout before fetching moving imagery. Respect reduced motion, data saver and the pause button. Keep the prismatic rule and footer glow subordinate to the typography. Firmament Sans, Space Grotesk, IBM Plex Serif and iA Writer Quattro serve distinct roles. Select script-specific faces for other writing systems. The pointed Hebrew on the home page uses the bundled Noto Serif Hebrew subset and its [OFL notice](static/fonts/vendor/noto-serif-hebrew/OFL.txt).

`templates/partials/font-priority.html` starts the body font early. A local Arial or Liberation Sans fallback matches the width and line metrics of Firmament while it loads. Use the stylesheet mapping in `templates/partials/fonts-css.html`. Shared navigation and layout live in `main.css`. A route loads the additional Sass entry points its content needs. The reader brings its citation rules and text tools in `reader.css`. The two editorial notices use `stacks.css` with the catalogue. Recorded editions add `audio.css` and `audio.bundle.js` when the audio player is present. Long readings preserve their entire HTML, including stable unit anchors, original script, reference editions and commentary. The browser can skip layout of distant chapters and groups of verses until readers need them. The catalogue prints all matching titles and each available recording has a no-script link per published chapter. Avoid options that discard a witness or break print, in-page search or a link to a verse.

## Languages and publication

The route manifest drives the language switcher, English fallback labels, search and A–Z directory. UI language and textual language are separate. Localize names and actions, mark English fallbacks, and preserve the language and direction of the underlying witness. Use `data-edition-link` only for real counterpart pages. The graph, gallery, observatory and passage resolver can retain their current selection across a switch. Native edition links still work without the script.

Use `meridian.prose_links` for internal links in Markdown. The wiki preview in `main` loads its first small index when a reader focuses or hovers a link. Each edition’s index lives in `static/data/wiki-previews/` under the site root. The Genesis glossary is part of the book HTML so links from notes stay available without scripting.

Run `mise run translations` when routes, wiki definitions, titles or book metadata change. Include the regenerated site manifests and localized web manifests with the corresponding page changes. The ten installation manifests share one app ID and scope. Desktop and phone previews come from signed-out home pages. `mise run refresh` is a separate editorial operation. It rebuilds source and graph derivatives, requires the matching core checkout, and can update generated files under `content/`.

The site has three kinds of language selection. An absent edition links to English with an **EN** marker. A localized definition with English prose has its own URL and a localized **Text in English** notice. `lang`, `dir` and `ai.text_language` describe that prose. The underlying text of a library volume can have its own language and licence independently of both.

The root RSS and Atom feeds collect dated publications for one edition. Separate feeds exist for Writing and News. Keep `templates/partials/feed.xml`, the per-language `feed_filenames` in `config.toml` and the legacy `index.xml` redirects in sync. Only advertise populated feeds.

The API inventory lives in `data/meridian-api.json`. After the API changes, run `mise exec -- python scripts/build_meridian_api.py /path/to/api/public` from the website root. Only the editions and source records present there have alternate JSON links. Books live under `library/books/`. Shared source records point to their English record. The page retains structured data even without a counterpart. The loader for in-browser tools uses the fingerprinted bundle URL in the document. Run `mise run bundle` after editing the tool list.

The site’s indexing policy remains in `config.toml`. Check language alternates, source record exclusions, JSON-LD and sitemap membership together. The site-wide license label applies to the project’s original work. Individual book editions, fonts, third-party libraries and cited materials retain their own notices.
