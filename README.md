<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/brand/logo-on-dark.svg">
    <img src="docs/brand/logo-on-light.svg" height="64" alt="crib">
  </picture>
</p>

<h3 align="center">Draw your home. Furnish it. Walk through it.</h3>

<p align="center">Plans, furniture and photoreal renders, on your own machine.</p>

Crib is a local-first interior design app. Trace an existing floor plan (or draw from scratch),
knock walls through, furnish room by room, walk inside it, and produce a path-traced image. No
account, no cloud, no upload: the API, the renderer and the reconstruction pipeline all run on your
laptop, and your plans and photos never leave it.

https://github.com/guilyx/crib/raw/main/docs/demo-app.mp4

[▶ 90-second demo](docs/demo-app.mp4) — import a plan, set its scale, generate the walls and rooms,
style and furnish it in 3D (by hand or by asking), render it, walk through it, open it on a phone;
then an AI agent builds a flat over MCP while the tab updates live.

| Draw | Furnish | Render |
|---|---|---|
| ![plan editor](docs/shot-plan.png) | ![design](docs/shot-design.png) | ![render](docs/shot-render.png) |

## What it does

* **Generate a floor from its plan** — import the drawing, set its scale, press *Generate*: walls,
  rooms and openings are read off the image and become an editable plan. On a clean CAD or
  estate-agent sheet it recovers the whole floor (11/11 rooms and 94% of the floor area on our
  reference house); on a photographed hand-drawn plan it gets you a partial draft, and you trace
  the rest.
* **Or trace it yourself** — the imported drawing stays under the grid: pick two points on a known
  length, type the distance, and draw the building over it to the centimetre.
* **Author the building** — rooms, walls, doors, windows, levels. Knock a wall through, thicken it,
  move an endpoint, add a storey. One undo history across the whole project.
* **Furnish** — 50+ parametric pieces that need no downloads, snapping their backs to walls, drawn
  as real furniture symbols on the plan; floor materials and wall colours per room, or one of six
  styles for a room or a whole level in one click; a measuring tape.
* **See it properly** — a real-time PBR view with image-based lighting and ambient occlusion, and a
  progressive path-traced render with real bounce light, camera-metered exposure and PNG export.
* **Walk it** — first-person on desktop or phone, with a free-fly camera when you want it.
* **Open it on your phone** — scan the QR code in the top bar with a phone on the same Wi-Fi and
  the walk-through of your project opens there. Nothing goes through the internet.
* **Keep your photos** — an optional pipeline turns phone photos or video of a real room into a
  Gaussian splat you can place inside the model (see *Reconstruction pipeline*).
* **Take it elsewhere** — export the model as `.glb`, the plan as vector `.svg`, the view as `.png`,
  the furniture list as a spreadsheet (`.csv`, room by room with quantities and sizes), or the whole
  project as JSON.
* **Ask for it** — press `/` and type "2 m sofa facing the window", "4 chairs in the kitchen",
  "furnish the bedroom" or "export to PDF". Common requests work with no AI at all; freer sentences
  go to a local model when you run one (see *Local AI*).
* **Let an agent build it** — crib is an MCP server: Claude, Cursor or your own chat can build,
  edit and furnish a home, trace a plan photo, look at the result and export it, while you watch it
  happen (see *Connect an agent*).
* **Restyle a view** — an image model redraws the 3D view in a style while the walls, windows and
  furniture stay where they are, held by depth and edge maps rendered from the model itself.
* **English or French** — the interface ships in both; it follows your browser, and the switch
  is in Settings (the gear, top right).
* **Keyboard first** — press `?` for every shortcut.

## The four modes

| Mode | |
|---|---|
| **Plan** | The drawing board. Trace an imported plan, draw rooms and walls on a 5 cm grid with endpoint snapping, drag walls and their endpoints, click a wall to cut a door or window, pan/zoom, live dimensions and room areas. |
| **Design** | Dollhouse view (levels above the current one are cut away). Place furniture from the catalog, move/rotate/scale with snapping, set floors and paint per room, toggle ceilings/roof/terrain, x-ray walls, move the sun, measure, undo/redo, autosave. |
| **Visite** (tour) | First-person walkthrough. WASD/ZQSD + mouse (pointer lock) on desktop, joystick + drag-look on phones; `F` for free flight. Stairs are ramps, doors are passable, walls block. |
| **Capture** | Optional: upload photos/videos of a real room, run the reconstruction pipeline, follow progress, then align the resulting splat on the model. |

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
The app demo (`docs/demo-app.mp4`) is recorded by `apps/web/scripts/record-demo.mjs`: it builds a
house from `apps/web/scripts/demo-plan.png` on a throwaway data folder (your projects are never
touched), clicking and typing like a person, frame by frame, then drives the MCP server through a
fixed list of tool calls. Run `pnpm build` and `pnpm build:mcp` first; it needs uv,
ffmpeg and Playwright. `--preview` records at 3 frames a second to check a change quickly. The full
recording takes about 50 minutes without a GPU, most of it the path-traced render.

