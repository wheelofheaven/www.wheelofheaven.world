#!/usr/bin/env python3
# /// script
# requires-python = ">=3.11"
# dependencies = ["selectolax==1.0.2"]
# ///
"""Offline regression tests. Run with uv run scripts/test_audit_meridian.py."""

import json
import tempfile
import unittest
from collections import Counter, defaultdict
from pathlib import Path
from unittest.mock import patch

import audit_meridian as audit
import build_meridian_og as cards
import build_translations_manifest as translations
from selectolax.lexbor import LexborHTMLParser


class Fixture(unittest.TestCase):
    def setUp(self):
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.root = Path(directory.name) / ".worktrees" / "sample"
        self.content = self.root / "content"

    def write(self, name, data):
        file = self.root / name
        file.parent.mkdir(parents=True, exist_ok=True)
        file.write_text(data, encoding="utf-8")
        return file

    def markdown(self, path, header=""):
        return self.write("content/" + path, f"+++\n{header}\n+++\nBody\n")

    def generate(self, files):
        with (
            patch.object(translations, "CONTENT_ROOT", self.content),
            patch.object(translations, "tracked_md_files", return_value=files),
        ):
            return translations.build_manifest()["paths"]


class Publishing(Fixture):
    def test_print_and_online_notes_may_differ_but_must_agree_in_both_directions(self):
        route = "/publishing/sample/"
        self.write("publishing/sample/index.html",
                   '<form id="page-form" data-index="/data/publishing/sample.json?h=1">'
                   '<input id="folio" max="3"></form>')
        data = {
            "chapters": [{"slug": "sample", "first": 1, "last": 1,
                          "sections": [[1, "opening", "Opening", 1]],
                          "sources": {"1": [["Genesis 1:26", "/library/genesis-woh/#c1p26"]]},
                          "notes": {"1": [[2, 7]]}}],
            "endnotes": {"2": [[0, 2, 7]]},
            "backMatter": [{"first": 3, "last": 3, "href": "#edition"}],
        }
        dest = self.write("data/publishing/sample.json", json.dumps(data))
        links, stats, errors = set(), Counter(), defaultdict(list)
        audit.audit_companion(self.root, route, lambda path, kind, url: links.add(url), stats, errors)
        self.assertFalse(errors)
        self.assertEqual(stats["print_pages"], 3)
        self.assertIn("/timeline/sample/#fn-7", links)
        self.assertIn("/library/genesis-woh/#c1p26", links)
        self.assertIn("/timeline/sample/#opening", links)
        data["endnotes"]["2"][0][2] = 3
        data["backMatter"][0]["first"] = 2
        dest.write_text(json.dumps(data))
        audit.audit_companion(self.root, route, lambda *args: None, stats, errors)
        self.assertEqual(set(errors), {"companion.notes", "companion.pages"})


