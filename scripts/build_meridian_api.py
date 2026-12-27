"""Inventory the API's published book editions and shared bibliography.

Run after building the corresponding API checkout. Pass the API's public/
directory, not the website's. Only the two collections whose coverage
differs from the site's route manifest need a checked-in availability list.
"""

from __future__ import annotations

import argparse
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
OUTPUT = ROOT / "data/meridian-api.json"


def record(file: Path, kind: str, lang: str, key: str) -> str:
    row = json.loads(file.read_bytes())
    slug = file.parent.name
    if (
        row.get("apiVersion") != "v1"
        or row.get("kind") != kind
        or row.get("metadata", {}).get("language") != lang
        or row.get("data", {}).get(key) != slug
    ):
        raise ValueError(f"Unexpected {kind} identity or language at {file}")
    return slug


def inventory(public: Path, locales: list[str]) -> dict:
    api = public / "v1"
    books: dict[str, list[str]] = {}
    sources = {}
    for lang in sorted(locales):
        root = api if lang == "en" else api / lang
        if not (root / "library/books/index.html").is_file():
            raise ValueError(f"Missing {lang} book index in {public}")
        for path in sorted((root / "library/books").glob("*/index.html")):
            slug = record(path, "Book", lang, "slug")
            books.setdefault(slug, []).append(lang)
    for path in sorted((api / "sources").glob("*/index.html")):
        if path.parent.name != "traditions":
            slug = record(path, "Source", "en", "id")
            sources[slug] = True
    if not sources or not books or not (api / "sources/index.html").is_file():
        raise ValueError(f"Expected a complete API build in {public}")
    return {"books": books, "sources": sources}


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("public", type=Path, help="API build directory containing v1/")
    parser.add_argument("--check", action="store_true", help="Fail if the inventory changed")
    args = parser.parse_args()
    locales = json.loads((ROOT / "data/translations.json").read_bytes())["paths"]["_root"]
    data = inventory(args.public, locales)
    print(f"{len(data['books'])} book records and {len(data['sources'])} source records in API")
    # One record per line keeps a newly available language visible in a diff.
    sections = []
    for key, items in data.items():
        lines = [f"    {json.dumps(k)}: {json.dumps(v)}" for k, v in sorted(items.items())]
        sections.append(f'  "{key}": {{\n' + ",\n".join(lines) + "\n  }")
    text = "{\n" + ",\n".join(sections) + "\n}\n"
    if args.check:
        if not OUTPUT.is_file() or OUTPUT.read_text(encoding="utf-8") != text:
            print(f"Refresh {OUTPUT.name} with the matching API build")
            return 1
    else:
        OUTPUT.write_text(text, encoding="utf-8")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
