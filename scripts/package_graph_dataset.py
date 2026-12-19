#!/usr/bin/env python3
"""Package the knowledge graph for its Hugging Face and Kaggle mirrors.

Reads static/graph/graph.json and data/graph/topics.json (both written by
build_graph.py) and writes dist/knowledge-graph/{hf,kaggle}/ with graph.json,
nodes.jsonl, links.jsonl, topics.json and the card (README.md on Hugging Face,
dataset-metadata.json on Kaggle). dist/ is not tracked.

Run after `mise run graph`, then upload:
    hf upload wheelofheaven/knowledge-graph dist/knowledge-graph/hf . --repo-type=dataset
    kaggle datasets version -p dist/knowledge-graph/kaggle -m "<note>"
"""
from __future__ import annotations

import collections
import json
import shutil
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
GRAPH = ROOT / "static" / "graph" / "graph.json"
TOPICS = ROOT / "data" / "graph" / "topics.json"
OUT = ROOT / "dist" / "knowledge-graph"
KAGGLE_ID = "zarazinsfuss/wheel-of-heaven-knowledge-graph"
HF_URL = "https://huggingface.co/datasets/wheelofheaven/knowledge-graph"


NODE_FIELDS = [
    ("id", "Node id: the page path, or topic:/claim:/source: plus a slug"),
    ("kind", "wiki, article, timeline, news, book, dataset, topic, claim or source"),
    ("label", "Display name"),
    ("url", "Path on wheelofheaven.world, or an external URL for claims"),
    ("meta", "Category, topic group or source details"),
    ("desc", "Short description of the node"),
    ("claim", "Epistemic label: direct, framework, inferred or speculative"),
    ("group", "Topic nodes only: theme, tradition, figure, method, science or future"),
]
LINK_FIELDS = [
    ("source", "Id of the node the link starts from"),
    ("target", "Id of the node the link points to"),
    ("type", "about, broader, defines, links, see_also, cites, binds, depends_on, quotes or precedes"),
]
# File and column descriptions count towards Kaggle's usability rating.
KAGGLE_RESOURCES = [
    {"path": "nodes.jsonl",
     "description": "One node per line: a page, topic, core claim or cited source of Wheel of Heaven.",
     "schema": {"fields": [{"name": n, "description": d, "type": "string"} for n, d in NODE_FIELDS]}},
    {"path": "links.jsonl", "description": "One directed link per line between two nodes.",
     "schema": {"fields": [{"name": n, "description": d, "type": "string"} for n, d in LINK_FIELDS]}},
    {"path": "graph.json",
     "description": "The whole graph as published on the site: nodes plus links as [source, target, type] triples, with counts."},
    {"path": "topics.json",
     "description": "Topic index behind the site topic pages: each topic with its kind, description, broader and narrower topics and filed pages; by_page maps pages to topics."},
]


def tally(counter: collections.Counter) -> str:
    return ", ".join(f"{n} {k}" for k, n in counter.most_common())


