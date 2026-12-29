#!/usr/bin/env python3
# /// script
# requires-python = ">=3.11"
# dependencies = ["selectolax==1.0.2"]
# ///
"""Audit a complete rendered site without contacting external hosts.

    mise exec -- uv run scripts/audit_meridian.py /path/to/build --output /tmp/crawl.json

Use --origin http://127.0.0.1:PORT for a build whose base_url was overridden.
Use --assets with an up-to-date asset checkout or a complete Git tree JSON
to check CDN image, chapter audio and film paths. Pass the matching API
build's public/ directory to --api to check JSON records and languages.
Ordinary anchors alone count towards reachability. Search records, scripts,
metadata and alternate links are checked separately, never treated as navigation.
DOM checks supplement, and cannot replace, keyboard, layout and browser testing.
"""

from __future__ import annotations

import argparse
import json
import os
import re
import sys
import tomllib
import xml.etree.ElementTree as ET
from collections import Counter, defaultdict, deque
from dataclasses import dataclass, field
from functools import cache, lru_cache
from multiprocessing import Pool
from pathlib import Path
from urllib.parse import unquote, urljoin, urlsplit
from urllib.robotparser import RobotFileParser

from build_meridian_api import OUTPUT as API_INVENTORY, inventory as api_inventory
from build_meridian_og import asset_paths
from build_translations_manifest import canonical_path, frontmatter
from selectolax.lexbor import LexborHTMLParser

ROOT = Path(__file__).resolve().parent.parent
CONFIG = tomllib.loads((ROOT / "config.toml").read_text(encoding="utf-8"))
DEFAULT = CONFIG["default_language"]
LOCALES = set(CONFIG["languages"]) - {DEFAULT}
BASE = CONFIG["base_url"].rstrip("/")
CDN = CONFIG["extra"]["cdn_url"].rstrip("/") + "/images/"
AUDIO = CONFIG["extra"]["cdn_url"].rstrip("/") + "/audio/"
VIDEO = CONFIG["extra"]["cdn_url"].rstrip("/") + "/videos/"
LABELS = ("aria-controls", "aria-describedby", "aria-labelledby", "aria-owns", "aria-details")
HEADINGS = "main h1, main h2, main h3, main h4, main h5, main h6"
LINK_SELECTOR = "[href],[src],[srcset],[poster],[data-film],form[action]"
SCHEMA_LINKS = {"url", "item", "relatedLink", "contentUrl", "sameAs", "image", "logo"}
REQUIRED_META = (
    "description",
    "robots",
    "og:url",
    "og:title",
    "og:description",
    "og:image",
    "og:image:alt",
    "twitter:card",
    "twitter:title",
    "twitter:description",
    "twitter:image",
    "twitter:image:alt",
    "ai.content_type",
    "ai.language",
    "ai.crawlable",
    "ai.license",
    "ai.indexable",
    "ai.publisher",
    "ai.summary",
    "ai.extractable_sections",
)
CC0 = "https://creativecommons.org/publicdomain/zero/1.0/"
PDM = "https://creativecommons.org/publicdomain/mark/1.0/"


def locale(route: str) -> tuple[str, str]:
    """Split /de/wiki/name/ into de and /wiki/name/. Never match nested locales."""
    first, _, rest = route.lstrip("/").partition("/")
    return (first, "/" + rest) if first in LOCALES else (DEFAULT, route)


def required_entity(path: str) -> str | None:
    """Only require entities for routes with a specific semantic contract."""
    if path == "/":
        return "WebSite"
    if path == "/faq/":
        return "FAQPage"
    if path == "/timeline/bibliography/":
        return "CollectionPage"
    if re.fullmatch(r"/library/genesis-woh/lenses/\d+/", path):
        return "Chapter"
    if path in ("/timeline/chronology/", "/sources/tradition/"):
        return None
    match = re.fullmatch(r"/([^/]+)/[^/]+/", path)
    if not match:
        return None
    return {
        "wiki": "DefinedTerm",
        "timeline": "Event",
        "library": "Book",
        "publishing": "Book",
        "datasets": "Dataset",
        "articles": "ScholarlyArticle",
        "news": "NewsArticle",
        "sources": "Article",
    }.get(match[1])


@cache
def book_catalogue():
    items = json.loads((ROOT / "data/library/catalog.json").read_bytes())["books"]
    return {b["slug"]: b for b in items}


@cache
def reading_inventory():
    return json.loads((ROOT / "data/meridian-editions.json").read_bytes())


def audit_reading_languages(page, tree, slug, lang):
    """Compare the actual main reading lines with the source inventory."""
    counts = Counter(
        el.attributes.get("lang") or lang for el in tree.css(".library-book__para-translation")
    )
    inventory = reading_inventory().get(slug, {})
    expected = inventory.get("readings", {}).get(lang)
    if not counts or counts != expected or sum(counts.values()) != inventory.get("lines"):
        page.issue("book.readings", (dict(counts), expected))
    if counts:
        page.reading = "other" if not counts[lang] else ("all" if len(counts) == 1 else "some")
        page.counts["reading_lines"] += sum(counts.values())
    return set(counts)


@cache
def edition(slug: str, lang: str) -> tuple[str, str | None, str | None]:
    """Resolve rights independently of the theme, including reserved editions."""
    for rel in (f"{slug}/_meta.json", f"{slug}.json"):
        file = ROOT / "data/library" / rel
        if file.exists():
            info = json.loads(file.read_bytes())
            rights = info.get("licensing", {}).get("output") or {}
            if not rights and isinstance(info.get("version"), dict):
                rights = info["version"].get("license") or {}
            spdx = rights.get("spdx") or info.get("versionLicense")
            entry = book_catalogue().get(slug, {})
            translations = entry.get("translations", {})
            terms = (translations.get(lang) or translations.get("en") or {}).get("license", "")
            declaration = (entry.get("translationNote") or "").lower()
            if terms.startswith("Public Domain") or (
                not spdx and ("public domain" in declaration or declaration.startswith("edition track: pd pre-1930"))
            ):
                spdx = "Public Domain"
            if spdx == "Public Domain":
                return "LicenseRef-Public-Domain", PDM, info.get("primaryLang")
            return (
                spdx,
                rights.get("url") or (CC0 if spdx == "CC0-1.0" else None),
                info.get("primaryLang"),
            )
    # A catalogue entry may exist before its text is available. The descriptive
    # page is open. No rights over the underlying work can be inferred.
    return "CC0-1.0", None, None


@dataclass(slots=True)
class Page:
    route: str
    kind: str = "document"
    links: set[str] = field(default_factory=set)
    assets: set[str] = field(default_factory=set)
    schema: set[str] = field(default_factory=set)
    ids: set[str] = field(default_factory=set)
    alternates: dict[str, str] = field(default_factory=dict)
    directory: list[tuple[str, str]] | None = None
    wiki_order: list[tuple[str, str]] | None = None
    title: str = ""
    description: str = ""
    twin: str | None = None
    indexable: bool = False
    reading: str | None = None
    english_bodies: set[str] = field(default_factory=set)
    counts: Counter = field(default_factory=Counter)
    problems: list[tuple[str, str]] = field(default_factory=list)

    def issue(self, code: str, detail: object = ""):
        self.problems.append((code, str(detail)))


def schema_links(value, key=""):
    if isinstance(value, dict):
        for name, part in value.items():
            yield from schema_links(part, name)
    elif isinstance(value, list):
        for part in value:
            yield from schema_links(part, key)
    elif key in SCHEMA_LINKS and isinstance(value, str) and value:
        yield value


