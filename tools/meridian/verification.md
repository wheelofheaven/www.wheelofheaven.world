# Meridian verification · 27 December 2026

These results cover the local production build of the [site at `9f72553ad97`](https://github.com/wheelofheaven/www.wheelofheaven.world/commit/9f72553ad974ee7e7e6135415d68b7229a9d0b80) with [content at `5cbcb624`](https://github.com/wheelofheaven/data-content/commit/5cbcb624dcb43e4be538afcf3e5ba9fea6a21d50). A clean build reproduced all 13,026 output files byte for byte. The [test guide](README.md) describes the preview, the independent Bifrost build and the checks below. Raw browser data stays local.

## Can a reader find a page and return to it?

| Check | Result |
| --- | --- |
| HTML navigation | All 12,404 pages were within two HTML links of their edition’s homepage. |
| A–Z and search | Each of the ten indexes listed 1,412 titles. All 14,110 searchable title queries found their page in the first five results, including 12,786 in first place. |
| Previous addresses | All 12,462 previous HTML paths survived. The comparison covered 516,902 passage anchors and 18,064 note anchors. |
| HTTP and internal links | All 12,514 HTTP checks passed. The crawl verified 1,392,920 internal links including 634,902 fragment targets. |
| Discovery | The crawl checked 48,758 JSON-LD blocks, 134,700 language links and 60 feeds. All 4,484 advertised JSON counterparts matched the local API build. |

Readers can open the English version when an edition lacks a page. There were 1,716 such links across the ten A–Z indexes. Another 756 wiki pages have localized metadata and English body text. The manuscript language can differ from the interface language. The library check compared 39,271 lines at 20,814 passage addresses across 43 readers. At 308 addresses the comparison edition had no corresponding line.

The API comparison used `api.wheelofheaven.world` at `7e4eefdd` with the same content and library revisions as the site. The sitemap lists 545 pages under the current indexing policy. Translations and individual source records carry `noindex` and remain accessible to readers. The source link validator passed in strict mode. Separate editorial checks reported 4,586 title and description length warnings.

## Browser coverage

Chrome visited all 12,404 pages at 390 px in light mode and at 1,440 px in dark mode. Both passes completed with zero findings from axe and the accessibility tree checks. Across the wider test set, the latest result for each distinct view and journey passed.

| Browser | Page views | axe scans | Interaction tests |
| --- | ---: | ---: | ---: |
| Chrome | 27,251 | 26,363 | 328 |
| Firefox | 152 | 152 | 164 |
| WebKit | 152 | 152 | 173 |
| **Total** | **27,555** | **26,667** | **665** |

These checks cover automated accessibility rules, browser accessibility trees, keyboard and touch interaction. Audio and clipboard journeys use test fixtures. Screen reader use on physical devices, translation quality and field performance still need separate evaluation.

## Lighthouse 13.9.1

The 108 runs used fresh Chrome profiles against the loopback preview. Accessibility and best practices scored 100 on every run. All 83 runs eligible for indexing scored 100 for SEO. The other 25 included an intentional `noindex` directive.

| Performance | Runs | Median | Range |
| --- | ---: | ---: | ---: |
| Desktop simulation, other pages | 17 | 100 | 98–100 |
| Desktop simulation, full books | 5 | 99 | 94–100 |
| Mobile simulation, other pages | 54 | 99 | 90–100 |
| Mobile simulation, full books | 5 | 76 | 62–95 |
| Mobile browser throttling, other pages | 12 | 98 | 93–99 |
| Mobile browser throttling, full books | 15 | 98 | 96–99 |

Four books fell below the 90 performance threshold in the mobile simulation. The scores were 62 for Genesis, 72 for the Quran, 76 for Isaiah and 82 for Rig Veda Book 10. The HTML contains the complete text to support browser search, printing and reading without scripts. Lighthouse’s simulation can include download time for material well below the first screen.

In a separate cold visit with a 1.6 Mbps connection, 150 ms latency and 4× CPU slowdown, Genesis 1:26 was visible at 1.01 seconds. The last HTML byte arrived at 6.37 seconds. All seven direct links kept the requested passage on screen. Scrolling away during loading preserved the new position within three pixels.

<details>
<summary>Repeat the 108 Lighthouse runs</summary>

Use an idle machine with the local preview running. Run each group separately from the website root. A group exits with a failure status if a page misses the threshold. Keep its results in the report.

```sh
RUN=lh-mobile PRESETS=mobile mise exec -- node tools/meridian/lighthouse.mjs \
  / /start/ '/ref/GEN-WOH-1:26' /read/ /articles/ \
  /articles/the-reporter-at-the-razors-edge/ /wiki/ /wiki/elohim/ /timeline/ \
  /timeline/chronology/ /library/ '/library/genesis-woh/lenses/1/?view=verse#v26' \
  /listen/ /sources/ /topics/elohim-hypothesis/ /map/ /graph/ /gallery/ /faq/ /about/ \
  /news/ /datasets/flood-myths/ /sheets/the-first-human/ /method/ /contact/ \
  /contributors/zara-zinsfuss/ /press/ /sources/tradition/hebrew/ \
  /news/library-hebrew-bible-nine-languages/ /timeline/age-of-aquarius/ \
  /articles/monotheism-is-the-wrong-question/ /library/genesis-woh/ /library/quran/ \
  /library/rig-veda-book-10/ /library/isaiah-woh/ \
  /library/the-book-which-tells-the-truth/

RUN=lh-desktop PRESETS=desktop mise exec -- node tools/meridian/lighthouse.mjs \
  / /start/ /read/ /library/ /library/genesis-woh/ /library/quran/ \
  /library/rig-veda-book-10/ /library/isaiah-woh/ \
  /library/the-book-which-tells-the-truth/ \
  '/library/genesis-woh/lenses/1/?view=verse#v26' /wiki/elohim/ \
  /articles/the-reporter-at-the-razors-edge/ /map/ /graph/ /gallery/ \
  /timeline/chronology/ '/ref/GEN-WOH-1:26' /he/ /ja/wiki/elohim/ /listen/ /sources/ \
  /topics/elohim-hypothesis/

RUN=lh-world PRESETS=mobile mise exec -- node tools/meridian/lighthouse.mjs \
  /de/ /fr/ /es/ /ja/ /ko/ /ru/ /he/ /zh/ /zh-Hant/ /he/map/ /he/graph/ \
  /he/wiki/elohim/ /he/wiki/great-month/ /de/library/ /fr/read/ /es/news/ \
  /ja/wiki/elohim/ /ko/articles/ /ru/timeline/ /zh-Hant/gallery/ \
  /zh/timeline/chronology/ /sources/hamlets-mill/ /offline/

RUN=lh-slow PRESETS=mobile THROTTLING=devtools REPEATS=3 mise exec -- node tools/meridian/lighthouse.mjs \
  '/library/genesis-woh/lenses/1/?view=verse#v26' / /wiki/elohim/ '/ref/GEN-WOH-1:26' \
  /library/genesis-woh/ /library/quran/ /library/rig-veda-book-10/ \
  /library/isaiah-woh/ /library/the-book-which-tells-the-truth/
```

</details>
