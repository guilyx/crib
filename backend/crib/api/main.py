"""CRIB local API.

    uv run crib-api            # http://localhost:8787
Serves the JSON API under /api, raw house data under /data, and the built web app (if any) at /.
"""
from __future__ import annotations

import json
import os
import shutil
import subprocess
import sys
import time
import uuid
from pathlib import Path
from typing import Any

from fastapi import FastAPI, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel

from ..paths import DATA_ROOT, HOUSES, JOBS, REPO_ROOT, WEB_DIST, house_dir, scene_dir

app = FastAPI(title="CRIB API", version="0.1.0")
app.add_middleware(CORSMiddleware, allow_origins=["*"], allow_methods=["*"], allow_headers=["*"])

MEDIA_EXT = {".jpg", ".jpeg", ".png", ".heic", ".webp", ".mp4", ".mov", ".m4v", ".webm", ".avi"}
IMG_EXT = {".jpg", ".jpeg", ".png", ".webp"}


def _read_json(p: Path, default: Any = None):
    if not p.exists():
        if default is not None:
            return default
        raise HTTPException(404, f"{p.name} not found")
    return json.loads(p.read_text())


def _write_json(p: Path, data: Any):
    p.parent.mkdir(parents=True, exist_ok=True)
    tmp = p.with_suffix(".tmp")
    tmp.write_text(json.dumps(data, indent=1, ensure_ascii=False))
    tmp.replace(p)


def _house(house_id: str) -> Path:
    try:
        d = house_dir(house_id)
    except ValueError:
        raise HTTPException(400, "bad house id")
    if not d.exists():
        raise HTTPException(404, "house not found")
    return d


# ----------------------------------------------------------------------------- houses
@app.get("/api/houses")
def list_houses():
    out = []
    if HOUSES.exists():
        for d in sorted(HOUSES.iterdir()):
            plan = d / "plan.json"
            if plan.exists():
                p = json.loads(plan.read_text())
                out.append({"id": d.name, "name": p.get("name", d.name), "levels": len(p.get("levels", []))})
    return out


def _blank_plan(house_id: str, name: str) -> dict:
    """A new project: one empty level on a bare site. Everything else is drawn in the app."""
    return {
        "id": house_id, "name": name, "units": "m",
        "footprint": {"width": 12.0, "depth": 9.0},
        # bare site: no driveway or retaining wall until the project defines one
        "site": {"groundZ": -0.2, "drivewayZ": -0.2, "driveway": [], "lot": [[-8, -8], [24, -8], [24, 20], [-8, 20]]},
        "levels": [{
            "id": "rdc", "name": "Rez-de-chaussée", "elevation": 0.0, "height": 2.5, "slab": 0.2,
            "rooms": [], "walls": [], "openings": [], "stairs": [], "floorHoles": [],
        }],
        "roof": {"type": "gable", "ridgeAxis": "x", "pitch": 0.0, "eave": 2.7, "overhang": 0.3, "chimneys": []},
        "photos": {}, "drawings": [],
    }


def _slug(name: str) -> str:
    out = "".join(c if c.isalnum() else "-" for c in name.lower()).strip("-")
    while "--" in out:
        out = out.replace("--", "-")
    return out[:40] or "projet"


@app.post("/api/houses")
def create_house(body: dict):
    name = (body.get("name") or "Nouveau projet").strip()
    base = _slug(name)
    hid, n = base, 2
    while (HOUSES / hid).exists():
        hid, n = f"{base}-{n}", n + 1
    src = body.get("copyFrom")
    if src:
        srcdir = _house(src)
        shutil.copytree(srcdir, HOUSES / hid, ignore=shutil.ignore_patterns("scenes", "media", "jobs"))
        plan = json.loads((HOUSES / hid / "plan.json").read_text())
        plan["id"], plan["name"] = hid, name
        _write_json(HOUSES / hid / "plan.json", plan)
    else:
        _write_json(HOUSES / hid / "plan.json", _blank_plan(hid, name))
    return {"id": hid, "name": name}


