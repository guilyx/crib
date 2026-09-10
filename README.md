# CRIB

**Your house as a digital twin.** CRIB turns a set of photos / walkthrough videos (and optionally the
architect's floor plans) of a house into an explorable 3D model you can tour on a laptop or a phone,
then furnish, repaint and re-floor it — an interior-design sandbox on top of a Gaussian-splat capture.

```
apps/web/      React + three.js app (tour · design · plan · capture)          pnpm dev
backend/       FastAPI API + reconstruction pipeline (COLMAP → gsplat)       uv run crib-api
data/houses/   one folder per house: plan.json, design.json, photos, plans, scenes
```

<p align="center"><a href="docs/promo.mp4"><img src="docs/promo-poster.jpg" width="720" alt="CRIB promo video"></a><br><sub>▶ <a href="docs/promo.mp4">docs/promo.mp4</a> — 52 s, recorded from the app in <code>?demo</code> mode</sub></p>

## What it does today

| Mode | |
|---|---|
| **Visite** (tour) | First-person walkthrough of the parametric model + splats. WASD/ZQSD + mouse (pointer lock) on desktop, joystick + drag-look on phones. Stairs are walkable ramps, doors are passable, walls block. Mini-map bottom right. |
| **Design** | Dollhouse view (levels above the current one are cut away). Catalog of ~50 parametric furniture pieces (beds, sofas, kitchen units, bathroom fixtures, car…), click-to-place, move/rotate/scale gizmos with snapping, per-room wall colour & floor material (parquet, tiles, retro pattern…), ceilings/roof/terrain toggles, x-ray walls, sun slider, measuring tape, undo/redo, autosave. |
| **Plan** | 2D SVG plan of the current level with walls, doors, windows, stairs, room areas and furniture footprints; drag furniture, double-click a room to teleport into it. |
| **Capture** | Upload photos/videos, launch the reconstruction pipeline, follow job progress, then align the resulting splat on the model (position/rotation/scale). |

The house in `data/houses/lrsy` was digitised by hand from the five architect drawings
(`digitize_plan.py` → `plan.json`): 2 levels, 27 rooms, 60+ walls/openings with the real dimensions,
photos assigned to rooms.

## Run it locally

Requirements: Node ≥ 20 + pnpm, [uv](https://docs.astral.sh/uv/), ffmpeg. GPU training additionally
needs an NVIDIA GPU with a driver ≥ CUDA 12.4.

```bash
pnpm install                      # web deps
cd backend && uv sync             # API + COLMAP (CPU) — add `--extra gpu` for torch + gsplat (py3.10, ~3 GB)
cd ..

pnpm api                          # http://localhost:8787  (API + /data + built app if any)
pnpm dev                          # http://localhost:5173  (dev server, proxies /api and /data)
```

Open http://localhost:5173 on the laptop, or `http://<laptop-ip>:5173` on your phone (same Wi-Fi).
`pnpm build` produces `apps/web/dist`, which the API then serves directly on :8787 (single port).

URL parameters for quick links: `?mode=tour|design|plan|capture`, `?level=rdc|etg`,
`?spawn=x,y,z,yaw`, `&debug` (camera HUD), `?demo` (cinematic auto-tour — the promo video is this mode
recorded frame by frame; see `apps/web/src/demo.ts` to edit the shot list).

## Interior design editor

CRIB is an editor, not a viewer: the plan is the surveyed truth and everything you change lives in
`design.json` as an override, so the model can be re-surveyed without losing your work, and any edit
is one undo away.

**Structure.** Click a wall to select it, then knock it through, change its thickness or height, or
hang a door / french window / window / opening in it. Click an opening to resize, move, re-type or
brick it up. `W` draws a new partition — two clicks on the floor, snapped to a 5 cm grid, with runs
close to an axis straightened automatically. `O` cuts an opening where you click on a wall. Walls
from the plan are marked as such (load-bearing walls carry a warning); walls you added are deleted
outright, walls from the plan are marked removed and can be restored.

**Furnishing.** 50+ parametric pieces, no downloads. A dropped item snaps its back to the nearest
wall and turns to face the room (hold Alt to place it free, or use *Aligner contre le mur*). Move /
rotate / scale with `G` / `R` / `S`, measure with `M`, per-room floor material and wall colour,
`Ctrl+Z` throughout.

**Levels.** Every level of the plan is editable independently; the dollhouse view cuts away the
levels above the one you are working on.

## Rendering

Two paths share one scene:

* **Real time** — PBR materials whose normal and roughness maps are derived from the procedural
  textures, image-based lighting from a prefiltered `RoomEnvironment` (generated in-process, no
  asset downloads), a sun fitted to the footprint, soft area lights just inside every window,
  screen-space ambient occlusion, bloom and ACES tone mapping with auto exposure. Three quality
  presets (*Fluide / Équilibré / Qualité*).
* **Rendu** (the aperture button) — a progressive **path trace** of the current view via
  `three-gpu-pathtracer`: real bounce light, soft shadows and glossy reflections, converging in a
  few seconds on a laptop GPU. Exposure is metered from the frame like a camera, an edge-aware
  denoiser tracks the sample count, and the result can be saved as a PNG. Sky dome, splats and
  gizmos are excluded from the trace; glazing becomes an aperture so rooms are lit cleanly.

## Reconstruction pipeline

```
media (photos, videos) ──ingest──▶ images/ ──sfm──▶ colmap/ ──train (gsplat MCMC)──▶ ckpt/ ──export──▶ splat.ply + scene.json
                                              │
                                              ├─ --backend colmap : pycolmap SIFT + matching + mapping (videos, dense photo series)
                                              └─ --backend dust3r : DUSt3R pairwise point maps + global alignment (a handful of unordered photos)
```

```bash
cd backend
# few photos of one room -> DUSt3R, pre-placed in the plan room
uv run crib-pipeline run --house lrsy --name salon --input ../data/houses/lrsy/media/salon --backend dust3r --room etg_sejour
# walkthrough video -> COLMAP
uv run crib-pipeline run --house lrsy --name salon --input ../data/houses/lrsy/media/salon --fps 2
uv run crib-pipeline run --house lrsy --name salon --stages train,export --iters 15000   # resume / retrain
```

* `ingest`: frames sampled from videos at `--fps` (blurry ones dropped), photos EXIF-rotated and resized.
* `sfm`: COLMAP (SIFT + exhaustive/sequential matching + incremental mapping + undistortion), or DUSt3R for
  sparse sets — the house's own 8–13 stills per room register fully with DUSt3R where COLMAP got 3/9.
  DUSt3R is fetched once into `backend/third_party/dust3r` (+ `uv pip install safetensors roma einops huggingface_hub scipy trimesh`).
* `train`: compact gsplat trainer (L1 + SSIM, MCMC densification with a Gaussian budget so it fits a 4 GB GPU).
* `export`: floater prune, standard 3DGS `.ply`, and `scene.json` with an "upright" pre-transform, a metric
  scale estimate (camera height ≈ 1.5 m above the detected floor) and, with `--room`, an initial placement in
  that room (centroid, level elevation, yaw from the cloud's principal axis). Fine-tune with the gizmo in the
  app's *Splats* tab (Design mode → Gizmo; `F` toggles free-fly in the tour, `?model=0` shows splats alone).

The same thing is available from the **Capture** tab in the app (upload → run → watch the log).

### How good is a splat from a few photos?

Measured with `--holdout 2` (the last two views kept out of training) on the living room's ten photos:
**30–34 dB PSNR at a training view, 10–12 dB at a held-out one.** The reconstruction is photoreal at and
around the poses you photographed and degrades quickly away from them, so the demo film stays near those
poses. Glossy, mirrored rooms (the bathroom here) reconstruct worst. More overlapping views is the only
real fix — Gaussian budget (150k/250k/450k) and SH degree (1 vs 2) moved held-out PSNR by less than
0.2 dB, so tuning them is not worth the GPU time.

### How to film for a good splat

One slow, steady video per room (30–60 s): turn around on the spot, then walk along the walls,
phone at eye level, constant exposure, no zoom, overlap everything. Add photos of details. With only a few
stills per room use the DUSt3R backend: it reconstructs, but expect floaters and smearing away from the
photographed viewpoints — a video fixes that.

## Data layout

```
data/houses/<id>/
  plan.json        levels → rooms (polygons, floor, wall colour), walls (centreline, thickness), openings, stairs
  design.json      furniture items, room overrides, splat transforms (autosaved by the app)
  photos/ plans/   reference imagery (served under /data)
  media/<batch>/   raw uploads for reconstruction            (git-ignored)
  scenes/<name>/   pipeline output, splat.ply, scene.json    (large files git-ignored)
```

## Roadmap ideas

* Auto-digitise plans (wall detection on the scans) instead of the hand-made generator.
* Splat-to-plan auto alignment (ICP between splat floor/walls and the plan).
* GLB import in the catalog, material/texture library, lighting fixtures with real light.
* Room-scale segmentation of splats (hide the splat of a room you are re-designing).
* PWA / offline cache of the splats, AR preview on the phone.
