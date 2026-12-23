#!/usr/bin/env python3
"""Connections: for every library unit, what points to it.

The reader's connections panel and the /ref/ passage page show, for one unit:

  * cited    pages on this site that quote it (<library> components in
             wiki entries, articles, timeline chapters, dispatches);
  * canon    passages of the Raëlian canon books that cite it
             (data/canon_citations/, built by build_canon_citations.py);
  * note     units of other books whose official note refers to it, and
  * noteref  the units this unit's own note refers to;
  * parallel reviewed or proposed parallels between passages, from the core
             research corpus (core/model/parallels/parallels.json);
  * sheet    source sheets that include it (content/sheets/).

Every unit is keyed by its canonical address, {catalog code}-{chapter}:{n},
the same address /ref/ and the API use (api scripts/build_passages.py).

Writes static/data/connections/{book-slug}.json, one file per book that has
any connection:

    {"version": 1,
     "books": {slug: {"code": ..., "titles": {lang: title}, "langs": [lang]}},   # books named below
     "pages": {path: {"section": ..., "titles": {lang: title}}}, # pages named below
     "at":    {canonicalRefId: [slug, anchor]},                  # units named here
     "refs":  {canonicalRefId: [entry, ...]}}

Run after library, content, canon-citation or parallel changes; commit the
output (Cloudflare Pages runs only zola).

    python3 scripts/build_connections.py [--core ../core]
"""
from __future__ import annotations

import argparse
import json
import re
import tomllib
from collections import defaultdict
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
LIB = ROOT / "data" / "library"
CONTENT = ROOT / "content"
CANON_CIT = ROOT / "data" / "canon_citations"
OUT = ROOT / "static" / "data" / "connections"
LANGS = ["de", "es", "fr", "ja", "ko", "ru", "zh", "zh-Hant", "he"]
SHORTCODE_RE = re.compile(r'\{%-?\s*<library(?P<args>\s(?:[^>"]|"[^"]*")*)>')
ARG_RE = re.compile(r'(\w+)\s*=\s*("([^"]*)"|\{?[\w.-]+)')
SECTION_KIND = {"wiki": "wiki", "articles": "article", "timeline": "timeline", "news": "dispatch",
                "library": "library", "sheets": "sheet", "datasets": "dataset"}

# Citation names in notes → base slugs (the -woh book is tried first).
NOTE_BOOKS = {
    "genesis": "genesis", "gen": "genesis", "exodus": "exodus", "exod": "exodus", "leviticus": "leviticus",
    "numbers": "numbers", "deuteronomy": "deuteronomy", "deut": "deuteronomy", "joshua": "joshua",
    "judges": "judges", "1 samuel": "1-samuel", "2 samuel": "2-samuel", "1 kings": "1-kings",
    "2 kings": "2-kings", "job": "job", "psalm": "psalms", "psalms": "psalms", "ps": "psalms",
    "proverbs": "proverbs", "ecclesiastes": "ecclesiastes", "isaiah": "isaiah", "isa": "isaiah",
    "jeremiah": "jeremiah", "jer": "jeremiah", "ezekiel": "ezekiel", "ezek": "ezekiel",
    "daniel": "daniel", "dan": "daniel", "amos": "amos", "jonah": "jonah", "micah": "micah",
    "zephaniah": "zephaniah", "zechariah": "zechariah", "matthew": "matthew", "matt": "matthew",
    "mark": "mark", "luke": "luke", "john": "john", "acts": "acts", "revelation": "revelation",
    "rev": "revelation", "1 thessalonians": "1-thessalonians", "tobit": "tobit",
    "wisdom": "wisdom-of-solomon", "jubilees": "jubilees", "1 enoch": "book-of-enoch",
}


def unit_address(code: str, stored: str, chapter_n, multi_chapter: bool) -> str:
    """Canonical passage address {catalog code}-{locator}. The locator is the
    stored refId minus the book's prefix (the catalog code, or a shorter one
    such as ISA- in isaiah-woh); a locator without a chapter gets the chapter
    number in books with more than one chapter (hidden-words-woh)."""
    if code and stored.startswith(code + "-"):
        loc = stored[len(code) + 1:]
    else:
        m = re.match(r"^[A-Z][A-Z0-9]*(?:-WOH)?-(.+)$", stored or "")
        loc = m.group(1) if m else (stored or "")
    if ":" not in loc and multi_chapter:
        loc = f"{chapter_n}:{loc}"
    return f"{code}-{loc}"


def unit_anchor(chapter_n, unit: dict) -> str:
    return unit.get("anchor") or f"c{chapter_n}p{unit.get('n')}"


def load(p: Path):
    with p.open(encoding="utf-8") as fh:
        return json.load(fh)


