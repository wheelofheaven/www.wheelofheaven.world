"""Exercise Meridian's editorial refresh in temporary directories only."""

import json
import os
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import build_graph as graph
import build_sources as sources
import build_meridian_directory as directory
import build_translations_manifest as routes


class RefreshTests(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        self.content = self.root / "content"
        self.tracked = []
        self.enterContext(patch.object(graph, "ROOT", self.root))
        self.enterContext(patch.object(routes, "CONTENT_ROOT", self.content))
        self.enterContext(patch.object(routes, "tracked_md_files", return_value=self.tracked))
        self.enterContext(patch.object(directory, "PROJECT_ROOT", self.root))

    def write(self, name, text):
        path = self.root / name
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(text, encoding="utf-8")
        return path

    def page(self, path, header="", *, tracked=False):
        file = self.write("content/" + path, f'+++\ntitle = "Test"\n{header}\n+++\n')
        if tracked:
            self.tracked.append(file)
        return file

    def catalog(self):
        data = routes.build_manifest()
        self.write("data/translations.json", json.dumps(data))
        self.write("data/library/catalog.json", '{"books":[]}')
        self.write("data/sources.json", '{"sources":[]}')
        self.write("data/meridian.json", '{"en":{"writing":"Writing"},"he":{"writing":"פרסומים"}}')
        self.write("config.toml", '[translations]\nnavbarSources="Sources"\n'
                   '[languages.he.translations]\nnavbarSources="מקורות"\n')
        result = directory.collect()
        self.assertEqual(set(data["paths"]), {item["p"] for item in result["entries"]})
        return data["paths"], result

    def test_refresh_sees_replacements_before_staging_but_skips_editorial_drafts(self):
        self.page("topics/_index.md", tracked=True)
        self.page("topics/manual.md", tracked=True)
        self.page("topics/draft.md", "draft = true", tracked=True)
        self.page("topics/new-essay.md")
        self.page("he/wiki/unpublished.md", "[extra]\ngenerated = true")
        self.write("content/he/topics/unfinished.md", "Notes")
        self.tracked.append(self.content / "he/sources/_generated/gone.md")
        self.page("he/sources/_generated/added.md", 'path = "/he/sources/added/"')
        self.page("he/topics/old.md", "[extra]\ngenerated = true", tracked=True)
        base = self.content / "he/topics"
        graph.write_topic_pages({"topics": {"renamed": {"description": "D", "name": "T"}}}, base)
        graph.write_index_stub(base, "Topics", "D")
        self.assertFalse((base / "old.md").exists())
        self.assertEqual((base / "unfinished.md").read_text(), "Notes")
        paths, _ = self.catalog()
        self.assertEqual(paths, {
            "topics": ["en", "he"], "topics/manual": ["en"],
            "sources/added": ["he"], "topics/renamed": ["he"]
        })

    def test_generated_topics_cannot_overwrite_authored_files(self):
        for name in ("topics/current.md", "topics/_index.md"):
            target = self.page(name)
            before = target.read_bytes()
            with self.assertRaisesRegex(ValueError, "authored topic"):
                if target.name == "_index.md":
                    graph.write_index_stub(target.parent, "Replacement", "Sample")
                else:
                    graph.write_topic_pages({"topics": {"current": {"description": "D", "name": "T"}}}, target.parent)
            self.assertEqual(target.read_bytes(), before)

    def test_graph_needs_catalogue_and_all_records(self):
        core = self.root / "core"
        with self.assertRaisesRegex(ValueError, "WOH_CORE_DIR"):
            graph.load_claims(core)
        self.write("core/model/catalog.json", '{"claims":[]}')
        with self.assertRaisesRegex(ValueError, "No claims"):
            graph.load_claims(core)
        self.write("core/model/catalog.json", '{"claims":[{"record":"claims/example.json"}]}')
        with self.assertRaisesRegex(ValueError, "Missing core claim"):
            graph.load_claims(core)
        self.write("core/model/claims/example.json", '{"statement":"Test"}')
        with (
            patch.dict(os.environ, WOH_CORE_DIR=str(core)),
            patch.object(sys, "argv", ["build_graph.py", "--check-core"]),
            patch.object(graph, "build") as build,
        ):
            graph.main()
            build.assert_not_called()

    def test_source_section_keeps_its_children_out_of_private_paths(self):
        en = self.content / "sources/_generated"
        he = self.content / "he/sources/_generated"
        self.page("sources/_generated/retired.md", tracked=True)
        with (
            patch.object(sources, "CONTENT_ROOT", self.content),
            patch.object(sources, "SOURCE_PAGES_DIR", en),
            patch.object(sources, "SOURCE_PAGE_LOCALES", ("en", "he")),
        ):
            for _ in range(2):
                sources.write_source_pages([{"name": "Wheel", "id": "example", "note": "Test"}])
        for folder in (en, he):
            self.assertEqual(sorted(p.name for p in folder.glob("*.md")), ["_index.md", "example.md"])
            meta = routes.frontmatter(folder / "_index.md")
            self.assertTrue(meta["title"])
            self.assertFalse(meta["render"])
            self.assertTrue(meta["extra"]["noindex"])
        paths, _ = self.catalog()
        self.assertEqual(paths, {"sources/example": ["en", "he"]})

    def test_directory_uses_local_headings_before_grouping(self):
        for prefix in ("", "he/"):
            for section in ("articles", "sources"):
                self.page(prefix + section + "/_index.md", tracked=True)
        _, data = self.catalog()
        labels = {item["p"]: item for item in data["entries"]}
        self.assertEqual(labels["articles"]["t"], "Writing")
        self.assertEqual(labels["sources"]["i"]["he"], "מקורות")
        self.assertEqual([initial for initial, _ in data["groups"]["he"]], ["מ", "פ"])

    def test_wiki_previews_use_each_editions_own_metadata(self):
        self.page("wiki/wheel.md", 'description = "Default"\n[extra]\nseo_description = "The **wheel**"', tracked=True)
        self.page("he/wiki/wheel.md", 'description = "  <b>גלגל</b>   השמים "', tracked=True)
        self.page("wiki/sky.md", '[extra]\ntldr = "Sky only"', tracked=True)
        _, result = self.catalog()
        self.assertEqual(result["previews"], {
            "en": {"wiki/wheel": ["Test", "The wheel"], "wiki/sky": ["Test", "Sky only"]},
            "he": {"wiki/wheel": ["Test", "גלגל השמים"]},
        })
        self.assertEqual(directory.preview_text({"description": "天" * 112}, "ja"), "天" * 100 + "…")
        start = "天" * 50 + "。"
        self.assertEqual(directory.preview_text({"description": start + "天" * 80}, "zh-Hant"), start)

    def test_script_specific_indexes(self):
        groups = directory.alphabets({
            "ja": ["1 Kings", "Alpha", "百科事典", "アダム", "あさ", "創世記", "未登録"],
            "ko": ["한글", "창세기", "까치", "가나안", "Alpha"],
            "zh": ["一", "创世记", "Elohim", "China", "岁差"],
            "zh-Hant": ["創世記", "一", "木", "Elohim", "龍"],
            "en": ["Genesis 10", "Genesis 2", "Éden", "Elohim", "1 Kings"],
        })
        self.assertEqual(groups["ja"], [["あ", [4, 3]], ["さ", [5]], ["は", [2]],
                                        ["漢字", [6]], ["A", [1]], ["0–9", [0]]])
        self.assertEqual(groups["ko"], [["ㄱ", [3, 2]], ["ㅊ", [1]], ["ㅎ", [0]], ["A", [4]]])
        self.assertEqual(groups["zh"], [["C", [1, 3]], ["E", [2]], ["S", [4]], ["Y", [0]]])
        self.assertEqual(groups["zh-Hant"], [["1劃", [1]], ["4劃", [2]], ["12劃", [0]],
                                             ["16劃", [4]], ["E", [3]]])
        self.assertEqual(groups["en"], [["E", [2, 3]], ["G", [1, 0]], ["0–9", [4]]])

    def test_wiki_keeps_old_letter_links(self):
        entries = [{"p": "wiki/elohim"}, {"p": "library/job"}, {"p": "wiki/eden"}]
        names = ["エロヒム", "ヨブ記", "エデン"]
        result = directory.encyclopedia(entries, names, directory.alphabets({"ja": names})["ja"])
        self.assertEqual(result, {
            "groups": [["あ", ["eden", "elohim"]]], "aliases": {"eden": "エ"}
        })


if __name__ == "__main__":
    unittest.main()
