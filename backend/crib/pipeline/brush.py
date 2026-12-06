"""Stage 3 without CUDA: train with Brush (github.com/ArthurBrussee/brush), a Gaussian splat trainer
on WebGPU (Vulkan, Metal, DX12), so AMD, Intel and Apple GPUs can reconstruct rooms too.

Reads colmap/undistorted (Brush finds the COLMAP model itself) and writes ckpt/brush.ply, which
the export stage reads like a gsplat checkpoint.
"""
from __future__ import annotations

import os
import re
import shutil
import subprocess
from pathlib import Path

from .status import Status


def brush_bin() -> str | None:
    """CRIB_BRUSH, else the release binaries on PATH."""
    exe = os.environ.get("CRIB_BRUSH")
    if exe:
        return exe if Path(exe).is_file() else None
    return next((p for n in ("brush-cli", "brush_app", "brush") if (p := shutil.which(n))), None)


def train_brush(scene: Path, status: Status, iters: int = 7000, sh_degree: int = 1, max_size: int = 1600):
    exe = brush_bin()
    if not exe:
        raise RuntimeError("Brush not found: get it from github.com/ArthurBrussee/brush/releases, "
                           "put it on PATH or set CRIB_BRUSH")
    out = scene / "ckpt"
    out.mkdir(parents=True, exist_ok=True)
    (out / "brush.ply").unlink(missing_ok=True)
    cmd = [exe, str(scene / "colmap" / "undistorted"),
           "--total-train-iters", str(iters), "--export-every", str(iters),
           "--export-path", str(out), "--export-name", "brush.ply",
           "--sh-degree", str(sh_degree), "--max-resolution", str(max_size)]
    status.set(stage="train", progress=0.0, message="training with Brush")
    print(" ".join(cmd), flush=True)
    with subprocess.Popen(cmd, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True) as p:
        for line in p.stdout:  # type: ignore[union-attr]
            print(line, end="", flush=True)
            # progress lines carry the step; any "<step>/<total>" will do
            m = re.search(r"(\d+)\s*/\s*(\d+)", line)
            if m and int(m[2]) == iters:
                status.set(progress=min(int(m[1]) / iters, 1.0), message=f"Brush step {m[1]}/{iters}")
    if p.returncode or not (out / "brush.ply").exists():
        raise RuntimeError(f"Brush failed (exit {p.returncode}); see log.txt")