### Network access and safety

The API has no accounts and listens on all interfaces so a phone on the same Wi-Fi can use it. It
guards against the two ways a web page you visit could reach it:

* **Writes from other sites are refused.** A `POST`/`PUT`/`PATCH`/`DELETE` whose `Origin` is not the
  server itself gets a 403, so a page on another site cannot delete or overwrite a house.
* **Unknown host names are refused** (DNS rebinding). `localhost`, IP addresses and `*.local` names
  work. To reach it by another name (a Tailscale host, a reverse proxy), list it:
  `CRIB_ALLOWED_HOSTS=crib.example.ts.net pnpm api`.

CORS is off by default (the app is served from the same origin). Set `CRIB_CORS_ORIGINS` to a
comma-separated list only if another origin must read the API.

### Tests and checks

```bash
pnpm typecheck && pnpm lint       # TypeScript + oxlint
pnpm test                         # vitest (store, batching) + pytest (API security, plan vectorizer)
cd backend && uv run ruff check . # Python lint
```

CI runs all of these on every pull request (`.github/workflows/ci.yml`).

`pnpm bench [url]` (needs Playwright installed) drives the built app in headless Chromium and prints draw calls, heap and re-render
counts for a few edits (drag furniture, drag a wall, sun slider). Start the API first; saves are
stubbed, so it never writes to your data.

## Interior design editor

Crib is an editor, not a viewer: the plan is the surveyed truth and everything you change lives in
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

Two renderers share one scene, one sky and one set of materials, so the editor previews what the
final image will look like.

**Light.** A Preetham sky is evaluated per texel into an environment map from the sun position, and
both renderers light the room from it — the cool light from above and warm bounce from the ground
that make surfaces read as real. The real-time view neutralises it slightly to stand in for the
bounce light it cannot compute; the tracer uses it raw and computes the bounce for real. The sun
stays an analytic directional light in both: a solar disc is a fraction of a texel across, and no
amount of importance sampling resolves that without fireflies. Every room also gets a ceiling
fitting — emissive geometry, so the tracer lights the room from the shade itself — on automatically
as the sun drops.

**Materials.** Floors, walls and ceilings carry normal and roughness maps derived from smooth
multi-octave noise (white noise makes every texel a micro-facet, which reads as permanent grain),
plus clear coat on polished floors and skirting along the walls. Furniture is tagged by material —
upholstery with sheen, wood with a little clear coat, brushed metal, glossy ceramic, real
transmissive glass — which is most of the difference between a render and a diagram.

**Real time** — PBR, image-based lighting, soft area light at every window, screen-space ambient
occlusion, bloom, ACES tone mapping with auto exposure, three quality presets.

**Rendu** (the aperture button) — a progressive **path trace** of the current view via
`three-gpu-pathtracer`: real bounce light, soft shadows, glossy reflections. Outlier pixels are
clamped against their neighbours before an edge-aware denoise whose strength tracks the sample
count, exposure is metered from a percentile of the frame (a mean exposes for the window and
crushes the room), and the result saves as a PNG. Preview ≈ 45 s, standard ≈ 2 min, fine ≈ 7 min on
a laptop GPU.

## Local AI (optional)

Everything runs on your computer and nothing is required: without these, crib works as before.

* **[Ollama](https://ollama.com)** for the assistant's free sentences (any model, e.g.
  `ollama pull qwen3`) and for reading room names off an imported plan (a vision model, e.g.
  `ollama pull qwen2.5vl`). Ollama already accepts pages served from `localhost`; for crib served
  from anywhere else, allow that origin only, e.g. `OLLAMA_ORIGINS=http://192.168.1.20:5173 ollama serve`.
