"""Build the compact title catalogue behind Read's multilingual A–Z.

Entries use the same canonical paths and publication rules as the language
switcher. Local titles are stored only when they differ from English. This
keeps the bibliography from appearing ten times in the build input.
"""

from __future__ import annotations

import json
import re
import subprocess
import sys
import tomllib
import unicodedata
from collections import Counter, defaultdict
from functools import cache
from pathlib import Path

from build_translations_manifest import (
    LOCALES,
    PROJECT_ROOT,
    canonical_path,
    publication_files,
)

DEST = PROJECT_ROOT / "data" / "meridian-directory.json"
KINDS = {
    "wiki",
    "library",
    "timeline",
    "articles",
    "news",
    "topics",
    "sources",
    "sheets",
    "datasets",
}


def alphabets(titles: dict[str, list[str]]) -> dict:
    """Use one ICU sort per language for both indexes, with numeric ordering."""
    result = subprocess.run(
        ["node", str(Path(__file__).with_name("meridian_alphabets.mjs"))],
        input=json.dumps(titles, ensure_ascii=False).encode(),
        stdout=subprocess.PIPE,
        check=True,
    )
    return json.loads(result.stdout)


def encyclopedia(entries: list[dict], titles: list[str], alphabet: list) -> dict:
    """Preserve existing per-character links inside the new heading groups."""
    groups = []
    anchors = {}
    for letter, indices in alphabet:
        slugs = []
        for idx in indices:
            path = entries[idx]["p"]
            if not path.startswith("wiki/"):
                continue
            slug = path.removeprefix("wiki/")
            slugs.append(slug)
            anchors.setdefault(titles[idx][0].upper(), slug)
        if slugs:
            groups.append([letter, slugs])
    labels = {letter for letter, _ in groups}
    aliases = {slug: initial for initial, slug in anchors.items() if initial not in labels}
    return {"groups": groups, "aliases": aliases}


@cache
def book_meta(slug: str) -> dict:
    folder = PROJECT_ROOT / "data/library"
    path = folder / slug / "_meta.json"
    if not path.exists():
        path = folder / (slug + ".json")
    return json.loads(path.read_bytes()) if path.is_file() else {}


def distinguish(entries: list[dict], paths: dict, roles: dict) -> None:
    """Qualify only titles that would otherwise have the same link name.

    Compare the titles each reader gets, including English fallback records.
    Keep the original title for sorting. Never label a translated edition with
    the name of its English counterpart when the catalogue has a local credit.
    """
    library = PROJECT_ROOT / "data/library"
    books = {b["slug"]: b for b in json.loads((library / "catalog.json").read_bytes())["books"]}
    sources = {
        s["id"]: s for s in json.loads((PROJECT_ROOT / "data/sources.json").read_bytes())["sources"]
    }

    def detail(path: str, language: str) -> str:
        section, _, slug = path.partition("/")
        if section == "library" and slug in books:
            book = books[slug]
            meta = book_meta(slug)
            credit = book.get("translations", {}).get(language, {})
            name = credit.get("name")
            year = str(credit.get("year") or "")
            if name and year and year not in name:
                name += " " + year
            for key in ("shortVersionTitles", "versionTitles"):
                labels = meta.get(key, {})
                name = name or labels.get(language) or labels.get("en")
            return " · ".join(x for x in (name, book.get("code")) if x)
        if section == "sources" and slug in sources:
            source = sources[slug]
            names = ", ".join(source.get("authored_by") or [])
            return " · ".join(str(x) for x in (names, source.get("publish_date")) if x)
        return roles.get((path, language), "")

    def folded(text: str) -> str:
        return unicodedata.normalize("NFKC", text).casefold()

    details = defaultdict(dict)
    for locale in ("en", *LOCALES):
        groups = defaultdict(list)
        for entry in entries:
            section = entry["p"].partition("/")[0]
            kind = section if section in KINDS else "other"
            title = entry.get("i", {}).get(locale, entry["t"])
            groups[kind, folded(title)].append(entry["p"])
        for group in groups.values():
            if len(group) == 1:
                continue
            labels = {p: detail(p, locale if locale in paths[p] else "en") for p in group}
            counts = Counter(folded(label) for label in labels.values())
            for path, label in labels.items():
                if not label or counts[folded(label)] > 1:
                    # Some bibliography records share their title, authors and date.
                    key = path.removeprefix("sources/")
                    label = f"{label} · {key}" if label else key
                details[path][locale] = label
    for entry in entries:
        labels = details.get(entry["p"])
        if labels:
            if len(labels) == len(LOCALES) + 1 and len(set(labels.values())) == 1:
                entry["d"] = labels["en"]
            else:
                entry["q"] = labels


def preview_text(meta: dict, language: str) -> str:
    """Use the editor's snippet, otherwise a marked excerpt of the definition."""
    extra = meta.get("extra") or {}
    summary = extra.get("seo_description") or meta.get("description") or extra.get("tldr") or ""
    text = " ".join(re.sub(r"<[^>]+>|[*]{1,2}", "", summary).split())
    limit = 100 if language in {"zh", "zh-Hant", "ja"} else 210
    if len(text) <= limit:
        return text
    sample = text[:limit]
    ends = [m.end() for m in re.finditer(r"[。！？]|[.?!](?=\s)", sample)]
    if ends and ends[-1] >= limit // 3:
        return sample[:ends[-1]]
    if limit > 100 and not text[limit].isspace():
        sample = re.sub(r"\s+\S{1,28}$", "", sample)
    return sample.rstrip(" ,，") + "…"