def audit_dataset(page, tree, node, meta, url, path):
    """Cross-check each licence and download against the dataset's frontmatter."""
    source = ROOT / "content" / (path.strip("/") + ".md")
    if not source.is_file():
        page.issue("dataset.source", path)
        return
    info = frontmatter(source)["extra"]
    rights = info.get("license_url")
    if meta.get("ai.license") != info.get("license") or node.get("license") != rights:
        page.issue("rights.dataset", info.get("license"))
    if rights not in {a.attrs.get("href") for a in tree.css('main a[rel~="license"]')}:
        page.issue("rights.dataset-link", rights)
    manifest = {urljoin(url, d["url"]): d.get("format") for d in info.get("downloads", [])}
    rendered = {urljoin(url, a.attrs.get("href")) for a in tree.css(".research__downloads a[href]")}
    structured = {
        d.get("contentUrl") or d.get("url"): d.get("encodingFormat")
        for d in node.get("distribution", [])
        if isinstance(d, dict)
    }
    if structured != manifest or rendered != manifest.keys():
        page.issue("dataset.downloads")
    page.counts["dataset_downloads"] = len(manifest)


def audit_trail(page, tree, rows, lang):
    """Compare the whole visible trail with its machine-readable path."""
    nav = tree.css("nav.breadcrumbs")
    if len(nav) != 1 or not nav[0].css_first('[aria-current="page"]'):
        page.issue("breadcrumb.navigation")
        return
    links = nav[0].css("a, [aria-current=page]")
    shown = [(" ".join(x.text().split()), x.attrs.get("href")) for x in links]
    declared = [(" ".join(str(x["name"]).split()), x.get("item")) for x in rows]
    if declared != shown:
        page.issue("breadcrumb.mismatch", shown)
    paths = [href for _, href in shown if href]
    if len(paths) != len(set(paths)) or any(locale(urlsplit(href).path)[0] != lang for href in paths):
        page.issue("breadcrumb.ancestors", paths)
    page.counts["breadcrumbs"] += 1


def audit_schema(page, tree, url, lang, path, meta):
    types = set()
    identifiers = set()
    references = set()
    for script in tree.css('script[type="application/ld+json"]'):
        page.counts["jsonld"] += 1
        try:
            node = json.loads(script.text())
        except ValueError as exc:
            page.issue("jsonld.parse", exc)
            continue
        if not isinstance(node, dict) or node.get("@context") != "https://schema.org":
            page.issue("jsonld.context")
            continue
        kind = node.get("@type")
        if not isinstance(kind, str) or not isinstance(node.get("@id"), str) or not node["@id"]:
            page.issue("jsonld.identity", kind)
            continue
        types.add(kind)
        if node["@id"] in identifiers:
            page.issue("jsonld.duplicate", node["@id"])
        identifiers.add(node["@id"])
        for field_name in ("mainEntity", "breadcrumb", "mainEntityOfPage"):
            nested = node.get(field_name)
            if isinstance(nested, dict) and isinstance(nested.get("@id"), str):
                references.add(nested["@id"])
        page.schema.update(schema_links(node))
        if kind in (
            "WebPage",
            "CollectionPage",
            "Article",
            "Chapter",
            "ScholarlyArticle",
            "NewsArticle",
            "Book",
            "Event",
            "Dataset",
            "DefinedTerm",
        ):
            if node.get("url") != url:
                page.issue("jsonld.url", (kind, node.get("url")))
            language = node.get("inLanguage")
            # Directory-based source entries have translated navigation
            # and a translated WebPage, but en_only catalogue copy.
            original = (
                kind == "Article"
                and path.startswith("/sources/")
                and meta.get("ai.translation_status") == "en_only"
            )
            expected_lang = "en" if original else lang
            matches = (
                expected_lang in language
                if isinstance(language, list)
                else (expected_lang == language)
            )
            if not matches and kind != "Book":
                page.issue("jsonld.language", (kind, language))
        if kind == "DefinedTerm" and meta.get("ai.translation_status") == "metadata_only":
            prose = tree.css_first(".reading__prose")
            cue = tree.css_first(".reading__language")
            if prose:
                page.english_bodies.add(page.route)
                if prose.attrs.get("lang") != "en" or prose.attrs.get("dir") != "ltr":
                    page.issue("translation.direction")
                if meta.get("ai.text_language") != "en" or language != [lang, "en"]:
                    page.issue("translation.metadata", language)
                if cue is None or not cue.text(strip=True):
                    page.issue("translation.notice")
            elif cue is not None or meta.get("ai.text_language") == "en":
                page.issue("translation.empty")
        if kind == "Book" and path.startswith("/publishing/"):
            if language != lang or node.get("bookFormat") != "https://schema.org/Paperback":
                page.issue("jsonld.print-edition", (language, node.get("bookFormat")))
            if not node.get("author") or not node.get("publisher"):
                page.issue("jsonld.print-credits")
        elif kind == "Book":
            slug = path.strip("/").split("/")[-1]
            spdx, link, primary = edition(slug, lang)
            if primary:
                # Read the rendered rows, independently of the build manifest.
                # A bilingual edition must state both languages. Do not count
                # navigation, interlinear source lines or optional commentary.
                actual = audit_reading_languages(page, tree, slug, lang)
                stated = set(language if isinstance(language, list) else [language])
                described = set(meta.get("ai.text_language", "").split(", "))
                if not actual or stated != actual or actual != described:
                    page.issue("jsonld.book-language", (sorted(actual), language, sorted(described)))
                declared = book_catalogue().get(slug, {}).get("translations", {}).get(lang)
                if declared and lang in actual:
                    if declared["name"] not in node.get("bookEdition", ""):
                        page.issue("jsonld.edition", declared["name"])
                    if declared.get("sourceUrl") != node.get("isBasedOn"):
                        page.issue("jsonld.edition-source", declared.get("sourceUrl"))
            if spdx != meta.get("ai.license"):
                page.issue("rights.ai", (spdx, meta.get("ai.license")))
            if link and node.get("license") != link:
                page.issue("rights.book", (spdx, node.get("license")))
            if spdx == "LicenseRef-All-Rights-Reserved" and (
                "license" in node or not node.get("copyrightNotice")
            ):
                page.issue("rights.reserved")
        if kind in ("ScholarlyArticle", "NewsArticle"):
            if not node.get("image") or node["image"] != meta.get("og:image"):
                page.issue("jsonld.article-image")
            if not node.get("headline") or not node.get("author"):
                page.issue("jsonld.byline")
            if node.get("license") != CC0:
                page.issue("rights.article")
        if kind == "Article" and path.startswith("/sources/"):
            if not tree.css_first(f'.record h1[lang="{expected_lang}"]'):
                page.issue("source.language", expected_lang)
            subject = node.get("about")
            if not isinstance(subject, dict) or subject.get("identifier") != path.split("/")[2]:
                page.issue("source.identifier")
        if kind == "Dataset":
            audit_dataset(page, tree, node, meta, url, path)
        if kind == "BreadcrumbList":
            rows = node.get("itemListElement", [])
            if (
                not isinstance(rows, list)
                or len(rows) < 2
                or any(
                    not isinstance(row, dict)
                    or not row.get("name")
                    or row.get("position") != i
                    or (i < len(rows) and not row.get("item"))
                    for i, row in enumerate(rows, 1)
                )
            ):
                page.issue("jsonld.breadcrumbs")
            else:
                audit_trail(page, tree, rows, lang)
        if "speakable" in node:
            entry = node["speakable"]
            selectors = entry.get("cssSelector") if isinstance(entry, dict) else None
            try:
                target = (
                    isinstance(selectors, list)
                    and selectors
                    and tree.css_first(", ".join(selectors))
                )
            except (TypeError, ValueError):
                target = None
            if not target:
                page.issue("speakable.target")
    for identifier in sorted(references - identifiers):
        page.issue("jsonld.reference", identifier)
    if not types.intersection(("WebPage", "CollectionPage", "FAQPage")):
        page.issue("jsonld.webpage")
    expected = required_entity(path)
    if expected:
        if expected not in types:
            page.issue("jsonld.entity", expected)
        if meta.get("ai.content_type") != expected:
            page.issue("ai.type", expected)
    if path not in ("/", "/404.html") and "BreadcrumbList" not in types:
        page.issue("jsonld.no-breadcrumbs")