def card(n_nodes: int, n_links: int, kinds: str, types: str, mirror: str) -> str:
    return f"""# Wheel of Heaven Knowledge Graph

Every page, topic, core claim and cited source on [Wheel of Heaven](https://www.wheelofheaven.world/), and the links between them — the graph drawn at **[wheelofheaven.world/graph/](https://www.wheelofheaven.world/graph/)**.

**{n_nodes:,} nodes · {n_links:,} links.**

- Nodes: {kinds}.
- Links: {types}.

## Files

| File | What it holds |
|---|---|
| `graph.json` | The whole graph as published on the site: `nodes` (id, kind, label, url, meta, desc, and aliases where a page has other names) and `links` (`[source, target, type]`). |
| `nodes.jsonl` | One node per line (viewer-friendly). |
| `links.jsonl` | One link per line: `source`, `target`, `type`. |
| `topics.json` | The topic index behind the site's [topic pages](https://www.wheelofheaven.world/topics/): per topic its name, kind, description, broader and narrower topics, and every page filed under it by section; `by_page` maps each page to its topics. |

## Kinds and relations

- **topic** — a hub from the site's controlled vocabulary (`group`: theme, tradition, figure, method, science, future). Topics link to broader topics, so the vocabulary is itself a graph.
- **wiki**, **article**, **timeline**, **news**, **book**, **dataset** — pages of the site; `url` is the page path.
- **claim** — a durable claim record from the [research core](https://github.com/wheelofheaven/core); `claim` carries its public label (direct, framework, inferred, speculative).
- **source** — a book, paper or film a page cites.

Relations: `about` (page → topic), `broader` (topic → topic), `defines` (entry → topic), `links` (body link), `see_also`, `cites` (page → source), `binds` (page → claim), `depends_on` (claim → claim), `quotes` (Raëlian book → scripture book), `precedes` (age → age).

## How it is made

Distilled by `scripts/build_graph.py` in the [www repository](https://github.com/wheelofheaven/www.wheelofheaven.world) from the site's content, its topic vocabulary (`data/graph/topics.toml`), the sources registry and the core claim records, and packaged by `scripts/package_graph_dataset.py`. Topic assignment is automatic (vocabulary terms matched against each page's title, names, keywords and summary), corrected by hand through per-topic `exclude`/`include` lists, and reviewed through the build's coverage report. Each topic also has a page on the site, in all ten site languages.

The site reads its material through the Raëlian canon as its declared interpretive centre; the graph records what the site contains and how it is connected, not a judgement on any claim.

## Mirrors

{mirror}

## Licence

CC0 1.0 — public domain. Landing page: <https://www.wheelofheaven.world/graph/> · topics: <https://www.wheelofheaven.world/topics/>.
"""


def main() -> None:
    graph = json.loads(GRAPH.read_text(encoding="utf-8"))
    nodes, links = graph["nodes"], graph["links"]
    kinds = tally(collections.Counter(n["kind"] for n in nodes))
    types = tally(collections.Counter(l[2] for l in links))
    size = "1K<n<10K" if len(links) < 10_000 else "10K<n<100K"

    if OUT.exists():
        shutil.rmtree(OUT)
    for target in ("hf", "kaggle"):
        d = OUT / target
        d.mkdir(parents=True)
        shutil.copy(GRAPH, d / "graph.json")
        shutil.copy(TOPICS, d / "topics.json")
        with open(d / "nodes.jsonl", "w", encoding="utf-8") as f:
            for n in nodes:
                f.write(json.dumps(n, ensure_ascii=False) + "\n")
        with open(d / "links.jsonl", "w", encoding="utf-8") as f:
            for s, t, ty in links:
                f.write(json.dumps({"source": s, "target": t, "type": ty}, ensure_ascii=False) + "\n")

    front = f"""---
license: cc0-1.0
pretty_name: Wheel of Heaven Knowledge Graph
language:
- en
tags:
- knowledge-graph
- comparative-religion
- comparative-mythology
- digital-humanities
- graph
size_categories:
- {size}
configs:
- config_name: nodes
  data_files: nodes.jsonl
- config_name: links
  data_files: links.jsonl
---

"""
    mirror_hf = f"Also on Kaggle: <https://www.kaggle.com/datasets/{KAGGLE_ID}>."
    (OUT / "hf" / "README.md").write_text(
        front + card(len(nodes), len(links), kinds, types, mirror_hf), encoding="utf-8")

    mirror_kg = f"Also on Hugging Face: <{HF_URL}>."
    meta = {
        "id": KAGGLE_ID,
        "title": "Wheel of Heaven Knowledge Graph",
        "subtitle": "Pages, topics, claims and sources of Wheel of Heaven as a graph",
        "description": card(len(nodes), len(links), kinds, types, mirror_kg),
        "licenses": [{"name": "CC0-1.0"}],
        # Kaggle accepts only tags from its own vocabulary; these two are valid
        # ("networks", "graph" and free-text terms are rejected).
        "keywords": ["history", "text"],
        "expectedUpdateFrequency": "monthly",
        "resources": KAGGLE_RESOURCES,
    }
    (OUT / "kaggle" / "dataset-metadata.json").write_text(
        json.dumps(meta, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(f"{len(nodes)} nodes, {len(links)} links -> {OUT.relative_to(ROOT)}/{{hf,kaggle}}")


if __name__ == "__main__":
    main()