class ReadingSource(Fixture):
    def inspect(self, route, rel, omit_history=False):
        url = audit.MARKDOWN_ROOT + rel
        history = "" if omit_history else f'<a href="{audit.CONTENT_REPO}commits/main/{rel}">History</a>'
        tree = LexborHTMLParser(f"""
            <main><div data-reading="wiki"><footer class="reading__maintenance">
            <div class="reading__source">
                <button data-action="copy-md" data-md-url="{url}">Copy</button>
                <a href="{url}">Markdown</a>
            </div>{history}
            <a href="{audit.CONTENT_REPO}edit/main/{rel}">Edit</a>
            </footer></div></main>
        """)
        page = audit.Page(route)
        with patch.object(audit, "ROOT", self.root), patch.object(translations, "CONTENT_ROOT", self.content):
            audit.audit_markdown(page, tree)
        return {kind for kind, _ in page.problems}

    def test_follow_local_readings_and_preserve_explicit_edition_links(self):
        tree = LexborHTMLParser("""
            <main>
                <a href="/wiki/rael/">unintentional English portrait</a>
                <a href="/fr/wiki/rael/">local biography</a>
                <a href="/library/one/" hreflang="en">edition in English</a>
                <a href="/library/two/">only edition</a>
                <a href="/library/one/" rel="external">citation as published</a>
                <a href="/library/one/#notes" hreflang="fr">wrong label</a>
                <a href="https://example.org/wiki/rael/">elsewhere</a>
            </main>""")
        page = audit.Page("/fr/library/book/")
        routes = {"wiki/rael": ["en", "fr"], "library/one": ["en", "fr"], "library/two": ["en"]}
        audit.audit_edition_links(page, tree, "fr", audit.BASE, routes)
        self.assertEqual(page.counts["edition_links"], 1)
        self.assertEqual(page.problems, [
            ("edition.link", "/wiki/rael/"), ("edition.hreflang", "/library/one/#notes")
        ])

    def test_wiki_previews_use_local_assets_and_published_entries(self):
        route = "/fr/wiki/wheel/"
        tree = LexborHTMLParser("""
            <main><div id="glossaryTooltip" hidden role="tooltip"
               data-index="/data/wiki-previews/fr.json?q=123"
               data-english="/data/wiki-previews/de.json"></div></main>""")
        page = audit.Page(route)
        audit.audit_edition_links(page, tree, "fr", audit.BASE, {})
        self.assertEqual(page.assets, {"/data/wiki-previews/fr.json?q=123"})
        self.assertEqual(page.problems, [("preview.edition", "data-english")])
        self.write("data/wiki-previews/en.json", '{"wiki/a": ["A","Example"]}')
        self.write("data/wiki-previews/fr.json", '{"wiki/a": ["A",""], "wiki/old": ["B","<p>old</p>"]}')
        errors, stats = defaultdict(list), Counter()
        paths = {"wiki/a": ["en", "fr"], "wiki/b": ["fr"], "articles/other": ["en"]}
        with patch.object(audit, "LOCALES", {"fr", "ja"}):
            audit.audit_wiki_previews(self.root, paths, stats, errors)
        self.assertEqual(stats["wiki_previews"], 1)
        self.assertEqual({key: len(rows) for key, rows in errors.items()},
                         {"preview.coverage": 2, "preview.text": 2, "preview.index": 1})

    def test_matching_permalink_and_locale(self):
        self.markdown("de/wiki/short.md", 'slug = "full-title"')
        self.assertEqual(self.inspect("/de/wiki/full-title/", "de/wiki/short.md"), set())
        self.assertEqual(self.inspect("/fr/wiki/full-title/", "de/wiki/short.md"), {"markdown.edition"})

    def test_missing_source_and_history(self):
        route = "/wiki/item/"
        self.assertEqual(self.inspect(route, "wiki/gone.md"), {"markdown.missing"})
        self.assertEqual(self.inspect(route, "../item.md"), {"markdown.address"})
        self.markdown("wiki/item.md")
        self.assertEqual(self.inspect(route, "wiki/item.md", omit_history=True), {"markdown.link"})


class TranslationManifest(Fixture):
    def test_canonical_and_generated_routes_in_hidden_worktree(self):
        files = [
            self.markdown("_index.md"),
            self.markdown("zh-Hant/_index.md"),
            self.markdown("de/wiki/short.md", 'slug = "full-title"\naliases = ["/de/wiki/short/"]'),
            self.markdown("sheets/index.md"),
            self.markdown("de/.drafts/hidden.md"),
            self.markdown("pending.md", "draft = true"),
            self.markdown("alias.md", 'redirect_to = "/sheets/"'),
            self.markdown("disabled.md", "render = false"),
            self.markdown("search-index.md", 'template = "search-index.html"'),
        ]
        self.markdown("he/sources/_generated/example.md", 'path = "/he/sources/example-/"')
        self.assertEqual(
            self.generate(files),
            {
                "_root": ["en", "zh-Hant"],
                "wiki/full-title": ["de"],
                "sheets": ["en"],
                "sources/example-": ["he"],
            },
        )

    def test_self_alias_and_alias_over_another_page_are_invalid(self):
        page = self.markdown("he/forums.md", 'aliases = ["/he/forums/"]')
        with self.assertRaisesRegex(ValueError, "Conflicting routes for /he/forums"):
            self.generate([page])
        page = self.markdown("he/forums.md", 'aliases = ["/he/about/index.html"]')
        with self.assertRaisesRegex(ValueError, "Conflicting routes for /he/about"):
            self.generate([page, self.markdown("he/about.md")])

    def test_bad_frontmatter_is_not_a_publishable_page(self):
        with self.assertRaisesRegex(ValueError, "unterminated"):
            translations.frontmatter(self.write("content/broken.md", "+++\ntitle = 'test'\n"))


