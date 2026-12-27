#!/usr/bin/env python3
"""
Build data/translations.json — the canonical-path → [languages] manifest
the hreflang partial reads via load_data.

Why this exists: the site uses directory-based locales
(`content/de/wiki/elohim.md`), but Zola's native `page.translations`
only links files that share a basename with `.<lang>.md` suffixes
(`content/wiki/elohim.de.md`). The directory layout is treated as
unrelated pages, so `page.translations` always comes back empty and
hreflang is broken — Google sees 10 near-identical URL trees with no
signal binding them as alternates.

The manifest gives the hreflang template ground truth: for any
canonical path, which language URLs actually exist.

Schema:

    {
        "_meta": {"generated_at": "2026-05-23T09:15:00Z", "count": 261},
        "paths": {
            "wiki/elohim": ["en", "de", "es", "fr", "ja", "ko", "ru", "zh", "zh-Hant"],
            "timeline/age-of-aquarius": ["en", "de", "es", "fr", "ja", "ko", "ru", "zh"],
            "_root": ["en", "de", "es", "fr", "ja", "ko", "ru", "zh", "zh-Hant", "he"]
        }
    }

Canonical-path normalization:
  - content/wiki/elohim.md            -> "wiki/elohim"
  - content/de/wiki/elohim.md         -> "wiki/elohim"     (locale prefix stripped)
  - content/wiki/_index.md            -> "wiki"
  - content/_index.md                 -> "_root"           (special sentinel)

Only documents rendered as web pages are listed. Frontmatter `path` and
`slug` take precedence over filenames. Redirects and search JSON are not
language editions. Git worktree locations do not affect this manifest.

Run: `python scripts/build_translations_manifest.py` (or `mise run translations`).
"""

from __future__ import annotations

import datetime as dt
import json
import subprocess
import sys
import tomllib
from collections.abc import Iterator
from pathlib import Path

PROJECT_ROOT = Path(__file__).resolve().parent.parent
CONTENT_ROOT = PROJECT_ROOT / "content"
OUTPUT_PATH = PROJECT_ROOT / "data" / "translations.json"

# Must match [languages.*] in config.toml. English is the default and
# lives at content/ (no prefix); the rest live at content/<code>/.
LOCALES = ("de", "es", "fr", "he", "ja", "ko", "ru", "zh", "zh-Hant")
DEFAULT_LOCALE = "en"


def frontmatter(path: Path) -> dict:
    """Read the TOML header only. Section and book bodies can be large."""
    with path.open(encoding="utf-8-sig") as f:
        opening = next((line.strip() for line in f if line.strip()), "")
        if opening != "+++":
            raise ValueError(f"{path} lacks a TOML header")
        lines = []
        for line in f:
            if line.strip() == "+++":
                try:
                    return tomllib.loads("".join(lines))
                except tomllib.TOMLDecodeError as exc:
                    raise ValueError(f"{path}: {exc}") from exc
            lines.append(line)
    raise ValueError(f"{path} has an unterminated TOML header")


def canonical_path(md_file: Path, meta: dict | None = None) -> tuple[str, str]:
    """Return (canonical path, locale) for the public URL, ignoring aliases."""
    if meta is None:
        meta = frontmatter(md_file)
    if meta.get("path"):
        # Explicit paths are absolute in this project's directory-based locales.
        parts = list(Path(meta["path"].strip("/")).parts)
    else:
        parts = list(md_file.relative_to(CONTENT_ROOT).parts)
        filename = parts.pop()
        if filename not in ("_index.md", "index.md"):
            parts.append(meta.get("slug") or filename.removesuffix(".md"))
    locale = parts.pop(0) if parts and parts[0] in LOCALES else DEFAULT_LOCALE
    return "/".join(parts) or "_root", locale


