"""Stage 4 – export: ckpt/gaussians.pt (gsplat) or ckpt/brush.ply (Brush) -> splat.ply (standard 3DGS layout) + scene.json.

scene.json carries an initial transform that puts the reconstruction upright (mean camera
"up" -> +Y) and centred, so the app can show it immediately; final alignment to the floor
plan is done interactively and stored in design.json.
"""
from __future__ import annotations

import json
from pathlib import Path

import numpy as np

from .status import Status


def write_ply(path: Path, means, scales, quats, opacities, sh0, shN):
    from plyfile import PlyData, PlyElement
    n = means.shape[0]
    k1 = shN.shape[1]
    names = ["x", "y", "z", "nx", "ny", "nz", "f_dc_0", "f_dc_1", "f_dc_2"]
    names += [f"f_rest_{i}" for i in range(3 * k1)]
    names += ["opacity", "scale_0", "scale_1", "scale_2", "rot_0", "rot_1", "rot_2", "rot_3"]
    arr = np.empty(n, dtype=[(nm, "f4") for nm in names])
    arr["x"], arr["y"], arr["z"] = means.T
    arr["nx"] = arr["ny"] = arr["nz"] = 0
    for c in range(3):
        arr[f"f_dc_{c}"] = sh0[:, 0, c]
    # 3DGS stores rest SH channel-major: f_rest[c*(K-1)+j]
    for c in range(3):
        for j in range(k1):
            arr[f"f_rest_{c * k1 + j}"] = shN[:, j, c]
    arr["opacity"] = opacities
    for i in range(3):
        arr[f"scale_{i}"] = scales[:, i]
    for i in range(4):
        arr[f"rot_{i}"] = quats[:, i]
    PlyData([PlyElement.describe(arr, "vertex")], byte_order="<").write(str(path))


def upright_transform(cameras_json: Path):
    """Rotation that maps the mean camera up-vector to +Y, plus the point-cloud centre and the camera centres."""
    if not cameras_json.exists():
        return np.eye(3), np.zeros(3), 1.0, np.zeros((0, 3))
    d = json.loads(cameras_json.read_text())
    ups = np.array([-np.array(c["c2w"])[:3, 1] for c in d["cameras"]])  # camera -Y is "up" in COLMAP convention
    up = ups.mean(0)
    up /= np.linalg.norm(up) + 1e-9
    target = np.array([0.0, 1.0, 0.0])
    v = np.cross(up, target)
    s, c = np.linalg.norm(v), float(np.dot(up, target))
    if s < 1e-8:
        R = np.eye(3) if c > 0 else np.diag([1, -1, -1])
    else:
        vx = np.array([[0, -v[2], v[1]], [v[2], 0, -v[0]], [-v[1], v[0], 0]])
        R = np.eye(3) + vx + vx @ vx * ((1 - c) / s ** 2)
    cams = np.array([np.array(c["c2w"])[:3, 3] for c in d["cameras"]])
    return R, np.array(d["center"]), float(d.get("extent", 1.0)), cams


def room_placement(scene: Path, room_id: str, R: np.ndarray, center: np.ndarray, scale: float, means: np.ndarray):
    """Initial pose that drops the splat into its room: yaw from the principal horizontal axis of the
    cloud vs the room's, centroid on the room centroid, floor on the level's slab. Returns (yaw, position)."""
    plan_path = scene.parents[1] / "plan.json"
    plan = json.loads(plan_path.read_text())
    for level in plan["levels"]:
        for room in level["rooms"]:
            if room["id"] == room_id:
                poly = np.array(room["polygon"], dtype=float)
                rc = poly.mean(0)
                ext = poly.max(0) - poly.min(0)
                room_axis = 0.0 if ext[0] >= ext[1] else np.pi / 2  # angle of the long axis in the XZ plane (from +x)
                up = (means - center) @ R.T
                lo, hi = np.percentile(up, 5, axis=0), np.percentile(up, 95, axis=0)
                core = up[np.all((up > lo) & (up < hi), axis=1)]
                xz = core[:, [0, 2]]
                xz_c = xz - xz.mean(0)
                cov = xz_c.T @ xz_c
                w, v = np.linalg.eigh(cov)
                major = v[:, int(np.argmax(w))]
                cloud_axis = float(np.arctan2(major[1], major[0]))  # angle in the (x, z) plane
                # rotation about Y by yaw maps (x, z) -> (x cos + z sin, -x sin + z cos); we want cloud_axis -> room_axis
                yaw = cloud_axis - room_axis
                med = np.median(up, axis=0)
                cy, sy = np.cos(yaw), np.sin(yaw)
                mx, mz = med[0] * cy + med[2] * sy, -med[0] * sy + med[2] * cy
                return float(yaw), [float(rc[0] - scale * mx), 0.0, float(rc[1] - scale * mz)], float(level["elevation"])
    raise ValueError(f"room {room_id} not in plan")


