"""Keep the last local preview intact during builds and publication."""
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

import build_preview as preview


class PreviewTests(unittest.TestCase):
    def setUp(self):
        workspace = tempfile.TemporaryDirectory()
        self.addCleanup(workspace.cleanup)
        root = Path(workspace.name)
        self.current = root / "public"
        self.build = root / "temporary" / "build"
        self.build.mkdir(parents=True)
        (self.build / "index.html").write_text("new")

    def original(self):
        self.current.mkdir()
        (self.current / "index.html").write_text("original")

    def test_first_preview(self):
        preview.publish(self.build, self.current)
        self.assertEqual((self.current / "index.html").read_text(), "new")

    def test_exchange(self):
        self.original()
        if not preview.exchange(self.build, self.current):
            self.skipTest("No native directory exchange on this filesystem")
        self.assertEqual((self.current / "index.html").read_text(), "new")
        self.assertEqual((self.build / "index.html").read_text(), "original")

    def test_incomplete_output_does_not_replace_preview(self):
        self.original()
        (self.build / "index.html").unlink()
        with self.assertRaises(SystemExit):
            preview.publish(self.build, self.current)
        self.assertEqual((self.current / "index.html").read_text(), "original")

    def test_no_replacement_of_symlink(self):
        self.current.symlink_to(self.build, target_is_directory=True)
        with self.assertRaises(SystemExit):
            preview.publish(self.build, self.current)
        self.assertTrue(self.current.is_symlink())

    def test_portable_publish_rolls_back_failure(self):
        self.original()
        rename = Path.rename

        def failing_rename(source, target):
            if source == self.build:
                raise OSError("simulated failure")
            return rename(source, target)

        with patch.object(preview, "exchange", return_value=False), patch.object(Path, "rename", failing_rename):
            with self.assertRaises(OSError):
                preview.publish(self.build, self.current)
        self.assertEqual((self.current / "index.html").read_text(), "original")
        self.assertEqual((self.build / "index.html").read_text(), "new")


if __name__ == "__main__":
    unittest.main()