def tracked_md_files() -> list[Path]:
    """Return absolute paths of all *.md files tracked in the content
    submodule. Using `git ls-files` (instead of rglob) is critical:
    the content/ working tree often holds hundreds of WIP translation
    stubs that aren't committed, and including them in the manifest
    would emit hreflang pointing to URLs that 404 in production.
    """
    result = subprocess.run(
        ["git", "-C", str(CONTENT_ROOT), "ls-files", "-z", "*.md"],
        capture_output=True,
        text=True,
        check=True,
    )
    return [CONTENT_ROOT / line for line in result.stdout.split("\0") if line]


def publication_files() -> Iterator[tuple[Path, dict]]:
    """Share one inventory between the language switcher and the A–Z.

    An editorial refresh can add, rename or prune stubs before Git's index
    changes. Only sources/_generated is entirely reserved for generated
    files. Topics share their directory with an authored section page.
    """
    roots = [CONTENT_ROOT, *(CONTENT_ROOT / lang for lang in LOCALES)]
    sources = {root / "sources/_generated" for root in roots}
    topics = {root / "topics" for root in roots}
    tracked = set(tracked_md_files())
    live = {file for folder in sources | topics for file in folder.glob("*.md") if file.is_file()}
    for file in sorted(tracked | live):
        if any(part.startswith(".") for part in file.relative_to(CONTENT_ROOT).parts):
            continue
        if file.parent in sources or file.parent in topics:
            if file not in live:
                continue  # Git still lists a pruned stub.
        if file not in tracked and file.parent in topics:
            # Never publish a work in progress from an editor's checkout.
            try:
                meta = frontmatter(file)
            except ValueError:
                continue
            if meta.get("extra", {}).get("generated") is not True:
                continue
        else:
            meta = frontmatter(file)
        if not meta.get("draft") and meta.get("render", True):
            yield file, meta


def build_manifest() -> dict:
    paths: dict[str, set[str]] = {}
    owners: dict[str, str] = {}

    def claim(route: str, filename: Path, kind: str) -> None:
        # Zola writes a redirect for every alias. An alias sharing an output
        # with a page can replace that page with a redirect to itself.
        route = "/" + route.strip("/").removesuffix("/index.html").strip("/")
        if route == "/index.html":
            route = "/"
        owner = f"{kind} in {filename.relative_to(CONTENT_ROOT)}"
        if route in owners:
            raise ValueError(f"Conflicting routes for {route}: {owners[route]} and {owner}")
        owners[route] = owner

    for md_file, meta in publication_files():
        key, locale = canonical_path(md_file, meta)
        prefix = "" if locale == DEFAULT_LOCALE else locale + "/"
        claim(prefix + (key if key != "_root" else ""), md_file, "page")
        for alias in meta.get("aliases", []):
            claim(alias, md_file, "alias")
        if meta.get("redirect_to") or meta.get("template") == "search-index.html":
            continue
        paths.setdefault(key, set()).add(locale)

    # Sort each language list for stable diffs.
    paths_sorted = {k: sorted(v) for k, v in sorted(paths.items())}

    return {
        "_meta": {
            "generated_at": dt.datetime.now(dt.timezone.utc).isoformat(timespec="seconds"),
            "count": len(paths_sorted),
        },
        "paths": paths_sorted,
    }


def main() -> int:
    if not CONTENT_ROOT.is_dir():
        print(f"error: content/ not found at {CONTENT_ROOT}", file=sys.stderr)
        return 1

    try:
        manifest = build_manifest()
    except ValueError as error:
        print(f"error: {error}", file=sys.stderr)
        return 1

    if OUTPUT_PATH.exists():
        previous = json.loads(OUTPUT_PATH.read_text(encoding="utf-8"))
        if previous.get("paths") == manifest["paths"]:
            print(f"{OUTPUT_PATH.relative_to(PROJECT_ROOT)} is current")
            return 0
    OUTPUT_PATH.parent.mkdir(parents=True, exist_ok=True)
    OUTPUT_PATH.write_text(json.dumps(manifest, indent=2, ensure_ascii=False) + "\n")

    count = manifest["_meta"]["count"]
    print(f"Wrote {OUTPUT_PATH.relative_to(PROJECT_ROOT)}: {count} canonical paths")
    return 0


if __name__ == "__main__":
    sys.exit(main())