@app.patch("/api/houses/{house_id}")
def rename_house(house_id: str, body: dict):
    p = _house(house_id) / "plan.json"
    plan = json.loads(p.read_text())
    plan["name"] = (body.get("name") or plan.get("name", house_id)).strip()
    _write_json(p, plan)
    return {"ok": True, "name": plan["name"]}


@app.delete("/api/houses/{house_id}")
def delete_house(house_id: str):
    shutil.rmtree(_house(house_id))
    return {"ok": True}


@app.get("/api/houses/{house_id}/plan")
def get_plan(house_id: str):
    return _read_json(_house(house_id) / "plan.json")


@app.put("/api/houses/{house_id}/plan")
def put_plan(house_id: str, plan: dict):
    _write_json(_house(house_id) / "plan.json", plan)
    return {"ok": True}


EMPTY_DESIGN = {"version": 1, "items": [], "rooms": {}, "scenes": {}}


@app.get("/api/houses/{house_id}/design")
def get_design(house_id: str):
    return _read_json(_house(house_id) / "design.json", default=EMPTY_DESIGN)


@app.put("/api/houses/{house_id}/design")
def put_design(house_id: str, design: dict):
    design["savedAt"] = time.time()
    _write_json(_house(house_id) / "design.json", design)
    return {"ok": True, "savedAt": design["savedAt"]}


@app.get("/api/houses/{house_id}/photos")
def list_photos(house_id: str):
    d = _house(house_id) / "photos"
    if not d.exists():
        return []
    return sorted(f"photos/{p.name}" for p in d.iterdir() if p.suffix.lower() in IMG_EXT)


# ----------------------------------------------------------------------------- scenes (splats)
@app.get("/api/houses/{house_id}/scenes")
def list_scenes(house_id: str):
    d = _house(house_id) / "scenes"
    out = []
    if d.exists():
        for s in sorted(d.iterdir()):
            if not s.is_dir():
                continue
            meta = s / "scene.json"
            status = s / "status.json"
            m = json.loads(meta.read_text()) if meta.exists() else {}
            m["id"] = s.name
            m["status"] = json.loads(status.read_text()) if status.exists() else {"state": "unknown"}
            if m.get("file") and (s / m["file"]).exists():
                m["url"] = f"/data/houses/{house_id}/scenes/{s.name}/{m['file']}"
            out.append(m)
    return out


@app.delete("/api/houses/{house_id}/scenes/{name}")
def delete_scene(house_id: str, name: str):
    try:
        d = scene_dir(house_id, name)
    except ValueError:
        raise HTTPException(400, "bad scene name")
    if d.exists():
        shutil.rmtree(d)
    return {"ok": True}


# ----------------------------------------------------------------------------- media upload
@app.post("/api/houses/{house_id}/media/{batch}")
async def upload_media(house_id: str, batch: str, files: list[UploadFile]):
    if not batch.replace("-", "").replace("_", "").isalnum():
        raise HTTPException(400, "bad batch name")
    d = _house(house_id) / "media" / batch
    d.mkdir(parents=True, exist_ok=True)
    saved = []
    for f in files:
        name = Path(f.filename or "file").name
        if Path(name).suffix.lower() not in MEDIA_EXT:
            continue
        target = d / name
        with target.open("wb") as out:
            while chunk := await f.read(1 << 20):
                out.write(chunk)
        saved.append(name)
    return {"batch": batch, "saved": saved}