def collect() -> dict:
    paths = json.loads((PROJECT_ROOT / "data/translations.json").read_text())["paths"]
    config = tomllib.loads((PROJECT_ROOT / "config.toml").read_text(encoding="utf-8"))
    ui = json.loads((PROJECT_ROOT / "data/meridian.json").read_bytes())
    titles: dict[str, dict[str, str]] = {}
    roles = {}
    previews = defaultdict(dict)
    english_bodies: dict[str, list[str]] = defaultdict(list)
    for file, meta in publication_files():
        if meta.get("redirect_to"):
            continue
        path, lang = canonical_path(file, meta)
        if lang not in paths.get(path, ()):
            continue
        # These sections take their headings from interface translations.
        if path == "sources":
            edition = config if lang == "en" else config["languages"][lang]
            title = edition["translations"]["navbarSources"]
        elif path == "articles":
            title = ui[lang]["writing"]
        elif path.startswith("publishing/") and meta.get("extra", {}).get("edition"):
            # A book can have the same title as the website itself.
            title = f"{meta['title']} · {meta['extra']['edition']}"
        else:
            title = " ".join((meta.get("title") or "").split())
        if not title:
            raise ValueError(f"No title for {file}")
        group = titles.setdefault(path, {})
        if lang in group:
            raise ValueError(f"Two title records for {lang}/{path}")
        group[lang] = title
        if path.startswith("wiki/"):
            previews[lang][path] = [title, preview_text(meta, lang)]
        if lang != "en" and meta.get("extra", {}).get("translation_status") == "metadata_only":
            # Some glossary stubs are complete with just their translated
            # definition. A language cue belongs only on entries with prose.
            body = re.split(r"(?m)^\+\+\+[ \t]*$", file.read_text(encoding="utf-8-sig"), maxsplit=2)[-1]
            if body.strip():
                english_bodies[path].append(lang)
        if role := meta.get("extra", {}).get("role"):
            roles[path, lang] = role
    entries = []
    for path, available in sorted(paths.items()):
        labels = titles.get(path, {})
        if set(available) != set(labels):
            raise ValueError(f"Stale translations manifest at {path}. Run mise run translations.")
        default = labels.get("en", next(iter(labels.values())))
        entry = {"p": path, "t": default}
        # Several localized stubs repeat the English heading even though
        # the reader has a local title. Preserve both for title filtering.
        if path.startswith("library/") and path.count("/") == 1:
            names = book_meta(path.split("/")[1]).get("titles", {})
            aliases = {}
            for lang, label in sorted(labels.items()):
                title = names.get(lang)
                if not title or title == label:
                    continue
                if lang != "en" and label == default:
                    labels[lang] = title
                    aliases[lang] = label
                else:
                    aliases[lang] = title
            if aliases:
                entry["alias"] = aliases
        overrides = {lang: title for lang, title in sorted(labels.items()) if title != default}
        if overrides:
            entry["i"] = overrides
        if path in english_bodies:
            entry["englishBody"] = sorted(english_bodies[path])
        entries.append(entry)
    distinguish(entries, paths, roles)
    names = {
        lang: [entry.get("i", {}).get(lang, entry["t"]) for entry in entries]
        for lang in ("en", *LOCALES)
    }
    groups = alphabets(names)
    wiki = {lang: encyclopedia(entries, names[lang], alphabet) for lang, alphabet in groups.items()}
    return {"entries": entries, "groups": groups, "wiki": wiki, "previews": previews}


def main():
    data = collect()
    body = (
        '{"entries":[\n'
        + ",\n".join(
            json.dumps(entry, ensure_ascii=False, separators=(",", ":"))
            for entry in data["entries"]
        )
        + '\n],"groups":{\n'
        + ",\n".join(
            json.dumps(lang) + ":" + json.dumps(rows, ensure_ascii=False, separators=(",", ":"))
            for lang, rows in data["groups"].items()
        )
        + '\n},"wiki":{\n'
        + ",\n".join(
            json.dumps(lang) + ":" + json.dumps(section, ensure_ascii=False, separators=(",", ":"))
            for lang, section in data["wiki"].items()
        )
        + "\n}}\n"
    )
    if not DEST.exists() or DEST.read_text() != body:
        if "--check" in sys.argv:
            sys.exit("Directory is stale. Run mise run translations.")
        DEST.write_text(body, encoding="utf-8")
    # A single compact file per edition, fetched only when a reader
    # pauses on an encyclopedia link. Keep it out of initial page loads.
    folder = PROJECT_ROOT / "static" / "data" / "wiki-previews"
    for code, items in data["previews"].items():
        file = folder / f"{code}.json"
        output = json.dumps(items, sort_keys=True, ensure_ascii=False, indent=2) + "\n"
        if not file.exists() or file.read_text(encoding="utf-8") != output:
            if "--check" in sys.argv:
                sys.exit(f"Stale {file.name} previews. Run mise run translations.")
            folder.mkdir(parents=True, exist_ok=True)
            file.write_text(output, encoding="utf-8")
    print(f"{len(data['entries']):,} public titles in {DEST.name}")


if __name__ == "__main__":
    main()
