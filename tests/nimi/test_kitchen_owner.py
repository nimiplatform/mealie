"""Exercise the same private FastAPI worker that the desktop Host starts."""

import json
import os
import secrets
import subprocess
import sys
from contextlib import contextmanager
from pathlib import Path

import httpx


@contextmanager
def open_kitchen(directory: Path):
    root = Path(__file__).resolve().parents[2]
    key = secrets.token_hex(32)
    directory.mkdir(exist_ok=True)
    with (
        (directory / "worker.log").open("ab") as log,
        subprocess.Popen(
            [sys.executable, "-I", "-B", "-X", "utf8", str(root / "dev/kitchen-entry.py")],
            cwd=root,
            env={
                **{k: os.environ[k] for k in ("PATH", "HOME", "SYSTEMROOT", "TEMP", "TMPDIR") if k in os.environ},
                "PYTHONDONTWRITEBYTECODE": "1",
                "DATA_DIR": str(directory),
                "PRODUCTION": "true",
                "PYTHON_DOTENV_DISABLED": "1",
                "MEALIE_HOST_KEY": key,
                "NLTK_DATA": str(root / ".nimi/local/nltk_data"),
            },
            stdout=subprocess.PIPE,
            stdin=subprocess.PIPE,
            stderr=log,
            text=True,
        ) as worker,
    ):
        try:
            assert worker.stdout is not None
            line = worker.stdout.readline()
            assert line, (directory / "worker.log").read_text()[-1800:]
            port = json.loads(line)["ready"]
            with httpx.Client(
                base_url=f"http://127.0.0.1:{port}", headers={"x-mealie-host": key}, trust_env=False
            ) as client:
                yield client
        finally:
            assert worker.stdin is not None
            worker.stdin.close()
            try:
                worker.wait(timeout=10)
            except subprocess.TimeoutExpired:
                worker.kill()


def test_fresh_owner_kitchens_and_restart(tmp_path):
    with open_kitchen(tmp_path / "kitchen-a") as kitchen:
        owner = kitchen.get("/api/users/self").raise_for_status().json()
        assert owner["username"] == "nimi-kitchen-owner"
        assert not kitchen.get("/api/app/about/startup-info").raise_for_status().json()["isFirstLogin"]
        assert kitchen.post("/api/auth/token").status_code == 404
        assert kitchen.post("/api/households/invitations").status_code == 404
        slug = kitchen.post("/api/recipes", json={"name": "Garden Pea Toast"}).raise_for_status().json()
        recipe_id = kitchen.get(f"/api/recipes/{slug}").raise_for_status().json()["id"]
    with open_kitchen(tmp_path / "kitchen-b") as other:
        assert other.get("/api/users/self").raise_for_status().json()["id"] != owner["id"]
        assert other.get("/api/recipes").raise_for_status().json()["total"] == 0
        assert other.get(f"/api/recipes/{slug}").status_code == 404
    with open_kitchen(tmp_path / "kitchen-a") as reopened:
        assert reopened.get("/api/users/self").raise_for_status().json()["id"] == owner["id"]
        assert reopened.get(f"/api/recipes/{slug}").raise_for_status().json()["id"] == recipe_id
