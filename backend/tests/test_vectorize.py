"""Plan reading on synthetic drawings: known walls, a known doorway."""
from __future__ import annotations

import math

import cv2
import numpy as np
import pytest

from crib.pipeline.vectorize import Options, vectorize

PX = 0.01  # metres per pixel


def _drawing(tmp_path, transparent=False):
    """A 8 x 6 m two-room flat: 20 cm outer walls, a 10 cm partition with a 90 cm doorway."""
    h, w = 800, 1000
    img = np.zeros((h, w, 4), np.uint8) if transparent else np.full((h, w), 255, np.uint8)
    ink = (0, 0, 0, 255) if transparent else 0
    for x0, y0, x1, y1 in [(100, 100, 900, 100), (100, 700, 900, 700), (100, 100, 100, 700), (900, 100, 900, 700)]:
        cv2.line(img, (x0, y0), (x1, y1), ink, 20)
    # partition; line caps add 5 px at each end, so the 350..450 gap is a 0.9 m doorway
    for y0, y1 in [(100, 350), (450, 700)]:
        cv2.line(img, (500, y0), (500, y1), ink, 10)
    p = tmp_path / ("plan.png" if transparent else "plan.jpg")
    cv2.imwrite(str(p), img)
    return p


@pytest.mark.parametrize("transparent", [False, True])
def test_reads_walls_rooms_and_the_doorway(tmp_path, transparent):
    res = vectorize(_drawing(tmp_path, transparent), Options(metres_per_px=PX))
    assert len(res.walls) >= 5, res.notes
    assert len(res.rooms) == 2, res.notes
    walls = {w["id"]: w for w in res.walls}
    for w in res.walls:
        assert w["from"] != w["to"], "zero-length wall"
    doors = [o for o in res.openings if o["type"] == "door" and 0.75 <= o["width"] <= 1.05]
    assert doors, res.openings
    for o in res.openings:
        w = walls[o["wall"]]
        length = math.dist(w["from"], w["to"])
        assert 0 < o["offset"] < length
        assert o["width"] >= Options(metres_per_px=PX).door_range_m[0]
    # the doorway is centred 4.0 m from the top edge of the drawing (y = 400 px)
    door = doors[0]
    w = walls[door["wall"]]
    y0 = min(w["from"][1], w["to"][1])
    assert abs(y0 + door["offset"] - 4.0) < 0.1


def test_unreadable_file_is_a_clean_error(tmp_path):
    bad = tmp_path / "x.png"
    bad.write_bytes(b"not an image")
    with pytest.raises(ValueError):
        vectorize(bad, Options(metres_per_px=PX))
