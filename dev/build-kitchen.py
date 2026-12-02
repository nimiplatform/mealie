"""Freeze the actual FastAPI kitchen, its Alembic/seed assets and media tools, for this OS."""

import os
import shutil
import subprocess
import sys
from importlib.metadata import distribution
from pathlib import Path

import PyInstaller.__main__
from kitchen_assets import prepare_tagger

root = Path(__file__).resolve().parents[1]
work = root / ".nimi/local/freeze"
model = prepare_tagger()

collect = []
for package in (
    "mealie",
    "recipe_scrapers",
    "ingredient_parser",
    "yt_dlp",
    "apprise",
    "uvicorn",
    "alembic",
    "curl_cffi",
    "extruct",
    "pint",
    "language_tags",
):
    collect.extend(["--collect-all", package])
PyInstaller.__main__.run(
    [
        "--noconfirm",
        "--clean",
        "--onedir",
        "--name",
        "mealie-kitchen",
        "--paths",
        str(root),
        "--distpath",
        str(work / "dist"),
        "--workpath",
        str(work / "build"),
        "--specpath",
        str(work),
        "--add-data",
        f"{model}{os.pathsep}nltk_data",
        "--copy-metadata",
        "mealie",
        *collect,
        str(root / "dev/kitchen-entry.py"),
    ]
)
bundle = work / "dist/mealie-kitchen"
ffmpeg = bundle / ("ffmpeg.exe" if sys.platform == "win32" else "ffmpeg")
# Ship only the executable from the locked wheel, not an environment override or a system FFmpeg.
wheel = distribution("imageio-ffmpeg")
files = wheel.files or ()
binaries = [f for f in files if f.parts[:2] == ("imageio_ffmpeg", "binaries") and f.name.startswith("ffmpeg-")]
licenses = [f for f in files if f.parts[-2:] == ("licenses", "LICENSE")]
if len(binaries) != 1 or len(licenses) != 1:
    raise RuntimeError("Expected one FFmpeg executable and one imageio-ffmpeg license in the locked wheel")
shutil.copy2(wheel.locate_file(binaries[0]), ffmpeg)
notices = bundle / "licenses"
notices.mkdir(exist_ok=True)
shutil.copyfile(wheel.locate_file(licenses[0]), notices / "imageio-ffmpeg.txt")
with (notices / "FFmpeg.txt").open("wb") as notice:
    notice.write(f"imageio-ffmpeg {wheel.version}: {binaries[0].name}\n".encode())
    for arg in ("-version", "-L"):
        subprocess.run([ffmpeg, "-hide_banner", arg], check=True, stdout=notice, stderr=subprocess.STDOUT)
