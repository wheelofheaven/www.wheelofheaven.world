"""Serve a local Meridian build without a file watcher or production navigation.

Run via mise run preview-meridian. Only published files in the output directory
are served. Redirect rules and headers use the site's own Cloudflare files.
"""
from __future__ import annotations

import argparse
import gzip
import mimetypes
import re
import sys
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import unquote, urlsplit

ROOT = Path(__file__).resolve().parent.parent
PUBLIC = ROOT / "public-meridian"
PRODUCTION = b"https://www.wheelofheaven.world"


def read_rules(src: Path):
    for row in src.read_text().splitlines():
        if not row or row.startswith("#"):
            continue
        parts = row.split()
        if len(parts) < 3:
            continue
        route, target, status = parts[:3]
        pattern = re.escape(route).replace(r"\*", "(?P<splat>.*)")
        pattern = re.sub(r":(\w+)", r"(?P<\1>[^/]+)", pattern)
        yield re.compile(pattern), target, int(status)


def read_headers(src: Path):
    rules = []
    for row in src.read_text().splitlines():
        if row.startswith("/"):
            pattern = re.escape(row.strip()).replace(r"\*", ".*")
            rules.append((re.compile(pattern), {}))
        elif row.startswith(" ") and ":" in row and rules:
            key, value = row.strip().split(":", 1)
            rules[-1][1][key] = value.strip()
    return rules


class Preview(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"

    def do_HEAD(self):
        self.do_GET(head=True)

    def do_GET(self, head=False):
        uri = urlsplit(self.path)
        path = unquote(uri.path)
        origin = f"http://127.0.0.1:{self.server.server_port}"
        if self.headers.get("Host", "") not in {f"127.0.0.1:{self.server.server_port}", f"localhost:{self.server.server_port}"}:
            return self.send_error(400)
        if not path.startswith("/") or any(ch in path for ch in "\n\r\x00\\") or ".." in path.split("/"):
            return self.send_error(400)
        # The build swaps the entire directory. Pick up its rules on the
        # next request without needing to restart a running review server.
        directory = self.server.root.stat()
        version = (directory.st_dev, directory.st_ino, directory.st_mtime_ns)
        if version != self.server.version:
            self.server.headers = read_headers(self.server.root / "_headers")
            self.server.redirects = list(read_rules(self.server.root / "_redirects"))
            self.server.version = version
        for pattern, target, status in self.server.redirects:
            match = pattern.fullmatch(path)
            if not match:
                continue
            for key, value in match.groupdict().items():
                target = target.replace(":" + key, value)
            if status == 200:
                path = target
                break
            if target.startswith("/") and not target.startswith("//") and path != target:
                if uri.query and "?" not in target:
                    target += "?" + uri.query
                return self.redirect(target)
        root = self.server.root
        file = (root / path.lstrip("/")).resolve()
        if not file.is_relative_to(root):
            return self.send_error(403)
        if file.is_dir():
            if not path.endswith("/"):
                return self.redirect(uri.path + "/" + ("?" + uri.query if uri.query else ""))
            file = file / "index.html"
        status = 200
        if not file.is_file():
            file = root / "404.html"
            status = 404
            if not file.is_file():
                return self.send_error(404)
        data = file.read_bytes()
        headers = {"Content-Type": mimetypes.guess_type(file.name)[0] or "application/octet-stream"}
        for pattern, additions in self.server.headers:
            if pattern.fullmatch(path):
                headers.update(additions)
        if file.suffix in {".html", ".xml", ".css", ".js", ".txt", ".json", ".svg", ".webmanifest"}:
            # The project also has absolute links in imported Markdown.
            # Resolve them locally while preserving external destinations.
            if file.suffix in {".html", ".xml", ".json"}:
                data = data.replace(PRODUCTION + b"/", origin.encode() + b"/")
            if headers["Content-Type"].startswith("text/") and "charset" not in headers["Content-Type"]:
                headers["Content-Type"] += "; charset=utf-8"
            if "gzip" in self.headers.get("Accept-Encoding", "") and len(data) > 1024:
                data = gzip.compress(data, compresslevel=5, mtime=0)
                headers["Content-Encoding"] = "gzip"
                headers["Vary"] = "Accept-Encoding"
        if file.suffix == ".html" and not path.endswith("/search-index/"):
            headers["Cache-Control"] = "no-cache"
        self.send_response(status)
        headers["Content-Length"] = str(len(data))
        for key, value in headers.items():
            self.send_header(key, value)
        self.end_headers()
        if not head:
            try:
                self.wfile.write(data)
            except (BrokenPipeError, ConnectionResetError):
                pass

    def redirect(self, target):
        self.send_response(302)
        self.send_header("Location", target)
        self.send_header("Content-Length", "0")
        self.end_headers()

    def log_message(self, fmt, *args):
        if len(args) > 1 and str(args[1]).startswith(("4", "5")):
            print(fmt % args, file=sys.stderr, flush=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--port", type=int, default=18348)
    parser.add_argument("--directory", default=PUBLIC, type=Path)
    args = parser.parse_args()
    root = args.directory.resolve()
    if not (root / "index.html").is_file() or not (root / "_headers").is_file():
        parser.error("Build the Meridian preview first.")
    server = ThreadingHTTPServer(("127.0.0.1", args.port), Preview)
    server.root = root
    server.version = None
    print(f"Serving {root} at http://127.0.0.1:{args.port}/", flush=True)
    server.serve_forever()


if __name__ == "__main__":
    main()
