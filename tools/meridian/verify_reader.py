#!/usr/bin/env python3
"""Compare the rendered Library's parallel texts to the pinned editions.

From the site root, after a Zola build:
    mise exec -- python tools/meridian/verify_reader.py [build_dir]

A partial edition can start at chapter 3 or skip individual verses. Checking
counts alone won't catch a parallel text aligned by array position. Verify
every verse by its published address, including verses with no counterpart.
"""

import argparse
from collections import Counter
from html.parser import HTMLParser
import json
from pathlib import Path
from typing import NamedTuple

ROOT = Path(__file__).resolve().parents[2]
DATA = ROOT / "data" / "library"


def load(path):
    return json.loads(path.read_text(encoding="utf-8"))


def normalized(value):
    return " ".join(value.split())


class Line(NamedTuple):
    label: str
    text: str
    description: str = ""


class Reader(HTMLParser):
    """Extract reference lines, their edition labels and linked credit notes."""

    def __init__(self):
        super().__init__()
        self.rows = {}
        self.credits = {}
        self.depth = 0
        self.row = self.row_depth = self.line_depth = self.credit_id = None
        self.in_label = False

    def handle_starttag(self, tag, attrs):
        attrs = dict(attrs)
        classes = attrs.get("class", "").split()
        if tag == "div":
            self.depth += 1
            if "library-book__paragraph" in classes:
                self.row = attrs["data-ref-id"]
                if self.row in self.rows:
                    raise ValueError(f"duplicate row {self.row}")
                self.rows[self.row] = []
                self.row_depth = self.depth
            if "library-book__para-reference" in classes:
                self.line_depth = self.depth
                self.label, self.text = [], []
                self.description = attrs.get("aria-describedby", "")
        if "library-book__para-reference-label" in classes:
            self.in_label = True
        if tag == "dd" and attrs.get("id", "").startswith("witness-"):
            self.credit_id = attrs["id"]
            self.credits[self.credit_id] = []
        if tag == "br":
            self.handle_data(" ")

    def handle_data(self, data):
        if self.line_depth:
            (self.label if self.in_label else self.text).append(data)
        if self.credit_id:
            self.credits[self.credit_id].append(data)

    def handle_endtag(self, tag):
        if tag == "span":
            self.in_label = False
        if tag == "dd":
            self.credit_id = None
        if tag == "div":
            if self.depth == self.line_depth:
                label = normalized("".join(self.label))
                text = normalized("".join(self.text))
                self.rows[self.row].append(Line(label, text, self.description))
                self.line_depth = None
            if self.depth == self.row_depth:
                self.row = self.row_depth = None
            self.depth -= 1


def chapters(directory, meta):
    for entry in meta.get("chapterFiles", []):
        yield load(directory / entry["file"])


def verses(chapter):
    yield from chapter.get("paragraphs") or chapter.get("lines") or []
    for segment in chapter.get("segments", chapter.get("tablets", [])):
        yield from segment.get("lines", [])


def routes(book):
    # Start from content routes so a missing localized page also fails the test.
    route = Path("library") / book.name
    yield "en", route
    for page in sorted((ROOT / "content").glob(f"*/{route}.md")):
        lang = page.parent.parent.name
        yield lang, Path(lang) / route


def expected_rows(book, meta, base, lang, label, stats):
    for chapter in chapters(book, meta):
        stats["chapters"] += 1
        extra = []
        for layer in meta.get("referenceLayers", []):
            path = book / "layers" / layer["id"] / f"chapter-{chapter['n']}.json"
            if path.is_file():
                extra.append((layer, load(path)["units"]))
        for verse in verses(chapter):
            ref = verse["refId"]
            offset = verse.get("referenceVerse", {})
            key = (offset.get("chapter", chapter["n"]), offset.get("n", verse.get("n")))
            inline = verse.get("reference", {})
            own = inline.get(lang) or inline.get("en")
            lines = []
            if own:
                lines.append(Line(inline.get("source") or label, normalized(own)))
                stats["embedded"] += 1
            elif base.get(key):
                lines.append(Line(label, normalized(base[key])))
                if offset:
                    stats["renumbered"] += 1
            for layer, units in extra:
                if units.get(ref):
                    witness = "witness-" + layer["id"]
                    lines.append(Line(layer["label"], normalized(units[ref]), witness))
            stats["addresses"] += 1
            stats["lines"] += len(lines)
            if not lines:
                stats["without counterpart"] += 1
            yield ref, lines