* **[ComfyUI](https://github.com/comfyanonymous/ComfyUI)** for *Restyle* (the palette button). Start
  it with `--enable-cors-header <crib's origin>` (e.g. `http://localhost:5173`). crib builds an SDXL graph from what you have: a checkpoint, a
  depth ControlNet (or a union one), and an edge one if present (canny, lineart, MLSD). Or paste your
  own workflow (API format) using `{{prompt}}`, `{{depth}}`, `{{edges}}` and `{{seed}}`. *Maps*
  downloads the depth and edge PNGs for any other tool.
* **[Brush](https://github.com/ArthurBrussee/brush)** trains splats without CUDA (AMD, Intel, Apple
  GPUs). Put `brush-cli` on `PATH` or set `CRIB_BRUSH`; with `--trainer auto` (the default) the
  pipeline uses it when gsplat cannot run.

## Connect an agent (MCP)

crib is an [MCP](https://modelcontextprotocol.io) server, so any agent can design with it: Claude
Desktop, Claude Code, Cursor, or your own chat. It builds with the same code as the app, and anyone
with the project open in crib sees each edit as it happens.

| | Tools |
|---|---|
| Projects | `list_projects` `create_project` (blank or a copy) `rename_project` `delete_project` `import_project` `get_project` |
| Structure | `add_room` `update_room` (rename, recolour, resize, move, reshape) `add_wall` `update_wall` `add_opening` `update_opening` `add_level` `update_level` `add_stair` `remove` |
| Plans | `trace_plan`: a photo or scan of a floor plan becomes walls, doors, windows and named rooms |
| Furniture | `find_furniture` `place_furniture` `update_furniture` (move, turn, resize, recolour, push against a wall, change level) `duplicate_furniture` `furnish` `apply_style` `import_model` (your own `.glb`) |
| History | `undo` `redo` |
| Output | `snapshot` (the plan, the 3D view or a photoreal render, as an image the agent can look at) and `export` (SVG, DXF, IFC, CSV, JSON, a printable sheet, PNG, GLB, USDZ) |

Files (`trace_plan`, `import_model`, `import_project`) are a path on this machine or base64 data.
Pictures and GLB/USDZ/PNG exports are drawn by a crib tab that has the project open; pass
`open: true` and crib opens one in your browser. Without a tab, `snapshot` still returns the plan as
SVG. Set `CRIB_APP_URL` if people open crib somewhere other than the crib server (`http://localhost:5173`
with `pnpm dev`).

It also lists **resources** (`crib://catalog`, `crib://projects/{id}`, `crib://projects/{id}/{level}.svg`)
and three **prompts**: `design_home`, `trace_floor_plan` and `furnish_room`.

```sh
pnpm build:mcp   # once: apps/web/dist-mcp/crib-mcp.mjs, one file, nothing else to install
pnpm api         # the crib server must be running (projects are saved there)
```

**Over stdio** (Claude Desktop, Cursor and most agent SDKs start it themselves):

```sh
claude mcp add crib -- node /path/to/crib/apps/web/dist-mcp/crib-mcp.mjs
```

```json
{ "mcpServers": { "crib": { "command": "node", "args": ["/path/to/crib/apps/web/dist-mcp/crib-mcp.mjs"] } } }
```

That JSON goes in `claude_desktop_config.json` or `.cursor/mcp.json`. Add `"env": { "CRIB_URL": "http://host:8787" }`
when crib runs elsewhere.

**Over HTTP**, for an agent that connects by URL (your own chat, a web app):

```sh
pnpm mcp --http 8788      # http://127.0.0.1:8788/mcp, Streamable HTTP
```

It only answers this machine, and only pages served from localhost: other sites cannot drive it.
To reach it from another machine, set a token (`CRIB_MCP_TOKEN=... pnpm mcp --http 8788 --host 0.0.0.0`)
and send `Authorization: Bearer <token>`; a web page on another origin also needs
`CRIB_MCP_ORIGINS=https://your.app`.

**Your own chat**: list the tools once and hand them to your model as tool definitions; when it
calls one, forward the call. With plain `fetch`, no SDK:

```js
const mcp = async (method, params) => (await (await fetch('http://127.0.0.1:8788/mcp', {
  method: 'POST', headers: { 'content-type': 'application/json' },
  body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
})).json()).result

const { tools } = await mcp('tools/list')           // name, description, inputSchema: your model's tool format
const out = await mcp('tools/call', { name: 'add_room', arguments: { project: 'my-flat', name: 'Kitchen', x: 0, y: 0, width: 3, depth: 4 } })
console.log(out.content[0].text)                      // "Added Kitchen (r_…, kitchen, 12 m²) with 4 new walls."
```

Errors come back as tool results the model can read and fix ("no room “Garage”. There are:
Living room, Kitchen"). `get_project` lists what is wrong (furniture overlapping, blocking a door,
through a wall) and `snapshot` shows it, so the agent can check its own work.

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
* `train`: compact gsplat trainer (L1 + SSIM, MCMC densification with a Gaussian budget so it fits a 4 GB GPU),
  or Brush without CUDA (`--trainer brush`; `auto` picks gsplat when it can run).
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

## Brand

Logo, colours, type and voice: [docs/brand.md](docs/brand.md).

## Roadmap ideas

* Auto-digitise plans (wall detection on the scan) so tracing becomes one click.
* Splat-to-plan auto alignment (ICP between splat floor/walls and the plan).
* GLB import in the catalog, material/texture library, lighting fixtures with real light.
* Room-scale segmentation of splats (hide the splat of a room you are re-designing).
* PWA / offline cache of the splats, AR preview on the phone.
* Stair authoring in the editor (stairs currently come from a surveyed plan).
* Drag furniture straight from the catalogue into the 3D view; copy/paste and multi-select.
