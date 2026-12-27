#!/usr/bin/env python3
"""Build static/graph/graph.json — the knowledge graph drawn on /graph/.

Distils one graph from what the corpus already carries. It also writes
data/graph/topics.json and one generated stub per topic under content/topics/
(the /topics/ pages). The graph itself covers:

  nodes   every English page in wiki/, articles/, timeline/, news/, library/ and
          datasets/; every topic in data/graph/topics.toml; every core claim record
          (set WOH_CORE_DIR or pass --core if it is outside ../core); every source in
          data/sources.json that a page cites.
  links   body links between pages (<wiki>, <library>/<libref> and
          markdown links), see_also, page → topic (topic `match` terms against the
          page's title, alternative names, keywords, category, description and
          summary), topic → broader topic, library book → its tradition topic,
          Raëlian book → the scripture books it quotes (data/canon_citations),
          page → core claim (core_claim_ids), claim → claim (dependencies),
          timeline age → next age, source → citing page and source → topic.

Each node: id, kind, label, url, meta, desc, aliases. Each link: [source, target,
type]. At the end it runs scripts/layout_graph.mjs (Node), which works out every
position and writes static/graph/view.json and detail.json: what the renderer
(themes/meridian/static/js/knowledge-graph.js) draws, so the browser lays out
nothing. All three files are committed, since the Cloudflare build runs Zola only.

Run: `mise run graph` (or python3 scripts/build_graph.py [--core ../core]).
The run prints a coverage report: topics nothing is filed under, and pages that
match no topic — the vocabulary's to-do list.
"""

from __future__ import annotations

import argparse
import collections
import math
import json
import os
import re
import shutil
import subprocess
import sys
from pathlib import Path

try:
    import tomllib
except ModuleNotFoundError:  # Python < 3.11
    sys.exit("build_graph.py needs Python 3.11+ (tomllib). Run it via `mise run graph`.")

ROOT = Path(__file__).resolve().parent.parent
CONTENT = ROOT / "content"
DATA = ROOT / "data"
OUT = ROOT / "static" / "graph" / "graph.json"
TOPICS_OUT = DATA / "graph" / "topics.json"           # read by the /topics/ templates
TOPIC_PAGES = CONTENT / "topics"                        # generated stubs, one per topic
TOPIC_KINDS = ["theme", "tradition", "figure", "method", "science", "future"]
TOPIC_I18N = DATA / "graph" / "topics-i18n"            # {lang}.toml: name/description per topic + [_index]
LANGS = ["de", "fr", "es", "ru", "ja", "zh", "zh-Hant", "ko", "he"]
SECTIONS = {
    "wiki": "wiki",
    "articles": "article",
    "timeline": "timeline",
    "news": "news",
    "library": "book",
    "datasets": "dataset",
}
CORE_URL = "https://github.com/wheelofheaven/core/blob/main/model/claims/{}.json"
# Library catalog tradition → the topic that stands for it.
TRADITION_TOPIC = {
    "raelian": "raelism",
    "hebrew-bible": "hebrew-bible",
    "christian": "christianity",
    "gnostic": "gnosticism-and-hermeticism",
    "judaic": "second-temple-judaism",
    "apocrypha": "second-temple-judaism",
    "ancient-astronaut": "ancient-astronaut-literature",
    "islamic": "islam",
    "mesopotamian": "mesopotamia",
    "mormon": "new-religions",
    "bahai": "new-religions",
    "caodai": "new-religions",
    "oomoto": "new-religions",
    "western_esoteric": "gnosticism-and-hermeticism",
    "egyptian": "egypt",
    "vedic": "india-and-persia",
    "persian": "india-and-persia",
    "levantine": "levant-and-anatolia",
    "anatolian": "levant-and-anatolia",
    "kabbalah": "jewish-mysticism",
    "greek": "greece",
    "manichaean": "gnosticism-and-hermeticism",
    "tenrikyo": "new-religions",
    "cheondogyo": "new-religions",
    "jain": "india-and-persia",
    "buddhist": "india-and-persia",
    "shinto": "folklore",
    "korean": "folklore",
}
FRONT = re.compile(r"\A\+\+\+\n(.*?)\n\+\+\+\n?(.*)\Z", re.S)
LINK_PATTERNS = [
    (re.compile(r"\{%\s*<wiki\s+slug\s*=\s*\"([^\"]+)\""), "wiki"),
    (re.compile(r"\{%\s*<(?:library|libref)\s[^>]*?book\s*=\s*\"([^\"]+)\""), "library"),
    (re.compile(r"\]\(/(wiki|articles|timeline|news|library|datasets)/([a-z0-9-]+)/?(?:#[^)]*)?\)"), None),
]