class AssetManifest(Fixture):
    def test_share_versions_match_the_published_tree_and_isolate_each_section(self):
        nested = "images/og/en/library/genesis-woh/lenses/1.jpg"
        other = {"images/og/en/default/index.jpg", "images/og/de/library/index.jpg"}
        paths = {nested, "images/wiki/portrait.jpg", *other}
        for path in paths:
            self.write(path, "hello\n")
        # Git blob ID of "hello\n" as supplied by a recursive tree response.
        tree = self.write("tree.json", json.dumps({
            "truncated": False,
            "tree": [{"type": "blob", "path": path, "sha": "ce013625030ba8dba906f756967f9e9ca394464a"}
                     for path in reversed(sorted(paths))],
        }))
        before = cards.card_versions(self.root, cards.asset_index(self.root))
        self.assertEqual(set(before), {"en/library", "en/default", "de/library"})
        self.assertEqual(before, cards.card_versions(tree, cards.asset_index(tree)))
        self.write(nested, "new edition")
        after = cards.card_versions(self.root, cards.asset_index(self.root))
        self.assertEqual([key for key in before if before[key] != after[key]], ["en/library"])
        self.assertRegex(after["en/library"], r"^[0-9a-f]{12}$")

    def test_share_image_contract(self):
        page = audit.Page("/de/wiki/abraham/")
        meta = {"og:image": audit.CDN + "og/de/wiki/abraham.jpg?v=123456abcdef",
                "og:image:width": "1200", "og:image:height": "630",
                "og:image:type": "image/jpeg", "og:image:alt": "Abraham",
                "twitter:card": "summary_large_image", "twitter:image:alt": "Abraham"}
        meta["twitter:image"] = meta["og:image"]
        audit.audit_share_image(page, meta, "de")
        self.assertFalse(page.problems)
        meta.update({"twitter:image": "other", "twitter:image:alt": "", "og:image:height": "1200"})
        audit.audit_share_image(page, meta, "he")
        self.assertEqual({key for key, _ in page.problems}, {
            "social.image", "social.image-alt", "social.image-format", "social.image-language",
        })

    def test_chapter_and_tradition_cards_keep_the_nested_path(self):
        routes = {"_root": ["en"], "library/genesis-woh/lenses": ["en"],
                  "library/genesis-woh/lenses/1": ["en"], "sources/tradition/hebrew": ["en"]}
        assets = {"images/og/en/" + key + ".jpg" for key in (
            "default/index", "library/index", "sources/index", "library/genesis-woh/lenses/index",
        )}
        self.assertEqual(cards.exceptions(routes, assets), {
            "library/genesis-woh/lenses/1": ["en"], "sources/tradition/hebrew": ["en"],
        })
        assets.update({"images/og/en/library/genesis-woh/lenses/1.jpg",
                       "images/og/en/sources/tradition/hebrew.jpg"})
        self.assertFalse(cards.exceptions(routes, assets))

    def test_print_cover_ships_with_the_site(self):
        routes = {"_root": ["en"], "publishing": ["en"], "publishing/sample": ["en"]}
        self.assertFalse(cards.exceptions(routes, {"images/og/en/default/index.jpg"}))

    def test_standalone_tool_uses_its_edition_brand_image_until_published(self):
        routes = {"_root": ["en", "de"], "graph": ["en", "de"]}
        assets = {"images/og/en/default/index.jpg", "images/og/de/default/index.jpg",
                  "images/og/en/section/graph.jpg"}
        self.assertEqual(cards.exceptions(routes, assets), {"section/graph": ["de"]})
        assets.add("images/og/de/section/graph.jpg")
        self.assertFalse(cards.exceptions(routes, assets))

    def test_missing_cards_are_only_selected_for_affected_editions(self):
        paths = {"_root": ["en", "he"], "sources/book-": ["en", "he"], "sources/tradition": ["en"]}
        assets = {
            "images/og/en/default/index.jpg",
            "images/og/he/default/index.jpg",
            "images/og/en/sources/book-.jpg",
            "images/og/en/sources/tradition/index.jpg",
            "images/og/he/sources/index.jpg",
        }
        self.assertEqual(cards.exceptions(paths, assets), {"sources/book-": ["he"]})
        assets.add("images/og/he/sources/book-.jpg")
        self.assertEqual(cards.exceptions(paths, assets), {})

    def test_partial_trees_and_missing_fallbacks_are_rejected(self):
        with self.assertRaisesRegex(ValueError, "complete recursive"):
            cards.asset_paths(self.write("tree.json", '{"truncated":true,"tree":[]}'))
        with self.assertRaisesRegex(ValueError, "No card or section"):
            cards.exceptions(
                {"_root": ["en"], "wiki/example": ["en"]}, {"images/og/en/default/index.jpg"}
            )


