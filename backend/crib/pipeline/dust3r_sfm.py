"""Stage 2 (alternative) – sparse-view reconstruction with DUSt3R.

For unordered photos with little overlap (where COLMAP registers almost nothing), DUSt3R predicts
dense point maps for every image pair and a global alignment recovers camera poses + intrinsics.
Output is written in COLMAP text format to colmap/undistorted/{images,sparse} so the gsplat
training stage runs unchanged. Point cloud scale is DUSt3R's (roughly metric).
"""
from __future__ import annotations

import shutil
import sys
from pathlib import Path

import numpy as np

from ..paths import REPO_ROOT
from .status import Status

DUST3R_DIR = REPO_ROOT / "backend" / "third_party" / "dust3r"
MODEL = "naver/DUSt3R_ViTLarge_BaseDecoder_512_dpt"


def _rotmat_to_quat_wxyz(R: np.ndarray) -> np.ndarray:
    from scipy.spatial.transform import Rotation
    x, y, z, w = Rotation.from_matrix(R).as_quat()
    return np.array([w, x, y, z])


def run_dust3r(scene: Path, status: Status, size: int = 512, niter: int = 300, min_conf: float = 3.0,
               max_points: int = 400_000, max_images: int = 24):
    import torch
    from PIL import Image
    sys.path.insert(0, str(DUST3R_DIR))
    from dust3r.cloud_opt import GlobalAlignerMode, global_aligner
    from dust3r.image_pairs import make_pairs
    from dust3r.inference import inference
    from dust3r.model import AsymmetricCroCo3DStereo
    from dust3r.utils.image import load_images

    images = scene / "images"
    every = sorted(p for p in images.glob("*.jpg"))
    if len(every) < 2:
        raise RuntimeError("need at least 2 images")
    # global alignment is quadratic in views: past the cap, spread the pick over the whole set
    # rather than keeping the first N by name (one corner of the room)
    picks = np.linspace(0, len(every) - 1, min(max_images, len(every))).round().astype(int)
    files = [every[i] for i in dict.fromkeys(picks.tolist())]
    dev = torch.device("cuda")
    note = f" (of {len(every)}: dust3r is capped at {max_images})" if len(files) < len(every) else ""
    status.set(stage="sfm", progress=0.05, message=f"dust3r: loading model for {len(files)} images{note}")
    model = AsymmetricCroCo3DStereo.from_pretrained(MODEL).to(dev).eval()

    if len(files) > 10 and size > 384:
        size = 384  # global alignment keeps every pair's point maps on the GPU: fit 4 GB for bigger sets
    imgs = load_images([str(f) for f in files], size=size, verbose=False)
    pairs = make_pairs(imgs, scene_graph="complete", symmetrize=True)
    status.set(stage="sfm", progress=0.15, message=f"dust3r: inference on {len(pairs)} pairs")
    with torch.no_grad():
        out = inference(pairs, model, dev, batch_size=1, verbose=False)
    del model
    torch.cuda.empty_cache()

    status.set(stage="sfm", progress=0.6, message="dust3r: global alignment")
    mode = GlobalAlignerMode.PointCloudOptimizer if len(imgs) > 2 else GlobalAlignerMode.PairViewer
    aligner = global_aligner(out, device=dev, mode=mode, min_conf_thr=min_conf)
    if mode == GlobalAlignerMode.PointCloudOptimizer:
        aligner.compute_global_alignment(init="mst", niter=niter, schedule="cosine", lr=0.01)

    poses = aligner.get_im_poses().detach().cpu().numpy()          # N,4,4 cam2world
    K = aligner.get_intrinsics().detach().cpu().numpy()             # N,3,3 at dust3r resolution
    pts = [p.detach().cpu().numpy() for p in aligner.get_pts3d()]   # N × (H,W,3)
    masks = [m.detach().cpu().numpy() for m in aligner.get_masks()] # N × (H,W) bool
    rgbs = [np.asarray(im["img"][0].permute(1, 2, 0).cpu().numpy()) for im in imgs]  # -1..1
    del aligner, out
    torch.cuda.empty_cache()

    # ---- write COLMAP text model; full-resolution training images with scaled intrinsics
    und = scene / "colmap" / "undistorted"
    if und.exists():
        shutil.rmtree(und)
    (und / "images").mkdir(parents=True)
    (und / "sparse").mkdir(parents=True)
    cam_lines, img_lines = [], []
    for i, f in enumerate(files):
        full = Image.open(f)
        W, H = full.size
        h, w = pts[i].shape[:2]
        # dust3r resizes so the long side == size and centre-crops to multiples of 16: derive the crop
        s = size / max(W, H)
        cw, ch = round(W * s), round(H * s)
        x0, y0 = (cw - w) // 2, (ch - h) // 2
        # crop full-res image to the same field of view
        X0, Y0, X1, Y1 = round(x0 / s), round(y0 / s), round((x0 + w) / s), round((y0 + h) / s)
        full = full.crop((X0, Y0, X1, Y1))
        full.save(und / "images" / f.name, quality=93)
        FW, FH = full.size
        sx, sy = FW / w, FH / h
        fx, fy, cx, cy = K[i][0, 0] * sx, K[i][1, 1] * sy, K[i][0, 2] * sx, K[i][1, 2] * sy
        cam_lines.append(f"{i + 1} PINHOLE {FW} {FH} {fx:.4f} {fy:.4f} {cx:.4f} {cy:.4f}")
        c2w = poses[i]
        w2c = np.linalg.inv(c2w)
        q = _rotmat_to_quat_wxyz(w2c[:3, :3])
        t = w2c[:3, 3]
        img_lines.append(f"{i + 1} {q[0]:.8f} {q[1]:.8f} {q[2]:.8f} {q[3]:.8f} {t[0]:.6f} {t[1]:.6f} {t[2]:.6f} {i + 1} {f.name}")
        img_lines.append("")  # no 2D observations
    (und / "sparse" / "cameras.txt").write_text("# camera list\n" + "\n".join(cam_lines) + "\n")
    (und / "sparse" / "images.txt").write_text("# image list\n" + "\n".join(img_lines) + "\n")

    xyz = np.concatenate([p[m] for p, m in zip(pts, masks, strict=False)], 0)
    col = np.concatenate([((r[m] + 1) * 127.5).clip(0, 255) for r, m in zip(rgbs, masks, strict=False)], 0).astype(np.uint8)
    if len(xyz) > max_points:
        idx = np.random.default_rng(0).choice(len(xyz), max_points, replace=False)
        xyz, col = xyz[idx], col[idx]
    with (und / "sparse" / "points3D.txt").open("w") as fh:
        fh.write("# 3D point list\n")
        for j, (p, c) in enumerate(zip(xyz, col, strict=False)):
            fh.write(f"{j + 1} {p[0]:.5f} {p[1]:.5f} {p[2]:.5f} {c[0]} {c[1]} {c[2]} 0\n")

    import pycolmap

    from .sfm import write_cameras_json
    rec = pycolmap.Reconstruction(und / "sparse")
    write_cameras_json(rec, scene / "colmap" / "cameras.json")
    status.set(stage="sfm", progress=1.0, message=f"dust3r: {len(files)} cameras, {len(xyz)} points")
    return len(files), len(xyz)
