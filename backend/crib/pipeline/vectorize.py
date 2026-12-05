"""Turn a floor-plan image into walls, rooms and openings.

Residential plans are overwhelmingly axis-aligned line drawings: walls are the long, thick strokes,
everything else (dimension lines, hatching, text, furniture) is thin or short. That is enough
structure to vectorise them without a trained model, which keeps the whole app offline:

    binarise → keep thick strokes → split into horizontal and vertical runs → merge collinear runs,
    recording the gaps between them as doors and windows → flood-fill what the walls enclose to get
    rooms.

Everything is returned in plan metres, using the same placement as the reference drawing in the 2D
editor, so the generated building lands exactly on the image it came from.
"""
from __future__ import annotations

import math
import uuid
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

import cv2
import numpy as np

MAX_SIDE = 2400  # plans beyond this are downscaled before processing


@dataclass
class Options:
    metres_per_px: float
    origin: tuple[float, float] = (0.0, 0.0)
    min_wall_m: float = 0.06      # anything thinner is a dimension line, not a wall
    max_wall_m: float = 0.60
    min_run_m: float = 0.55       # shortest stroke we will call a wall
    door_range_m: tuple[float, float] = (0.55, 1.6)
    window_range_m: tuple[float, float] = (0.5, 3.0)
    bridge_m: float = 0.20   # how far a gap in the detected network may be bridged before flood fill
    min_room_m2: float = 1.2
    max_room_m2: float = 120.0
    debug: bool = False


@dataclass
class Result:
    walls: list[dict] = field(default_factory=list)
    rooms: list[dict] = field(default_factory=list)
    openings: list[dict] = field(default_factory=list)
    debug_png: bytes | None = None
    notes: list[str] = field(default_factory=list)


def _uid(prefix: str) -> str:
    return f"{prefix}_{uuid.uuid4().hex[:8]}"


