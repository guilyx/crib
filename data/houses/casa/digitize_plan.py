"""
The apartment, digitised from the hand-drawn, hand-measured sketch (salone, cucina, camera da
letto, studio, bagno 1, bagno 2, bagno di servizio).

Everything below is in CENTIMETRES, exactly as written on the sketch, and divided by 100 on output.
Origin = inside north-west corner of the salone; x east, y south (the entrance is on the south side).
Values marked `guess` are not on the sketch: change them here and re-run.

Run:  python3 digitize_plan.py            -> plan.json
      python3 digitize_plan.py --design   -> also (over)writes design.json with the furniture
"""
import json, math, os, sys

H = 300        # ceiling height, from the study's spaceplan room (3 m)
EXT = 30       # guess: outer wall thickness
T = 13         # partitions: bagno 1 is 255 inside, 282 outside
DEPTH = 975    # guess: south inner face (kitchen / bathrooms depth read off the grid, not measured)

# ---- measured lines -------------------------------------------------------------------------
SAL_W = 376                    # salone width at the kitchen side
NOTCH_W, NOTCH_L = 376 - 345, 180   # the salone is only 345 wide over its first 180 cm (guess: a thicker wall there)
SAL_L = 588                    # salone/camera wall length
PASS = 105                     # opening salone <-> corridor, and the corridor's width
Y_COR = SAL_L + PASS           # 693: north face of kitchen wall
KW = 18                        # kitchen wall thickness
X_CAM = SAL_W + T              # 389: camera west face
CAM_L = 374                    # camera west wall
B1_X2 = SAL_W + 282            # 658: bagno 1 outer east face
X_PIL = X_CAM + 295 + 100      # 784: pillar west face (295 window wall + 100)
PIL_W, PIL_L = 55, 80
X_E = X_PIL + PIL_W + 273      # 1112: east inner face
Y_CL2 = 32 + 254               # 286: back of closet 2 (pillar stands 48 proud of closet 1 -> 80-48, then 254)
X_STU = X_PIL - 34             # 750: studio west face
X_HALL2 = SAL_W + KW + 141     # 535: hall east face
BLOCK = 60                     # the 220 x 60 hatched block and the 45 x 60 one beside it
Y_STU = Y_COR + BLOCK          # 753: studio south face (= 286 + 60 + 407)
assert abs((Y_CL2 + 60 + 407) - Y_STU) < 1, "closet 2 + 407 must land on the studio's south wall"
assert abs((X_HALL2 + 220) - X_STU) <= 5, "141 + 220 must land on the studio's west wall"

_n = {}
def nid(p):
    _n[p] = _n.get(p, 0) + 1
    return f"{p}{_n[p]}"

def room(id, name, type, poly, floor="parquet", wall="#f1ede4"):
    return dict(id=id, name=name, type=type, polygon=poly, floor=floor, wallColor=wall, ceiling=True)

def rect(x1, y1, x2, y2):
    return [[x1, y1], [x2, y1], [x2, y2], [x1, y2]]

def wall(id, x1, y1, x2, y2, t=T, exterior=False):
    return {"id": id, "from": [x1, y1], "to": [x2, y2], "thickness": t, "exterior": exterior}

def opening(wall_id, type, offset, width, height=210, sill=0, **extra):
    return dict(id=nid("o"), wall=wall_id, type=type, offset=offset, width=width, height=height, sill=sill, **extra)

