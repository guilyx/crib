"""Every test runs against a throwaway data root and a fake web build, never the repo's data."""
from __future__ import annotations

import importlib
import json
import sys

import pytest
from fastapi.testclient import TestClient


@pytest.fixture
def env(tmp_path, monkeypatch):
    root = tmp_path / "repo"
    dist = root / "apps" / "web" / "dist"
    (dist / "assets").mkdir(parents=True)
    (dist / "index.html").write_text("<!doctype html><title>CRIB</title>")
    (dist / "assets" / "app-abc123.js").write_text("console.log(1)")
    (dist / "manifest.webmanifest").write_text('{"name": "Crib"}')
    (tmp_path / "secret.txt").write_text("TOP SECRET")
    data = root / "data"
    house = data / "houses" / "demo"
    house.mkdir(parents=True)
    (house / "plan.json").write_text(json.dumps({"id": "demo", "name": "Demo", "levels": [], "drawings": []}))
    (house / "media" / "batch1").mkdir(parents=True)
    monkeypatch.setenv("CRIB_ROOT", str(root))
    monkeypatch.setenv("CRIB_DATA", str(data))
    monkeypatch.delenv("CRIB_ALLOWED_HOSTS", raising=False)
    monkeypatch.delenv("CRIB_CORS_ORIGINS", raising=False)
    # paths and the app read the environment at import time
    for mod in [m for m in sys.modules if m.startswith("crib")]:
        del sys.modules[mod]
    main = importlib.import_module("crib.api.main")
    return {"root": root, "data": data, "house": house, "app": main.app, "tmp": tmp_path}


@pytest.fixture
def client(env):
    with TestClient(env["app"], base_url="http://localhost:8787") as c:
        yield c
