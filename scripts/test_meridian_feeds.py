"""Exercise the actual feed templates. Run with mise exec -- python3 scripts/test_meridian_feeds.py."""

from pathlib import Path
import shutil
import subprocess
import tempfile
import unittest
from xml.etree import ElementTree as ET

TEMPLATES = Path(__file__).resolve().parents[1] / "themes/meridian/templates"
SITE = "https://example.invalid/"
LANG = "{http://www.w3.org/XML/1998/namespace}lang"
ATOM = "{http://www.w3.org/2005/Atom}"
CREATOR = "{http://purl.org/dc/elements/1.1/}creator"


class FeedTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        scratch = tempfile.TemporaryDirectory()
        cls.addClassCleanup(scratch.cleanup)
        root = Path(scratch.name)
        cls.output = root / "public"
        templates = root / "templates"
        (templates / "partials").mkdir(parents=True)
        (templates / "macros").mkdir()
        for name in ("atom.xml", "rss.xml", "partials/feed.xml", "macros/meridian.html"):
            shutil.copyfile(TEMPLATES / name, templates / name)
        for name in ("index.html", "section.html", "page.html"):
            (templates / name).write_text("Fixture", encoding="utf-8")
        (root / "config.toml").write_text(
            'base_url = "https://example.invalid"\ntitle = "Fixture"\n'
            'description = "English"\ngenerate_feeds = true\n'
            'feed_filenames = ["atom.xml","rss.xml"]\nfeed_limit = 2\n'
            '[extra]\nauthor = "Publisher"\n[languages.he]\ntitle = "Fixture"\ngenerate_feeds = true\n'
            'feed_filenames = ["atom.xml","rss.xml"]\n',
            encoding="utf-8",
        )

        def write(path, metadata):
            dest = root / "content" / path
            dest.parent.mkdir(parents=True, exist_ok=True)
            dest.write_text(f"+++\n{metadata}\n+++\nBody & *text*.\n", encoding="utf-8")

        for prefix in ("", "he/"):
            description = "תיאור" if prefix else "English"
            write(prefix + "_index.md", f'title = "Home"\ndescription = "{description}"')
            write(prefix + "articles/_index.md", 'title = "A & B"\ndescription = "Series"\ngenerate_feeds = true')
            write(prefix + "articles/story.md", 'title = "A & B"\ndate = 2026-01-05\n[extra]\nauthor = "Editor"')
        write("sources/_index.md", 'title = "Sources"')
        write("sources/tradition/_index.md", 'title = "Traditions"')
        write("sources/tradition/older.md", 'title = "Older"\ndate = 2026-01-04')
        write("last.md", 'title = "Too old"\ndate = 2026-01-01')
        write("omitted.md", 'title = "Hidden"\ndate = 2026-01-06\n[extra]\nnoindex = true')
        write("draft.md", 'title = "Draft"\ndate = 2026-01-07\ndraft = true')
        subprocess.run(["zola", "build"], cwd=root, check=True, stdout=subprocess.DEVNULL)

    def feeds(self, path):
        atom = ET.parse(self.output / path / "atom.xml").getroot()
        rss = ET.parse(self.output / path / "rss.xml").find("channel")
        for feed, name in ((atom, "atom.xml"), (rss, "rss.xml")):
            link = feed.find(f"{ATOM}link[@rel='self']")
            self.assertEqual(link.attrib["href"], SITE + path + name)
        return atom, rss

    def test_root_selects_distinct_published_pages_before_applying_limit(self):
        atom, rss = self.feeds("")
        expected = [SITE + "articles/story/", SITE + "sources/tradition/older/"]
        self.assertEqual([e.findtext(ATOM + "id") for e in atom.findall(ATOM + "entry")], expected)
        self.assertEqual([e.findtext("guid") for e in rss.findall("item")], expected)
        self.assertEqual([e.findtext(CREATOR) for e in rss.findall("item")], ["Editor", "Publisher"])
        self.assertEqual(atom.attrib[LANG], "en")
        self.assertEqual(rss.findtext("language"), "en")

    def test_localized_root_serves_its_own_edition_in_both_formats(self):
        atom, rss = self.feeds("he/")
        self.assertEqual(atom.findtext(ATOM + "title"), "Fixture - עברית")
        self.assertEqual(rss.findtext("title"), "Fixture - עברית")
        self.assertEqual(atom.findtext(ATOM + "subtitle"), "תיאור")
        self.assertEqual(rss.findtext("description"), "תיאור")
        self.assertEqual(atom.attrib[LANG], "he")
        self.assertEqual(rss.findtext("language"), "he")
        self.assertEqual(rss.findtext("link"), SITE + "he/")
        expected = [SITE + "he/articles/story/"]
        self.assertEqual([e.findtext(ATOM + "id") for e in atom.findall(ATOM + "entry")], expected)
        self.assertEqual([e.findtext("guid") for e in rss.findall("item")], expected)

    def test_localized_section_retains_language_links_and_escaped_content(self):
        atom, rss = self.feeds("he/articles/")
        entry = atom.find(ATOM + "entry")
        item = rss.find("item")
        self.assertEqual([atom.attrib[LANG], entry.attrib[LANG], rss.findtext("language")], ["he"] * 3)
        self.assertEqual(entry.findtext(ATOM + "id"), SITE + "he/articles/story/")
        self.assertEqual(item.findtext("link"), SITE + "he/articles/story/")
        self.assertEqual(entry.findtext(ATOM + "title"), "A & B")
        self.assertEqual(entry.findtext(f"{ATOM}author/{ATOM}name"), "Editor")
        self.assertEqual(atom.findtext(ATOM + "subtitle"), "Series")
        self.assertEqual(item.findtext("description"), entry.findtext(ATOM + "content"))
        self.assertIn("Body &amp; <em>text</em>", item.findtext("description"))


if __name__ == "__main__":
    unittest.main()