def read_page(path: Path) -> tuple[dict, str] | None:
    m = FRONT.match(path.read_text(encoding="utf-8-sig").lstrip())
    if not m:
        return None
    try:
        return tomllib.loads(m.group(1)), m.group(2)
    except tomllib.TOMLDecodeError as exc:
        print(f"  skip {path.relative_to(ROOT)}: {exc}", file=sys.stderr)
        return None


def norm(text: str) -> str:
    return " " + re.sub(r"[^\w'’-]+", " ", text.lower()).replace("’", "'") + " "


def first_sentence(text: str, limit: int = 220) -> str:
    text = re.sub(r"\s+", " ", re.sub(r"[*_`#>\[\]]", "", text or "")).strip()
    if len(text) <= limit:
        return text
    cut = text[:limit]
    return cut[: cut.rfind(" ")] + "…"


def load_topics() -> dict:
    topics = tomllib.loads((DATA / "graph" / "topics.toml").read_text(encoding="utf-8"))
    for slug, t in topics.items():
        t["slug"] = slug
        t["terms"] = [norm(m).strip() for m in t.get("match", [])]
        for b in t.get("broader", []):
            if b not in topics:
                sys.exit(f"topics.toml: {slug} has unknown broader topic {b!r}")
    return topics


def match_topics(text: str, topics: dict) -> list[str]:
    hay = norm(text)
    found = []
    for slug, t in topics.items():
        if any(f" {term} " in hay for term in t["terms"] if term):
            found.append(slug)
    return found


TOPIC_INDEX: dict = {}


def topic_orbit(slug: str, t: dict, members: dict, broader: list, narrower: list, degree: dict) -> dict:
    """Positions for the topic page's neighbourhood figure (the wiki mini-graph's
    480x340 frame and classes): the topic in the centre, its broader and narrower
    topics on an inner ring, its most-connected pages on an outer ring."""
    cx, cy = 240, 170
    inner = [("topic", f"topics/{x['slug']}", x["name"], x["slug"]) for x in (broader + narrower)][:6]
    pages = [c for k in ("wiki", "article", "timeline", "news", "book", "dataset") for c in members.get(k, [])]
    page_id = f"/wiki/{t['page']}/" if t.get("page") else None
    pages.sort(key=lambda c: (c["url"] != page_id, -degree.get(c["url"], 0), c["label"]))
    outer = [("page", c["url"], c["label"], c["url"]) for c in pages[:10]]
    n, e = [], []
    def ring(items, rx, ry, phase):
        for i, (kind, url, label, key) in enumerate(items):
            a = phase + 2 * math.pi * i / max(len(items), 1)
            x, y = round(cx + rx * math.cos(a), 1), round(cy + ry * math.sin(a), 1)
            n.append([x, y, label, url, kind, key])
            e.append([cx, cy, x, y, 0 if kind == "page" else 1])
    # Outer ring starts at the top; the inner ring sits half an outer step off,
    # so its nodes and labels fall between the outer spokes.
    ring(outer, 200, 128, -math.pi / 2)
    ring(inner, 96, 60, -math.pi / 2 + math.pi / max(len(outer), 1))
    return {"c": [cx, cy], "n": n, "e": e}


