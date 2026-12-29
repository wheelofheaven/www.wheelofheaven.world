#!/usr/bin/env python3
"""Source sheets: resolve each sheet's passages into data the template reads.

A source sheet (content/sheets/{slug}.md, template sheet-page.html) sets
passages from different books side by side. Its frontmatter lists them by
passage address:

    [extra]
    passages = [
        { ref = "ATRA-WOH-II:vii.5", note = "Enlil resolves on the flood." },
        { ref = "GEN-WOH-6:13" },
    ]

This script looks every address up in data/library and writes
data/sheets/{slug}.json with, per passage, the book, anchor, label, original
and translations, so the page is static. A sheet whose address does not
resolve fails the run.

Run after editing a sheet or the library; commit the output (Cloudflare Pages
runs only zola). build_connections.py then lists the sheet beside each
passage.

    python3 scripts/build_sheets.py
"""
from __future__ import annotations

import json
import re
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from build_connections import CONTENT, LIB, Library, frontmatter, load  # noqa: E402

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "data" / "sheets"


def witness_fields(unit: dict) -> dict:
    """Keep the Library's witness, script and reliability flags together.

    Use the unit selected by canonical address. A reader anchor can contain
    column letters (c1oiiip24), so splitting it at "p" loses the chapter.
    A back-rendering must stay distinct from an attested original.
    """
    return {key: unit[key] for key in (
        "witness_primary", "rasm", "cuneiform", "cuneiform_confidence",
    ) if unit.get(key)}


def main() -> int:
    lib = Library()
    sheets = sorted(p for p in (CONTENT / "sheets").glob("*.md") if p.name != "_index.md") if (CONTENT / "sheets").exists() else []
    OUT.mkdir(parents=True, exist_ok=True)
    for old in OUT.glob("*.json"):
        old.unlink()
    errors = 0
    for md in sheets:
        fm = frontmatter(md)
        slug = fm.get("slug") or md.stem
        items = []
        for p in (fm.get("extra") or {}).get("passages", []):
            ref = p.get("ref", "")
            if ref not in lib.units:
                print(f"ERROR {md.name}: {ref} is not a library unit")
                errors += 1
                continue
            book, anchor, u = lib.units[ref]
            meta_titles = lib.books[book]["titles"]
            meta_path = LIB / book / "_meta.json"
            meta = load(meta_path) if meta_path.exists() else {}
            original_lang = meta.get("originalLang") or meta.get("primaryLang") or ""
            primary_lang = meta.get("primaryLang") or original_lang
            text_is_original = primary_lang == original_lang
            translations = {k: v for k, v in (u.get("i18n") or {}).items() if v and k != original_lang}
            original = u.get("text") if text_is_original else (u.get("original") or u.get("he"))
            if not text_is_original and u.get("text"):
                translations.setdefault(primary_lang, u["text"])
            items.append({
                "ref": ref,
                "book": book,
                "anchor": anchor,
                "titles": meta_titles,
                "suffix": ref[len(lib.books[book]["code"]) + 1:],
                "originalLang": u.get("text_lang") or original_lang,
                # The address carries the verse number; drop the end-of-ayah
                # sign and its numerals, which most fonts draw as a broken circle.
                "original": re.sub(r"\s*\u06DD\s*[\u0660-\u0669\u06F0-\u06F9]*", "", original or "").strip(),
                "translit": u.get("translit") or "",
                **witness_fields(u),
                "translations": translations,
            })
        (OUT / f"{slug}.json").write_text(json.dumps({"passages": items}, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
        print(f"{slug}: {len(items)} passages")
    return 1 if errors else 0


if __name__ == "__main__":
    sys.exit(main())