class ApiRecords(Fixture):
    availability = {"books": {"book": ["en", "ja"]}, "sources": {"study": True}}

    def test_books_and_sources_have_different_coverage(self):
        for path, expected in (
            ("/ja/library/book/", "/ja/library/books/book/"),
            ("/he/library/book/", None),
            ("/de/sources/study/", "/sources/study/"),
            ("/sources/missing/", None),
            ("/sources/tradition/hebrew/", "/sources/traditions/hebrew/"),
            ("/library/genesis-woh/lenses/1/", None),
            ("/de/timeline/chronology/", None),
            ("/timeline/chronology/", "/timeline/chronology/"),
            ("/de/wiki/term/", "/de/wiki/term/"),
        ):
            with self.subTest(path=path):
                self.assertEqual(audit.expected_api(path, self.availability), expected)

    def test_twin_matches_document_and_remote_language(self):
        api = self.root / "api"
        self.write(
            "api/v1/ja/library/books/book/index.html",
            json.dumps({"apiVersion": "v1", "kind": "Book", "metadata": {"language": "en"}}),
        )
        page = audit.Page("/ja/library/book/", twin=audit.API + "/ja/library/books/book/")
        stats, errors = Counter(), defaultdict(list)
        audit.audit_twin(page, self.availability, api, stats, errors)
        self.assertEqual(set(errors), {"api.language"})
        page.twin = audit.API + "/ja/library/book/"
        audit.audit_twin(page, self.availability, api, stats, errors)
        self.assertIn("api.alternate", errors)

    def test_only_recorded_editions_offer_the_player_and_match_chapter_numbers(self):
        route = "/fr/library/work/"
        recording = {route: ("fr", "work")}
        html = """
          <link rel="stylesheet" href="/audio.css?v">
          <script src="/js/dist/audio.bundle.js?v"></script>
          <div id="audioPlayer"></div><button class="library-book__title-listen"></button>
          <button id="listenTrigger"></button><section class="library-book__chapter" id="chapter-3"></section>
          <details id="chapter-audio"><a href="TRACK">Track</a></details>"""
        tree = LexborHTMLParser(html.replace("TRACK", audit.AUDIO + "fr/work/c3.opus"))
        edition = audit.Page(route)
        audit.audit_audio(edition, tree, recording)
        self.assertEqual(edition.problems, [])
        self.assertEqual(edition.counts["audio_editions"], 1)
        wrong = audit.Page(route)
        audit.audit_audio(wrong, LexborHTMLParser(html), recording)
        self.assertEqual(wrong.problems, [("audio.chapters", "work")])
        silent = audit.Page("/library/work/")
        audit.audit_audio(silent, tree, recording)
        self.assertEqual(len(silent.problems), 6)
        self.assertEqual(set(code for code, _ in silent.problems), {"audio.controls"})

    def test_term_list_follows_the_notes_and_marks_english(self):
        tree = LexborHTMLParser("""
            <div class="library-book__note--official"><a href="#term-one">One</a></div>
            <details id="translation-glossary">
                <summary>Glossaire</summary>
                <dl lang="en" dir="ltr"><div id="term-two"><dt>Two</dt><dd>Text</dd></div></dl>
            </details>""")
        page = audit.Page("/fr/library/genesis-woh/")
        audit.audit_book_glossary(page, tree, "fr")
        self.assertEqual(page.problems, [
            ("glossary.term", "term-one"), ("glossary.term", "term-two"), ("glossary.marker", "")
        ])

    def test_reader_discloses_english_record_fallback(self):
        url = audit.API + "/library/books/book/"
        html = f"""
            <main><article class="library-book">
            <div id="book-record-label">JSON <bdi lang="en">EN</bdi></div>
            <div class="library-book__agent-buttons">
            <button data-book-json="{url}" data-book-lang="en">Copy</button>
            <a href="{url}" hreflang="en">JSON</a></div>
            </article></main>
        """
        tree = LexborHTMLParser(html)
        he = audit.Page("/he/library/book/")
        audit.audit_book_controls(he, tree)
        self.assertEqual(he.problems, [])
        self.assertEqual(he.counts["book_records_english"], 1)
        ja = audit.Page("/ja/library/book/", twin=audit.API + "/ja/library/books/book/")
        audit.audit_book_controls(ja, tree)
        self.assertEqual({key for key, _ in ja.problems},
                         {"book.record-language", "book.record-url", "book.record-marker"})

    def test_missing_api_record(self):
        page = audit.Page("/sources/study/", twin=audit.API + "/sources/study/")
        errors = defaultdict(list)
        audit.audit_twin(page, self.availability, self.root, Counter(), errors)
        self.assertEqual(set(errors), {"api.record"})


