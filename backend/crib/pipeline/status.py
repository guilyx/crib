"""Tiny progress reporter: writes <scene>/status.json which the API polls."""
from __future__ import annotations

import json
import time
from pathlib import Path


class Status:
    def __init__(self, scene: Path):
        self.path = scene / "status.json"
        self.data = {"state": "running", "stage": None, "progress": 0.0, "message": "", "updated": time.time()}

    def set(self, **kw):
        self.data.update(kw, updated=time.time())
        self.path.parent.mkdir(parents=True, exist_ok=True)
        tmp = self.path.with_suffix(".tmp")
        tmp.write_text(json.dumps(self.data))
        tmp.replace(self.path)
        if kw.get("message"):
            print(f"[{self.data.get('stage')}] {kw['message']}", flush=True)
