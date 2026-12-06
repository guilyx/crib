"""Training without CUDA: Brush runs as a separate program; its PLY goes through the same export."""
from __future__ import annotations

import os
import stat
import sys

import numpy as np
import pytest

from crib.pipeline.brush import brush_bin, train_brush
from crib.pipeline.export import load_gaussians, read_ply, write_ply
from crib.pipeline.status import Status


def _gaussians(n=50, k1=3, seed=0):
    r = np.random.default_rng(seed)
    f = lambda *s: r.standard_normal(s).astype(np.float32)
    return {"means": f(n, 3), "scales": f(n, 3), "quats": f(n, 4), "opacities": f(n),
            "sh0": f(n, 1, 3), "shN": f(n, k1, 3)}


@pytest.mark.parametrize("k1", [0, 3, 15])  # SH degree 0, 1, 3
def test_read_ply_inverts_write_ply(tmp_path, k1):
    g = _gaussians(k1=k1)
    write_ply(tmp_path / "s.ply", g["means"], g["scales"], g["quats"], g["opacities"], g["sh0"], g["shN"])
    back = read_ply(tmp_path / "s.ply")
    for k, v in g.items():
        np.testing.assert_array_equal(back[k], v, err_msg=k)


def test_the_newest_training_result_is_exported(tmp_path):
    (tmp_path / "ckpt").mkdir()
    with pytest.raises(FileNotFoundError):
        load_gaussians(tmp_path)
    g = _gaussians(k1=3)
    write_ply(tmp_path / "ckpt" / "brush.ply", g["means"], g["scales"], g["quats"], g["opacities"], g["sh0"], g["shN"])
    back, sh = load_gaussians(tmp_path)
    assert sh == 1 and len(back["means"]) == 50


@pytest.fixture
def fake_brush(tmp_path, monkeypatch):
    """A stand-in for the Brush binary: checks its arguments, prints progress, writes the PLY."""
    exe = tmp_path / "brush"
    exe.write_text(f"""#!{sys.executable}
import sys, numpy as np
sys.path[:0] = {sys.path!r}
from crib.pipeline.export import write_ply
a = sys.argv
out = a[a.index("--export-path") + 1] + "/" + a[a.index("--export-name") + 1]
total = int(a[a.index("--total-train-iters") + 1])
assert a[a.index("--export-every") + 1] == str(total) and a[1].endswith("undistorted")
for s in (total // 2, total):
    print(f"train step {{s}}/{{total}}", flush=True)
f = lambda *s: np.zeros(s, np.float32)
write_ply(out, f(9, 3), f(9, 3), np.tile([1, 0, 0, 0], (9, 1)).astype(np.float32), f(9), f(9, 1, 3), f(9, 3, 3))
""")
    exe.chmod(exe.stat().st_mode | stat.S_IEXEC)
    monkeypatch.setenv("CRIB_BRUSH", str(exe))
    return exe


def test_brush_is_found_from_the_environment(fake_brush, monkeypatch):
    assert brush_bin() == str(fake_brush)
    monkeypatch.setenv("CRIB_BRUSH", str(fake_brush.parent / "missing"))
    assert brush_bin() is None


def test_train_with_brush(fake_brush, tmp_path):
    scene = tmp_path / "scene"
    (scene / "colmap" / "undistorted").mkdir(parents=True)
    st = Status(scene)
    train_brush(scene, st, iters=200, sh_degree=1)
    g, sh = load_gaussians(scene)
    assert len(g["means"]) == 9 and sh == 1
    assert '"progress": 1.0' in (scene / "status.json").read_text()


def test_a_brush_failure_is_reported(tmp_path, monkeypatch):
    exe = tmp_path / "brush"
    exe.write_text("#!/bin/sh\necho no GPU adapter found\nexit 3\n")
    exe.chmod(0o755)
    monkeypatch.setenv("CRIB_BRUSH", str(exe))
    with pytest.raises(RuntimeError, match="exit 3"):
        train_brush(tmp_path, Status(tmp_path))


def test_the_api_reports_brush_and_passes_the_trainer(client, fake_brush, env, monkeypatch):
    import crib.api.main as main
    main.system_info.cache_clear()
    assert client.get("/api/system").json()["brush"] is True
    seen = {}

    class P:
        pid = os.getpid()

        def __init__(self, cmd, **kw):
            seen["cmd"] = cmd
    monkeypatch.setattr(main.subprocess, "Popen", P)
    r = client.post("/api/houses/demo/reconstruct", json={"name": "s", "batches": ["batch1"], "trainer": "brush"})
    assert r.status_code == 200
    assert seen["cmd"][seen["cmd"].index("--trainer") + 1] == "brush"
    assert client.post("/api/houses/demo/reconstruct",
                       json={"name": "s", "batches": ["batch1"], "trainer": "sh"}).status_code == 422