API = "https://api.wheelofheaven.world/v1"


def expected_api(route: str, available: dict) -> str | None:
    """The remote corpus has shared source IDs and its own book coverage."""
    lang, path = locale(route)
    if route in ("/", "/about/", "/method/", "/sources/"):
        return {"/about/": "/context/", "/method/": "/context/method/"}.get(route, route)
    if route.startswith("/sources/tradition/"):
        return route.replace("/sources/tradition/", "/sources/traditions/")
    if path == "/library/":
        return route
    if book := re.fullmatch(r"/library/([^/]+)/", path):
        if lang in available["books"].get(book[1], ()):
            return route.replace("/library/", "/library/books/")
    if record := re.fullmatch(r"/sources/([^/]+)/", path):
        if record[1] in available["sources"]:
            return path
    if path == "/timeline/chronology/" and lang != DEFAULT:
        return None
    if path.split("/")[1] in ("wiki", "timeline", "articles", "news"):
        return route
    return None


@lru_cache(maxsize=6000)
def api_language(file: Path) -> str:
    doc = json.loads(file.read_bytes())
    if not isinstance(doc, dict) or doc.get("apiVersion") != "v1" or not doc.get("kind"):
        raise ValueError("missing API envelope")
    return doc["metadata"]["language"]


def audit_twin(page, available, public, stats, errors):
    path = expected_api(page.route, available)
    expected = API + path if path else None
    if page.twin != expected:
        errors["api.alternate"].append([page.route, page.twin, expected])
        return
    if not path:
        return
    stats["api_alternates"] += 1
    if public:
        file = public / "v1" / path.strip("/") / "index.html"
        try:
            lang = api_language(file)
        except (KeyError, TypeError, ValueError, OSError) as exc:
            errors["api.record"].append([page.route, path, str(exc)])
        else:
            if lang != locale(path)[0]:
                errors["api.language"].append([page.route, path, lang])
            stats["api_verified"] += 1


def audit_share_image(page, meta, lang):
    image = meta.get("og:image", "")
    if image != meta.get("twitter:image"):
        page.issue("social.image")
    if meta.get("og:image:alt") != meta.get("twitter:image:alt"):
        page.issue("social.image-alt")
    if meta.get("twitter:card") != "summary_large_image":
        page.issue("social.card")
    if image.startswith(CDN + "og/"):
        if not image.startswith(f"{CDN}og/{lang}/"):
            page.issue("social.image-language", image)
    elif not urlsplit(image).path.startswith("/images/publishing/"):
        # Editors may supply additional artwork with its own format and size.
        return
    size = tuple(meta.get("og:image:" + key) for key in ("width", "height", "type"))
    if size != ("1200", "630", "image/jpeg"):
        page.issue("social.image-format", size)


def audit_head(page, tree, origin, lang, path):
    url = origin + page.route
    title = tree.head.css("title")
    if len(title) != 1 or not title[0].text(strip=True):
        page.issue("title", len(title))
    else:
        page.title = title[0].text(strip=True)
    twins = tree.head.css('link[rel="alternate"][type="application/json"]')
    if len(twins) > 1:
        page.issue("api.duplicate", len(twins))
    if twins:
        page.twin = twins[0].attrs.get("href") or ""
    canonical = [e.attrs.get("href") for e in tree.head.css('link[rel="canonical"]')]
    if canonical != [url]:
        page.issue("canonical", canonical)
    meta = {}
    for node in tree.head.css("meta"):
        key = node.attrs.get("name") or node.attrs.get("property")
        if key in REQUIRED_META and key in meta:
            page.issue("meta.duplicate", key)
        if key:
            meta[key] = node.attrs.get("content") or ""
    for key in REQUIRED_META:
        if not meta.get(key, "").strip():
            page.issue("meta.missing", key)
    page.description = meta.get("description", "")
    for key in ("description", "og:description", "twitter:description", "ai.summary"):
        if re.search(r"</?[A-Za-z][^>]*>", meta.get(key, "")):
            page.issue("meta.markup", key)
    if meta.get("og:url") != url or meta.get("twitter:url") != url:
        page.issue("social.url")
    audit_share_image(page, meta, lang)
    if meta.get("ai.language") != lang or tree.root.attrs.get("lang") != lang:
        page.issue("language")
    if tree.root.attrs.get("dir", "ltr") != ("rtl" if lang == "he" else "ltr"):
        page.issue("writing-direction")
    prefix = "" if lang == DEFAULT else "/" + lang
    manifests = [e.attrs.get("href") for e in tree.head.css('link[rel="manifest"]')]
    if manifests != [origin + prefix + "/site.webmanifest"]:
        page.issue("pwa.link", manifests)
    for link in tree.head.css("link[hreflang]"):
        loc = link.attrs.get("hreflang") or ""
        if loc in page.alternates:
            page.issue("hreflang.duplicate", loc)
        page.alternates[loc] = link.attrs.get("href")
    robots = set(re.split("[, ]+", meta.get("robots", "").lower()))
    page.indexable = "noindex" not in robots
    hard = path in ("/404.html", "/offline/") or bool(
        re.fullmatch(r"/sources/(?!tradition/)[^/]+/", path)
    )
    soft = (
        CONFIG["extra"]["noindex_translations"] and lang not in CONFIG["extra"]["index_languages"]
    )
    if page.indexable != (not hard and not soft) or hard != ("nofollow" in robots):
        page.issue("robots.policy", meta.get("robots", ""))
    if meta.get("ai.indexable") != str(page.indexable).lower():
        page.issue("ai.indexability")
    if meta.get("ai.crawlable") != "true":
        page.issue("ai.crawlability")
    for key in ("googlebot", "bingbot"):
        policies = set(re.split("[, ]+", meta.get(key, "").lower()))
        if (policies & {"index", "noindex", "follow", "nofollow"}) != (
            robots & {"index", "noindex", "follow", "nofollow"}
        ):
            page.issue("robots.agent", key)
    page.assets.update(meta[key] for key in ("og:image", "twitter:image") if meta.get(key))
    audit_schema(page, tree, url, lang, path, meta)


@cache
def audio_editions():
    books = json.loads((ROOT / "data/audioplays.json").read_bytes())["books"]
    return {f"{'' if code == DEFAULT else '/' + code}/library/{book['slug']}/": (code, book["slug"])
            for book in books for code in book["languages"]}