class Library:
    """Units of every book, addressable by canonical refId and by anchor."""

    def __init__(self) -> None:
        cat = load(LIB / "catalog.json")
        self.books = {}          # slug -> {code, titles, langs}
        self.units = {}          # canonical -> (slug, anchor, unit)
        self.by_anchor = {}      # (slug, anchor) -> canonical
        self.by_code = {}        # code -> slug
        self.chapter_units = defaultdict(set)  # (slug, chapter_token) -> {n tokens}
        self.aliases = {}        # absorbed address of a merged quotation -> its unit
        for b in cat["books"]:
            slug, code = b["slug"], b.get("code")
            if not code:
                continue
            meta_p = LIB / slug / "_meta.json"
            chapters = []
            if meta_p.exists():
                meta = load(meta_p)
                for cf in meta.get("chapterFiles", []):
                    p = LIB / slug / cf["file"]
                    if p.exists():
                        chapters.append(load(p))
            elif (LIB / f"{slug}.json").exists():
                meta = load(LIB / f"{slug}.json")
                chapters = meta.get("chapters", [])
            else:
                continue
            if not chapters:
                continue
            # `langs`: the languages that have a page of their own for the book;
            # links from the others go to the English one.
            langs = [d.parent.name for d in sorted(CONTENT.glob("*/library"))
                     if len(d.parent.name) in (2, 7) and ((d / f"{slug}.md").exists() or (d / slug / "_index.md").exists())]
            self.books[slug] = {"code": code, "titles": meta.get("titles") or {"en": b.get("title", slug)}, "langs": langs}
            self.by_code[code] = slug
            for ch in chapters:
                units = ch.get("paragraphs") or [ln for sg in ch.get("segments", []) for ln in sg.get("lines", [])]
                for u in units:
                    canonical = unit_address(code, u.get("refId") or str(u.get("n")), ch.get("n"), len(chapters) > 1)
                    anchor = unit_anchor(ch.get("n"), u)
                    self.units[canonical] = (slug, anchor, u)
                    self.by_anchor.setdefault((slug, anchor), canonical)
                    # a merged quotation (`through`) answers for the
                    # addresses it absorbed (#c5p6 in the unit 5–6)
                    for k in (range(u["n"] + 1, u["through"] + 1) if u.get("through") else ()):
                        self.by_anchor.setdefault((slug, f"c{ch.get('n')}p{k}"), canonical)
                        if ":" in canonical:
                            self.aliases.setdefault(f"{canonical.rsplit(':', 1)[0]}:{k}", canonical)

    def resolve_cite(self, base: str, chapter: str, verse: str) -> str | None:
        """A 'Genesis 6:2' style citation: the WoH translation if it has the
        verse, else the public-domain edition."""
        for slug in (f"{base}-woh", base):
            if slug in self.books:
                cand = f"{self.books[slug]['code']}-{chapter}:{verse}"
                if cand in self.units:
                    return cand
        return None


def frontmatter(path: Path) -> dict:
    raw = path.read_text(encoding="utf-8")
    if not raw.startswith("+++"):
        return {}
    end = raw.find("\n+++", 3)
    try:
        return tomllib.loads(raw[3:end])
    except Exception:
        return {}


def page_path(rel: Path, fm: dict) -> tuple[str, str, str]:
    """(lang, site path without lang prefix, section) for a content file."""
    parts = list(rel.parts)
    lang = "en"
    if parts[0] in LANGS:
        lang = parts.pop(0)
    section = parts[0] if len(parts) > 1 else "page"
    stem = Path(parts[-1]).stem
    if stem == "_index":
        path = "/" + "/".join(parts[:-1]) + "/"
    else:
        slug = fm.get("slug") or stem
        path = "/" + "/".join(parts[:-1] + [slug]) + "/"
    if fm.get("path"):
        path = "/" + fm["path"].strip("/") + "/"
    return lang, path.replace("//", "/"), section


