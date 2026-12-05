"""Stage 3 – 3D Gaussian Splatting training with gsplat (MCMC strategy, fixed Gaussian budget).

Reads colmap/undistorted/{images,sparse} (PINHOLE cameras) and writes ckpt/gaussians.pt.
Designed for small GPUs: images are kept on the CPU and streamed one at a time, the number
of Gaussians is capped by --max-gaussians, SH degree defaults to 1.
"""
from __future__ import annotations

import json
import math
import time
from pathlib import Path

import numpy as np

from .status import Status


def _cam_from_world(img):
    """pycolmap < 4 exposes a property, >= 4 a method."""
    cfw = img.cam_from_world
    return cfw() if callable(cfw) else cfw

C0 = 0.28209479177387814


def _ssim(x, y, window=11, sigma=1.5):
    """SSIM on [B,3,H,W] tensors (plain torch implementation of the 3DGS reference)."""
    import torch
    import torch.nn.functional as F
    ch = x.shape[1]
    g = torch.tensor([math.exp(-(i - window // 2) ** 2 / (2 * sigma ** 2)) for i in range(window)], device=x.device)
    g = (g / g.sum()).float()
    w = (g[:, None] @ g[None, :]).expand(ch, 1, window, window).contiguous()
    mu_x = F.conv2d(x, w, padding=window // 2, groups=ch)
    mu_y = F.conv2d(y, w, padding=window // 2, groups=ch)
    sxx = F.conv2d(x * x, w, padding=window // 2, groups=ch) - mu_x ** 2
    syy = F.conv2d(y * y, w, padding=window // 2, groups=ch) - mu_y ** 2
    sxy = F.conv2d(x * y, w, padding=window // 2, groups=ch) - mu_x * mu_y
    c1, c2 = 0.01 ** 2, 0.03 ** 2
    s = ((2 * mu_x * mu_y + c1) * (2 * sxy + c2)) / ((mu_x ** 2 + mu_y ** 2 + c1) * (sxx + syy + c2))
    return s.mean()


def load_colmap(und: Path):
    """Returns (cameras list, points xyz [N,3], rgb [N,3] in 0..1)."""
    import pycolmap
    rec = pycolmap.Reconstruction(und / "sparse")
    cams = []
    for img in sorted(rec.images.values(), key=lambda i: i.name):
        cam = rec.cameras[img.camera_id]
        fx, fy, cx, cy = [float(v) for v in cam.params[:4]]
        w2c = np.eye(4, dtype=np.float32)
        w2c[:3, :4] = _cam_from_world(img).matrix()
        K = np.array([[fx, 0, cx], [0, fy, cy], [0, 0, 1]], dtype=np.float32)
        cams.append({"name": img.name, "w2c": w2c, "K": K, "w": cam.width, "h": cam.height})
    pts = np.array([p.xyz for p in rec.points3D.values()], dtype=np.float32)
    rgb = np.array([p.color for p in rec.points3D.values()], dtype=np.float32) / 255.0
    return cams, pts, rgb


def knn_mean_dist(pts, k=3, chunk=256):
    import torch
    out = torch.empty(pts.shape[0], device=pts.device)
    for i in range(0, pts.shape[0], chunk):
        d = torch.cdist(pts[i:i + chunk], pts)
        d[torch.arange(d.shape[0]), torch.arange(i, i + d.shape[0])] = float("inf")
        out[i:i + chunk] = d.topk(k, largest=False).values.mean(1)
    return out


def train(scene: Path, status: Status, iters: int = 7000, sh_degree: int = 1, max_gaussians: int = 600_000,
          max_size: int = 1600, holdout: int = 0):
    """`holdout` keeps the last N views out of training and reports PSNR on them — the only honest
    read on novel-view quality when a room has just a handful of photos."""
    import os
    os.environ.setdefault("PYTORCH_CUDA_ALLOC_CONF", "expandable_segments:True")
    import torch
    from gsplat import rasterization
    from gsplat.strategy import MCMCStrategy
    from PIL import Image

    dev = torch.device("cuda")
    und = scene / "colmap" / "undistorted"
    cams, pts, rgb = load_colmap(und)
    status.set(stage="train", progress=0.0, message=f"{len(cams)} cameras, {len(pts)} seed points")

    # ---- images (CPU uint8, streamed to the GPU per step)
    imgs = []
    for c in cams:
        im = Image.open(und / "images" / c["name"]).convert("RGB")
        scale = min(1.0, max_size / max(im.size))
        if scale < 1.0:
            im = im.resize((round(im.width * scale), round(im.height * scale)), Image.LANCZOS)
            c["K"] = c["K"] * np.array([[scale, 1, scale], [1, scale, scale], [1, 1, 1]], dtype=np.float32)
        c["w"], c["h"] = im.size
        imgs.append(torch.from_numpy(np.asarray(im)).permute(2, 0, 1).contiguous())  # 3,H,W uint8

    # ---- gaussians
    means = torch.from_numpy(pts).to(dev)
    center = means.mean(0)
    scene_scale = float(torch.quantile(torch.linalg.norm(means - center, dim=1), 0.95)) * 1.1
    if len(means) > 150_000:
        sub = means[torch.randperm(len(means), device=dev)[:150_000]]
        d_sub = knn_mean_dist(sub)
        dist = torch.full((len(means),), float(d_sub.median()), device=dev)
    else:
        dist = knn_mean_dist(means)
    dist = dist.clamp_min(1e-4)
    K = (sh_degree + 1) ** 2
    params = torch.nn.ParameterDict({
        "means": torch.nn.Parameter(means),
        "scales": torch.nn.Parameter(torch.log(dist)[:, None].repeat(1, 3)),
        "quats": torch.nn.Parameter(torch.tensor([1.0, 0, 0, 0], device=dev).repeat(len(pts), 1)),
        "opacities": torch.nn.Parameter(torch.logit(torch.full((len(pts),), 0.1, device=dev))),
        "sh0": torch.nn.Parameter(((torch.from_numpy(rgb).to(dev) - 0.5) / C0)[:, None, :]),
        "shN": torch.nn.Parameter(torch.zeros(len(pts), K - 1, 3, device=dev)),
    })
    lrs = {"means": 1.6e-4 * scene_scale, "scales": 5e-3, "quats": 1e-3, "opacities": 5e-2, "sh0": 2.5e-3, "shN": 2.5e-3 / 20}
    optim = {k: torch.optim.Adam([{"params": [v], "lr": lrs[k], "name": k}], eps=1e-15) for k, v in params.items()}
    means_sched = torch.optim.lr_scheduler.ExponentialLR(optim["means"], gamma=0.01 ** (1.0 / iters))

    strategy = MCMCStrategy(cap_max=max_gaussians, refine_start_iter=500, refine_stop_iter=int(iters * 0.9),
                            refine_every=100, min_opacity=0.005, noise_lr=5e5)
    strategy.check_sanity(params, optim)
    state = strategy.initialize_state()

    ckpt = scene / "ckpt"
    ckpt.mkdir(exist_ok=True)
    t0 = time.time()
    if holdout >= len(cams):
        raise ValueError(f"--holdout {holdout} leaves no views to train on ({len(cams)} registered)")
    hold = list(range(len(cams)))[len(cams) - holdout:] if holdout else []
    train_idx = [i for i in range(len(cams)) if i not in hold]
    order = torch.randperm(len(train_idx))
    for step in range(iters):
        i = train_idx[int(order[step % len(train_idx)])]
        if step % len(train_idx) == len(train_idx) - 1:
            order = torch.randperm(len(train_idx))
        c = cams[i]
        gt = imgs[i].to(dev, non_blocking=True).float()[None] / 255.0  # 1,3,H,W
        viewmat = torch.from_numpy(c["w2c"]).to(dev)[None]
        Kmat = torch.from_numpy(c["K"]).to(dev)[None]
        cur_sh = min(step // 1000, sh_degree)
        colors = torch.cat([params["sh0"], params["shN"]], 1)

        render, _alpha, info = rasterization(
            params["means"], params["quats"] / params["quats"].norm(dim=-1, keepdim=True),
            torch.exp(params["scales"]), torch.sigmoid(params["opacities"]), colors,
            viewmat, Kmat, c["w"], c["h"], sh_degree=cur_sh, packed=True, absgrad=False,
            render_mode="RGB", rasterize_mode="classic",
        )
        strategy.step_pre_backward(params, optim, state, step, info)
        pred = render.permute(0, 3, 1, 2).clamp(0, 1)  # 1,3,H,W
        l1 = (pred - gt).abs().mean()
        loss = 0.8 * l1 + 0.2 * (1.0 - _ssim(pred, gt))
        loss = loss + 0.01 * torch.sigmoid(params["opacities"]).mean() + 0.01 * torch.exp(params["scales"]).mean()
        loss.backward()
        strategy.step_post_backward(params, optim, state, step, info, lr=means_sched.get_last_lr()[0])
        for o in optim.values():
            o.step()
            o.zero_grad(set_to_none=True)
        means_sched.step()

        if step % 50 == 0 or step == iters - 1:
            n = params["means"].shape[0]
            el = time.time() - t0
            eta = el / (step + 1) * (iters - step - 1)
            status.set(stage="train", progress=(step + 1) / iters,
                       message=f"step {step + 1}/{iters} loss {loss.item():.4f} gaussians {n} eta {eta / 60:.1f} min")
        if (step + 1) % 2000 == 0 or step == iters - 1:
            torch.save({k: v.detach().cpu() for k, v in params.items()} | {"sh_degree": sh_degree, "step": step + 1},
                       ckpt / "gaussians.pt")
    psnr = None
    if hold:
        with torch.no_grad():
            vals = []
            for i in hold:
                c = cams[i]
                gt = imgs[i].to(dev).float()[None] / 255.0
                r, _, _ = rasterization(
                    params["means"], params["quats"] / params["quats"].norm(dim=-1, keepdim=True),
                    torch.exp(params["scales"]), torch.sigmoid(params["opacities"]),
                    torch.cat([params["sh0"], params["shN"]], 1),
                    torch.from_numpy(c["w2c"]).to(dev)[None], torch.from_numpy(c["K"]).to(dev)[None],
                    c["w"], c["h"], sh_degree=sh_degree, packed=True, render_mode="RGB", rasterize_mode="classic")
                mse = ((r.permute(0, 3, 1, 2).clamp(0, 1) - gt) ** 2).mean()
                vals.append(float(-10 * torch.log10(mse)))
            psnr = sum(vals) / len(vals)
        print(f"holdout PSNR {psnr:.2f} dB over {len(hold)} views", flush=True)
    (scene / "train_stats.json").write_text(json.dumps({
        "iters": iters, "gaussians": int(params["means"].shape[0]), "cameras": len(cams),
        "holdout": holdout, "psnr_holdout": psnr,
        "sh_degree": sh_degree, "minutes": (time.time() - t0) / 60, "scene_scale": scene_scale,
        "center": center.tolist()}))
    status.set(stage="train", progress=1.0, message="training done")