def audit_audio(page, tree, recordings):
    """An edition ships the player and chapter links exactly when recorded."""
    recording = recordings.get(page.route)
    for selector in ('script[src*="/js/dist/audio.bundle.js"]', 'link[rel=stylesheet][href*="/audio.css"]',
                     '#audioPlayer', '.library-book__title-listen', '#listenTrigger', '#chapter-audio'):
        if len(tree.css(selector)) != int(bool(recording)):
            page.issue("audio.controls", selector)
    if not recording:
        return
    code, slug = recording
    chapters = [chapter.attrs["id"].removeprefix("chapter-") for chapter in tree.css(".library-book__chapter[id]")]
    files = [link.attrs.get("href") for link in tree.css("#chapter-audio a")]
    if not chapters or files != [f"{AUDIO}{code}/{slug}/c{number}.opus" for number in chapters]:
        page.issue("audio.chapters", slug)
    page.counts["audio_editions"] += 1


def audit_book_glossary(page, tree, lang):
    """Every linked editorial term should open in the current edition."""
    glossary = tree.css_first('details#translation-glossary')
    if not glossary:
        page.issue("glossary.missing")
        return
    terms = {entry.attrs["id"] for entry in glossary.css("dl > div[id]")}
    references = {a.attrs["href"][1:] for a in tree.css('.library-book__note--official a[href^="#"]')}
    for term in sorted(terms ^ references):
        page.issue("glossary.term", term)
    if not terms or not glossary.css_first('dl[lang="en"][dir="ltr"]'):
        page.issue("glossary.text")
    marker = glossary.css_first('summary [lang="en"]')
    if bool(marker and marker.text(strip=True) == "EN") != (lang != DEFAULT):
        page.issue("glossary.marker")
    if lang == DEFAULT:
        page.counts["glossary_terms"] += len(terms)
    page.counts["glossary_editions"] += 1


def audit_book_controls(page, tree):
    """A reader may link to a labeled English record without an alternate."""
    if not tree.css_first("main .library-book"):
        return
    lang, path = locale(page.route)
    if path == "/library/genesis-woh/":
        audit_book_glossary(page, tree, lang)
    expected = page.twin or API + path.replace("/library/", "/library/books/")
    language = lang if page.twin else DEFAULT
    button = tree.css_first(".library-book__agent-buttons [data-book-json]")
    link = tree.css_first(".library-book__agent-buttons a")
    if not button or not link:
        page.issue("book.record-missing")
        return
    if button.attrs.get("data-book-json") != expected or link.attrs.get("href") != expected:
        page.issue("book.record-url", expected)
    if button.attrs.get("data-book-lang") != language or link.attrs.get("hreflang") != language:
        page.issue("book.record-language", language)
    marker = tree.css_first('#book-record-label [lang="en"]')
    if bool(marker and marker.text(strip=True) == "EN") != (language != lang):
        page.issue("book.record-marker")
    page.counts["book_records"] += 1
    if lang != language:
        page.counts["book_records_english"] += 1


MARKDOWN_ROOT = "https://raw.githubusercontent.com/wheelofheaven/data-content/main/"
CONTENT_REPO = "https://github.com/wheelofheaven/data-content/"


def audit_markdown(page, tree):
    """The copy control, fallback, edit link and history must agree with the article."""
    if not tree.css_first("main [data-reading]"):
        return
    button = tree.css_first('.reading__source [data-action="copy-md"]')
    url = button.attrs.get("data-md-url", "") if button else ""
    rel = unquote(url.removeprefix(MARKDOWN_ROOT))
    if not (url.startswith(MARKDOWN_ROOT) and rel.endswith(".md") and
            not Path(rel).is_absolute() and ".." not in Path(rel).parts):
        page.issue("markdown.address", url)
        return
    src = ROOT / "content" / rel
    if not src.is_file():
        page.issue("markdown.missing", rel)
        return
    key, lang = canonical_path(src)
    edition, local = locale(page.route)
    if (key, lang) != (local.strip("/"), edition):
        page.issue("markdown.edition", rel)
    links = {a.attrs.get("href") for a in tree.css(".reading__maintenance a")}
    for target in (url, CONTENT_REPO + "commits/main/" + rel, CONTENT_REPO + "edit/main/" + rel):
        if target not in links:
            page.issue("markdown.link", target)
    page.counts["markdown_controls"] += 1


def audit_text_tags(page, tree):
    """Check hidden interlinear lines as well as the visible book title."""
    # The library has three-letter catalogue codes for several languages
    # with two-letter BCP 47 primary subtags. Preserve script suffixes.
    aliases = {"pli": "pi", "ave": "ae", "lat": "la"}
    for element in tree.css('[lang|=pli],[lang|=ave],[lang|=lat]'):
        tag = element.attrs.get("lang")
        base, sep, script = tag.partition("-")
        page.issue("language.tag", f"{tag} should be {aliases[base]}{sep}{script}")


@lru_cache(maxsize=1)
def publication_editions():
    return json.loads((ROOT / "data/translations.json").read_bytes())["paths"]


def audit_edition_links(page, tree, lang, origin, paths):
    """An internal reading link stays in the current edition if possible.

    A language switch, a named edition, a download or a formal external
    citation can deliberately target a different address. Leave the site's
    root URL in press materials intact as well.
    """
    tip = tree.css_first("#glossaryTooltip")
    if tip is not None:
        if not tree.css_first("main #glossaryTooltip[role=tooltip][hidden]"):
            page.issue("preview.landmark")
        files = {"data-index": lang}
        if lang != DEFAULT:
            files["data-english"] = DEFAULT
        for field, code in files.items():
            asset = tip.attrs.get(field) or ""
            if local(asset, origin) != (f"/data/wiki-previews/{code}.json", ""):
                page.issue("preview.edition", field)
            else:
                page.assets.add(asset)
    for link in tree.css("main a[href]:not([download])"):
        href = link.attrs["href"]
        if not href.startswith(("/", "https://", "http://")):
            continue
        if "external" in (link.attrs.get("rel") or "").split():
            continue
        target = local(href, origin)
        if not target or target[0] == "/":
            continue
        code, path = locale(target[0])
        declared = link.attrs.get("hreflang")
        if declared:
            if code != declared and declared in LOCALES | {DEFAULT}:
                page.issue("edition.hreflang", href)
            continue
        if lang == DEFAULT:
            continue
        if lang in paths.get(path.strip("/"), ()):
            if code == DEFAULT:
                page.issue("edition.link", href)
            elif code == lang:
                page.counts["edition_links"] += 1


