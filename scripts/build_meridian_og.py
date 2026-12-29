#!/usr/bin/env python3
"""Refresh social card versions and missing image fallbacks offline.

After updating the translation manifest and publishing the asset repository,
supply either its checkout or its complete Git tree. For example:

    repo=wheelofheaven/assets.wheelofheaven.world
    gh api "repos/$repo/git/trees/main?recursive=1" > /tmp/woh-assets.json
    python3 scripts/build_meridian_og.py /tmp/woh-assets.json

For a local checkout, use `python3 scripts/build_meridian_og.py ../assets.wheelofheaven.world`.
A normal site build just reads the checked-in inventory. New pages continue
using their own artwork unless a complete inventory confirms it is missing.
"""

from __future__ import annotations

import argparse
import hashlib
import json
from collections import defaultdict
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OUTPUT = ROOT / "data/meridian-og.json"
CARDS = "images/og/"
NESTED = ("library/genesis-woh/lenses", "sources/tradition")


def asset_index(source: Path) -> dict[str, str | None]:
    """Read local paths or paths and blob IDs from a published Git tree."""
    if source.is_dir():
        return {
            p.relative_to(source).as_posix(): None
            for folder in ("images", "audio", "videos")
            for p in (source / folder).rglob("*")
            if p.is_file()
        }
    data = json.loads(source.read_bytes())
    if data.get("truncated") is not False:
        raise ValueError("A complete recursive Git tree is required")
    return {row["path"]: row.get("sha") for row in data["tree"] if row["type"] == "blob"}


def asset_paths(source: Path) -> set[str]:
    """Read only the path inventory, never files from the remote repository."""
    return set(asset_index(source))


def card_versions(source: Path, assets: dict[str, str | None]) -> dict[str, str]:
    """One cache key per language and section, including nested chapters.

    GitHub supplies blob IDs. Compute the same IDs for a checkout so a
    candidate release can be tested before the files are staged or pushed.
    """
    groups = defaultdict(hashlib.sha256)
    for path, oid in sorted(assets.items()):
        if not path.startswith(CARDS) or not path.endswith(".jpg"):
            continue
        lang, section, name = path[len(CARDS):].split("/", 2)
        if oid is None:
            if not source.is_dir():
                raise ValueError(f"Missing Git blob ID for {path}")
            data = (source / path).read_bytes()
            header = f"blob {len(data)}\0".encode()
            oid = hashlib.sha1(header + data, usedforsecurity=False).hexdigest()
        groups[f"{lang}/{section}"].update(f"{name}\0{oid}\n".encode())
    return {key: digest.hexdigest()[:12] for key, digest in groups.items()}


def exceptions(routes: dict[str, list[str]], assets: set[str]) -> dict[str, list[str]]:
    """Use section art for missing page cards and the published, localized
    brand card for the three standalone exploration tools. Missing section
    indexes are deployment errors, never silent fallbacks.
    """
    result = {}
    for lang in routes["_root"]:
        if f"{CARDS}{lang}/default/index.jpg" not in assets:
            raise ValueError(f"Incomplete asset inventory, missing homepage card for {lang}")
    for route, langs in sorted(routes.items()):
        if route in {"gallery", "graph", "ref"}:
            for lang in sorted(langs):
                if f"{CARDS}{lang}/section/{route}.jpg" not in assets:
                    result.setdefault(f"section/{route}", []).append(lang)
            continue
        if route in NESTED:
            route += "/index"
        elif route.count("/") != 1 and not any(route.startswith(root + "/") for root in NESTED):
            continue
        # Publishing ships the cover card with the site, alongside the samples.
        # The site audit checks the actual rendered og:image destination.
        if route.startswith("publishing/"):
            continue
        section = route.partition("/")[0]
        for lang in sorted(langs):
            if f"{CARDS}{lang}/{route}.jpg" in assets:
                continue
            if f"{CARDS}{lang}/{section}/index.jpg" not in assets:
                raise ValueError(f"No card or section art for {lang}/{route}")
            result.setdefault(route, []).append(lang)
    return result


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("assets", type=Path, help="Assets checkout or JSON from the Git trees API")
    parser.add_argument(
        "--check", action="store_true", help="Check the current file without writing"
    )
    args = parser.parse_args()
    routes = json.loads((ROOT / "data/translations.json").read_bytes())["paths"]
    try:
        assets = asset_index(args.assets)
        items = exceptions(routes, set(assets))
        inventory = {"versions": card_versions(args.assets, assets), "missing": items}
    except (OSError, ValueError, KeyError) as error:
        parser.error(str(error))
    text = json.dumps(inventory, ensure_ascii=False, indent=2) + "\n"
    print(f"{len(items)} routes need {sum(map(len, items.values()))} localized fallback cards")
    if args.check:
        if not OUTPUT.exists() or OUTPUT.read_text(encoding="utf-8") != text:
            print(f"{OUTPUT.name} is out of date")
            return 1
    else:
        OUTPUT.write_text(text, encoding="utf-8")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
