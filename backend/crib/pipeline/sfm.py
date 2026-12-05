"""Stage 2 – structure from motion with pycolmap.

images/ -> colmap/database.db -> colmap/sparse/0 -> colmap/undistorted/{images,sparse}
Also writes colmap/cameras.json (poses in the app's coordinate convention) for visualisation.
"""
from __future__ import annotations

import json
import shutil
from pathlib import Path

import numpy as np
import pycolmap

from .status import Status


def _cam_from_world(img):
    """pycolmap < 4 exposes a property, >= 4 a method."""
    cfw = img.cam_from_world
    return cfw() if callable(cfw) else cfw


def _largest(models: dict) -> pycolmap.Reconstruction:
    return max(models.values(), key=lambda r: r.num_reg_images())


def run_sfm(scene: Path, status: Status, sequential: bool | None = None, use_gpu: bool = False):
    images = scene / "images"
    colmap = scene / "colmap"
    if colmap.exists():
        shutil.rmtree(colmap)
    colmap.mkdir(parents=True)
    db = colmap / "database.db"
    sparse = colmap / "sparse"
    sparse.mkdir()

    n = len(list(images.glob("*.jpg")))
    if n < 3:
        raise RuntimeError(f"need at least 3 images, got {n}")
    if sequential is None:
        # video frames are named <stem>_00001.jpg; photos are arbitrary -> exhaustive
        names = [p.name for p in images.glob("*.jpg")]
        sequential = sum(1 for nm in names if nm[-10:-4].startswith("_") and nm[-9:-4].isdigit()) > 0.7 * n

    device = pycolmap.Device.cuda if use_gpu else pycolmap.Device.cpu
    status.set(stage="sfm", progress=0.05, message=f"feature extraction on {n} images")
    ext = pycolmap.FeatureExtractionOptions()
    ext.sift.max_num_features = 8192
    ext.max_image_size = 2000
    reader = pycolmap.ImageReaderOptions()
    reader.camera_model = "OPENCV"
    pycolmap.extract_features(
        db, images,
        camera_mode=pycolmap.CameraMode.SINGLE if sequential else pycolmap.CameraMode.AUTO,
        reader_options=reader, extraction_options=ext, device=device,
    )
    status.set(stage="sfm", progress=0.3, message="matching (sequential)" if sequential else "matching (exhaustive)")
    match = pycolmap.FeatureMatchingOptions()
    match.guided_matching = True
    if sequential:
        pair = pycolmap.SequentialPairingOptions()
        pair.overlap = 15
        pair.quadratic_overlap = True
        pair.loop_detection = False
        pycolmap.match_sequential(db, matching_options=match, pairing_options=pair, device=device)
        if n <= 200:  # cheap enough: also match every pair so different videos / loops connect
            pycolmap.match_exhaustive(db, matching_options=match, device=device)
    else:
        pycolmap.match_exhaustive(db, matching_options=match, device=device)

    status.set(stage="sfm", progress=0.6, message="incremental mapping")
    opts = pycolmap.IncrementalPipelineOptions()
    opts.min_num_matches = 12
    models = pycolmap.incremental_mapping(db, images, sparse, options=opts)
    if not models:
        raise RuntimeError("COLMAP could not reconstruct any model — need more overlapping views")
    rec = _largest(models)
    status.set(stage="sfm", progress=0.85,
               message=f"registered {rec.num_reg_images()}/{n} images, {rec.num_points3D()} points")
    if rec.num_reg_images() < 3:
        raise RuntimeError("fewer than 3 images registered")

    best = sparse / "best"
    best.mkdir(exist_ok=True)
    rec.write(best)

    und = colmap / "undistorted"
    pycolmap.undistort_images(und, best, images)
    status.set(stage="sfm", progress=0.95, message="undistorted images")

    write_cameras_json(pycolmap.Reconstruction(und / "sparse"), colmap / "cameras.json")
    status.set(stage="sfm", progress=1.0, message="sfm done")
    return rec.num_reg_images(), rec.num_points3D()


def write_cameras_json(rec: pycolmap.Reconstruction, out: Path):
    cams = []
    for img in rec.images.values():
        cam = rec.cameras[img.camera_id]
        c2w = np.eye(4)
        w2c = _cam_from_world(img).matrix()  # 3x4
        R, t = w2c[:, :3], w2c[:, 3]
        c2w[:3, :3] = R.T
        c2w[:3, 3] = -R.T @ t
        cams.append({"name": img.name, "c2w": c2w.tolist(), "w": cam.width, "h": cam.height,
                     "fx": float(cam.params[0]), "fy": float(cam.params[1])})
    pts = np.array([p.xyz for p in rec.points3D.values()]) if rec.num_points3D() else np.zeros((0, 3))
    out.write_text(json.dumps({"cameras": cams, "center": pts.mean(0).tolist() if len(pts) else [0, 0, 0],
                               "extent": float(np.percentile(np.linalg.norm(pts - pts.mean(0), axis=1), 95)) if len(pts) else 1.0}))