def _deskew_angle(bw: np.ndarray) -> float:
    """Dominant deviation from horizontal/vertical, in degrees.

    A photographed drawing is never square to the camera, and a wall that drifts a few pixels over
    its length survives none of the axis-aligned morphology below. Hough gives the angle of the long
    strokes; plans are axis-aligned, so the answer is taken modulo 90°.
    """
    lines = cv2.HoughLinesP(bw, 1, np.pi / 720, threshold=120,
                            minLineLength=max(60, bw.shape[1] // 12), maxLineGap=6)
    if lines is None:
        return 0.0
    angles = []
    for seg in np.asarray(lines).reshape(-1, 4):  # OpenCV 4 and 5 disagree on the array shape
        x0, y0, x1, y1 = (float(v) for v in seg)
        a = math.degrees(math.atan2(y1 - y0, x1 - x0)) % 90.0
        if a > 45.0:
            a -= 90.0
        if abs(a) <= 8.0:  # ignore genuinely diagonal features (stairs, roof lines)
            angles.append(a)
    if len(angles) < 8:
        return 0.0
    return float(np.median(angles))


def _binarise(gray: np.ndarray) -> np.ndarray:
    """Walls white on black, robust to a photographed drawing with uneven lighting."""
    blur = cv2.GaussianBlur(gray, (5, 5), 0)
    # a photo of a plan has a slow brightness gradient; a scan does not. Adaptive handles both.
    bw = cv2.adaptiveThreshold(blur, 255, cv2.ADAPTIVE_THRESH_GAUSSIAN_C, cv2.THRESH_BINARY_INV, 51, 15)
    # drop salt noise from paper grain
    return cv2.morphologyEx(bw, cv2.MORPH_OPEN, np.ones((3, 3), np.uint8))


def _lines(mask: np.ndarray, axis: int, opt: Options, px: float):
    """Straight runs in `mask` as (start, end, centre, thickness) in pixels along `axis`."""
    out = []
    n, _, stats, _ = cv2.connectedComponentsWithStats(mask, connectivity=8)
    min_run = 0.30 / px  # short pieces are stitched back together below
    for i in range(1, n):
        x, y, w, h, area = stats[i]
        length, thick = (w, h) if axis == 0 else (h, w)
        if length < min_run or thick > opt.max_wall_m / px:
            continue
        if area < 0.3 * w * h:
            continue
        if axis == 0:
            out.append((float(x), float(x + w), y + h / 2.0, float(h)))
        else:
            out.append((float(y), float(y + h), x + w / 2.0, float(w)))
    return out


@dataclass
class _Line:
    start: float
    end: float
    centre: float
    thick: float
    gaps: list[tuple[float, float]] = field(default_factory=list)


def _stitch(lines, opt: Options, px: float) -> list[_Line]:
    """Rebuild each face of a wall into one long line, remembering where it was interrupted.

    Junctions and doorways both chop a drawn wall line into pieces. Stitching them back while
    keeping the gaps is what later tells a doorway (a gap on both faces) from a T-junction (a gap
    on one face only).
    """
    tol = max(2.5, 0.06 / px)
    max_gap = opt.window_range_m[1] / px
    buckets: dict[int, list] = {}
    for ln in lines:
        buckets.setdefault(round(ln[2] / tol), []).append(ln)

    out: list[_Line] = []
    for group in buckets.values():
        group.sort(key=lambda seg: seg[0])
        cur = _Line(group[0][0], group[0][1], group[0][2], group[0][3])
        for s0, e0, c0, t0 in group[1:]:
            gap = s0 - cur.end
            if gap <= max_gap:
                if gap > 0.12 / px:
                    cur.gaps.append((cur.end, s0))
                cur.end = max(cur.end, e0)
                cur.thick = max(cur.thick, t0)
            else:
                out.append(cur)
                cur = _Line(s0, e0, c0, t0)
        out.append(cur)
    return [ln for ln in out if ln.end - ln.start >= opt.min_run_m / px]


def _walls_from_lines(lines, axis: int, opt: Options, px: float):
    """Pair the two faces of each wall; a gap in both faces at the same place is a doorway."""
    min_t, max_t = opt.min_wall_m / px, opt.max_wall_m / px
    runs: list[tuple[float, float, float, float, float]] = []
    gaps_per_run: list[list[tuple[float, float]]] = []

    stitched = _stitch(lines, opt, px)
    filled = [ln for ln in stitched if ln.thick >= min_t]
    thin = sorted((ln for ln in stitched if ln.thick < min_t), key=lambda ln: ln.centre)

    for ln in filled:
        runs.append(_as_run(ln.start, ln.end, ln.centre, ln.thick, axis))
        gaps_per_run.append(ln.gaps)

    used = [False] * len(thin)
    for i, a in enumerate(thin):
        if used[i]:
            continue
        best = None
        for j in range(i + 1, len(thin)):
            b = thin[j]
            gap = b.centre - a.centre
            if gap < min_t:
                continue
            if gap > max_t:
                break
            if used[j]:
                continue
            overlap = min(a.end, b.end) - max(a.start, b.start)
            if overlap < opt.min_run_m / px:
                continue
            if best is None or gap < best[1]:
                best = (j, gap, max(a.start, b.start), min(a.end, b.end))
        if best is None:
            continue
        j, gap, s0, s1 = best
        b = thin[j]
        used[i] = used[j] = True
        runs.append(_as_run(s0, s1, (a.centre + b.centre) / 2.0, gap, axis))
        shared: list[tuple[float, float]] = []
        for ga in a.gaps:
            for gb in b.gaps:
                lo, hi = max(ga[0], gb[0], s0), min(ga[1], gb[1], s1)
                if hi - lo >= opt.door_range_m[0] / px:
                    shared.append((lo, hi))
        gaps_per_run.append(shared)
    return runs, gaps_per_run


def _as_run(start: float, end: float, centre: float, thick: float, axis: int):
    return (start, centre, end, centre, thick) if axis == 0 else (centre, start, centre, end, thick)


def _wall_dict(run, axis: int) -> dict:
    x0, y0, x1, y1, thick = run
    return {"x0": x0, "y0": y0, "x1": x1, "y1": y1, "thick": thick, "axis": axis}


def _snap_corners(walls: list[dict], px: float, reach_m: float = 0.45) -> None:
    """Extend wall ends onto the wall they nearly meet, so corners close and rooms are watertight."""
    reach = reach_m / px
    for w in walls:
        for other in walls:
            if other["axis"] == w["axis"]:
                continue
            if w["axis"] == 0:
                ox = other["x0"]
                if min(other["y0"], other["y1"]) - reach <= w["y0"] <= max(other["y0"], other["y1"]) + reach:
                    if abs(w["x0"] - ox) <= reach:
                        w["x0"] = ox
                    if abs(w["x1"] - ox) <= reach:
                        w["x1"] = ox
            else:
                oy = other["y0"]
                if min(other["x0"], other["x1"]) - reach <= w["x0"] <= max(other["x0"], other["x1"]) + reach:
                    if abs(w["y0"] - oy) <= reach:
                        w["y0"] = oy
                    if abs(w["y1"] - oy) <= reach:
                        w["y1"] = oy


def _rooms_from(mask: np.ndarray, opt: Options, px: float) -> list[np.ndarray]:
    """Enclosed free space = rooms. The outside is the component that touches the border.

    Detection never returns a perfectly closed network — a doorway is a deliberate gap, and a
    drawn wall loses a few pixels at every junction. Bridging along each wall direction (rather
    than with a square kernel, which would eat into the rooms) closes both without merging rooms
    through wide openings.
    """
    bridge = max(3, round(opt.bridge_m / px))
    horiz = cv2.morphologyEx(mask, cv2.MORPH_CLOSE, cv2.getStructuringElement(cv2.MORPH_RECT, (bridge, 1)))
    vert = cv2.morphologyEx(mask, cv2.MORPH_CLOSE, cv2.getStructuringElement(cv2.MORPH_RECT, (1, bridge)))
    mask = cv2.bitwise_or(horiz, vert)
    solid = cv2.dilate(mask, np.ones((3, 3), np.uint8), iterations=1)
    free = cv2.bitwise_not(solid)
    n, labels, stats, _ = cv2.connectedComponentsWithStats(free, connectivity=4)
    border = set(labels[0, :]) | set(labels[-1, :]) | set(labels[:, 0]) | set(labels[:, -1])
    polys = []
    for i in range(1, n):
        if i in border:
            continue
        area_m2 = stats[i, cv2.CC_STAT_AREA] * px * px
        if not (opt.min_room_m2 <= area_m2 <= opt.max_room_m2):
            continue
        comp = np.uint8(labels == i) * 255
        cnts, _ = cv2.findContours(comp, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
        if not cnts:
            continue
        c = max(cnts, key=cv2.contourArea)
        approx = cv2.approxPolyDP(c, 0.12 / px, True).reshape(-1, 2).astype(float)
        if len(approx) < 3 or len(approx) > 16:
            continue
        polys.append(approx)
    return polys


def _snap_rooms(polys: list[np.ndarray], walls: list[dict], px: float, tol_m: float = 0.40) -> None:
    """Pull room outlines onto the wall centrelines.

    Flood fill returns the free space *between* the wall faces, so every room comes out half a wall
    thin on each side — about 20 m² short on a house this size. Plans are dimensioned to centrelines,
    so that is where the outlines belong.
    """
    tol = tol_m / px
    vx = sorted({w["x0"] for w in walls if w["axis"] == 1})
    hy = sorted({w["y0"] for w in walls if w["axis"] == 0})
    if not vx and not hy:
        return

    def nearest(value: float, candidates: list[float]) -> float:
        if not candidates:
            return value
        best = min(candidates, key=lambda c: abs(c - value))
        return best if abs(best - value) <= tol else value

    for poly in polys:
        for pt in poly:
            pt[0] = nearest(float(pt[0]), vx)
            pt[1] = nearest(float(pt[1]), hy)


def _read_gray(image: Path | str) -> np.ndarray:
    """Grayscale, with any transparency flattened onto white paper.

    A PNG exported from a drawing tool often has a transparent background; read as plain grayscale
    its strokes come out black on black and nothing is detected.
    """
    raw = cv2.imread(str(image), cv2.IMREAD_UNCHANGED)
    if raw is None:
        raise ValueError("cannot read the image")
    if raw.ndim == 3 and raw.shape[2] == 4:
        if raw.dtype != np.uint8:  # 16-bit PNG
            raw = (raw / 257.0).astype(np.uint8)
        alpha = raw[:, :, 3:4].astype(np.float32) / 255.0
        bgr = raw[:, :, :3].astype(np.float32) * alpha + 255.0 * (1.0 - alpha)
        return cv2.cvtColor(bgr.astype(np.uint8), cv2.COLOR_BGR2GRAY)
    # everything else: the plain grayscale read, which also applies a photo's EXIF orientation
    return cv2.imread(str(image), cv2.IMREAD_GRAYSCALE)


def vectorize(image: Path | str, opt: Options) -> Result:
    img = _read_gray(image)
    scale = min(1.0, MAX_SIDE / max(img.shape))
    if scale < 1.0:
        img = cv2.resize(img, None, fx=scale, fy=scale, interpolation=cv2.INTER_AREA)
    px = opt.metres_per_px / scale  # metres per pixel *of the processed image*

    bw = _binarise(img)

    # square the drawing up first; everything downstream assumes axis-aligned walls
    angle = _deskew_angle(bw)
    inverse = None
    if abs(angle) > 0.05:
        centre = (img.shape[1] / 2.0, img.shape[0] / 2.0)
        rot = cv2.getRotationMatrix2D(centre, angle, 1.0)
        img = cv2.warpAffine(img, rot, (img.shape[1], img.shape[0]), flags=cv2.INTER_LINEAR,
                             borderMode=cv2.BORDER_REPLICATE)
        bw = _binarise(img)
        inverse = cv2.invertAffineTransform(rot)

    # long straight strokes only: text, hatching and furniture outlines disappear here
    run_px = max(6, round(opt.min_run_m / px))
    horiz = cv2.morphologyEx(bw, cv2.MORPH_OPEN, cv2.getStructuringElement(cv2.MORPH_RECT, (run_px, 1)))
    vert = cv2.morphologyEx(bw, cv2.MORPH_OPEN, cv2.getStructuringElement(cv2.MORPH_RECT, (1, run_px)))
    thick = cv2.bitwise_or(horiz, vert)

    hr, hg = _walls_from_lines(_lines(horiz, 0, opt, px), 0, opt, px)
    vr, vg = _walls_from_lines(_lines(vert, 1, opt, px), 1, opt, px)
    walls = [_wall_dict(r, 0) for r in hr] + [_wall_dict(r, 1) for r in vr]
    min_opening = opt.door_range_m[0] / px
    # gap centres in absolute pixels along the wall's axis: snapping below moves wall starts, and
    # the offset the app reads is measured from the start, so it is only computed afterwards
    gap_centres: list[tuple[int, float, float]] = [
        (index, (lo + hi) / 2, hi - lo)
        for index, gaps in enumerate(hg + vg) for lo, hi in gaps
        # a sliver in a solid wall is a junction artefact, not a door
        if hi - lo >= min_opening
    ]
    _snap_corners(walls, px)

    # rooms come from the cleaned wall mask, so furniture and text cannot close a region
    wall_mask = np.zeros_like(thick)
    for w in walls:
        cv2.line(wall_mask, (int(w["x0"]), int(w["y0"])), (int(w["x1"]), int(w["y1"])),
                 255, max(2, round(w["thick"])))

    # snapping can pull both ends of a short stub onto the same wall: such a stub still helps close
    # a room in the mask above, but as a wall of the plan it is a zero-length artefact
    keep = [math.hypot(w["x1"] - w["x0"], w["y1"] - w["y0"]) >= opt.min_wall_m / px for w in walls]
    remap = {old: new for new, old in enumerate(i for i, k in enumerate(keep) if k)}
    walls = [w for w, k in zip(walls, keep, strict=True) if k]
    openings: list[tuple[int, float, float]] = []
    for index, centre, width in gap_centres:
        if index not in remap:
            continue
        w = walls[remap[index]]
        base, end = (w["x0"], w["x1"]) if w["axis"] == 0 else (w["y0"], w["y1"])
        offset = centre - base
        if 0 < offset < end - base:
            openings.append((remap[index], offset, width))

    polys = _rooms_from(wall_mask, opt, px)
    _snap_rooms(polys, walls, px)

    ox, oy = opt.origin

    def to_m(x: float, y: float) -> list[float]:
        if inverse is not None:  # undo the deskew so the result lands on the drawing as imported
            x, y = (inverse[0][0] * x + inverse[0][1] * y + inverse[0][2],
                    inverse[1][0] * x + inverse[1][1] * y + inverse[1][2])
        return [round(ox + x * px, 3), round(oy + y * px, 3)]

    res = Result()
    # the outer ring of walls is the envelope: thicker, and marked load-bearing
    xs = [w["x0"] for w in walls] + [w["x1"] for w in walls]
    ys = [w["y0"] for w in walls] + [w["y1"] for w in walls]
    if not xs:
        res.notes.append("no walls found — check the scale, or the drawing may be too faint")
        return res
    bbox = (min(xs), min(ys), max(xs), max(ys))
    edge = 0.8 / px

    ids: list[str] = []
    for w in walls:
        wid = _uid("w")
        ids.append(wid)
        near_edge = (min(w["x0"], w["x1"]) <= bbox[0] + edge or max(w["x0"], w["x1"]) >= bbox[2] - edge
                     or min(w["y0"], w["y1"]) <= bbox[1] + edge or max(w["y0"], w["y1"]) >= bbox[3] - edge)
        thickness = max(0.07, min(opt.max_wall_m, round(w["thick"] * px, 2)))
        res.walls.append({
            "id": wid,
            "from": to_m(w["x0"], w["y0"]),
            "to": to_m(w["x1"], w["y1"]),
            "thickness": thickness,
            "exterior": bool(near_edge and thickness >= 0.15),
        })

    for index, centre_px, width_px in openings:
        if index >= len(ids):
            continue
        width = round(width_px * px, 2)
        wall = res.walls[index]
        kind = "window" if wall["exterior"] and width >= opt.window_range_m[0] else "door"
        res.openings.append({
            "id": _uid("o"),
            "wall": ids[index],
            "type": kind,
            "offset": round(centre_px * px, 2),
            "width": min(width, 3.0),
            "height": 1.25 if kind == "window" else 2.04,
            "sill": 0.95 if kind == "window" else 0.0,
        })

    for poly in polys:
        pts = [to_m(float(p[0]), float(p[1])) for p in poly]
        res.rooms.append({"id": _uid("r"), "polygon": pts})

    if opt.debug:
        dbg = cv2.cvtColor(img, cv2.COLOR_GRAY2BGR)
        dbg[thick > 0] = (0.6 * dbg[thick > 0] + np.array([0, 0, 100])).astype(np.uint8)
        for w in walls:
            cv2.line(dbg, (int(w["x0"]), int(w["y0"])), (int(w["x1"]), int(w["y1"])), (0, 200, 0), 3)
        for poly in polys:
            cv2.polylines(dbg, [poly.astype(np.int32)], True, (255, 140, 0), 3)
        for index, centre_px, width_px in openings:
            if index >= len(walls):
                continue
            w = walls[index]
            t = centre_px / max(1e-6, math.hypot(w["x1"] - w["x0"], w["y1"] - w["y0"]))
            cx = w["x0"] + (w["x1"] - w["x0"]) * t
            cy = w["y0"] + (w["y1"] - w["y0"]) * t
            cv2.circle(dbg, (int(cx), int(cy)), max(4, int(width_px / 2)), (0, 0, 255), 2)
        res.debug_png = cv2.imencode(".png", dbg)[1].tobytes()

    res.notes.append(f"{len(res.walls)} walls, {len(res.rooms)} rooms, {len(res.openings)} openings"
                     + (f", deskewed {angle:+.2f}°" if abs(angle) > 0.05 else ""))
    return res


def as_level_patch(res: Result, name_prefix: str = "Room") -> dict[str, Any]:
    """Shape the result the way plan.json wants it."""
    rooms = []
    for i, r in enumerate(res.rooms, 1):
        rooms.append({
            "id": r["id"], "name": f"{name_prefix} {i}", "type": "living",
            "polygon": r["polygon"], "floor": "parquet", "wallColor": "#efeae2", "ceiling": True,
        })
    return {"walls": res.walls, "rooms": rooms, "openings": res.openings, "notes": res.notes}
