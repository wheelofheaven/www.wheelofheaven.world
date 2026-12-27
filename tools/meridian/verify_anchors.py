#!/usr/bin/env python3
# /// script
# requires-python = ">=3.11"
# dependencies = ["selectolax==1.0.2"]
# ///
"""Compare published URLs and passage addresses with the previous site build.

A crawl of the new site alone cannot find existing bookmarks that no longer
work. Compare the two production builds locally. Do not follow external links.
"""
import argparse
from collections import Counter
from functools import lru_cache
import json
import re
from pathlib import Path
from urllib.parse import unquote, urljoin, urlsplit

from selectolax.lexbor import LexborHTMLParser

REPORT = Path(__file__).resolve().parent / "reports" / "anchors.json"


def inventory(root):
    return {
        "/" + f.relative_to(root).as_posix().removesuffix("index.html"): f
        for f in root.rglob("*.html")
    }


def origin(root):
    home = LexborHTMLParser((root / "index.html").read_bytes())
    return urlsplit(home.css_first('link[rel="canonical"]').attrs["href"]).netloc


@lru_cache(maxsize=100_000)
def fragment(href, host):
    link = urlsplit(href)
    if link.scheme not in ("", "https", "http") or link.netloc and link.netloc != host:
        return None
    anchor = unquote(link.fragment).partition(":~:text=")[0]
    if not anchor or anchor.lower() == "top":
        return None
    return unquote(link.path), anchor


def destinations(document, route, paths, host):
    for entry in document.css('a[href*="#"]'):
        link = fragment(entry.attrs["href"].strip(), host)
        if not link:
            continue
        path, anchor = link
        if not path:
            path = route
        elif not path.startswith("/"):
            path = urljoin(route, path)
        if path.endswith("/index.html"):
            path = path.removesuffix("index.html")
        if path not in paths and path + "/" in paths:
            path += "/"
        yield path, anchor


def addresses(document):
    # Old line numbers can restart in a new column. A fragment matches
    # its first occurrence. The first annotated line may occur later.
    rows = {}
    notes = {}
    references = {}
    for row in document.css(".library-book__paragraph[id][data-ref-id]"):
        ref = row.attrs["data-ref-id"]
        rows.setdefault(row.attrs["id"], ref)
        if ref and not re.fullmatch(r".+-[0-9]+:[0-9]+", ref):
            references[ref] = row.attrs["id"]
        for note in row.css('[id^="commentary-"]'):
            notes.setdefault(note.attrs["id"], ref)
    return rows, notes, references


def compare(before, after):
    host = origin(before)
    if not host or host != origin(after):
        raise ValueError("Use the same canonical host for both builds")
    old, new = inventory(before), inventory(after)
    missing = sorted(old.keys() - new.keys())
    issues = [("missing", path) for path in missing]
    counts = Counter(paths=len(old), added=len(new.keys() - old.keys()))
    linked = set()
    # Only the IDs needed for cross-page links need to survive this pass.
    targets = {}
    for route in sorted(old.keys() & new.keys()):
        a = LexborHTMLParser(old[route].read_bytes())
        b = LexborHTMLParser(new[route].read_bytes())
        previous = {e.attrs["id"] for e in a.css("[id]")}
        current = {e.attrs["id"] for e in b.css("[id]")}
        targets[route] = (previous, current)
        linked.update(destinations(a, route, old, host))
        if not a.css_first("main"):
            continue
        if not b.css_first("main"):
            issues.append(("missing body", route))
        for title in a.css("main :is(h1,h2,h3,h4,h5,h6)[id]"):
            counts["headings"] += 1
            if title.attrs["id"] not in current:
                issues.append(("lost heading", route, title.attrs["id"]))
        for chapter in a.css('main [id^="chapter-"]'):
            key = chapter.attrs["id"]
            if not key.removeprefix("chapter-").isdigit():
                continue
            counts["chapters"] += 1
            if key not in current:
                issues.append(("lost chapter", route, key))
        if not a.css_first(".library-book__paragraph"):
            continue
        old_rows, old_notes, old_refs = addresses(a)
        new_rows, new_notes, new_refs = addresses(b)
        # With a repeated line number an old saved note can only identify
        # its column by the manuscript ID. Exports must work without JS.
        if old_refs:
            aliases = {node.attrs["id"]: node.parent.parent.attrs.get("data-ref-id")
                       for node in b.css(".library-book__para-num[id]")}
            counts["manuscript_ids"] += len(old_refs)
            for ref in old_refs:
                if ref not in new_refs or aliases.get(ref) != ref:
                    issues.append(("saved note", route, ref))
        for kind, old_ids, new_ids in (("passages", old_rows, new_rows), ("notes", old_notes, new_notes)):
            counts[kind] += len(old_ids)
            for key, expected in old_ids.items():
                if new_ids.get(key) != expected:
                    issues.append((kind, route, key, expected, new_ids.get(key)))
    # Dynamic controls and unresolved links in the previous build are
    # outside the set of working HTML destinations being compared.
    for route, key in sorted(linked):
        previous, current = targets.get(route, ((), ()))
        if key not in previous:
            continue
        counts["linked"] += 1
        if key not in current:
            issues.append(("lost link", route, key))
    return {"stats": dict(counts), "issues": issues}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("previous", type=Path)
    parser.add_argument("production", type=Path)
    parser.add_argument("--report", action="store_true")
    args = parser.parse_args()
    result = compare(args.previous, args.production)
    print(result["stats"])
    if args.report:
        REPORT.parent.mkdir(exist_ok=True, parents=True)
        REPORT.write_text(json.dumps(result, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    if result["issues"]:
        for problem in result["issues"][:8]:
            print(*problem)
        raise SystemExit(f'{len(result["issues"])} changed or missing destinations')


if __name__ == "__main__":
    main()
