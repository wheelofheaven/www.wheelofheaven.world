# Meridian checks

Run from the website repository. The full build and preview server are independent of the Node test dependencies. The browser suite uses fresh, signed-out profiles and refuses non-loopback preview origins. It can read the public asset CDN and passage API. It never needs a personal browser profile.

## Build and serve

```sh
mise install
mise run check-meridian
mise run meridian
mise run preview-meridian
```

In another terminal run `mise run review-meridian` for [the local tour](http://127.0.0.1:18349/). It reads the generated directory, translation routes and public brand assets. The tour is deliberately outside `public/` and `public-meridian/`. Its English headings describe the samples. Choose any edition for real localized titles and destinations.

## Check Publishing

The book companion reads the English proof index in
`static/data/publishing/wheel-of-heaven.json`. The site audit below
checks its page ranges, section links, source links and both directions
of the print-to-online note mapping. Try the spreads, page finder and
script-free chapter list against the preview.

```sh
RUN=publishing GROUPS=publishing,publishing-noscript WIDTHS=390,1440 THEMES=light,dark AXE=1 mise exec -- node tools/meridian/controls.mjs
```

## Check published data

Check the content checkout first. Its validator uses Python 3.11 or
later. It resolves Markdown links from published addresses and reads
the slugs, aliases and explicit paths in each TOML header. The full site
audit below also checks fragments and follows the host’s redirect rules.

```sh
mise exec -- python -m unittest discover -s content/scripts
mise exec -- python content/scripts/validate.py --links --strict
```

```sh
mise exec -- uv run scripts/test_audit_meridian.py
mise exec -- uv run scripts/audit_meridian.py public-meridian --origin http://127.0.0.1:18348 --strict
mise exec -- python tools/meridian/verify_reader.py public-meridian --report
mise run build-prod
mise exec -- uv run scripts/audit_meridian.py public --strict
```

Use `--output /tmp/meridian-report.json` to save the crawl. The crawler checks rendered links and fragments, menu reachability, directory completeness, search results, language metadata, structured data, sitemap policy, feed links, social cards and local asset paths. Supply `--assets` with an up-to-date asset checkout or complete Git tree JSON for offline verification of CDN images and chapter recordings and films. The crawler does not fetch external destinations. For each book reader, the crawl counts the language tags on the main text lines and matches them against the chapter inventory. The local report groups readers by how many lines are in the selected language. It makes no judgment about the quality of the translations. The independent reader test compares parallel texts by verse address.

To check JSON counterparts, use a complete API build with the same content and library revisions. This is the API’s output directory, separate from the website’s `public/`. If the API coverage has intentionally changed, regenerate the inventory once without `--check`, inspect the diff and rebuild the website before auditing it.

```sh
mise exec -- python scripts/build_meridian_api.py ../api.wheelofheaven.world/public --check
mise exec -- uv run scripts/audit_meridian.py public --strict --api ../api.wheelofheaven.world/public --output /tmp/meridian-report.json
```

The audit compares the audio inventory with the actual play buttons, scripts, stylesheets and chapter links. To check that a late audio response leaves the selected paragraph in place, include `audio-arrival` in the browser checks below.

The audit checks wiki snippets against published routes, verifies local reading links and compares the glossary with the actual terms linked from each Genesis edition. It also compares visible breadcrumbs with JSON-LD, checks each link in the no-script audio catalogue and looks for unlabeled bibliography URLs. It matches localized labels on the A–Z, wiki and search index to the English prose present in mixed-language pages. For each advertised feed it checks the language, self link, dates, credits, unique story URLs and edition. `mise run check-meridian` includes the isolated feed fixtures.

When the CDN inventory changes, follow `scripts/build_meridian_og.py` to refresh the known missing-card list. Run it again with `--check`. If a translated page has no individual social image, use the matching published section or language card. Avoid a URL that has no image yet.

## Browser journeys

Use the installed Chrome or Chromium executable, or set `CHROME_PATH`. Run commands from the site root. For another local preview port set `MERIDIAN_ORIGIN`.

```sh
mise exec -- npm ci --prefix tools/meridian --no-audit --no-fund
mise exec -- node tools/meridian/check-tour.mjs
mise exec -- node tools/meridian/http.mjs
mise exec -- node tools/meridian/fonts.mjs
mise exec -- node tools/meridian/offline.mjs
mise exec -- node tools/meridian/titles.mjs
RUN=journeys WIDTHS=390,1440 THEMES=light,dark AXE=1 mise exec -- node tools/meridian/controls.mjs
RUN=all LOCALES=en,de,es,fr,he,ja,ko,ru,zh,zh-Hant WIDTHS=390,1440 THEMES=light,dark AX_TREE=1 mise exec -- node tools/meridian/survey.mjs
RUN=zoom WIDTHS=320,390,1440 THEMES=light ZOOM=2 AXE=0 mise exec -- node tools/meridian/survey.mjs / /read/ /wiki/ /library/ /map/ /graph/ /gallery/ /timeline/chronology/
```

On Chromium, `AX_TREE=1` inspects the browser’s accessibility tree after the page loads. It verifies the page landmarks, one level-one heading and the names of exposed links, headings and controls. The keyboard checks activate the skip panel, tab through its labels in both reading directions and verify focus after each jump. Search must hide the underlying content from the accessibility tree until it closes. The Markdown copy test intercepts the public document request and simulates both a successful response and a missing file. It never writes to the system clipboard.

```sh
RUN=keyboard GROUPS=skip-links,skip-large,forced-colors,copy-markdown,copy-book-record WIDTHS=320,568,1440 THEMES=light,dark AXE=1 mise exec -- node tools/meridian/controls.mjs
RUN=spacing WIDTHS=320,390,1440 THEMES=light SPACING=1 mise exec -- node tools/meridian/survey.mjs
RUN=small LOCALES=en,de,es,fr,he,ja,ko,ru,zh,zh-Hant WIDTHS=320 THEMES=dark ZOOM=2 AX_TREE=1 mise exec -- node tools/meridian/survey.mjs
```

For the multilingual reader, follow a localized cross-reference to a verse and test both portrait links separately. The wiki preview check verifies a single on-demand request, title and definition, keyboard dismissal, pointer access and focus. The glossary check follows a Genesis note into its English term, then checks the saved passage, language switch and return link.

```sh
RUN=reading-links GROUPS=reading-language,speaker-flow,speaker-targets,speaker-stack,portrait-stack,wiki-preview,glossary,audio-arrival,listen,listen-noscript WIDTHS=390,1440 THEMES=light,dark AXE=1 mise exec -- node tools/meridian/controls.mjs
```

`titles.mjs` takes the titles a reader sees in each A–Z index, removes the
offline utility page and checks that a search for each title puts the
destination in the first eight results. The tour reports the lowest observed rank. The test uses the website’s own
search code and each edition’s actual indexes. The report keeps the
rank counts and the queries and URLs of any misses. The interaction suite covers
keyboard operation and changes to the visible results.

```sh
GROUPS=alphabets,alphabets-noscript,bibliography,bibliography-noscript,directory,wiki WIDTHS=390,1440 THEMES=light,dark AXE=1 RUN=indexes mise exec -- node tools/meridian/controls.mjs
```

The HTTP check sends four concurrent loopback HEAD requests at a time. It verifies every published route, advertised feeds, XML and old Zechariah redirects, search indexes and manifest content types, and a missing URL. A file on disk can still be shadowed by an old redirect, which makes this a useful companion to the crawl.

The survey and interaction checks also support the Firefox and WebKit builds for the pinned Playwright version. Choose a fresh cache for those optional downloads. These tests run standalone. A narrow Firefox run checks the viewport with touch input. Playwright does not support Firefox mobile emulation. Chrome remains the target for Lighthouse and the DevTools measurements. The WebKit tests on macOS use Option+Tab to reach links and checkboxes. `TOUCH=1` enables touch input on a wide screen. This is useful on headless systems where the WebKit mouse misses even an unstyled test button.

```sh
export PLAYWRIGHT_BROWSERS_PATH="$(mktemp -d)"
mise exec -- node tools/meridian/node_modules/playwright-core/cli.js install firefox webkit
MERIDIAN_ENGINE=firefox RUN=firefox WIDTHS=390,1440 THEMES=light mise exec -- node tools/meridian/survey.mjs
MERIDIAN_ENGINE=webkit RUN=webkit WIDTHS=390,1440 THEMES=light mise exec -- node tools/meridian/survey.mjs
```

For complete phone and desktop checks, allow time for a fresh browser context per page. This reads the published route manifest. Only successfully loaded public CDN images can be reused between contexts. Browser failures include console errors, network failures, overflow, axe violations and missing names or landmarks. Run any affected paths again under a new name after a fix.

```sh
RUN=published ALL_PAGES=1 WIDTHS=390 THEMES=light AX_TREE=1 CONCURRENCY=3 mise exec -- node tools/meridian/survey.mjs
RUN=published-wide ALL_PAGES=1 WIDTHS=1440 THEMES=dark AX_TREE=1 CONCURRENCY=3 mise exec -- node tools/meridian/survey.mjs
```

When repeating a full survey after a change that leaves the source records untouched, add `OMIT_SOURCE_RECORDS=1` to `ALL_PAGES=1`. It skips only the generated records listed in `data/sources.json`. The catalogue and tradition pages still run. Keep the original full report and supply both names to the tour. A filtered run alone cannot certify all pages.

By default the survey uses representative routes per available layout and language. `AXE=0` limits it to rendering, language, network, console and overflow checks. `SHOTS=1` saves viewport screenshots. `SHOTS=full` captures full pages in the survey. Use `RUN` to name diagnostic files under ignored `tools/meridian/reports/`. `GROUPS=navigation,preferences,search,saved` limits the journeys to selected cases. `ALL_EDITION_TESTS=1` expands Observatory coverage. `ZOOM=2` doubles the root text size. `SPACING=1` increases line height, paragraph spacing, letter spacing and word spacing together. Manual reviews should also include browser zoom and a real screen reader.

Use `GROUPS=mast-brand,mast-hover,mast-motion,mast-resize,mast-panels,mast-height,navigation,touch-navigation`
with `WIDTHS=390,1280,1440 THEMES=light,dark AXE=1` for the header.
The brand check scrolls in both directions and verifies that the home
link and tools keep their positions. The hover check needs a mouse and
a desktop width. The motion check tabs into an opening menu and past a
closing one before switching to reduced motion. It verifies that the
viewport-wide Bifrost gradient surrounds the buttons on all four sides.
Use `GROUPS=forced-colors` in Chromium to check the solid replacement
border with system colors. The panel check opens all
three desktop disclosures in every edition. The height check reaches the
final control on short screens with double-size text and a translation
notice. The survey checks for overlap in both reading directions.

The `mast-resize` journey changes both the viewport and the root font size
while the menu is open. The `back-to-top` journey checks that the desktop
button stays clear of the footer and restores keyboard focus. Use a wide
starting viewport such as `WIDTHS=1440` for both checks.

`GROUPS=sky-still,sky-motion,bifrost-motion,footer-motion` checks the
decorative film, Bifrost rules and footer lights. The Bifrost check
compares the palette with the footer and samples painted frames of a
title rule and a vertical marker in the book reader. Changing the system
motion preference should switch the navigation, title and reading
progress together. The offline test enables motion after disconnecting.
Film playback is muted.

`GROUPS=book-print,print-noscript,print-return` checks the ink, edition
credits and full source text on paper. Use `THEMES=light,dark` to include
the native Chrome print check. It renders the first sheet in memory,
then checks the position of the selected verse and a later verse after
the reader scrolls. It sends nothing to a printer.

The journey suite includes keyboard navigation, focus return, mobile menus, filters, search, no-script fallbacks, reading and highlighting, source links, graph selection, media controls and preferences. It stubs clipboard writes and playback where necessary so testing does not replace clipboard contents or play audio. `offline.mjs` uses a real service worker and switches the isolated browser context offline, then reconnects it. The test also restores a saved page whose older cache key included a query string.

To refresh the installation screenshots after an intentional home page change, run `mise exec -- node tools/meridian/screenshots.mjs` and inspect `reports/install/`. Put the approved pair for English and each language’s JPEG pair in `static/images/`. The definitions in `static/site.webmanifest` and `scripts/build_meridian_manifests.py` track their formats and dimensions.

## Performance

The [27 December 2026 verification record](verification.md) includes browser coverage, known limits and commands to repeat the 108 Lighthouse runs.

Run Lighthouse alone on an idle machine. Use the same host and build for comparisons. Raw reports include each category, timings, layout shift, blocking time, transferred bytes and failed audit IDs.

```sh
RUN=reading PRESETS=mobile,desktop REPEATS=3 mise exec -- node tools/meridian/lighthouse.mjs / /read/ /wiki/elohim/ /library/ '/library/genesis-woh/lenses/1/?view=verse#v26'
RUN=complete mise exec -- node tools/meridian/lighthouse.mjs /library/genesis-woh/ /library/quran/ /library/isaiah-woh/
RUN=measured THROTTLING=devtools mise exec -- node tools/meridian/lighthouse.mjs /library/genesis-woh/ /library/quran/ /library/isaiah-woh/
mise exec -- node tools/meridian/transfer.mjs
mise exec -- node tools/meridian/stream.mjs
mise exec -- node tools/meridian/open-book.mjs
mise exec -- node tools/meridian/direct.mjs
```

The Lighthouse command reports a failure below 90 performance or below 100 accessibility, best practices or SEO. It reports raw SEO scores even when `noindex` is required. Only the expected crawlability deduction is exempt from the threshold.

Complete books can exceed the simulated mobile budget. Use the separate throttled Chrome measurement to see first paint, largest paint and response completion on streaming HTML. Keep those results separate from the standard Lighthouse simulation. Repeat any run interrupted by system sleep, and keep the original log with the retry.

Run the three transfer checks separately before using `--transfer`. The first measures paint times with no input. The second opens the navigation and search before HTML finishes downloading. The third taps the reading link on a cold visit, checks the first paragraph is visible for two frames and tests its position once the reading controls have initialized. For `--direct`, also run `direct.mjs`. It opens seven addresses across scripture and dialogue on fresh visits and checks the appearance and final selection of each passage. Two more visits check that a wheel scroll and Page Down take priority over the initial address if the reader moves on before the last byte arrives.

## Add test results to the local tour

After the chosen runs finish, give `review.mjs` their exact names in chronological order. Rerun a failed view or journey under a new run name. Pass both names to report the latest state per case while keeping the original reports. Each Lighthouse run is shown separately. The example uses the production crawl and the runs above. Include only the optional reports you generated. `--reader` reads the result of `verify_reader.py --report`. `--titles` and `--http` correspond to the scripts of the same name. Use `--direct` only with `--transfer`. Check the final counts in the logs before generating the snapshot. The browser runners write incremental results to help debug an interrupted run.

```sh
mise exec -- node tools/meridian/review.mjs --crawl /tmp/meridian-report.json --views all,zoom,spacing,small,published,published-wide,firefox,webkit --journeys journeys,keyboard,indexes --lighthouse reading,complete,measured --transfer --direct --http --titles --reader
mise exec -- node tools/meridian/check-tour.mjs
```

Open [the dated snapshot](http://127.0.0.1:18349/checks/). A normal tour rebuild preserves the last snapshot. Regenerate it after the next audit. No results or test tools go into the published site.

To compare document size and bookmarks, build the previous site revision with Bifrost and its own pinned content separately. Run `mise run build-prod` in Meridian, then add `--baseline /path/to/previous/public` to the review command. Use the same production base URL for both. The comparison measures the HTML of shared pages. Scripts, fonts and media are excluded. The per-page table applies identical gzip settings to each sample.

For a bookmark check run the following comparison first, then pass
`--anchors` to the review command. It checks previously working
fragment links, headings, chapters and the manuscript references behind
each verse and commentary anchor. It also checks all HTML paths,
including redirect stubs and search documents. If two columns used the
same number in the old reader, its first occurrence was the browser
destination. Check the first annotated line separately.

The `from-bifrost` journey loads the previous theme's own storage scripts
in a disposable profile, saves a wiki entry, marks a passage, adds notes
and changes reading preferences. Meridian must restore these and export
a working link for Appu's second column. Keep `themes/bifrost` checked
out at its pinned revision for this test. The comparison checks every
irregular manuscript ID against the new HTML anchors even without scripts.

```sh
mise exec -- uv run tools/meridian/verify_anchors.py /path/to/previous/public public --report
RUN=bookmarks GROUPS=brief,tablet-links,from-bifrost WIDTHS=390,1440 THEMES=light,dark AXE=1 mise exec -- node tools/meridian/controls.mjs
```