def compare(reader, layers, expected):
    for layer in layers:
        credit_id = "witness-" + layer["id"]
        credit = normalized(" ".join(reader.credits.get(credit_id, [])))
        for key in ("title", "license", "via", "transcription", "corrections"):
            if layer.get(key) and normalized(layer[key]) not in credit:
                yield f"#{credit_id} missing {key}"
    for ref, lines in expected:
        actual = reader.rows.pop(ref, None)
        if actual is None:
            yield f"{ref} missing reader row"
        elif len(actual) != len(lines):
            yield f"{ref} expected {len(lines)} reference lines, got {len(actual)}"
        else:
            for wanted, found in zip(lines, actual):
                for field in Line._fields:
                    a, b = getattr(wanted, field), getattr(found, field)
                    if a != b:
                        yield f"{ref} {wanted.label} {field}: expected {a[:100]!r}, got {b[:100]!r}"
    if reader.rows:
        yield f"unexpected reader rows: {list(reader.rows)[:5]}"


def check(build, stats):
    labels = load(ROOT / "data" / "reader-labels.json")
    for source in sorted(DATA.glob("*-woh/_meta.json")):
        book = source.parent
        parallel = book.with_name(book.name[:-4])
        meta = load(source)
        layers = meta.get("referenceLayers", [])
        alternate = parallel / "_meta.json"
        if not alternate.exists() and not layers:
            continue
        edition = load(alternate) if alternate.exists() else {}
        titles = edition.get("versionTitles", {})
        base = {}
        for chapter in chapters(parallel, edition):
            for verse in chapter.get("paragraphs", []):
                base.setdefault((chapter["n"], verse["n"]), verse.get("text"))

        for lang, relative in routes(book):
            page = build / relative / "index.html"
            if not page.is_file():
                yield f"/{relative}/ missing from build"
                continue
            reader = Reader()
            try:
                reader.feed(page.read_text(encoding="utf-8"))
                reader.close()
            except (ValueError, KeyError) as exc:
                yield f"/{relative}/ invalid reader markup: {exc}"
                continue
            stats["pages"] += 1
            fallback = labels.get(lang, {}).get("Reference translation", "Reference translation")
            label = titles.get(lang) or titles.get("en") or fallback
            expected = expected_rows(book, meta, base, lang, label, stats)
            for failure in compare(reader, layers, expected):
                yield f"/{relative}/ {failure}"


def main():
    parser = argparse.ArgumentParser(
        description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter
    )
    parser.add_argument("build_dir", nargs="?", type=Path, default=ROOT / "public")
    parser.add_argument("--report", action="store_true",
                        help="Also write totals for the optional local review page.")
    args = parser.parse_args()
    if not (args.build_dir / "library").is_dir():
        parser.error(f"no Library build in {args.build_dir}")
    stats = Counter()
    failures = 0
    for failure in check(args.build_dir, stats):
        failures += 1
        if failures <= 10:
            print(failure)
    print(", ".join(f"{count:,} {key}" for key, count in stats.items()))
    if args.report:
        output = Path(__file__).resolve().parent / "reports" / "reader.json"
        output.parent.mkdir(parents=True, exist_ok=True)
        output.write_text(json.dumps({"stats": stats, "failures": failures}, indent=2) + "\n",
                          encoding="utf-8")
    if failures:
        raise SystemExit(f"Reader verification failed. Mismatches found: {failures:,}.")
    if not stats["lines"]:
        raise SystemExit("Reader verification failed. No parallel texts were checked.")


if __name__ == "__main__":
    main()