def audit_body(page, tree):
    audit_text_tags(page, tree)
    audit_markdown(page, tree)
    audit_book_controls(page, tree)
    audit_audio(page, tree, audio_editions())
    ids = Counter(n.attrs.get("id") for n in tree.css("[id]"))
    page.ids = set(ids)
    for name, n in ids.items():
        if not name or n > 1:
            page.issue("duplicate-id" if name else "empty-id", name)
    for e in tree.css(",".join(f"[{name}]" for name in LABELS)):
        for name in LABELS:
            for target in (e.attrs.get(name) or "").split():
                if target not in ids:
                    page.issue("aria.target", f"{name}={target}")
    if len(tree.css("main")) != 1:
        page.issue("landmark.main")
    if not tree.css_first('a[href="#main-content"]') or "main-content" not in ids:
        page.issue("skip-link")
    if len(tree.css("h1")) != 1 or not tree.css_first("main h1"):
        page.issue("heading.h1")
    prev = 0
    for h in tree.css(HEADINGS):
        level = int(h.tag[1])
        if not h.text(strip=True) and not h.attrs.get("aria-label"):
            page.issue("heading.empty", h.attrs.get("class", h.tag))
        if level > prev + 1:
            page.issue("heading.level", f"h{prev} to h{level} {h.text(strip=True)[:50]}")
        prev = level
    for control in tree.css("input:not([type=hidden]), textarea, select"):
        if not any(control.attrs.get(k) for k in ("aria-label", "aria-labelledby", "title")):
            label = control.attrs.get("id")
            if not (
                (label and tree.css_first(f'label[for="{label}"]'))
                or (control.parent and control.parent.tag == "label")
            ):
                page.issue("field.name", label or control.attrs.get("name") or control.tag)
    for image in tree.css("img:not([alt])"):
        page.issue("image.alt", image.attrs.get("src", "")[:100])
    for node in tree.css("a[href],button"):
        if not any(node.attrs.get(s) for s in ("aria-label", "aria-labelledby", "title")) and (
            "hidden" not in node.attrs
            and node.attrs.get("aria-hidden") != "true"
            and not node.text(strip=True)
            and not node.css_first('img[alt]:not([alt=""])')
        ):
            page.issue("control.name", node.attrs.get("class") or node.tag)
    for anchor in tree.css('.wiki__content a[rel="external"]'):
        if anchor.text(strip=True).startswith(("http://", "https://")):
            page.issue("citation.link-text", anchor.attrs.get("href"))
    for node in tree.css(LINK_SELECTOR):
        for attr in ("href", "src", "poster", "action", "data-film"):
            value = node.attrs.get(attr)
            if not value:
                continue
            if attr == "href" and node.tag == "a":
                if node.attrs.get("data-skip-target") and "hidden" in node.attrs:
                    # The hidden TOC jump gets its actual href when enabled by JS.
                    continue
                page.links.add(value)
            elif (
                node.tag != "link"
                or node.attrs.get("rel") not in ("preconnect", "dns-prefetch", "canonical")
                and "hreflang" not in node.attrs
            ):
                page.assets.add(value)
        srcset = node.attrs.get("srcset")
        if srcset and not srcset.startswith("data:"):
            page.assets.update(v.strip().split()[0] for v in srcset.split(",") if v.strip())


def audit_letters(page, tree, *, wiki):
    """Compare the jump targets and the encyclopedia order without JavaScript."""
    jumps = [(link.text(strip=True), link.attrs.get("href")) for link in tree.css(".m-letters a")]
    headings = []
    page.wiki_order = []
    selector = "#wiki-groups .lexicon__group" if wiki else "#index-results .directory__list"
    for group in tree.css(selector):
        h = group.css_first("h2" if wiki else "h3")
        initial = h.text(strip=True) if h else ""
        headings.append((initial, "#" + (group.attrs.get("id") or "")))
        for link in group.css("a.wiki-section__link" if wiki else 'a[data-kind="wiki"]'):
            path = urlsplit(link.attrs.get("href") or "").path
            if locale(path)[1] != "/wiki/":
                page.wiki_order.append((initial, path))
    if not headings or jumps != headings:
        page.issue("alphabet.jumps", (len(jumps), len(headings)))
    if wiki:
        page.counts["wiki_entries"] += len(page.wiki_order)


def inspect_job(job):
    file, route, origin = job
    page = Page(route)
    lang, path = locale(route)
    src = file.read_bytes()
    if path == "/search-index/":
        page.kind = "search"
        try:
            data = json.loads(src)
            if data["lang"] != lang:
                page.issue("search.language")
            rows = [row for row in data["pages"] if row is not None]
            if not rows:
                page.issue("search.empty")
            records = set()
            for row in rows:
                target = row["u"]
                if not isinstance(target, str) or not target.startswith("/"):
                    page.issue("search.target", target)
                    continue
                if target in records:
                    page.issue("search.duplicate", target)
                records.add(target)
                if row.get("bLang"):
                    if row["bLang"] != "en" or not row.get("b"):
                        page.issue("translation.search-language", target)
                    page.english_bodies.add(target)
                if not isinstance(row["t"], str) or not row["t"].strip():
                    page.issue("search.title", target)
                page.assets.add(target)
                for heading, fragment in row.get("h", []):
                    if not heading or not fragment:
                        page.issue("search.heading", [target, heading, fragment])
                    else:
                        page.assets.add(f"{target}#{fragment}")
                page.counts["search_headings"] += len(row.get("h", []))
            page.counts["search_rows"] = len(rows)
        except (ValueError, TypeError, KeyError) as exc:
            page.issue("search.invalid", exc)
        return page
    tree = LexborHTMLParser(src)
    if refresh := tree.css_first('meta[http-equiv="refresh" i]'):
        page.kind = "redirect"
        page.links.update(n.attrs.get("href") or "" for n in tree.css("a[href]"))
        target = re.split(r"\burl\s*=\s*", refresh.attrs.get("content") or "", flags=re.I)
        if len(target) != 2 or target[1] not in page.links:
            page.issue("redirect.target")
        for link in page.links:
            destination = local(urljoin(origin + route, link), origin)
            if destination and destination[0] == route:
                page.issue("redirect.loop", link)
        return page
    if not tree.root or not tree.head:
        page.issue("html.invalid")
        return page
    audit_head(page, tree, origin, lang, path)
    audit_body(page, tree)
    audit_edition_links(page, tree, lang, origin, publication_editions())
    if path == "/read/":
        if not tree.css_first("#index"):
            page.issue("directory.index")
        page.directory = []
        audit_letters(page, tree, wiki=False)
        for item in tree.css(".directory__list a[data-kind]"):
            target = item.attrs.get("href") or ""
            if not item.text(strip=True) or not item.attrs.get("data-kind"):
                page.issue("directory.label", target)
            page.directory.append((target, item.attrs.get("hreflang") or ""))
            if item.css_first('[data-body-lang="en"]'):
                page.english_bodies.add(urlsplit(target).path)
    elif path == "/wiki/":
        audit_letters(page, tree, wiki=True)
        for item in tree.css('#wiki-groups a.wiki-section__link'):
            if item.css_first('[data-body-lang="en"]'):
                page.english_bodies.add(urlsplit(item.attrs.get("href") or "").path)
    return page


@lru_cache(maxsize=200_000)
def local(url: str, origin: str) -> tuple[str, str] | None:
    parts = urlsplit(url)
    if parts.scheme and parts.scheme not in ("http", "https"):
        return None
    if parts.netloc and parts.netloc not in (urlsplit(BASE).netloc, urlsplit(origin).netloc):
        return None
    path = re.sub(r"/index[.]html$", "/", unquote(parts.path)) or "/"
    return path, unquote(parts.fragment).partition(":~:text=")[0]


def redirects(path: Path):
    """Collect the project's static rules, named parameters and end splats."""
    if not path.is_file():
        return []
    rules = []
    for line in path.read_text(encoding="utf-8").splitlines():
        bits = line.strip().split()
        if len(bits) < 2 or bits[0].startswith("#"):
            continue
        source, dest = bits[:2]
        parts = []
        for part in source.split("/"):
            if part == "*":
                parts.append("(?P<splat>.*)")
            elif part.startswith(":"):
                parts.append(f"(?P<{part[1:]}>[^/]+)")
            else:
                parts.append(re.escape(part))
        rules.append((re.compile("/".join(parts)), dest))
    return rules


def route_set(root: Path):
    return {
        "/" + file.relative_to(root).as_posix(): file for file in root.rglob("*") if file.is_file()
    }


def distances(graph, lang=None):
    """Walk all anchors from home, or only anchors within a language edition."""
    start = f"/{lang}/" if lang and lang != DEFAULT else "/"
    result = {start: 0}
    queue = deque(result)
    while queue:
        key = queue.popleft()
        for node in graph.get(key, ()):
            if node not in result and (lang is None or locale(node)[0] == lang):
                result[node] = result[key] + 1
                queue.append(node)
    return result


