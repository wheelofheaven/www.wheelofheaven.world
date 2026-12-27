"""Describe the reading language of each available edition, separately from the UI.

Use only published chapterFiles. Some catalogues translate titles but not
the text. A partially aligned edition can render several languages. Never
equate the primary language of a source manuscript with its translation.
"""
from __future__ import annotations

from collections import Counter
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
LIBRARY = ROOT / "data/library"
OUT = ROOT / "data/meridian-editions.json"


def read(path: Path):
    return json.loads(path.read_bytes())


def lines(meta, folder):
    if "chapterFiles" in meta:
        chapters = (read(folder / entry["file"]) for entry in meta["chapterFiles"])
    else:
        chapters = meta["chapters"]
    for chapter in chapters:
        rows = chapter.get("paragraphs") or chapter.get("lines")
        if rows:
            yield from rows
        else:
            for part in chapter.get("segments") or chapter.get("tablets") or []:
                yield from part.get("lines", [])


def inventory(meta, rows, ui):
    primary = meta.get("primaryLang") or meta["originalLang"]
    original = meta.get("originalLang") or primary
    counts = Counter()
    for row in rows:
        alignment = row.get("alignment")
        if (row.get("i18n") or {}).get(ui) or (isinstance(alignment, dict) and alignment.get(ui)):
            counts[ui] += 1
        elif primary == original:
            counts[row.get("text_lang") or original] += 1
        else:
            counts[primary] += 1
    return dict(counts.most_common())


def record(entry, meta, locales, folder):
    rows = list(lines(meta, folder))
    if not rows:
        raise ValueError(f"Missing published text for {folder.name}")
    readings = {lang: inventory(meta, rows, lang) for lang in locales}
    result = {"lines": len(rows), "readings": readings}
    result["texts"] = [ui for ui, counts in readings.items() if ui in counts]
    # The catalogue sometimes names a specific translation where _meta only
    # describes the English import. Preserve any qualification on its terms.
    credits = {}
    for lang, edition in entry.get("translations", {}).items():
        if lang not in readings or lang not in readings[lang]:
            continue
        credits[lang] = {k: edition[k] for k in ("name", "sourceUrl", "license", "year") if edition.get(k)}
        if edition.get("year") and str(edition["year"]) not in edition["name"]:
            credits[lang]["name"] += " " + str(edition["year"])
    if credits:
        result["credits"] = credits
    # Legacy records carry an explicit public-domain declaration in prose.
    # Do not infer rights from the date, tradition, or our own site licence.
    note = (entry.get("translationNote") or "").lower()
    if "public domain" in note or note.startswith("edition track: pd pre-1930"):
        result["legacyPublicDomain"] = True
    return result


def main():
    paths = read(ROOT / "data/translations.json")["paths"]
    records = {}
    for book in read(LIBRARY / "catalog.json")["books"]:
        if book["status"] not in ("complete", "partial"):
            continue
        slug = book["slug"]
        folder = LIBRARY / slug
        meta_path = folder / "_meta.json"
        meta = read(meta_path if meta_path.exists() else LIBRARY / f"{slug}.json")
        locales = paths["library/" + slug]
        records[slug] = record(book, meta, locales, folder)
    OUT.write_text(json.dumps(records, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(f"{len(records)} books and {sum(len(r['readings']) for r in records.values())} reader pages in {OUT.name}")


if __name__ == "__main__":
    main()
