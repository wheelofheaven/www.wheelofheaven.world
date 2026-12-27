"""Build into a temporary sibling so a failed build leaves the last preview usable."""
import argparse
import ctypes
import errno
import os
from pathlib import Path
import subprocess
import sys
import tempfile

ROOT = Path(__file__).resolve().parent.parent
PREVIEW = ROOT / "public-meridian"


def exchange(build: Path, current: Path) -> bool:
    """Use a single directory exchange to keep in-flight requests routable."""
    if sys.platform not in {"darwin", "linux"}:
        return False
    libc = ctypes.CDLL(None, use_errno=True)
    source, destination = os.fsencode(build), os.fsencode(current)
    if sys.platform == "darwin" and hasattr(libc, "renamex_np"):
        code = libc.renamex_np(source, destination, 2)  # RENAME_SWAP
    elif sys.platform == "linux" and hasattr(libc, "renameat2"):
        cwd = -100  # AT_FDCWD
        code = libc.renameat2(cwd, source, cwd, destination, 2)  # RENAME_EXCHANGE
    else:
        return False
    if code == 0:
        return True
    error = ctypes.get_errno()
    if error in {errno.ENOTSUP, errno.ENOSYS, errno.EINVAL}:
        return False
    raise OSError(error, os.strerror(error), str(current))


def publish(build: Path, current: Path) -> None:
    if current.is_symlink() or (current.exists() and not (current / "index.html").is_file()):
        raise SystemExit("Expected a Zola output directory at public-meridian.")
    if not (build / "index.html").is_file():
        raise SystemExit("Preview build did not produce a home page.")
    if not current.exists():
        build.rename(current)
        return
    if exchange(build, current):
        return  # The old tree now lives in the temporary directory.
    previous = build.with_name("previous")
    current.rename(previous)
    try:
        build.rename(current)
    except OSError:
        previous.rename(current)
        raise


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--port", type=int, default=18348)
    args = parser.parse_args()
    os.environ.setdefault("RAYON_NUM_THREADS", "4")
    base = f"http://127.0.0.1:{args.port}"
    with tempfile.TemporaryDirectory(prefix=".meridian-preview-", dir=ROOT) as temp:
        build = Path(temp) / "build"
        subprocess.run(["zola", "build", "--base-url", base, "-o", str(build)], cwd=ROOT, check=True)
        publish(build, PREVIEW)
    print(f"Built preview for {base}")


if __name__ == "__main__":
    main()