def topic_index(topics: dict, nodes: dict, page_topics: dict, source_topics: dict, degree: dict | None = None) -> dict:
    """The /topics/ data: each topic's members by section, its broader and narrower
    topics, and a page → topics lookup for the topic chips on reading pages."""
    order = {slug: i for i, slug in enumerate(topics)}
    members: dict[str, dict[str, list]] = {s: collections.defaultdict(list) for s in topics}
    by_page: dict[str, list[str]] = {}
    for node_id, tset in page_topics.items():
        n = nodes.get(node_id)
        if not n or n["kind"] not in SECTIONS.values():
            continue
        ts = sorted((t for t in tset if t in topics), key=order.get)
        if not ts:
            continue
        by_page[node_id] = ts
        card = {"label": n["label"], "url": n["url"], "meta": n.get("meta", ""), "desc": first_sentence(n.get("desc", ""), 150)}
        for t in ts:
            members[t][n["kind"]].append(card)
    narrower = collections.defaultdict(list)
    for slug, t in topics.items():
        for b in t.get("broader", []):
            narrower[b].append(slug)
    out = {}
    for slug, t in topics.items():
        m = members[slug]
        for kind, cards in m.items():
            if kind in ("article", "news"):
                cards.sort(key=lambda c: c["meta"], reverse=True)
            elif kind == "timeline":
                cards.sort(key=lambda c: c["url"])
            else:
                cards.sort(key=lambda c: c["label"].lower())
        srcs = sorted(source_topics.get(slug, []), reverse=True)
        page_id = f"/wiki/{t['page']}/" if t.get("page") else None
        out[slug] = {
            "name": t["name"],
            "kind": t["kind"],
            "description": t["description"],
            "page": page_id if page_id in nodes else None,
            "page_label": nodes[page_id]["label"] if page_id in nodes else None,
            "broader": [{"slug": b, "name": topics[b]["name"]} for b in t.get("broader", [])],
            "narrower": [{"slug": n, "name": topics[n]["name"]} for n in narrower.get(slug, [])],
            "count": sum(len(v) for v in m.values()),
            "members": {k: m[k] for k in ("wiki", "article", "timeline", "news", "book", "dataset") if m.get(k)},
            "source_count": len(srcs),
            "sources": [{"label": nodes[sid]["label"], "url": nodes[sid]["url"]} for _, sid in srcs[:8] if sid in nodes],
        }
        b_ = [{"slug": b, "name": topics[b]["name"]} for b in t.get("broader", [])]
        n_ = [{"slug": x, "name": topics[x]["name"]} for x in narrower.get(slug, [])]
        out[slug]["orbit"] = topic_orbit(slug, t, m, b_, n_, degree or {})
    return {"topics": out, "by_page": by_page, "kinds": TOPIC_KINDS}


def localize_index(index: dict, lang: str) -> dict:
    """The topic index for one language: topic names and descriptions from
    topics-i18n/{lang}.toml (English where missing), member cards from the
    language's own page when it exists (title, description, /{lang}/ url),
    the English card otherwise (marked `en`)."""
    strings = {}
    path = TOPIC_I18N / f"{lang}.toml"
    if path.exists():
        strings = tomllib.loads(path.read_text(encoding="utf-8"))
    cache: dict[str, dict | None] = {}

    def local_card(card: dict) -> dict:
        url = card["url"]
        if url not in cache:
            rel = url.strip("/")
            hit = None
            for cand in (CONTENT / lang / f"{rel}.md", CONTENT / lang / rel / "_index.md", CONTENT / lang / rel / "index.md"):
                if cand.exists():
                    parsed = read_page(cand)
                    if parsed:
                        fm, _ = parsed
                        ex = fm.get("extra", {})
                        desc = ex.get("summary") or ex.get("tldr") or fm.get("description", "")
                        hit = {"label": fm.get("title", card["label"]), "url": f"/{lang}{url}",
                               "meta": card["meta"], "desc": first_sentence(desc, 150)}
                    break
            cache[url] = hit
        return cache[url] or dict(card, en=True)

    def tname(slug: str, fallback: str) -> str:
        return strings.get(slug, {}).get("name", fallback)

    out = {"kinds": index["kinds"], "by_page": index["by_page"], "topics": {},
           "index": strings.get("_index", {})}
    for slug, t in index["topics"].items():
        lt = dict(t)
        lt["name"] = tname(slug, t["name"])
        lt["description"] = strings.get(slug, {}).get("description", t["description"])
        lt["broader"] = [{"slug": b["slug"], "name": tname(b["slug"], b["name"])} for b in t["broader"]]
        lt["narrower"] = [{"slug": n["slug"], "name": tname(n["slug"], n["name"])} for n in t["narrower"]]
        lt["members"] = {k: [local_card(c) for c in v] for k, v in t["members"].items()}
        if t.get("orbit"):
            orb = dict(t["orbit"]); nn = []
            for x, y, label, url, kind, key in orb["n"]:
                if kind == "topic":
                    nn.append([x, y, tname(key, label), url, kind, key])
                else:
                    c = local_card({"label": label, "url": url, "meta": "", "desc": ""})
                    nn.append([x, y, c["label"], c["url"], kind, key])
            orb["n"] = nn; lt["orbit"] = orb
        if t.get("page"):
            pc = local_card({"label": t["page_label"], "url": t["page"], "meta": "", "desc": ""})
            lt["page"], lt["page_label"] = pc["url"], pc["label"]
        out["topics"][slug] = lt
    return out