def read_ply(path: Path) -> dict[str, np.ndarray]:
    """The inverse of write_ply: a standard 3DGS file (Brush writes these) as gsplat-shaped arrays."""
    from plyfile import PlyData
    v = PlyData.read(str(path))["vertex"].data
    k1 = sum(n.startswith("f_rest_") for n in v.dtype.names) // 3
    cols = lambda *ns: np.stack([v[n] for n in ns], 1).astype(np.float32)
    return {"means": cols("x", "y", "z"), "scales": cols("scale_0", "scale_1", "scale_2"),
            "quats": cols("rot_0", "rot_1", "rot_2", "rot_3"), "opacities": v["opacity"].astype(np.float32),
            "sh0": cols("f_dc_0", "f_dc_1", "f_dc_2")[:, None],
            "shN": np.stack([cols(*(f"f_rest_{c * k1 + j}" for c in range(3))) for j in range(k1)], 1)
            if k1 else np.zeros((len(v), 0, 3), np.float32)}


def load_gaussians(scene: Path) -> tuple[dict[str, np.ndarray], int]:
    """The latest training result, whichever trainer made it, and its SH degree."""
    found = [p for p in (scene / "ckpt" / "gaussians.pt", scene / "ckpt" / "brush.ply") if p.exists()]
    if not found:
        raise FileNotFoundError("no trained splat in ckpt/: run the train stage first")
    src = max(found, key=lambda p: p.stat().st_mtime)
    if src.suffix == ".ply":
        g = read_ply(src)
        return g, round((g["shN"].shape[1] + 1) ** 0.5) - 1
    import torch
    ck = torch.load(src, map_location="cpu")
    return {k: v.numpy() for k, v in ck.items() if hasattr(v, "numpy")}, int(ck.get("sh_degree", 1))


def export(scene: Path, status: Status, name: str, room: str | None = None):
    g, sh_degree = load_gaussians(scene)
    # floater prune: near-transparent Gaussians and very elongated/large ones (streaks) go
    n0 = len(g["means"])
    opa = 1 / (1 + np.exp(-g["opacities"]))
    sc = np.exp(g["scales"])
    extent = float(np.percentile(np.linalg.norm(g["means"] - np.median(g["means"], 0), axis=1), 95))
    keep = (opa > 0.05) & (sc.max(1) < 0.08 * extent) & (sc.max(1) / np.maximum(sc.min(1), 1e-6) < 60)
    g = {k: v[keep] for k, v in g.items()}
    print(f"prune: kept {keep.sum()}/{n0} gaussians")
    q = g["quats"] / np.linalg.norm(g["quats"], axis=1, keepdims=True)
    status.set(stage="export", progress=0.2, message=f"writing {g['means'].shape[0]} gaussians to splat.ply")
    write_ply(scene / "splat.ply", g["means"], g["scales"], q, g["opacities"], g["sh0"], g["shN"])

    R, center, extent, cams = upright_transform(scene / "colmap" / "cameras.json")
    # metric scale guess: photos are taken ~1.5 m above the floor; floor = low percentile of upright heights
    up_pts = (g["means"] - center) @ R.T
    floor_rel = float(np.percentile(up_pts[:, 1], 1.5)) if len(up_pts) else 0.0
    cam_rel = float(np.mean((cams - center) @ R.T, axis=0)[1]) if len(cams) else floor_rel + 1.0
    scale = 1.5 / max(cam_rel - floor_rel, 1e-3)
    scale = float(np.clip(scale, 0.05, 50.0))
    # quaternion (x,y,z,w) from R for three.js
    t = np.trace(R)
    if t > 0:
        s = np.sqrt(t + 1) * 2
        quat = [(R[2, 1] - R[1, 2]) / s, (R[0, 2] - R[2, 0]) / s, (R[1, 0] - R[0, 1]) / s, 0.25 * s]
    else:
        i = int(np.argmax(np.diag(R)))
        j, k = (i + 1) % 3, (i + 2) % 3
        s = np.sqrt(1 + R[i, i] - R[j, j] - R[k, k]) * 2
        qv = [0.0, 0.0, 0.0]
        qv[i] = 0.25 * s
        qv[j] = (R[j, i] + R[i, j]) / s
        qv[k] = (R[k, i] + R[i, k]) / s
        quat = [*qv, (R[k, j] - R[j, k]) / s]
    yaw, position, elevation = 0.0, [0.0, 0.0, 0.0], 0.0
    if room:
        try:
            yaw, position, elevation = room_placement(scene, room, R, center, scale, g["means"])
        except Exception as e:
            print("room placement failed:", e)
    stats = json.loads((scene / "train_stats.json").read_text()) if (scene / "train_stats.json").exists() else {}
    meta = {
        "name": name, "file": "splat.ply", "format": "ply",
        "gaussians": int(g["means"].shape[0]), "shDegree": sh_degree,
        "stats": stats,
        # initial placement: rotate upright about the cloud centre, then move centre to origin
        "upright": {"quaternion": [float(x) for x in quat], "center": [float(x) for x in center], "extent": extent,
                    "floorRel": floor_rel, "cameraHeightRel": cam_rel - floor_rel},
        # after upright+centre, scale to metres and lift so the estimated floor sits at y = 0;
        # the app adds the level elevation and the user nudges x/z/yaw to match the plan
        "room": room,
        "transform": {"position": [position[0], float(elevation - scale * floor_rel), position[2]], "rotation": [0, yaw, 0], "scale": scale},
    }
    (scene / "scene.json").write_text(json.dumps(meta, indent=1))
    status.set(stage="export", progress=1.0, message="export done")