def manifest_routes(manifest):
    """Check the output against a separate inventory, including missing families."""
    for path, locales in manifest["paths"].items():
        suffix = "" if path == "_root" else path + "/"
        for lang in locales:
            prefix = "/" if lang == DEFAULT else f"/{lang}/"
            yield prefix + suffix


def preferred_routes(paths, lang):
    """One address for each title. A missing edition falls back to English."""
    for key, languages in paths.items():
        chosen = lang if lang in languages else DEFAULT
        prefix = "/" if chosen == DEFAULT else f"/{chosen}/"
        yield prefix + ("" if key == "_root" else key + "/")


def audit_directory(page, origin, paths, stats, errors):
    lang, _ = locale(page.route)
    expected = {origin + route for route in preferred_routes(paths, lang)}
    seen = Counter()
    for href, declared in page.directory:
        address = urljoin(origin + page.route, href)
        seen[address] += 1
        actual, _ = locale(urlsplit(address).path)
        if actual != lang:
            stats["directory_english_fallbacks"] += 1
        if declared != actual and (declared or actual != lang):
            errors["directory.hreflang"].append([page.route, href, declared])
    for address in sorted(expected - seen.keys()):
        errors["directory.missing"].append([page.route, address])
    for address in sorted(seen.keys() - expected):
        errors["directory.unexpected"].append([page.route, address])
    for address, n in seen.items():
        if n != 1:
            errors["directory.duplicate"].append([page.route, address, n])
    stats["directory_entries"] += len(page.directory)


def audit_search(search, paths, stats, errors):
    """English supplies untranslated pages and the shared bibliography.

    Model search.js recordsFor and resultUrl separately from the A–Z.
    The offline utility is the sole intentional exclusion. FAQ questions
    and indexed headings are already checked as individual fragment links.
    """
    catalog = ROOT / "data/sources.json"
    sources = set()
    if catalog.is_file():
        for row in json.loads(catalog.read_bytes())["sources"]:
            route = "/sources/" + row["id"] + "/"
            if route in sources:
                errors["source.duplicate"].append([route, ""])
            sources.add(route)
    generated = {
        "/" + key + "/" for key in paths if re.fullmatch("sources/(?!tradition$)[^/]+", key)
    }
    for route in sorted(generated ^ sources):
        errors["source.catalogue"].append([route, ""])
    stats["source_ids"] = len(sources)
    for lang in paths["_root"]:
        prefix = "/" if lang == DEFAULT else f"/{lang}/"
        route = prefix + "search-index/"
        if lang not in search:
            errors["search.index"].append([route, ""])
            continue
        own = search[lang]
        translated = {locale(url)[1] for url in own}
        merged = own.copy()
        for link in search.get(DEFAULT, set()) - translated:
            merged.add(prefix + link[1:] if link in sources else link)
        expected = {url for url in preferred_routes(paths, lang) if locale(url)[1] != "/offline/"}
        stats["search_effective_pages"] += len(merged)
        for target in sorted(expected - merged):
            errors["search.unlisted"].append([route, target])
        for target in sorted(merged - expected):
            errors["search.unexpected"].append([route, target])


def app_links(obj):
    """Installed app entry points, shortcuts, icons and handlers."""
    if isinstance(obj, list):
        for item in obj:
            yield from app_links(item)
    elif isinstance(obj, dict):
        for key, value in obj.items():
            if key in ("start_url", "url", "action", "src") and isinstance(value, str):
                # share_target.params maps parameter names, not addresses.
                if value.startswith(("/", "http://", "https://", "./")):
                    yield value
            elif key != "params":
                yield from app_links(value)


def audit_wiki_previews(root, paths, stats, errors):
    """Require the same set of wiki articles in previews and the edition menu."""
    for lang in sorted(LOCALES | {DEFAULT}):
        filename = f"data/wiki-previews/{lang}.json"
        try:
            data = json.loads((root / filename).read_bytes())
            if not isinstance(data, dict):
                raise ValueError("The preview index must be an object")
        except (OSError, ValueError) as exc:
            errors["preview.index"].append([filename, str(exc)])
            continue
        expected = {path for path, editions in paths.items() if path.startswith("wiki/") and lang in editions}
        for path in sorted(data.keys() ^ expected):
            errors["preview.coverage"].append([filename, path])
        limit = 101 if lang in {"ja", "zh", "zh-Hant"} else 211
        for path, pair in data.items():
            if (not isinstance(pair, list) or len(pair) != 2
                    or not all(isinstance(item, str) and item.strip() for item in pair)
                    or len(pair[1]) > limit or re.search(r"<[^>]+>", pair[1])):
                errors["preview.text"].append([filename, path])
            else:
                stats["wiki_previews"] += 1


def audit_discovery(root, origin, routes, follow, errors):
    """Check navigation advertised outside of the page tree, never fetch it."""
    try:
        robots = RobotFileParser()
        robots.parse((root / "robots.txt").read_text(encoding="utf-8").splitlines())
        maps = robots.site_maps() or []
        if not any(base + "/sitemap.xml" in maps for base in (BASE, origin)):
            errors["robots.sitemap"].append(["/robots.txt", maps])
        for route in routes:
            if not robots.can_fetch("*", origin + route):
                errors["robots.blocked"].append([route, ""])
    except OSError as exc:
        errors["robots.invalid"].append(["/robots.txt", str(exc)])
    for lang in (DEFAULT, *sorted(LOCALES)):
        prefix = "" if lang == DEFAULT else "/" + lang
        route = prefix + "/site.webmanifest"
        try:
            data = json.loads((root / route.lstrip("/")).read_bytes())
            expected = {"lang": lang, "start_url": prefix + "/", "scope": "/", "id": "/",
                        "dir": "rtl" if lang == "he" else "ltr"}
            for field, value in expected.items():
                if data.get(field) != value:
                    errors["pwa.locale"].append([route, field])
            shortcuts = {item.get("url") for item in data.get("shortcuts", []) if item.get("name")}
            if shortcuts != {prefix + path for path in ("/library/", "/wiki/", "/articles/", "/start/")}:
                errors["pwa.shortcuts"].append([route, sorted(map(str, shortcuts))])
            for target in sorted(set(app_links(data))):
                follow(route, "pwa", target)
        except (OSError, ValueError) as exc:
            errors["pwa.invalid"].append([route, str(exc)])
    for name in ("llms.txt", "llms-full.txt"):
        try:
            body = (root / name).read_text(encoding="utf-8")
            if not body.strip():
                errors["llms.empty"].append(["/" + name, ""])
            for target in sorted(set(re.findall(r"\]\(([^\s)]+)\)", body))):
                follow("/" + name, "llms", target)
        except OSError as exc:
            errors["llms.invalid"].append(["/" + name, str(exc)])