def generated_topic(path: Path) -> bool:
    page = read_page(path)
    return bool(page and page[0].get("extra", {}).get("generated") is True)


def check_topic_target(path: Path) -> None:
    if path.exists() and not generated_topic(path):
        raise ValueError(f"Cannot replace an authored topic with a generated page: {path}")


def write_index_stub(dirpath: Path, title: str, description: str) -> None:
    check_topic_target(dirpath / "_index.md")
    desc = description.replace('"', '\\"')
    (dirpath / "_index.md").write_text(
        "+++\n"
        f'title = "{title}"\n'
        f'description = "{desc}"\n'
        'template = "topics-section.html"\n'
        'sort_by = "weight"\n\n'
        "[extra]\n"
        "generated = true\n"
        "+++\n",
        encoding="utf-8",
    )


def write_topic_pages(index: dict, base: Path = TOPIC_PAGES) -> None:
    """One content stub per topic (the CF build runs Zola only, so they are committed).
    Stale stubs for removed topics are pruned."""
    base.mkdir(parents=True, exist_ok=True)
    keep = set()
    for weight, (slug, t) in enumerate(index["topics"].items(), start=1):
        check_topic_target(base / f"{slug}.md")
        keep.add(f"{slug}.md")
        desc = t["description"].replace('"', '\\"')
        (base / f"{slug}.md").write_text(
            "+++\n"
            f'title = "{t["name"]}"\n'
            f'description = "{desc}"\n'
            'template = "topic-page.html"\n'
            f"weight = {weight}\n\n"
            "[extra]\n"
            f'topic = "{slug}"\n'
            "generated = true\n"
            "+++\n",
            encoding="utf-8",
        )
    for stale in base.glob("*.md"):
        if stale.name != "_index.md" and stale.name not in keep and generated_topic(stale):
            stale.unlink()


def load_claims(core_dir: Path) -> list[tuple[dict, dict]]:
    """Require a complete core checkout before replacing any published data."""
    model = core_dir / "model"
    catalog = model / "catalog.json"
    if not catalog.is_file():
        raise ValueError(f"Missing {catalog}. Set WOH_CORE_DIR or pass --core to the core checkout.")
    claims = json.loads(catalog.read_bytes()).get("claims")
    if not claims:
        raise ValueError(f"No claims in {catalog}. Check the core checkout.")
    records = []
    for claim in claims:
        path = model / claim["record"]
        if not path.is_file():
            raise ValueError(f"Missing core claim record {path}. Check the core checkout.")
        records.append((claim, json.loads(path.read_bytes())))
    return records


