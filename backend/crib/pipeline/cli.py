"""Crib reconstruction pipeline CLI.

  uv run crib-pipeline run --house lrsy --name salon --input ../data/houses/lrsy/media/salon
  uv run crib-pipeline run --house lrsy --name salon --input ... --stages ingest,sfm      # CPU only part
  uv run crib-pipeline run --house lrsy --name salon --stages train,export               # resume on GPU
  uv run crib-pipeline run --house lrsy --name salon --trainer brush ...                 # no CUDA: Brush
"""
from __future__ import annotations

import json
import traceback
from pathlib import Path

import typer

from ..paths import scene_dir
from .status import Status

app = typer.Typer(add_completion=False, help="photos/videos -> COLMAP -> Gaussian splat")


@app.command()
def run(house: str = typer.Option(..., help="house id, e.g. lrsy"),
        name: str = typer.Option(..., help="scene name (letters, digits, -, _)"),
        input: list[Path] = typer.Option([], "--input", help="media folder(s) or files; repeatable"),
        stages: str = typer.Option("ingest,sfm,train,export"),
        fps: float = typer.Option(2.0, help="frames per second sampled from videos"),
        max_size: int = typer.Option(1600, help="long edge of training images"),
        iters: int = typer.Option(7000),
        sh_degree: int = typer.Option(1, min=0, max=3),
        holdout: int = typer.Option(0, help="keep the last N views out of training and report PSNR on them"),
        max_gaussians: int = typer.Option(600_000, help="Gaussian budget (MCMC cap); ~600k fits a 4 GB GPU"),
        gpu_sift: bool = typer.Option(False, help="use GPU SIFT in COLMAP (needs a CUDA pycolmap build)"),
        trainer: str = typer.Option("auto", help="gsplat (CUDA) or brush (any GPU: Vulkan, Metal, DX12); "
                                    "auto takes gsplat when CUDA and gsplat are there"),
        backend: str = typer.Option("colmap", help="sfm backend: colmap (videos / dense photo sets) or dust3r (few unordered photos)"),
        room: str = typer.Option(None, help="room id from plan.json; the exported splat is pre-placed in that room")):
    scene = scene_dir(house, name)
    scene.mkdir(parents=True, exist_ok=True)
    st = Status(scene)
    todo = [s.strip() for s in stages.split(",") if s.strip()]
    st.set(state="running", stage=todo[0], progress=0.0, message=f"stages: {todo}")
    try:
        if "ingest" in todo:
            from .ingest import ingest
            if not input:
                raise typer.BadParameter("--input required for the ingest stage")
            n = ingest(input, scene, fps, max_size, st)
            if n < 3:
                raise RuntimeError("not enough usable images")
        if "sfm" in todo:
            if backend == "dust3r":
                from .dust3r_sfm import run_dust3r
                run_dust3r(scene, st)
            else:
                from .sfm import run_sfm
                run_sfm(scene, st, use_gpu=gpu_sift)
        if "train" in todo and (trainer == "brush" or (trainer == "auto" and not _gsplat_ready())):
            from .brush import train_brush
            train_brush(scene, st, iters=iters, sh_degree=sh_degree, max_size=max_size)
        elif "train" in todo:
            from .train import train
            train(scene, st, iters=iters, sh_degree=sh_degree, max_gaussians=max_gaussians, max_size=max_size,
                  holdout=holdout)
        if "export" in todo:
            from .export import export
            export(scene, st, name, room=room)
        st.set(state="done", progress=1.0, message="pipeline finished")
    except Exception as e:
        traceback.print_exc()
        st.set(state="failed", error=f"{type(e).__name__}: {e}", message=str(e))
        raise typer.Exit(1) from e


def _gsplat_ready() -> bool:
    try:
        import gsplat  # noqa: F401
        import torch
        return torch.cuda.is_available()
    except Exception:
        return False


@app.command()
def info(house: str, name: str):
    """Print scene.json / status.json of a scene."""
    scene = scene_dir(house, name)
    for f in ("status.json", "scene.json", "train_stats.json"):
        p = scene / f
        print(f"--- {f}")
        print(json.dumps(json.loads(p.read_text()), indent=1) if p.exists() else "(missing)")


if __name__ == "__main__":
    app()