rooms = [
    room("salone", "Living room", "living",
         [[NOTCH_W, 0], [SAL_W, 0], [SAL_W, Y_COR], [0, Y_COR], [0, NOTCH_L], [NOTCH_W, NOTCH_L]], wall="#ece3d0"),
    room("cucina", "Kitchen", "kitchen", rect(0, Y_COR + KW, SAL_W, DEPTH), floor="tile", wall="#e3dccb"),
    room("ingresso", "Entrance", "corridor", rect(SAL_W + KW, Y_COR, X_HALL2, DEPTH)),
    room("corridoio", "Hallway", "corridor", rect(SAL_W, SAL_L, X_STU - T, Y_COR)),
    room("camera", "Bedroom", "bedroom",
         [[X_CAM, 0], [X_PIL, 0], [X_PIL, PIL_L], [X_PIL + PIL_W, PIL_L], [X_PIL + PIL_W, 0], [X_E, 0],
          [X_E, Y_CL2 - 5], [X_STU - T, Y_CL2 - 5], [X_STU - T, SAL_L - T], [B1_X2, SAL_L - T],
          [B1_X2, CAM_L], [X_CAM, CAM_L]], wall="#cdd6c8"),
    room("bagno1", "Bathroom 1", "bathroom", rect(X_CAM, CAM_L + T, B1_X2 - T, SAL_L - T), floor="tile", wall="#bfd0d2"),
    room("studio", "Study", "bedroom",
         [[X_STU, Y_CL2 + 5], [X_E, Y_CL2 + 5], [X_E, Y_STU], [X_STU + 100, Y_STU], [X_STU + 100, Y_STU - 55],
          # the niche in the bump-out's face (from the study's spaceplan room): 50 wide, 47 deep
          [X_STU + 75, Y_STU - 55], [X_STU + 75, Y_STU - 8], [X_STU + 25, Y_STU - 8], [X_STU + 25, Y_STU - 55], [X_STU, Y_STU - 55], [X_STU, Y_COR]], wall="#d3d8df"),
    room("bagno2", "Bathroom 2", "bathroom", rect(X_STU + 5, Y_STU + 10, X_E, DEPTH), floor="tile_dark", wall="#d9cfc0"),
    room("servizio", "Guest bathroom", "wc", rect(X_HALL2 + T, Y_STU, X_STU - 5, DEPTH), floor="tile", wall="#bfd0d2"),
]

e = EXT / 2
walls = [
    wall("north", -e, -e, X_E + e, -e, EXT, True),
    wall("east", X_E + e, -e, X_E + e, DEPTH + e, EXT, True),
    wall("south", X_E + e, DEPTH + e, -e, DEPTH + e, EXT, True),
    wall("west", -e, DEPTH + e, -e, -e, EXT, True),
    wall("notch", NOTCH_W / 2, 0, NOTCH_W / 2, NOTCH_L, NOTCH_W),
    wall("sal_cam", SAL_W + T / 2, 0, SAL_W + T / 2, SAL_L),
    wall("cam_b1", X_CAM, CAM_L + T / 2, B1_X2, CAM_L + T / 2),
    wall("b1_east", B1_X2 - T / 2, CAM_L, B1_X2 - T / 2, SAL_L),
    wall("cor_north", SAL_W, SAL_L - T / 2, X_STU - T, SAL_L - T / 2),      # bagno 1 south + camera door
    wall("pillar", X_PIL + PIL_W / 2, 0, X_PIL + PIL_W / 2, PIL_L, PIL_W),
    wall("stu_west", X_STU - T / 2, Y_CL2, X_STU - T / 2, Y_COR),           # studio door at its south end
    wall("cam_stu", X_STU - T, Y_CL2, X_E, Y_CL2, 10),                      # behind closet 2
    wall("block", X_HALL2, Y_COR + BLOCK / 2, X_STU, Y_COR + BLOCK / 2, BLOCK),
    # the study's corner bump-out, 100 x 55, floor to ceiling: two cheeks, a back, and the solid above its 2 m niche
    wall("block2", X_STU + 12.5, Y_STU - 55, X_STU + 12.5, Y_STU, 25),
    wall("bump_east", X_STU + 87.5, Y_STU - 55, X_STU + 87.5, Y_STU, 25),
    wall("bump_back", X_STU + 25, Y_STU - 4, X_STU + 75, Y_STU - 4, 8),
    wall("bump_niche", X_STU + 25, Y_STU - 31.5, X_STU + 75, Y_STU - 31.5, 47),
    wall("kit_north", 0, Y_COR + KW / 2, SAL_W + KW, Y_COR + KW / 2, KW),
    wall("kit_east", SAL_W + KW / 2, Y_COR, SAL_W + KW / 2, DEPTH, KW),
    wall("serv_west", X_HALL2 + T / 2, Y_COR, X_HALL2 + T / 2, DEPTH),
    wall("serv_b2", X_STU, Y_STU, X_STU, DEPTH, 10),
    wall("stu_south", X_STU, Y_STU + 5, X_E, Y_STU + 5, 10),
]

