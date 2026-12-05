"""Filesystem layout shared by the API and the pipeline.

<repo>/data/houses/<house_id>/
    plan.json          digitised floor plan (levels, rooms, walls, openings, stairs)
    design.json        interior-design state saved from the app
    photos/ plans/     reference imagery served to the app
    media/<batch>/     raw uploads (photos, videos) used for reconstruction
    scenes/<name>/     one reconstruction: images/, colmap/, splat.ply, scene.json, log.txt
"""
from __future__ import annotations

import os
from pathlib import Path

REPO_ROOT = Path(os.environ.get("CRIB_ROOT", Path(__file__).resolve().parents[2]))
DATA_ROOT = Path(os.environ.get("CRIB_DATA", REPO_ROOT / "data"))
HOUSES = DATA_ROOT / "houses"
JOBS = DATA_ROOT / "jobs"
WEB_DIST = REPO_ROOT / "apps" / "web" / "dist"


def _safe(s: str) -> bool:
    return bool(s) and s.replace("-", "").replace("_", "").isalnum()


def house_dir(house_id: str) -> Path:
    if not _safe(house_id):
        raise ValueError("bad house id")
    return HOUSES / house_id


def scene_dir(house_id: str, name: str) -> Path:
    if not _safe(name):
        raise ValueError("bad scene name")
    return house_dir(house_id) / "scenes" / name
