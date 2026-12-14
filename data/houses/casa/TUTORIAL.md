# Open the apartment in crib on another laptop

What is in this zip:

| File | What it is |
|---|---|
| `apartment.json` | The whole project (walls, rooms, doors, windows, furniture). **This is the file you import.** |
| `tour.mp4` | The 63-second video tour. Plays anywhere, no crib needed. |
| `digitize_plan.py` | The script that produced `apartment.json` from the sketch's measurements (in cm). Only needed to correct a measurement. |
| `demo.json` | The camera path of the video. Only needed to re-record it. |

## 1. Install the tools (once)

You need three things: **git**, **Node 20 or newer** with **pnpm**, and **uv** (it installs Python for you).

macOS (with [Homebrew](https://brew.sh)):

```bash
brew install git node pnpm uv
```

Linux:

```bash
curl -fsSL https://raw.githubusercontent.com/nvm-sh/nvm/v0.40.1/install.sh | bash   # then reopen the terminal
nvm install 22
npm install -g pnpm
curl -LsSf https://astral.sh/uv/install.sh | sh
```

Windows: use WSL (Ubuntu) and follow the Linux lines.

## 2. Get crib and build it (once)

The repository is private, so the laptop's GitHub account needs access to it.

```bash
git clone git@github.com:guilyx/crib.git
cd crib
pnpm install
pnpm build
cd backend && uv sync && cd ..
```

## 3. Start it

```bash
pnpm api
```

Leave that terminal open and go to **http://localhost:8787** in Chrome, Edge or Firefox.

## 4. Import the apartment

1. On the welcome screen click **Start from scratch**. (The import button only appears once a project exists; delete this empty one afterwards if you like.)
2. Click the project name in the top bar (the folder icon, top left). The **Projects** window opens.
3. Click **Import a project or a scan (.json)** and choose `apartment.json`.

The apartment opens in the plan view. It is saved on that laptop from then on, under `crib/data/houses/apartment/`.

## 5. Look around

* **Plan** — the 2D drawing. Click a wall to move it or change its thickness, click a door or window to resize it.
* **Design** — the dollhouse view. Drag furniture, add pieces from the **Furniture** tab, change floors and wall colours per room.
* **Tour** — walk inside. Click the view, then W A S D and the mouse; `F` to fly; `Esc` to get the mouse back.
* **Render** (top right) — a photoreal still of the current view.
* The download button (top right) exports the plan, a furniture list, a 3D model, or the project as JSON again. That JSON is how you move your changes to yet another machine.
* The phone button shows a QR code: scan it with a phone on the same Wi-Fi to walk the apartment there.

Press `?` in the app for every keyboard shortcut.

## Correcting a measurement

Easiest is in the app (Plan view, click the wall). To redo it from the numbers instead, edit the centimetre values at the top of `digitize_plan.py`, then:

```bash
python3 digitize_plan.py --design     # rewrites apartment.json (and the furniture: this discards furniture moved in the app)
```

and import the new `apartment.json` again.

## If something goes wrong

* **`pnpm: command not found`** — run `npm install -g pnpm`.
* **The page is blank or says "Not found"** — `pnpm build` was skipped; run it, then restart `pnpm api`.
* **Port 8787 is taken** — start with `CRIB_PORT=8790 pnpm api` and open `http://localhost:8790`.
* **`git clone` is refused** — that GitHub account has no access to the private repository, or has no SSH key; try `gh auth login` then `gh repo clone guilyx/crib`.