openings = [
    # windows ("finestre"), floor to ceiling: 68 from the notch then 187 wide; the bedroom's runs along its 295 wall
    opening("north", "french", e + NOTCH_W + 68 + 187 / 2, 187, H - 20, 0),
    opening("north", "french", e + X_CAM + 295 / 2, 275, H - 20, 0),
    opening("west", "window", DEPTH + e - 855, 80, 120, 100),               # kitchen, position read off the sketch
    opening("south", "door", X_E + e - 465, 90, 210, exterior=True),        # entrance
    opening("kit_east", "door", 820 - Y_COR, 80),
    opening("serv_west", "door", 95 + 40, 70),                              # 95 of wall, then the door
    opening("cor_north", "door", (B1_X2 + X_STU - T) / 2 - SAL_W, 75),      # camera da letto
    opening("stu_west", "door", SAL_L + PASS / 2 - Y_CL2, 85),              # studio
    opening("bump_niche", "hatch", 25, 50, 200),                             # the niche: open to 2 m, solid above
    opening("stu_south", "door", X_E - 74 - 40 - X_STU, 80),                # bagno 2: 74 of wall east of it
    opening("b1_east", "door", 66, 70),                                     # guess: bagno 1's door is not on the sketch
]

# ---- furniture: (catalog, x, y, facing) — facing is the side the piece looks at -------------
N, S, E, W = math.pi, 0.0, math.pi / 2, -math.pi / 2   # an item's back is its -z side; plan y = world z
items = []
def put(catalog, x, y, facing=S, sx=1.0, color=None, sy=1.0, sz=1.0, up=0):
    it = dict(id=f"i{len(items) + 1:02d}", catalog=catalog, level="p0", position=[x, up, y],
              rotationY=round(facing, 4), scale=[sx, sy, sz])
    if color: it["color"] = color
    items.append(it)

# salone
put("sofa_3", 48, 300, E); put("rug", 215, 300); put("coffee_table", 190, 300, E); put("tv_unit", SAL_W - 23, 300, W)
put("floor_lamp", 58, 155); put("plant", SAL_W - 30, 30)
put("dining_table", 190, 540); put("sideboard", 23, 540, E)
for cx in (140, 240):
    put("dining_chair", cx, 480, S); put("dining_chair", cx, 600, N)
# cucina: fridge and a unit on the north wall, the run with the hob on the south wall, as drawn
put("fridge", 130, Y_COR + KW + 33, S); put("kitchen_base_120", 310, Y_COR + KW + 30, S, 1, "#5f7063")
put("kitchen_base_120", 120, DEPTH - 30, N, 1, "#5f7063"); put("sink_unit", 220, DEPTH - 30, N, 1, "#5f7063"); put("stove", 310, DEPTH - 30, N)
put("kitchen_wall_120", 120, DEPTH - 18, N, 1, "#5f7063")
# camera da letto: closet 1 (273) on the north-east wall
put("bed_king", 540, CAM_L - 100, N); put("nightstand", 418, CAM_L - 20, N); put("nightstand", 662, CAM_L - 20, N)
put("wardrobe_3", X_E - 273 / 2, 30, S, 273 / 180); put("dresser", X_E - 25, 180, W)
# bagno 1: two basins north, tub west, wc south, shower east, as drawn
put("bathtub", X_CAM + 38, 481, E); put("vanity", 560, CAM_L + T + 25, S, 1.2, "#7a5a3c")
put("toilet", 500, SAL_L - T - 33, N); put("shower", B1_X2 - T - 45, SAL_L - T - 45, N)
# study, from the room planned in github.com/guilyx/spaceplan (gamingRoom, 3.7 x 4.55 x 3 m; its z = 0 is the
# closet's back). Pieces keep their distance to the nearest wall. Not in crib's catalogue, so left out:
# the three monitors, pegboard, compute rack and the small things on the desk.
SW_, SL_ = 370, 455
sx_ = lambda x: X_E - (SW_ - x) if x > SW_ / 2 else X_STU + x
sy_ = lambda z: Y_STU - (SL_ - z) if z > SL_ / 2 else Y_CL2 + 5 + z
STW = X_E - X_STU
put("wardrobe_3", X_STU + STW / 2, sy_(30), S, STW / 180, "#ddd6cb", sy=H / 220)               # closet, wall to wall
put("desk", sx_(337.5), sy_(245), W, 220 / 140, "#23262b", sz=65 / 70)                         # L-shaped desk, 220 x 65
put("desk", sx_(257), sy_(165), S, 95 / 140, "#23262b", sz=60 / 70)                            # its return (160 x 60)
put("office_chair", sx_(272), sy_(250), E); put("rug", sx_(275), sy_(260), S, 0.8, "#55585f", sz=2.3 / 3)
put("tv_unit", sx_(23), sy_(210), E, 150 / 160); put("armchair", sx_(140), sy_(210), W, 1, "#5a6070")
put("dresser", sx_(350), sy_(405), W, 1, "#ddd6cb", sy=160 / 85, sz=0.8)                       # tall shoe cabinet
put("dresser", sx_(150), sy_(435), N, 1, "#ddd6cb", sy=70 / 85, sz=0.8)                        # low shoe cabinet
put("bookshelf", sx_(150), sy_(442.5), N, 1.2, "#b08a5e", sy=105 / 200, up=115)               # gaming shelf above it
put("plant", sx_(350), sy_(430), S, 0.5, sy=0.32, sz=0.5, up=160)
# bagno 2
put("bathtub", X_STU + 5 + 38, 869, E); put("toilet", 1000, DEPTH - 33, N); put("vanity", X_E - 25, 840, W, 1, "#7a5a3c")
# bagno di servizio
put("toilet", 700, DEPTH - 33, N); put("vanity", 680, Y_STU + 25, S, 1, "#7a5a3c")

