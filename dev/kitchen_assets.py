"""Prepare the same pinned ingredient-parser weights for development, tests and the frozen kitchen."""

import hashlib
import io
import urllib.request
import zipfile
from pathlib import Path


def prepare_tagger() -> Path:
    local = Path(__file__).resolve().parents[1] / ".nimi/local"
    name = "averaged_perceptron_tagger_eng"
    url = f"https://raw.githubusercontent.com/nltk/nltk_data/gh-pages/packages/taggers/{name}.zip"
    cache = local / "freeze" / f"{name}.zip"
    if cache.exists():
        content = cache.read_bytes()
    else:
        with urllib.request.urlopen(url, timeout=60) as download:
            content = download.read()
    if hashlib.sha256(content).hexdigest() != "6025f530624335c67d6547d44757b357b4e79bae030a0383e9887a92c1718f0b":
        raise ValueError(f"Unexpected upstream ingredient tagger digest: {name}")
    if not cache.exists():
        cache.parent.mkdir(parents=True, exist_ok=True)
        cache.write_bytes(content)
    model = local / "nltk_data"
    with zipfile.ZipFile(io.BytesIO(content)) as archive:
        archive.extractall(model / "taggers")
    return model


if __name__ == "__main__":
    prepare_tagger()
