"""Generate installation metadata for every edition, using one application ID."""
from copy import deepcopy
import json
from pathlib import Path
import tomllib

ROOT = Path(__file__).resolve().parents[1]
STATIC = ROOT / "static"


def localized(base: dict, lang: str, config: dict, ui: dict) -> dict:
    manifest = deepcopy(base)
    manifest.update(
        lang=lang,
        dir="rtl" if lang == "he" else "ltr",
        start_url=f"/{lang}/",
        description=config["description"],
    )
    text = config["translations"]
    names = {
        "/library/": text["navbarLibrary"],
        "/articles/": ui["writing"],
        "/wiki/": text["navbarWiki"],
        "/start/": ui["start"],
    }
    for shortcut in manifest["shortcuts"]:
        path = shortcut["url"]
        shortcut.update(name=names[path], url=f"/{lang}{path}")
    for shot in manifest["screenshots"]:
        image = f"/images/screenshot-{shot['form_factor']}-{lang}.jpg"
        shot.update(src=image, type="image/jpeg", label=f"{manifest['name']} · {ui['question']}")
    return manifest


def main():
    config = tomllib.loads((ROOT / "config.toml").read_text(encoding="utf-8"))
    labels = json.loads((ROOT / "data/meridian.json").read_bytes())
    base = json.loads((STATIC / "site.webmanifest").read_bytes())
    for lang, edition in config["languages"].items():
        if lang == config["default_language"]:
            continue
        manifest = localized(base, lang, edition, labels[lang])
        for shot in manifest["screenshots"]:
            image = STATIC / shot["src"].lstrip("/")
            if not image.is_file():
                raise FileNotFoundError(f"{image} missing. Refresh with tools/meridian/screenshots.mjs")
        path = STATIC / lang / "site.webmanifest"
        path.parent.mkdir(parents=True, exist_ok=True)
        content = json.dumps(manifest, indent=2, ensure_ascii=False) + "\n"
        if not path.exists() or path.read_text(encoding="utf-8") != content:
            path.write_text(content, encoding="utf-8")


if __name__ == "__main__":
    main()
