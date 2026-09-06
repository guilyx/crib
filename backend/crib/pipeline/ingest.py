"""Stage 1 – ingest: turn photos + videos into a clean, EXIF-upright, resized image set.

* videos  -> frames sampled at --fps, blurry frames dropped (variance of Laplacian)
* photos  -> EXIF-transposed, resized so the long edge <= --max-size
Output: <scene>/images/<name>.jpg
"""
from __future__ import annotations
import shutil, subprocess
from pathlib import Path

import cv2
import numpy as np
from PIL import Image, ImageOps

from .status import Status

IMG_EXT = {".jpg", ".jpeg", ".png", ".webp", ".heic"}
VID_EXT = {".mp4", ".mov", ".m4v", ".webm", ".avi"}


def sharpness(img_bgr) -> float:
    g = cv2.cvtColor(img_bgr, cv2.COLOR_BGR2GRAY)
    return float(cv2.Laplacian(g, cv2.CV_64F).var())


def _save_resized(pil: Image.Image, out: Path, max_size: int):
    pil = ImageOps.exif_transpose(pil).convert("RGB")
    pil.thumbnail((max_size, max_size), Image.LANCZOS)
    pil.save(out, quality=92)


def ingest(inputs: list[Path], scene: Path, fps: float, max_size: int, status: Status,
           blur_threshold: float = 60.0) -> int:
    images = scene / "images"
    if images.exists():
        shutil.rmtree(images)
    images.mkdir(parents=True)
    tmp = scene / "work" / "frames"
    tmp.mkdir(parents=True, exist_ok=True)

    files = []
    for inp in inputs:
        if inp.is_dir():
            files += sorted(p for p in inp.rglob("*") if p.suffix.lower() in IMG_EXT | VID_EXT)
        elif inp.exists():
            files.append(inp)
    n_photo = n_frame = n_dropped = 0
    for i, f in enumerate(files):
        status.set(stage="ingest", progress=i / max(1, len(files)), message=f"{f.name}")
        if f.suffix.lower() in IMG_EXT:
            try:
                _save_resized(Image.open(f), images / f"{f.stem}.jpg", max_size)
                n_photo += 1
            except Exception as e:  # HEIC without codec, etc.
                print("skip", f, e)
        else:
            # extract frames with ffmpeg; use the video stem as prefix so sequential matching works
            pattern = tmp / f"{f.stem}_%05d.jpg"
            for old in tmp.glob(f"{f.stem}_*.jpg"):
                old.unlink()
            subprocess.run(["ffmpeg", "-loglevel", "error", "-y", "-i", str(f), "-vf",
                            f"fps={fps},scale='if(gt(iw,ih),min({max_size},iw),-2)':'if(gt(iw,ih),-2,min({max_size},ih))'",
                            "-q:v", "2", str(pattern)], check=True)
            frames = sorted(tmp.glob(f"{f.stem}_*.jpg"))
            # adaptive blur filter: keep frames sharper than 40 % of the median sharpness
            scores = []
            for fr in frames:
                im = cv2.imread(str(fr))
                scores.append(sharpness(im) if im is not None else 0)
            thr = min(blur_threshold, 0.4 * float(np.median(scores))) if scores else 0
            for fr, s in zip(frames, scores):
                if s >= thr:
                    shutil.move(str(fr), images / fr.name)
                    n_frame += 1
                else:
                    n_dropped += 1
                    fr.unlink()
    total = n_photo + n_frame
    status.set(stage="ingest", progress=1.0,
               message=f"{total} images ready ({n_photo} photos, {n_frame} frames, {n_dropped} blurry frames dropped)")
    return total
