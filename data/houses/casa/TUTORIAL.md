# Set up crib with the apartment

This archive holds everything: the crib app itself and the apartment already inside it. Nothing
has to be downloaded from GitHub and nothing has to be imported.

| In the archive | What it is |
|---|---|
| `crib/` | The app, with the apartment in `crib/data/houses/casa/`. |
| `apartment.json` | The apartment alone, as one file. Only needed to load it into a crib you already have (see the last section). |
| `TUTORIAL.pdf` | This guide. |

## 1. Install the tools (once)

You need **Node 20 or newer** with **pnpm**, and **uv** (uv installs the right Python by itself).

macOS, with [Homebrew](https://brew.sh):

```bash
brew install node pnpm uv
```

Linux:

```bash
curl -fsSL https://raw.githubusercontent.com/nvm-sh/nvm/v0.40.1/install.sh | bash   # then reopen the terminal
nvm install 22
npm install -g pnpm
curl -LsSf https://astral.sh/uv/install.sh | sh
```

Windows: install WSL (Ubuntu) and follow the Linux lines inside it.

## 2. Unzip and build (once)

```bash
unzip crib-apartment.zip
cd crib-apartment/crib
pnpm install
pnpm build
```

## 3. Start it

```bash
pnpm api
```

The first start takes a minute or two: uv downloads Python and the server's libraries. Leave the
terminal open and go to **http://localhost:8787/?house=casa** in Chrome, Edge or Firefox.

To open it on a phone or another computer on the same Wi-Fi, use the laptop's address instead of
`localhost`, or the phone button in the top bar, which shows a QR code.

## 4. Find your way around

The top bar has four modes:

* **Tour** walks inside. Click the view, then W A S D and the mouse. `F` flies, `Esc` gives the mouse back.
* **Design** is the dollhouse view where you furnish. Drag to orbit, scroll to zoom.
* **Plan** is the 2D drawing: move walls, resize doors and windows.
* **Capture** is for photos of a real room; you can ignore it.

Useful buttons, top right:

* **The clock** opens the sun panel: time of day, play the day, month, which way the home faces,
  and the hours of direct sun each room gets. At night the ceiling lights and lamps come on.
* **View** sets how the walls stand in Design: up, cutaway (walls in front of you drop), or down.
* **Render** makes one photoreal picture of the current view. Let the bar finish, then save it.
* **The download arrow** exports the plan, the furniture list, a 3D model, or the project as JSON.

## 5. Change things

Everything is in the left panel, in Design mode.

* **Furniture tab**: click a piece, then click the floor to place it. The **Lighting** category has
  lamps that really light the room.
* **Selection tab** (click a piece first):
  * *Move / Rotate / Scale*, and exact position and size in the boxes. **Y** is the height above the floor.
  * *Drop down* and *Put on top* rest a piece on whatever is under it (a shelf, a cabinet, a desk).
  * *Swap* arrows step through other pieces of the same kind.
  * Lamps get a **Bulb** box: warm, neutral, cool or any colour, brightness, and on / off / follows the day.
  * The living-room sofa has **Opened as a bed** and **Chaise on the left / right**.
  * *Lock* stops a piece being clicked by accident; *Hide* keeps it in the budget without drawing it.
* **Rooms tab**: click a room for its floor, wall colour and ceiling light.
* A **red** outline means a piece does not fit (it overlaps something or blocks a door). An
  **amber** one is advice: a tight walkway, a cupboard that cannot open fully.

Changes are saved by themselves, into `crib/data/houses/casa/`. Press `?` for every keyboard shortcut.

## 6. Send your changes back

Click the download arrow, export the project as JSON, and send that one file. The other person
opens their crib, clicks the project name (top left), then **Import a project or a scan (.json)**.

## If something goes wrong

* **`pnpm: command not found`**: run `npm install -g pnpm`.
* **The page is blank or says "Not found"**: `pnpm build` was skipped. Run it, then restart `pnpm api`.
* **Port 8787 is taken**: start with `CRIB_PORT=8790 pnpm api` and open `http://localhost:8790/?house=casa`.
* **The 3D view is slow**: the browser is probably drawing on the laptop's integrated graphics.
  Settings (the gear) has a *Fast* quality; on a laptop with a second GPU, start the browser on it.
* **Furniture is missing after importing `apartment.json` into another crib**: that crib is older
  than this one and does not know the newer pieces. Use the `crib/` folder from this archive.

## Loading the apartment into a crib you already have

Only if that crib is at least as new as the one in this archive.

1. Click the project name in the top bar. On a brand-new install, click **Start from scratch**
   first: the import button only shows once a project exists.
2. Click **Import a project or a scan (.json)** and choose `apartment.json`.