@app.post("/api/houses/{house_id}/drawings")
async def upload_drawing(house_id: str, files: list[UploadFile]):
    """Reference floor plans (an estate-agent plan, an architect's drawing, a photo of one) that the
    2D editor shows underneath the grid so the building can be traced over it."""
    d = _house(house_id) / "plans"
    d.mkdir(parents=True, exist_ok=True)
    plan_path = _house(house_id) / "plan.json"
    plan = json.loads(plan_path.read_text())
    plan.setdefault("drawings", [])
    saved = []
    for f in files:
        name = Path(f.filename or "plan.png").name
        if Path(name).suffix.lower() not in {".png", ".jpg", ".jpeg", ".webp", ".gif"}:
            continue
        with (d / name).open("wb") as out:
            while chunk := await f.read(1 << 20):
                out.write(chunk)
        entry = {"id": uuid.uuid4().hex[:8], "name": Path(name).stem, "file": f"plans/{name}"}
        plan["drawings"] = [x for x in plan["drawings"] if x.get("file") != entry["file"]] + [entry]
        saved.append(entry)
    _write_json(plan_path, plan)
    return {"saved": saved}


class VectorizeRequest(BaseModel):
    drawing: str                      # id of an imported reference drawing
    metresPerPx: float                # from the drawing's calibration in the editor
    origin: tuple[float, float] = (0.0, 0.0)
    minWall: float = 0.06
    maxWall: float = 0.60
    debug: bool = False


@app.post("/api/houses/{house_id}/vectorize")
def vectorize_plan(house_id: str, req: VectorizeRequest):
    """Read a reference drawing and return the walls, rooms and openings it contains.

    Nothing is written: the app applies the result as a normal (undoable) plan edit, so a bad
    detection is one Ctrl+Z away.
    """
    from crib.pipeline.vectorize import Options, as_level_patch, vectorize

    house = _house(house_id)
    plan = json.loads((house / "plan.json").read_text())
    drawing = next((d for d in plan.get("drawings", []) if d.get("id") == req.drawing), None)
    if not drawing:
        raise HTTPException(404, "drawing not found")
    path = house / drawing["file"]
    if not path.exists():
        raise HTTPException(404, "drawing file missing")
    if req.metresPerPx <= 0:
        raise HTTPException(400, "calibrate the drawing first")
    try:
        res = vectorize(path, Options(metres_per_px=req.metresPerPx, origin=tuple(req.origin),
                                      min_wall_m=req.minWall, max_wall_m=req.maxWall, debug=req.debug))
    except ValueError as e:
        raise HTTPException(400, str(e))
    return as_level_patch(res)


@app.get("/api/houses/{house_id}/media")
def list_media(house_id: str):
    d = _house(house_id) / "media"
    out = []
    if d.exists():
        for b in sorted(d.iterdir()):
            if b.is_dir():
                files = [p.name for p in sorted(b.iterdir()) if p.suffix.lower() in MEDIA_EXT]
                out.append({"batch": b.name, "count": len(files), "files": files[:500]})
    return out


# ----------------------------------------------------------------------------- reconstruction jobs
class ReconstructRequest(BaseModel):
    name: str
    batches: list[str]
    fps: float = 2.0
    max_size: int = 1600
    iters: int = 7000
    sh_degree: int = 1
    stages: list[str] = ["ingest", "sfm", "train", "export"]
    backend: str = "colmap"  # or "dust3r" for sparse photo sets
    room: str | None = None  # plan room id to pre-place the splat in


def _job_path(job_id: str) -> Path:
    return JOBS / f"{job_id}.json"


@app.post("/api/houses/{house_id}/reconstruct")
def reconstruct(house_id: str, req: ReconstructRequest):
    hd = _house(house_id)
    inputs = [hd / "media" / b for b in req.batches]
    for p in inputs:
        if not p.exists():
            raise HTTPException(400, f"unknown media batch {p.name}")
    try:
        out = scene_dir(house_id, req.name)
    except ValueError:
        raise HTTPException(400, "scene name: letters, digits, - and _ only")
    out.mkdir(parents=True, exist_ok=True)
    JOBS.mkdir(parents=True, exist_ok=True)
    job_id = uuid.uuid4().hex[:12]
    log = out / "log.txt"
    cmd = [sys.executable, "-m", "crib.pipeline.cli", "run",
           "--house", house_id, "--name", req.name,
           "--fps", str(req.fps), "--max-size", str(req.max_size),
           "--iters", str(req.iters), "--sh-degree", str(req.sh_degree),
           "--stages", ",".join(req.stages), "--backend", req.backend]
    if req.room:
        cmd += ["--room", req.room]
    for p in inputs:
        cmd += ["--input", str(p)]
    proc = subprocess.Popen(cmd, stdout=log.open("ab"), stderr=subprocess.STDOUT,
                            cwd=str(REPO_ROOT / "backend"), env={**os.environ, "PYTHONUNBUFFERED": "1"})
    job = {"id": job_id, "house": house_id, "scene": req.name, "pid": proc.pid, "cmd": cmd,
           "started": time.time(), "status": "running", "log": str(log)}
    _write_json(_job_path(job_id), job)
    return job