def audit_feed(file, dest, origin, routes, errors, stats):
    """Advertised feeds must contain unique, dated stories in their own edition."""
    try:
        root = ET.parse(file).getroot()
    except (OSError, ET.ParseError) as exc:
        errors["feed.invalid"].append([dest, str(exc)])
        return
    xml_lang = "{http://www.w3.org/XML/1998/namespace}lang"
    lang, path = locale(dest)
    atom = dest.endswith("/atom.xml")
    channel = root if atom else root.find("channel")
    if channel is None:
        errors["feed.channel"].append([dest])
        return
    if (channel.get(xml_lang) if atom else channel.findtext("language")) != lang:
        errors["feed.language"].append([dest])
    link = channel.find("{*}link[@rel='self']")
    if link is None or link.get("href") != origin + dest:
        errors["feed.self"].append([dest])
    entries = channel.findall("{*}entry" if atom else "item")
    if not entries:
        errors["feed.empty"].append([dest])
    section = path.rsplit("/", 1)[0] + "/"
    seen = set()
    for entry in entries:
        url = entry.findtext("{*}id" if atom else "link") or ""
        target = urlsplit(url).path
        code, key = locale(target)
        if atom and entry.get(xml_lang, lang) != lang:
            errors["feed.entry-language"].append([dest, url])
        if url != origin + target or target not in routes or code != lang or not key.startswith(section):
            errors["feed.target"].append([dest, url])
        if url in seen:
            errors["feed.duplicate"].append([dest, url])
        seen.add(url)
        body = (entry.findtext("{*}content") or entry.findtext("{*}summary")) if atom else entry.findtext("description")
        if not all(x and x.strip() for x in (
            entry.findtext("{*}title"), body,
            entry.findtext("{*}author/{*}name" if atom else "{*}creator"),
            entry.findtext("{*}updated" if atom else "pubDate"),
        )):
            errors["feed.story"].append([dest, url])
        stats["feed_entries"] += 1


def audit_companion(root, route, follow, stats, errors):
    """Check each destination built by the page finder, including folded notes."""
    tree = LexborHTMLParser((root / route.strip("/") / "index.html").read_bytes())
    form = tree.css_first("#page-form[data-index]")
    field = tree.css_first("#folio[max]")
    if form is None or field is None:
        errors["companion.form"].append([route])
        return
    url = form.attrs["data-index"]
    follow(route, "asset", url)
    try:
        path = (root / urlsplit(url).path.lstrip("/")).resolve()
        if not path.is_relative_to((root / "data/publishing").resolve()):
            raise ValueError("Unexpected companion index path")
        index = json.loads(path.read_bytes())
        pages = Counter()
        calls, notes = Counter(), Counter()
        for i, chapter in enumerate(index["chapters"]):
            base = "/timeline/" + chapter["slug"] + "/"
            pages.update(range(chapter["first"], chapter["last"] + 1))
            for _, anchor, _, _ in chapter["sections"]:
                follow(route, "companion", base + "#" + anchor)
                stats["print_sections"] += 1
            for refs in chapter["sources"].values():
                for _, href in refs:
                    follow(route, "companion", href)
                    stats["print_sources"] += 1
            for refs in chapter["notes"].values():
                for printed, online in refs:
                    calls[i, printed, online] += 1
                    follow(route, "companion", base + "#fn-" + str(online))
        for page, refs in index["endnotes"].items():
            pages[int(page)] += 1
            for i, printed, online in refs:
                notes[i, printed, online] += 1
                follow(route, "companion", "/timeline/" + index["chapters"][i]["slug"] + "/#notes")
        for part in index["backMatter"]:
            pages.update(range(part["first"], part["last"] + 1))
            follow(route, "companion", part["href"])
        if calls != notes:
            errors["companion.notes"].append([route, sum(calls.values()), sum(notes.values())])
        expected = Counter(range(1, int(field.attrs["max"]) + 1))
        if pages != expected:
            errors["companion.pages"].append([route, sorted(expected - pages), sorted(pages - expected)])
        stats["print_pages"] += len(pages)
        stats["print_notes"] += sum(notes.values())
    except (OSError, ValueError, KeyError, IndexError, TypeError) as exc:
        errors["companion.index"].append([route, str(exc)])