# ---- checks ---------------------------------------------------------------------------------
by_id = {w["id"]: w for w in walls}
for o in openings:
    w = by_id[o["wall"]]
    length = math.dist(w["from"], w["to"])
    assert o["width"] / 2 <= o["offset"] <= length - o["width"] / 2, f"{o['id']} does not fit in {w['id']}"

def area(p):
    return abs(sum(p[i][0] * p[(i + 1) % len(p)][1] - p[(i + 1) % len(p)][0] * p[i][1] for i in range(len(p)))) / 2e4

# ---- output, in metres ----------------------------------------------------------------------
LEN = {"thickness", "offset", "width", "height", "sill"}
def m(o, key=None):
    if isinstance(o, list): return [m(v, key) for v in o]
    if isinstance(o, dict): return {k: m(v, k) for k, v in o.items()}
    if isinstance(o, (int, float)) and not isinstance(o, bool) and key in LEN | {"polygon", "from", "to", "position"}:
        return round(o / 100, 4)
    return o

plan = dict(
    id="casa", name="Apartment", units="m",
    footprint=dict(width=(X_E + 2 * EXT) / 100, depth=(DEPTH + 2 * EXT) / 100),
    site=dict(groundZ=-0.2, drivewayZ=-0.2, driveway=[], lot=[[-8, -8], [20, -8], [20, 18], [-8, 18]]),
    levels=[dict(id="p0", name="Apartment", elevation=0, height=H / 100, slab=0.2,
                 rooms=m(rooms), walls=m(walls), openings=m(openings), stairs=[], floorHoles=[])],
    roof=dict(type="gable", ridgeAxis="x", pitch=0, eave=(H + 20) / 100, overhang=0, chimneys=[]),
    photos={}, drawings=[],
)
here = os.path.dirname(os.path.abspath(__file__))
json.dump(plan, open(os.path.join(here, "plan.json"), "w"), indent=1, ensure_ascii=False)
for r in rooms:
    print(f"{r['name']:<18} {area(r['polygon']):5.1f} m²")
print(f"{'total':<18} {sum(area(r['polygon']) for r in rooms):5.1f} m²")
if "--design" in sys.argv:
    design = dict(version=1, items=m(items), rooms={}, scenes={}, walls={}, addedWalls=[], openings={}, addedOpenings=[])
    json.dump(design, open(os.path.join(here, "design.json"), "w"), indent=1, ensure_ascii=False)
    print("wrote design.json,", len(items), "pieces")
    # one file the app imports: Projects > Import a project (.json)
    json.dump(dict(plan=plan, design=design), open(os.path.join(here, "apartment.json"), "w"), indent=1, ensure_ascii=False)