def build(core: Path | None) -> dict:
    lib = Library()
    refs: dict[str, list] = defaultdict(list)
    pages: dict[str, dict] = {}
    seen: set = set()

    def add(target: str, entry: dict) -> None:
        key = (target, json.dumps(entry, sort_keys=True))
        if key not in seen:
            seen.add(key)
            refs[target].append(entry)

    # 1. <library> components in site content.
    for md in sorted(CONTENT.rglob("*.md")):
        rel = md.relative_to(CONTENT)
        text = md.read_text(encoding="utf-8")
        if "<library " not in text:
            continue
        fm = frontmatter(md)
        if fm.get("draft"):
            continue
        lang, path, section = page_path(rel, fm)
        if section in ("library",):
            continue
        hits = []
        for m in SHORTCODE_RE.finditer(text):
            args = {k: (q if q else v.strip("{")) for k, v, q in ARG_RE.findall(m.group("args"))}
            book = args.get("book")
            if not book or "chapter" not in args or "verse" not in args:
                continue
            try:
                c, v0 = int(args["chapter"]), int(args["verse"])
                v1 = int(args.get("verse_end", v0))
            except ValueError:
                continue
            for v in range(v0, max(v0, v1) + 1):
                target = lib.by_anchor.get((book, f"c{c}p{v}"))
                if target:
                    hits.append(target)
        if not hits:
            continue
        rec = pages.setdefault(path, {"section": SECTION_KIND.get(section, section), "titles": {}})
        rec["titles"][lang] = fm.get("title", path)
        for t in hits:
            add(t, {"k": "cited", "p": path})

    # 2. Canon citations (canon unit -> cited verse).
    for f in sorted(CANON_CIT.glob("*.json")):
        canon_slug = f.stem
        code = lib.books.get(canon_slug, {}).get("code")
        if not code:
            continue
        for stored, by_lang in load(f).items():
            src = unit_address(code, stored, None, False)
            en = by_lang.get("en", [])
            # marks kept as metadata come as {marks: [{href, ...}]}; older
            # books as [[raw, href, title], ...]
            hrefs = [m["href"] for m in en.get("marks", []) if m.get("href")] if isinstance(en, dict) \
                else [e[1] for e in en]
            for href in hrefs:
                hm = re.match(r"^/library/([^/#]+)/#(c\d+p\w+)$", href)
                if not hm:
                    continue
                target = lib.by_anchor.get((hm.group(1), hm.group(2)))
                if target:
                    add(target, {"k": "canon", "r": src})

    # 3. Cross-book references inside official notes.
    names = sorted(NOTE_BOOKS, key=len, reverse=True)
    name_re = re.compile(r"\b(" + "|".join(re.escape(n) for n in names) + r")\.?\s+(\d+):(\d+)", re.I)
    code_re = re.compile(r"\b([A-Z][A-Z0-9]*(?:-WOH)?)[- ]([0-9IVXLC]+):(V?\d+)\b")
    for canonical, (slug, anchor, u) in lib.units.items():
        if not slug.endswith("-woh"):
            continue
        note = (u.get("notes") or {}).get("official")
        if isinstance(note, dict):
            note = note.get("en", "")
        if not note:
            continue
        targets = set()
        for m in name_re.finditer(note):
            t = lib.resolve_cite(NOTE_BOOKS[m.group(1).lower()], m.group(2), m.group(3))
            if t:
                targets.add(t)
        for m in code_re.finditer(note):
            t = f"{m.group(1)}-{m.group(2)}:{m.group(3)}"
            t = lib.aliases.get(t, t)  # LWTE-2:187 -> the unit 2:185-189
            if t in lib.units:
                targets.add(t)
        for t in targets:
            if lib.units[t][0] == slug:
                continue  # same book: the note is already beside it
            add(t, {"k": "note", "r": canonical})
            add(canonical, {"k": "noteref", "r": t})

    # 4. Parallels from the core research corpus.
    if core:
        par_file = core / "model" / "parallels" / "parallels.json"
        if par_file.exists():
            for rec in load(par_file).get("parallels", []):
                if rec.get("status") == "rejected":
                    continue
                members = [p["ref"] for p in rec.get("passages", []) if p.get("ref") in lib.units]
                for ref in members:
                    add(ref, {"k": "parallel", "id": rec["id"], "type": rec.get("type"),
                              "status": rec.get("status"), "reviewed": rec.get("reviewed"),
                              "title": rec.get("title"),
                              "summary": rec.get("summary"), "differences": rec.get("differences"),
                              "refs": [r for r in members if r != ref]})

    # 5. Source sheets.
    sheets_dir = CONTENT / "sheets"
    if sheets_dir.exists():
        for md in sorted(sheets_dir.glob("*.md")):
            if md.name == "_index.md":
                continue
            fm = frontmatter(md)
            if fm.get("draft"):
                continue
            lang, path, _ = page_path(md.relative_to(CONTENT), fm)
            rec = pages.setdefault(path, {"section": "sheet", "titles": {}})
            rec["titles"][lang] = fm.get("title", path)
            for p in (fm.get("extra") or {}).get("passages", []):
                if p.get("ref") in lib.units:
                    add(p["ref"], {"k": "sheet", "p": path})

    # Per-book output.
    by_book: dict[str, dict] = defaultdict(dict)
    for target, entries in refs.items():
        by_book[lib.units[target][0]][target] = entries
    OUT.mkdir(parents=True, exist_ok=True)
    for old in OUT.glob("*.json"):
        old.unlink()
    totals = defaultdict(int)
    for slug, book_refs in sorted(by_book.items()):
        named_books, named_pages, named_refs = {slug}, set(), set(book_refs)
        for entries in book_refs.values():
            for e in entries:
                totals[e["k"]] += 1
                for r in ([e["r"]] if "r" in e else []) + e.get("refs", []):
                    named_books.add(lib.units[r][0])
                    named_refs.add(r)
                if "p" in e:
                    named_pages.add(e["p"])
        doc = {
            "version": 1,
            "books": {s: lib.books[s] for s in sorted(named_books)},
            "pages": {p: pages[p] for p in sorted(named_pages)},
            # where each named unit sits: [book slug, anchor]
            "at": {r: list(lib.units[r][:2]) for r in sorted(named_refs)},
            "refs": dict(sorted(book_refs.items())),
        }
        (OUT / f"{slug}.json").write_text(json.dumps(doc, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8")
    return {"books": len(by_book), "units": len(refs), **totals}


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--core", type=Path, default=ROOT.parent / "core")
    args = ap.parse_args()
    core = args.core if args.core.exists() else None
    stats = build(core)
    print("connections:", ", ".join(f"{k} {v}" for k, v in stats.items()),
          "" if core else "(no core checkout: parallels skipped)")


if __name__ == "__main__":
    main()