def audit(
    root: Path, origin: str, jobs: int, assets: set[str] | None = None, api: Path | None = None
) -> dict:
    manifest = json.loads((ROOT / "data/translations.json").read_bytes())
    availability = (
        api_inventory(api, sorted(LOCALES | {DEFAULT}))
        if api
        else json.loads(API_INVENTORY.read_bytes())
    )
    search = {}
    files = route_set(root)
    routes = {
        re.sub(r"/index[.]html$", "/", path): file
        for path, file in files.items()
        if path.endswith(".html")
    }
    rules = redirects(root / "_redirects")
    nodes = set()
    if (root / "graph/graph.json").exists():
        nodes = {n["id"] for n in json.loads((root / "graph/graph.json").read_bytes())["nodes"]}
    errors = defaultdict(list)
    checks = defaultdict(list)
    stats = Counter()
    graph = defaultdict(set)
    targets = {}
    families = defaultdict(dict)
    alternates = {}
    by_language = Counter()
    readings = defaultdict(Counter)
    fragments = defaultdict(set)
    indexed = set()
    feed_links = set()
    english_bodies = defaultdict(set)
    wiki_order = defaultdict(dict)
    by_title = defaultdict(list)
    by_description = defaultdict(list)

    @cache
    def resolve(path):
        seen = set()
        while path not in seen:
            if path in files or path in routes:
                return path
            if path + "/" in routes:
                return path + "/"
            seen.add(path)
            for regex, dest in rules:
                match = regex.fullmatch(path)
                if match:
                    if dest.startswith(("https://", "http://")):
                        return dest
                    for k, v in match.groupdict().items():
                        dest = dest.replace(":" + k, v)
                    path = urlsplit(dest).path
                    break
            else:
                break
        return None

    def follow(route, kind, raw_url):
        if not raw_url:
            return
        if assets is not None and raw_url.startswith((CDN, AUDIO, VIDEO)):
            media = "audio" if raw_url.startswith(AUDIO) else "image"
            if raw_url.startswith(VIDEO) and urlsplit(raw_url).path.endswith((".mp4", ".webm")):
                media = "video"
            stats[f"cdn_{media}_targets"] += 1
            if unquote(urlsplit(raw_url).path.lstrip("/")) not in assets:
                errors["cdn.missing"].append([route, raw_url])
            return
        url = raw_url if raw_url.startswith(("http:", "https:", "//")) else urljoin(route, raw_url)
        parsed = local(url, origin)
        if parsed is None:
            return
        path, frag = parsed
        dest = resolve(path)
        stats[kind + "_targets"] += 1
        if dest is None:
            errors[kind + ".missing"].append([route, raw_url])
            return
        if dest != path:
            stats["rewritten"] += 1
        if dest.endswith(("/atom.xml", "/rss.xml")):
            feed_links.add(dest)
        if dest in routes:
            if kind == "href":
                graph[route].add(dest)
            if frag and kind in ("href", "search", "llms", "pwa", "companion") and frag.lower() != "top":
                fragments[dest, frag].add(route)

    items = ((f, r, origin) for r, f in sorted(routes.items()))
    with Pool(jobs) as pool:
        for page in pool.imap(inspect_job, items, chunksize=12):
            route = page.route
            stats[page.kind] += 1
            stats.update(page.counts)
            if page.reading:
                readings[locale(route)[0]][page.reading] += 1
            if page.wiki_order is not None:
                edition, section = locale(route)
                wiki_order[edition][section] = page.wiki_order
            if page.english_bodies:
                path = locale(route)[1]
                source = path if path in ("/read/", "/wiki/", "/search-index/") else "prose"
                english_bodies[source].update(page.english_bodies)
            for code, detail in page.problems:
                group = (
                    checks
                    if code in ("heading.level", "heading.empty", "control.name", "field.name")
                    else errors
                )
                group[code].append([route, detail])
            for kind, values in (
                ("href", page.links),
                ("search" if page.kind == "search" else "asset", page.assets),
                ("schema", page.schema),
            ):
                for v in sorted(values):
                    follow(route, kind, v)
            if page.directory is not None:
                audit_directory(page, origin, manifest["paths"], stats, errors)
            if page.kind == "search":
                search[locale(route)[0]] = {v for v in page.assets if "#" not in v}
            if page.kind != "document":
                continue
            audit_twin(page, availability, api, stats, errors)
            targets[route] = page.ids
            if page.indexable:
                indexed.add(route)
                by_title[page.title].append(route)
                by_description[page.description].append(route)
            if route == "/404.html":
                continue
            lang, path = locale(route)
            by_language[lang] += 1
            families[path][lang] = origin + route
            alternates[route] = page.alternates

    for lang in sorted(by_language):
        order = wiki_order[lang]
        if not order.get("/wiki/") or order.get("/read/") != order.get("/wiki/"):
            errors["alphabet.wiki"].append([lang, {key: len(rows) for key, rows in order.items()}])
    stats["translated_titles_english_text"] = len(english_bodies["prose"])
    for index in ("/read/", "/wiki/", "/search-index/"):
        for route in sorted(english_bodies["prose"] ^ english_bodies[index]):
            errors["translation.index"].append([route, index])
    audit_discovery(root, origin, alternates, follow, errors)
    if "/publishing/wheel-of-heaven/" in routes:
        audit_companion(root, "/publishing/wheel-of-heaven/", follow, stats, errors)
    for name, file in files.items():
        if name.endswith(".css"):
            css = re.sub(r"/\*.*?\*/", "", file.read_text(encoding="utf-8"), flags=re.S)
            # Consume an entire quoted url(), including nested SVG paint servers.
            # Otherwise a data URI's url(%23gradient) appears to be a local file.
            refs = re.findall(r"""url\(\s*(?:"([^"]+)"|'([^']+)'|([^)]*))\s*\)""", css)
            for ref in sorted({(a or b or c).strip() for a, b, c in refs}):
                if ref and not ref.startswith(("data:", "#")):
                    follow(name, "css", ref)
    for kind, values in (("title", by_title), ("description", by_description)):
        for value, paths in values.items():
            if len(paths) > 1:
                checks[f"duplicate.{kind}"].append([value[:150], paths])
    for dest in sorted(feed_links):
        if any(pattern.fullmatch(dest) for pattern, _ in rules):
            errors["feed.redirect"].append([dest])
        audit_feed(files[dest], dest, origin, routes, errors, stats)
    try:
        entries = [n.text for n in ET.parse(root / "sitemap.xml").findall("./{*}url/{*}loc")]
        stats["sitemap"] = len(entries)
        for loc, n in Counter(entries).items():
            if n > 1:
                errors["sitemap.duplicate"].append([loc, n])
        actual = set(entries)
        expected = {origin + r for r in indexed}
        for loc in sorted(expected - actual):
            errors["sitemap.missing"].append([loc, ""])
        for loc in sorted(actual - expected):
            errors["sitemap.excluded"].append([loc, ""])
    except (OSError, ET.ParseError) as exc:
        errors["sitemap.invalid"].append(["/sitemap.xml", str(exc)])

    for missing in sorted(audio_editions().keys() - alternates.keys()):
        errors["audio.missing"].append([missing, ""])
    audit_search(search, manifest["paths"], stats, errors)
    audit_wiki_previews(root, manifest["paths"], stats, errors)
    documented = set(manifest_routes(manifest))
    stats["manifest"] = len(documented)
    for route in sorted(documented - alternates.keys()):
        errors["manifest.missing"].append([route, ""])
    for route in sorted(alternates.keys() - documented):
        errors["manifest.unlisted"].append([route, ""])
    for route, links in alternates.items():
        expected = families[locale(route)[1]].copy()
        if DEFAULT in expected:
            expected["x-default"] = expected[DEFAULT]
        stats["hreflangs"] += len(links)
        if links != expected:
            errors["hreflang"].append(
                [
                    route,
                    sorted(
                        k for k in links.keys() | expected.keys() if links.get(k) != expected.get(k)
                    ),
                ]
            )
    for (dest, frag), origins in sorted(fragments.items()):
        if locale(dest)[1] == "/graph/" and frag.startswith("node=") and frag[5:] in nodes:
            stats["graph_nodes"] += 1
        elif dest in targets and frag not in targets[dest]:
            errors["fragment.missing"].append([dest + "#" + frag, sorted(origins)])
    dist = distances(graph)
    native = {r: d for lang in by_language for r, d in distances(graph, lang).items()}
    for route in sorted((alternates.keys() & dist.keys()) - native.keys()):
        errors["unreachable.in-language"].append([route, locale(route)[0]])
    for route in sorted(alternates.keys() - dist.keys()):
        group = checks if locale(route)[1] == "/offline/" else errors
        group["unreachable"].append([route, ""])
    if sum(sum(c.values()) for c in readings.values()) != stats["book_records"]:
        errors["book.coverage"].append([stats["book_records"], dict(readings)])
    stats["locales"] = len(by_language)
    stats["families"] = len(families)
    stats["indexable"] = len(indexed)
    stats["reachable"] = len(alternates.keys() & dist.keys())
    stats["reachable_in_language"] = len(alternates.keys() & native.keys())
    stats["fragments"] = len(fragments)
    stats["feeds"] = len(feed_links)
    return {
        "stats": dict(sorted(stats.items())),
        "languages": dict(sorted(by_language.items())),
        "readings": dict(sorted(readings.items())),
        "depth": dict(sorted(Counter(dist[r] for r in alternates if r in dist).items())),
        "depth_in_language": dict(
            sorted(Counter(native[r] for r in alternates if r in native).items())
        ),
        "errors": dict(sorted(errors.items())),
        "review": dict(sorted(checks.items())),
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("build", type=Path, help="One complete Zola output directory")
    parser.add_argument("--origin", default=BASE, help="URL prefix used to build this directory")
    parser.add_argument(
        "--assets", type=Path, help="Optional assets checkout or complete Git tree JSON"
    )
    parser.add_argument("--api", type=Path, help="Full API output directory containing v1/")
    parser.add_argument("--jobs", type=int, default=min(3, os.cpu_count() or 1))
    parser.add_argument("--output", type=Path, help="Full JSON findings")
    parser.add_argument("--strict", action="store_true", help="Fail also on manual review items")
    args = parser.parse_args()
    if not (args.build / "index.html").is_file():
        parser.error("Expected index.html at the root of the rendered site")
    if args.jobs < 1:
        parser.error("--jobs must be positive")
    try:
        assets = asset_paths(args.assets) if args.assets else None
    except (OSError, ValueError, KeyError) as error:
        parser.error(str(error))
    try:
        result = audit(args.build, args.origin.rstrip("/"), args.jobs, assets, args.api)
    except (OSError, ValueError, KeyError) as error:
        parser.error(str(error))
    if args.output:
        args.output.write_text(
            json.dumps(result, ensure_ascii=False, indent=2) + "\n", encoding="utf-8"
        )
    for key in ("stats", "languages", "depth", "depth_in_language"):
        print(key, json.dumps(result[key]))
    for key in ("errors", "review"):
        print(key, sum(len(v) for v in result[key].values()))
        for code, examples in result[key].items():
            print(" ", code, len(examples), str(examples[0])[:175])
    return int(bool(result["errors"] or args.strict and result["review"]))


if __name__ == "__main__":
    sys.exit(main())