def _alive(pid: int) -> bool:
    try:
        os.kill(pid, 0)
    except ProcessLookupError:
        return False
    try:  # reap if it is our zombie child
        done, _ = os.waitpid(pid, os.WNOHANG)
        return done == 0
    except ChildProcessError:
        return True


def _refresh(job: dict) -> dict:
    if job["status"] == "running":
        status = Path(job["log"]).with_name("status.json")
        s = json.loads(status.read_text()) if status.exists() else {}
        if s.get("state") in ("done", "failed"):
            job["status"] = s["state"]
            job["error"] = s.get("error")
        elif not _alive(job["pid"]):
            job["status"] = "failed"
            job["error"] = "process exited without status"
        if job["status"] != "running":
            _write_json(_job_path(job["id"]), job)
    return job


@app.get("/api/jobs")
def list_jobs():
    if not JOBS.exists():
        return []
    jobs = [_refresh(json.loads(p.read_text())) for p in JOBS.glob("*.json")]
    return sorted(jobs, key=lambda j: -j["started"])


@app.get("/api/jobs/{job_id}")
def get_job(job_id: str, tail: int = 80):
    p = _job_path(job_id)
    if not p.exists():
        raise HTTPException(404, "job not found")
    job = _refresh(json.loads(p.read_text()))
    log = Path(job["log"])
    job["tail"] = log.read_text(errors="replace").splitlines()[-tail:] if log.exists() else []
    status = log.with_name("status.json")
    job["progress"] = json.loads(status.read_text()) if status.exists() else {}
    return job


@app.post("/api/jobs/{job_id}/cancel")
def cancel_job(job_id: str):
    p = _job_path(job_id)
    if not p.exists():
        raise HTTPException(404, "job not found")
    job = json.loads(p.read_text())
    try:
        os.kill(job["pid"], 15)
    except ProcessLookupError:
        pass
    job["status"] = "cancelled"
    _write_json(p, job)
    return job


@app.get("/api/system")
def system_info():
    info = {"cuda": False, "gpu": None, "gsplat": False}
    try:
        import torch  # noqa
        info["cuda"] = torch.cuda.is_available()
        if info["cuda"]:
            info["gpu"] = torch.cuda.get_device_name(0)
        import gsplat  # noqa
        info["gsplat"] = True
    except Exception:
        pass
    return info


# ----------------------------------------------------------------------------- static
DATA_ROOT.mkdir(parents=True, exist_ok=True)
app.mount("/data", StaticFiles(directory=str(DATA_ROOT)), name="data")

if WEB_DIST.exists():
    app.mount("/assets", StaticFiles(directory=str(WEB_DIST / "assets")), name="assets")

    @app.get("/{path:path}")
    def spa(path: str):
        target = WEB_DIST / path
        if path and target.is_file():
            return FileResponse(target)
        return FileResponse(WEB_DIST / "index.html")
else:
    @app.get("/")
    def root():
        return JSONResponse({"crib": "api", "hint": "run `pnpm build` to serve the web app from here, or `pnpm dev` for the dev server"})


def run():
    import uvicorn
    uvicorn.run("crib.api.main:app", host=os.environ.get("CRIB_HOST", "0.0.0.0"),
                port=int(os.environ.get("CRIB_PORT", "8787")), reload=os.environ.get("CRIB_RELOAD") == "1")


if __name__ == "__main__":
    run()
