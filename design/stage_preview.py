"""Prepare a fresh, allowlisted Pages directory. Does not deploy or configure Access."""
from pathlib import Path
import shutil
import sys

from PIL import Image

DESIGN = Path(__file__).resolve().parent
ROOT = DESIGN.parent
PORTAL = DESIGN / "preview"
FILES = {
    "index.html": PORTAL / "index.html",
    "404.html": PORTAL / "404.html",
    "_headers": PORTAL / "_headers",
    "v1/index.html": ROOT / "index.html",
    "v2/index.html": ROOT / "v2.html",
    "v4/index.html": ROOT / "v4.html",
    "v4-1/index.html": ROOT / "v4.1.html",
    "v5-1/index.html": ROOT / "v5.1.html",
    "v5-2/index.html": ROOT / "v5.2.html",
    "v5-3/index.html": ROOT / "v5.3.html",
    "v6-5/index.html": ROOT / "v6.5.html",
    "v6-4/index.html": ROOT / "v6.4.html",
    "v6-3/index.html": ROOT / "v6.3.html",
    "v6-2/index.html": ROOT / "v6.2.html",
    "v6-1-1/index.html": ROOT / "v6.1.1.html",
    "v6-1/index.html": ROOT / "v6.1.html",
    "v5-4/index.html": ROOT / "v5.4.html",
}


def stage(target):
    cover = ROOT / "samples" / "lake.jpg"
    for source in [*FILES.values(), cover]:
        if not source.is_file() or source.resolve() != source:
            raise ValueError(f"Expected a local regular file: {source}")
    target.mkdir(exist_ok=False)
    for name, source in FILES.items():
        dest = target / name
        dest.parent.mkdir(exist_ok=True)
        shutil.copyfile(source, dest)
    with Image.open(cover) as image:
        image.thumbnail((1280, 960), Image.Resampling.LANCZOS)
        image.save(target / "cover.webp", quality=82)
    print("Local staging only:", target)


if __name__ == "__main__":
    if len(sys.argv) != 2:
        raise SystemExit("Usage: python3 design/stage_preview.py NEW_DIRECTORY")
    stage(Path(sys.argv[1]))