def build(core_dir: Path) -> dict:
    claims = load_claims(core_dir)
    topics = load_topics()
    catalog = json.loads((DATA / "library" / "catalog.json").read_text(encoding="utf-8"))
    books = {b["slug"]: b for b in catalog["books"]}
    # In-house translations (`genesis-woh`) inherit their base book's catalog entry
    # when they have none of their own.
    for path in (CONTENT / "library").glob("*-woh.md"):
        base = path.stem[: -len("-woh")]
        if path.stem not in books and base in books:
            books[path.stem] = books[base]
    trad_names = {t["id"]: t["name"].get("en", t["id"]) for t in catalog["traditions"]}

    nodes: dict[str, dict] = {}
    links: list[tuple[str, str, str]] = []
    page_text: dict[str, str] = {}
    page_topics: dict[str, set[str]] = collections.defaultdict(set)

    def pid(section: str, slug: str) -> str:
        return f"/{section}/{slug}/"

    # ---- pages ------------------------------------------------------------------
    for section, kind in SECTIONS.items():
        for path in sorted((CONTENT / section).glob("*.md")):
            if path.name.startswith("_"):
                continue
            parsed = read_page(path)
            if not parsed:
                continue
            fm, body = parsed
            if fm.get("draft"):
                continue
            extra = fm.get("extra", {})
            slug = fm.get("slug") or path.stem
            node_id = pid(section, slug)
            title = fm.get("title", slug)
            desc = extra.get("summary") or extra.get("tldr") or fm.get("description", "")
            meta_bits = []
            if kind == "book" and slug in books:
                b = books[slug]
                meta_bits = [trad_names.get(b["tradition"], b["tradition"]), str(b.get("publicationYear") or "").strip()]
                if b.get("author"):
                    meta_bits.insert(1, b["author"])
            elif kind == "wiki" and extra.get("category"):
                meta_bits = [extra["category"]]
            elif kind in ("article", "news") and fm.get("date"):
                meta_bits = [str(fm["date"])[:10]]
            elif kind == "timeline" and extra.get("start_year"):
                meta_bits = [f"{extra.get('start_year')} – {extra.get('end_year', '')}".strip(" –")]
            node = {
                "id": node_id,
                "kind": kind,
                "label": title,
                "url": node_id,
                "meta": " · ".join(m for m in meta_bits if m),
                "desc": first_sentence(desc),
            }
            if extra.get("claim_type"):
                node["claim"] = extra["claim_type"]
            names = [a for a in extra.get("alternative_names", []) or [] if isinstance(a, str)]
            if names:
                node["aliases"] = names
            nodes[node_id] = node
            match_text = " ".join(
                [title, desc, fm.get("description", ""), str(extra.get("category", "")), slug.replace("-", " ")]
                + list(extra.get("alternative_names", []) or [])
                + list(extra.get("keywords", []) or [])
            )
            if kind == "book" and slug in books:
                b = books[slug]
                match_text += " " + " ".join(str(b.get(k, "")) for k in ("author", "originalTitle", "collection"))
            page_text[node_id] = match_text
            # body links
            for pattern, sec in LINK_PATTERNS:
                for m in pattern.finditer(body):
                    target = pid(sec, m.group(1)) if sec else pid(m.group(1), m.group(2))
                    links.append((node_id, target, "links"))
            for item in extra.get("see_also", []) or []:
                p = (item.get("path") or "").strip("/")
                if p.count("/") == 1:
                    links.append((node_id, "/" + p + "/", "see_also"))
            for cid in extra.get("core_claim_ids", []) or []:
                links.append((node_id, f"claim:{cid}", "binds"))
            if kind == "book" and slug in books:
                topic = TRADITION_TOPIC.get(books[slug]["tradition"])
                if topic:
                    page_topics[node_id].add(topic)

    # ---- topics -----------------------------------------------------------------
    for slug, t in topics.items():
        node_id = f"topic:{slug}"
        page_id = pid("wiki", t["page"]) if t.get("page") else None
        nodes[node_id] = {
            "id": node_id,
            "kind": "topic",
            "group": t["kind"],
            "label": t["name"],
            "url": f"/topics/{slug}/",
            "meta": t["kind"].capitalize(),
            "desc": t["description"],
        }
        for b in t.get("broader", []):
            links.append((node_id, f"topic:{b}", "broader"))
        if page_id in nodes:
            links.append((page_id, node_id, "defines"))
    for node_id, text in page_text.items():
        page_topics[node_id].update(match_topics(text, topics))
    # Hand corrections from topics.toml: `exclude` drops a page a match term
    # caught by accident, `include` files a page the terms miss.
    for slug, t in topics.items():
        for p in t.get("exclude", []):
            page_topics.get(p, set()).discard(slug)
        for p in t.get("include", []):
            if p in nodes:
                page_topics[p].add(slug)
    for node_id, tset in page_topics.items():
        for t in tset:
            links.append((node_id, f"topic:{t}", "about"))

    # ---- timeline order ---------------------------------------------------------
    ages = sorted(
        (n for n in nodes.values() if n["kind"] == "timeline" and n["id"].startswith("/timeline/age-of-")),
        key=lambda n: n["id"],
    )
    # The Timeline runs from Capricorn (21,810 BCE) to Aquarius (from 1946).
    order = ["capricorn", "sagittarius", "scorpio", "libra", "virgo", "leo",
             "cancer", "gemini", "taurus", "aries", "pisces", "aquarius"]
    by_sign = {n["id"].split("age-of-")[1].strip("/"): n["id"] for n in ages}
    seq = [by_sign[s] for s in order if s in by_sign]
    for a, b in zip(seq, seq[1:]):
        links.append((a, b, "precedes"))

    # ---- canon citations: Raëlian book → quoted scripture book --------------------
    cc_dir = DATA / "canon_citations"
    if cc_dir.exists():
        for f in sorted(cc_dir.glob("*.json")):
            src = pid("library", f.stem)
            cited = collections.Counter()
            for refs in json.loads(f.read_text(encoding="utf-8")).values():
                en = refs.get("en", [])
                # Two shapes: [label, href, title] triples (LWTE) and, since the
                # 2026-12 Messages proofread, {"marks": [{label, href, ...}]}.
                if isinstance(en, dict):
                    hrefs = [mk.get("href", "") for mk in en.get("marks", [])]
                else:
                    hrefs = [r[1] for r in en]
                for href in hrefs:
                    m = re.match(r"/library/([a-z0-9-]+)/", href or "")
                    if m:
                        cited[m.group(1)] += 1
            for slug in cited:
                links.append((src, pid("library", slug), "quotes"))

    # ---- core claims ------------------------------------------------------------
    for c, rec in claims:
        node_id = f"claim:{c['id']}"
        label = rec.get("public_label", "")
        nodes[node_id] = {
            "id": node_id,
            "kind": "claim",
            "label": c["title"],
            "url": CORE_URL.format(c["id"]),
            "meta": " · ".join(x for x in [c["id"], c.get("claim_kind", ""), label] if x),
            "desc": first_sentence(rec.get("statement", ""), 260),
        }
        if label:
            nodes[node_id]["claim"] = label
        for dep in rec.get("dependencies", []) or []:
            links.append((node_id, f"claim:{dep}", "depends_on"))

    # ---- sources ----------------------------------------------------------------
    source_topics: dict[str, list] = collections.defaultdict(list)
    sources = json.loads((DATA / "sources.json").read_text(encoding="utf-8"))["sources"]
    for s in sources:
        citing = [c["path"] for c in s.get("cited_by", []) if c.get("path") in nodes]
        if not citing:
            continue
        node_id = f"source:{s['id']}"
        authors = ", ".join(s.get("authored_by", [])[:2])
        nodes[node_id] = {
            "id": node_id,
            "kind": "source",
            "label": s["title"],
            "url": f"/sources/{s['id']}/",
            "meta": " · ".join(x for x in [authors, str(s.get("publish_date", ""))] if x),
            "desc": first_sentence(s.get("description", "")),
        }
        for p in citing:
            links.append((p, node_id, "cites"))
        tags = {x.strip().lower() for x in s.get("topics", [])}
        hits = set(match_topics(" ; ".join(s.get("topics", [])), topics))
        hits |= {slug for slug, tt in topics.items() if tags & {x.lower() for x in tt.get("source_tags", [])}}
        for t in sorted(hits):
            links.append((node_id, f"topic:{t}", "about"))
            source_topics[t].append((len(citing), node_id))

    # ---- clean up -----------------------------------------------------------------
    seen = set()
    out_links = []
    dangling = collections.Counter()
    # Some come out of sets: sort, so an unchanged corpus gives an unchanged file and layout.
    # Two pages keep one link. The order of the ages goes first, or a body link
    # between two neighbouring ages would take its place.
    for a, b, ty in sorted(links, key=lambda l: (l[2] != "precedes", l)):
        if a == b:
            continue
        if a not in nodes or b not in nodes:
            dangling[ty] += 1
            continue
        key = (min(a, b), max(a, b))
        if key in seen:
            continue
        seen.add(key)
        out_links.append([a, b, ty])
    out_links.sort()
    degree = collections.Counter()
    for a, b, _ in out_links:
        degree[a] += 1
        degree[b] += 1
    out_nodes = [n for n in nodes.values() if degree[n["id"]] > 0]

    # ---- report -----------------------------------------------------------------
    kinds = collections.Counter(n["kind"] for n in out_nodes)
    types = collections.Counter(t for _, _, t in out_links)
    print(f"graph: {len(out_nodes)} nodes, {len(out_links)} links")
    print("  nodes:", ", ".join(f"{k} {v}" for k, v in kinds.most_common()))
    print("  links:", ", ".join(f"{k} {v}" for k, v in types.most_common()))
    if dangling:
        print("  dropped (target not in graph):", dict(dangling))
    unused = [s for s in topics if degree[f"topic:{s}"] <= len(topics[s].get("broader", []))]
    if unused:
        print("  topics nothing is filed under:", ", ".join(unused))
    untopiced = [n["id"] for n in out_nodes if n["kind"] in SECTIONS.values() and not page_topics.get(n["id"])]
    print(f"  pages with no topic: {len(untopiced)} of {sum(1 for n in out_nodes if n['kind'] in SECTIONS.values())}")
    if untopiced:
        print("   ", " ".join(untopiced[:40]), "…" if len(untopiced) > 40 else "")

    TOPIC_INDEX.update(topic_index(topics, nodes, page_topics, source_topics, degree))
    return {
        "schema": "wheelofheaven/graph@1",
        "description": "The Wheel of Heaven knowledge graph: pages, topics, core claims and cited sources, and the links between them. CC0.",
        "license": "https://creativecommons.org/publicdomain/zero/1.0/",
        "counts": {"nodes": len(out_nodes), "links": len(out_links), "kinds": dict(kinds), "link_types": dict(types)},
        "nodes": out_nodes,
        "links": out_links,
    }


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("--core", type=Path, default=os.environ.get("WOH_CORE_DIR") or ROOT.parent / "core",
                    help="path to the core repository (defaults to WOH_CORE_DIR or ../core)")
    ap.add_argument("--check-core", action="store_true", help="verify the claim catalogue and records without generating files")
    ap.add_argument("--keep-stubs", action="store_true", help="refresh data without rewriting the content submodule")
    args = ap.parse_args()
    try:
        if args.check_core:
            load_claims(args.core)
            return
        graph = build(args.core)
    except ValueError as error:
        ap.error(str(error))
    node = shutil.which("node")
    if not node:
        sys.exit("node not found: view.json and detail.json would no longer match graph.json. Run via `mise run graph`.")
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps(graph, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8")
    print(f"wrote {OUT.relative_to(ROOT)} ({OUT.stat().st_size // 1024} KB)")
    subprocess.run([node, str(ROOT / "scripts" / "layout_graph.mjs")], check=True)
    TOPICS_OUT.write_text(json.dumps(TOPIC_INDEX, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8")
    if not args.keep_stubs:
        write_topic_pages(TOPIC_INDEX)
    for lang in LANGS:
        if not (TOPIC_I18N / f"{lang}.toml").exists():
            continue
        loc = localize_index(TOPIC_INDEX, lang)
        (DATA / "graph" / f"topics.{lang}.json").write_text(
            json.dumps(loc, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8")
        if args.keep_stubs:
            continue
        base = CONTENT / lang / "topics"
        write_topic_pages(loc, base)
        idx = loc.get("index") or {}
        write_index_stub(base, idx.get("title", "Topics"), idx.get("description", ""))
    print(f"wrote {TOPICS_OUT.relative_to(ROOT)} ({TOPICS_OUT.stat().st_size // 1024} KB) and {len(TOPIC_INDEX['topics'])} topic pages")


if __name__ == "__main__":
    main()