class RenderedSite(Fixture):
    def test_encyclopedia_jump_points_to_corresponding_heading(self):
        page = audit.Page("/ja/wiki/")
        html = """
          <nav class="m-letters"><a href="#letter-あ">あ</a></nav>
          <div id="wiki-groups"><section class="lexicon__group" id="letter-あ">
              <h2>あ</h2><a class="wiki-section__link" href="/ja/wiki/elohim/">エロヒム</a>
          </section></div>
        """
        audit.audit_letters(page, LexborHTMLParser(html), wiki=True)
        self.assertEqual(page.problems, [])
        self.assertEqual(page.wiki_order, [("あ", "/ja/wiki/elohim/")])
        wrong = html.replace("#letter-あ", "#letter-エ")
        audit.audit_letters(page, LexborHTMLParser(wrong), wiki=True)
        self.assertEqual(page.problems[0][0], "alphabet.jumps")

    def test_original_and_transliteration_language_codes(self):
        page = audit.Page("/library/example/")
        audit.audit_text_tags(page, LexborHTMLParser(
            '<div hidden><span lang="pli"></span><span lang="ave-Latn"></span>'
            '<span lang="lat"></span><span lang="akk-Xsux"></span></div>'
        ))
        self.assertEqual(len(page.problems), 3)
        page = audit.Page("/library/example/")
        audit.audit_text_tags(page, LexborHTMLParser(
            '<p lang="ae-Latn"></p><p lang="la"></p><p lang="pi"></p>'
        ))
        self.assertEqual(page.problems, [])

    def test_directory_requires_one_preferred_edition_per_title(self):
        paths = {"_root": ["en", "ko"], "articles/sample": ["en", "ko"], "datasets/example": ["en"]}
        stats = Counter()
        issues = defaultdict(list)
        entries = [("/ko/", ""), ("/ko/articles/sample/", ""), ("/datasets/example/", "en")]
        page = audit.Page("/ko/read/", directory=entries)
        audit.audit_directory(page, audit.BASE, paths, stats, issues)
        self.assertEqual(issues, {})
        self.assertEqual(stats["directory_english_fallbacks"], 1)
        page.directory = [
            ("/ko/", ""),
            ("/ko/", ""),
            ("/articles/sample/", "en"),
            ("/datasets/example/", ""),
        ]
        audit.audit_directory(page, audit.BASE, paths, stats, issues)
        self.assertEqual(
            set(issues),
            {
                "directory.missing",
                "directory.unexpected",
                "directory.duplicate",
                "directory.hreflang",
            },
        )

    def test_search_sources_localize_but_tradition_hub_does_not(self):
        paths = {
            "_root": ["en", "de"],
            "offline": ["en", "de"],
            "sources/book-": ["en", "de"],
            "sources/tradition": ["en"],
        }
        records = {"de": {"/de/"}, "en": {"/", "/sources/book-/", "/sources/tradition/"}}
        self.write("data/sources.json", '{"sources":[{"id":"book-"}]}')
        stats = Counter()
        issues = defaultdict(list)
        with patch.object(audit, "ROOT", self.root):
            audit.audit_search(records, paths, stats, issues)
            self.assertEqual(issues, {})
            self.assertEqual(stats["search_effective_pages"], 6)
            self.write("data/sources.json", '{"sources":[{"id":"wrong"}]}')
            audit.audit_search(records, paths, stats, issues)
        self.assertIn("source.catalogue", issues)
        self.assertIn(["/de/search-index/", "/de/sources/book-/"], issues["search.unlisted"])

    def test_search_heading_and_duplicate_target(self):
        row = {"u": "/articles/name/", "t": "Name", "h": [["Reading", "read"]]}
        file = self.write(
            "build/search-index/index.html", json.dumps({"lang": "en", "pages": [None, row, row]})
        )
        page = audit.inspect_job((file, "/search-index/", audit.BASE))
        self.assertIn("/articles/name/#read", page.assets)
        self.assertIn(("search.duplicate", row["u"]), page.problems)

    def test_no_cross_language_shortcut(self):
        graph = {"/": {"/he/", "/wiki/"}, "/he/": {"/"}, "/wiki/": {"/he/wiki/"}}
        self.assertIn("/he/wiki/", audit.distances(graph))
        self.assertNotIn("/he/wiki/", audit.distances(graph, "he"))
        self.assertEqual(audit.locale("/wiki/de/"), ("en", "/wiki/de/"))
        self.assertEqual(audit.locale("/zh-Hant/wiki/"), ("zh-Hant", "/wiki/"))
        self.assertIsNone(audit.local("https://other.example/path", audit.BASE))
        self.assertEqual(audit.local("/wiki/index.html#%D7%90", audit.BASE), ("/wiki/", "א"))

    def test_navigation_and_schema_must_match_the_edition(self):
        tree = LexborHTMLParser("""
        <nav class="breadcrumbs"><a href="/he/">בית</a>
            <a href="/">Home</a><span aria-current="page">קריאה</span></nav>
        """)
        page = audit.Page("/he/read/")
        audit.audit_trail(page, tree, [{"name":"בית","item":"/he/"},{"name":"קריאה"}], "he")
        self.assertEqual({code for code, _ in page.problems}, {
            "breadcrumb.mismatch", "breadcrumb.ancestors"
        })

    def test_bibliography_needs_a_descriptive_link(self):
        tree = LexborHTMLParser("""
        <div class="wiki__content">
            <a href="https://example.org/" rel="external">https://example.org/</a>
            <a href="https://example.org/study" rel="external">A study</a>
        </div>""")
        page = audit.Page("/wiki/term/")
        audit.audit_body(page, tree)
        self.assertEqual([v for c, v in page.problems if c == "citation.link-text"],
                         ["https://example.org/"])

    def test_interaction_and_structure(self):
        tree = LexborHTMLParser("""
        <a href="#main-content">Skip</a>
        <a href="#pending" hidden data-skip-target="toc">Jump</a>
        <main id="main-content"><h1>Test</h1><h3>Gap</h3>
        <input id="entry"><img id="entry" src="/missing.jpg">
        <button aria-controls="missing"></button><a href="/wiki/">Wiki</a></main>
        """)
        page = audit.Page("/")
        audit.audit_body(page, tree)
        self.assertEqual(page.links, {"#main-content", "/wiki/"})
        self.assertEqual(page.assets, {"/missing.jpg"})
        self.assertEqual(
            {code for code, detail in page.problems},
            {
                "duplicate-id",
                "heading.level",
                "field.name",
                "image.alt",
                "aria.target",
                "control.name",
            },
        )

    def test_redirect_to_itself(self):
        route = "/de/forums/"
        url = audit.BASE + route
        document = f'<meta http-equiv="refresh" content="0; url={url}"><a href="{url}">Redirect</a>'
        target = self.write("build/de/forums/index.html", document)
        page = audit.inspect_job((target, route, audit.BASE))
        self.assertEqual(page.problems, [("redirect.loop", url)])

    def test_asset_tree_and_deferred_film_are_checked(self):
        video = "videos/landing/01-question.webm"
        still = "videos/landing/02-hypothesis-poster.webp"
        f = self.write("assets/" + video, "film")
        self.write("assets/" + still, "poster")
        self.assertEqual(cards.asset_paths(f.parents[2]), {video, still})
        page = audit.Page("/")
        doc = f'<video data-film="/{video}?v=3"></video><img alt="" src="/{still}" loading="lazy">'
        audit.audit_body(page, LexborHTMLParser(doc))
        self.assertEqual(page.assets, {"/" + video + "?v=3", "/" + still})

    def test_reading_coverage_counts_primary_lines_and_skips_reference_text(self):
        # Two languages can be declared correctly even if a row is missing.
        inventory = {"work": {"lines": 2, "readings": {"de": {"de": 1, "en": 1}}}}
        one = '<div class="library-book__para-translation">A</div>'
        two = '<div class="library-book__para-translation" lang="en">B</div>'
        extra = '<div class="library-book__para-reference" lang="he">C</div>'
        with patch.object(audit, "reading_inventory", return_value=inventory):
            for body, coverage, valid in (
                (one + two + extra, "some", True),
                (one + two + two, "some", False),
                (one, "all", False),
                (two, "other", False),
                (extra, None, False),
            ):
                with self.subTest(body=body):
                    page = audit.Page("/de/library/work/")
                    audit.audit_reading_languages(page, LexborHTMLParser(body), "work", "de")
                    self.assertEqual(page.reading, coverage)
                    self.assertEqual([p[0] for p in page.problems], [] if valid else ["book.readings"])

    def test_reserved_work_is_never_open_by_default(self):
        url = audit.BASE + "/library/work/"
        page = audit.Page("/library/work/")
        book = {
            "@context": "https://schema.org",
            "@type": "Book",
            "@id": url,
            "url": url,
            "license": audit.CC0,
            "inLanguage": "en",
        }
        doc = f'<script type="application/ld+json">{json.dumps(book)}</script>'
        rights = ("LicenseRef-All-Rights-Reserved", None, "fr")
        with patch.object(audit, "edition", return_value=rights):
            audit.audit_schema(
                page, LexborHTMLParser(doc), url, "en", page.route, {"ai.license": "CC0-1.0"}
            )
        problems = {code for code, detail in page.problems}
        self.assertTrue({"rights.ai", "rights.reserved", "jsonld.book-language"} <= problems)

    def test_feed_matches_edition_and_avoids_duplicate_stories(self):
        item = f"""<item><title>A</title><link>{audit.BASE}/de/news/a/</link>
        <description>Text</description><creator>Editor</creator><pubDate>Today</pubDate></item>"""
        file = self.write("build/de/news/rss.xml", f"""
        <rss><channel><language>en</language><link rel="self" href="{audit.BASE}/de/news/rss.xml"/>
        {item}{item}<item><link>{audit.BASE}/articles/b/</link></item></channel></rss>""")
        stats, errors = Counter(), defaultdict(list)
        audit.audit_feed(file, "/de/news/rss.xml", audit.BASE, {"/de/news/a/"}, errors, stats)
        self.assertEqual(set(errors), {"feed.language", "feed.duplicate", "feed.target", "feed.story"})
        self.assertEqual(stats["feed_entries"], 3)

    def test_feed_can_use_a_summary_instead_of_content(self):
        file = self.write("build/fr/atom.xml", f"""
        <feed xmlns="http://www.w3.org/2005/Atom" xml:lang="fr">
        <link rel="self" href="{audit.BASE}/fr/atom.xml"/>
        <entry><title>Titre</title><author><name>Auteur</name></author>
        <id>{audit.BASE}/fr/articles/texte/</id><updated>2026-01-05</updated>
        <summary>Article</summary></entry></feed>""")
        stats, errors = Counter(), defaultdict(list)
        audit.audit_feed(file, "/fr/atom.xml", audit.BASE, {"/fr/articles/texte/"}, errors, stats)
        self.assertEqual(errors, {})
        self.assertEqual(stats["feed_entries"], 1)

    def test_end_to_end_findings(self):
        root = audit.BASE
        self.write("data/translations.json", json.dumps({"paths": {"_root": ["en", "de"]}}))
        self.write(
            "build/index.html",
            f"""
        <html lang="en"><head><title>Root</title><title>Duplicate</title>
        <link rel="canonical" href="{root}/wrong/"><meta name="robots" content="noindex">
        <script type="application/ld+json">{{invalid}}</script></head>
        <body><main><h1>Test</h1><a href="/#bad">Broken fragment</a>
        <a href="/gone/">Missing</a><a href="/old/">Redirect</a>
        <img alt="" src="{audit.CDN}absent.webp"></main></body></html>
        """,
        )
        self.write("build/_redirects", "/old/ / 301\n")
        self.write("build/robots.txt", f"User-agent: *\nAllow: /\nSitemap: {root}/sitemap.xml")
        self.write("build/site.webmanifest", '{"shortcuts":[{"url":"/missing-app/"}]}')
        self.write("build/llms.txt", "[Root](/)")
        self.write("build/llms-full.txt", "Example")
        self.write("build/sitemap.xml", f"<urlset><url><loc>{root}/</loc></url></urlset>")
        with patch.object(audit, "ROOT", self.root):
            report = audit.audit(self.root / "build", root, 1, set())
        errors = report["errors"]
        for code in (
            "jsonld.parse",
            "title",
            "canonical",
            "robots.policy",
            "manifest.missing",
            "fragment.missing",
            "sitemap.excluded",
            "cdn.missing",
            "pwa.missing",
            "pwa.locale",
            "pwa.shortcuts",
            "pwa.link",
            "hreflang",
        ):
            self.assertIn(code, errors)
        self.assertEqual(errors["href.missing"], [["/", "/gone/"]])
        self.assertEqual(report["stats"]["rewritten"], 1)


if __name__ == "__main__":
    unittest.main()
