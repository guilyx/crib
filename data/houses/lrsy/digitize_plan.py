"""
Digitisation of the LRSY house from the architect's drawings
(Rez-de-chaussée, Étage, Coupe A, Façade principale, Façade postérieure).

Coordinate system (metres):
  x : left -> right on the plan (west -> east)
  y : top  -> bottom on the plan (back/rear -> front/street)
  z : height, 0 = ground-floor (RDC) finished floor
In the 3D app, plan (x, y) maps to three.js (x, z) and height maps to y.

Exterior walls are 0.32 m thick, load-bearing partitions 0.17 m, light partitions 0.07 m.
Run:  python digitize_plan.py   -> writes plan.json next to this file.
"""
import json, os

EXT = 0.32      # exterior wall thickness
LB = 0.17       # load-bearing partition
LP = 0.07       # light partition

W_TOTAL, D_TOTAL = 13.00, 9.50
XL, XR = EXT, W_TOTAL - EXT        # interior faces west/east   (0.32 .. 12.68)
YB, YF = EXT, D_TOTAL - EXT        # interior faces back/front  (0.32 .. 9.18)

# Vertical structure (Coupe A)
RDC_FLOOR, RDC_H, SLAB = 0.0, 2.45, 0.20
ETG_FLOOR = RDC_FLOOR + RDC_H + SLAB          # 2.65
ETG_H = 2.40
EAVE = ETG_FLOOR + ETG_H + SLAB               # 5.25
ROOF_PITCH = 0.40                             # 40 % -> ridge +1.90 over 4.75 half-depth
GARDEN_Z = 1.20                               # natural ground around house (RDC is semi-buried)

_ids = {}
def nid(prefix):
    _ids[prefix] = _ids.get(prefix, 0) + 1
    return f"{prefix}{_ids[prefix]}"

def rect(x1, y1, x2, y2):
    return [[x1, y1], [x2, y1], [x2, y2], [x1, y2]]

def room(id, name, type, x1, y1, x2, y2, floor="tile", wall="#e8e4dc", ceiling=True, **extra):
    return dict(id=id, name=name, type=type, polygon=rect(x1, y1, x2, y2),
                floor=floor, wallColor=wall, ceiling=ceiling, **extra)

def wall(x1, y1, x2, y2, t, exterior=False, id=None):
    return dict(id=id or nid("w"), from_=[x1, y1], to=[x2, y2], thickness=t, exterior=exterior)

def opening(wall_id, type, offset, width, height, sill=0.0, id=None, **extra):
    """offset = distance along the wall from its 'from' point to the opening centre."""
    return dict(id=id or nid("o"), wall=wall_id, type=type, offset=offset,
                width=width, height=height, sill=sill, **extra)

def ext_loop(prefix, t=EXT):
    c = t / 2
    return [
        wall(c, c, W_TOTAL - c, c, t, True, f"{prefix}_back"),
        wall(W_TOTAL - c, c, W_TOTAL - c, D_TOTAL - c, t, True, f"{prefix}_east"),
        wall(W_TOTAL - c, D_TOTAL - c, c, D_TOTAL - c, t, True, f"{prefix}_front"),
        wall(c, D_TOTAL - c, c, c, t, True, f"{prefix}_west"),
    ]

# --------------------------------------------------------------------------
# REZ-DE-CHAUSSÉE (semi-basement: bedrooms, shower room, laundry, cellar, garage)
# --------------------------------------------------------------------------
# column grid
xA = 3.90          # right face of west rooms (3.58 clear + 0.32)
xB = xA + LB       # 4.07
xC = 8.53          # left face of garage wall
xD = xC + LB       # 8.70
# row grid
yR1 = YB + 3.06    # 3.38 bottom of Chambre 3 / hall row
yR2 = yR1 + LP     # 3.45
yR3 = YF - 3.68    # 5.50 top of Chambre 1 / Chambre 2 row
yR4 = yR3 - LP     # 5.43

rdc_rooms = [
    room("rdc_ch3", "Chambre 3", "bedroom", XL, YB, xA, yR1, floor="tile", wall="#efe9df"),
    room("rdc_sde", "Salle d'eau", "bathroom", XL, yR2, 2.90, yR4, floor="tile_dark", wall="#f4f1ea"),
    room("rdc_deg", "Dégagement", "corridor", 2.97, yR2, 4.98, yR4, floor="tile", wall="#f1efe9"),
    room("rdc_ch2", "Chambre 2", "bedroom", XL, yR3, xA, YF, floor="laminate", wall="#efe9df"),
    room("rdc_hall", "Hall", "corridor", xB, YB, 5.60, yR1, floor="tile", wall="#f1efe9"),
    room("rdc_buand", "Buanderie", "laundry", 5.67, YB, xC, yR1, floor="tile", wall="#f6f2e6"),
    room("rdc_stair", "Escalier", "stairs", 5.05, yR2, 6.43, yR4, floor="tile", wall="#f1efe9", ceiling=False),
    room("rdc_cave", "Cave", "storage", 6.50, yR2, xC, yR4, floor="concrete", wall="#d9d4c8"),
    room("rdc_ch1", "Chambre 1", "bedroom", xB, yR3, xC, YF, floor="parquet", wall="#efe9df"),
    room("rdc_garage", "Garage", "garage", xD, YB, XR, YF, floor="concrete", wall="#cfcac0"),
    room("rdc_remise", "Remise de bois (sous terrasse)", "outdoor", xD, -3.0 + 0.3, XR, 0.0, floor="concrete", wall="#cfcac0"),
]

rdc_walls = ext_loop("rdc") + [
    wall(xA + LB/2, YB, xA + LB/2, yR2, LB, id="rdc_w_ch3_hall"),
    wall(xA + LB/2, yR4, xA + LB/2, YF, LB, id="rdc_w_ch2_ch1"),
    wall(XL, yR1 + LP/2, xC, yR1 + LP/2, LP, id="rdc_w_row1"),        # under ch3 / hall / buanderie
    wall(XL, yR4 + LP/2, xC, yR4 + LP/2, LP, id="rdc_w_row2"),        # above ch2 / ch1
    wall(2.90 + LP/2, yR2, 2.90 + LP/2, yR4, LP, id="rdc_w_sde_deg"),
    wall(4.98 + LP/2, yR2, 4.98 + LP/2, yR4, LP, id="rdc_w_deg_stair"),
    wall(5.60 + LP/2, YB, 5.60 + LP/2, yR1, LP, id="rdc_w_hall_buand"),
    wall(6.43 + LP/2, yR2, 6.43 + LP/2, yR4, LP, id="rdc_w_stair_cave"),
    wall(xC + LB/2, YB, xC + LB/2, YF, LB, id="rdc_w_garage"),
    # wood shed under the rear terrace (open on the west side)
    wall(W_TOTAL - EXT/2, -2.7, W_TOTAL - EXT/2, 0.0, EXT, True, id="rdc_w_remise_e"),
    wall(xD, -2.7 + EXT/2, W_TOTAL, -2.7 + EXT/2, EXT, True, id="rdc_w_remise_n"),
]

rdc_openings = [
    # back elevation chain: 1.40 | 1.40x0.80 | 1.87 | 0.80x2.45 | 7.53
    opening("rdc_back", "window", 2.10, 1.40, 0.80, 1.65),
    opening("rdc_back", "door", 5.07, 0.80, 2.20, 0.0, exterior=True),
    # front elevation chain: 1.40 | 1.40x0.80 | 3.49 | 1.40x0.80 | 1.51 | 3.00x2.45 | 0.80
    opening("rdc_front", "window", W_TOTAL - 2.10, 1.40, 0.80, 1.65),           # Chambre 2 (wall runs east->west)
    opening("rdc_front", "window", W_TOTAL - 6.99, 1.40, 0.80, 1.65),           # Chambre 1
    opening("rdc_front", "garage", W_TOTAL - 10.70, 3.00, 2.30, 0.0),           # garage door
    # sides
    opening("rdc_west", "window", D_TOTAL - 4.45, 0.60, 0.60, 1.65),            # salle d'eau (wall runs front->back)
    opening("rdc_east", "window", 3.70, 1.40, 0.80, 1.65),                      # garage
    opening("rdc_east", "window", 6.70, 1.40, 0.80, 1.65),
    # interior doors
    opening("rdc_w_row1", "door", 3.50 - XL, 0.80, 2.05),                        # Chambre 3 -> dégagement
    opening("rdc_w_row1", "door", 5.40 - XL, 0.70, 2.05),                        # hall -> stairs
    opening("rdc_w_row1", "door", 7.50 - XL, 0.70, 2.05),                        # buanderie -> cave
    opening("rdc_w_row2", "door", 3.50 - XL, 0.80, 2.05),                        # Chambre 2 -> dégagement
    opening("rdc_w_row2", "door", 5.70 - XL, 0.80, 2.05),                        # Chambre 1 -> stairs foot
    opening("rdc_w_sde_deg", "door", 5.05 - yR2, 0.70, 2.05),                   # salle d'eau
    opening("rdc_w_deg_stair", "door", 4.65 - yR2, 0.70, 2.05),                 # dégagement -> stairs
    opening("rdc_w_hall_buand", "door", 1.20 - YB, 0.70, 2.05),                 # hall -> buanderie
    opening("rdc_w_garage", "door", 4.40 - YB, 0.80, 2.05),                     # cave -> garage
    opening("rdc_w_garage", "door", 1.20 - YB, 0.80, 2.05),                     # buanderie -> garage
    # glass block panel lighting the stairs (pavés de verre 1.52 x 0.42)
    opening("rdc_w_row2", "glassblock", 6.30 - XL, 1.52, 0.42, 1.60),
]

# Stairs RDC -> Étage: 17 risers, 17x25. 3 straight steps heading south from the hall door,
# then an L-turn and 14 steps heading east, arriving at x≈8.0 on the upper landing.
rise = (ETG_FLOOR - RDC_FLOOR) / 17
rdc_stairs = [
    dict(id="stair_main_a", from_=[5.40, yR2], dir=[0, 1], width=0.90, steps=3, rise=rise, run=0.25, z0=RDC_FLOOR),
    dict(id="stair_main_b", from_=[5.05, 4.93], dir=[1, 0], width=1.00, steps=14, rise=rise, run=0.211, z0=RDC_FLOOR + 3 * rise),
]

# --------------------------------------------------------------------------
# ÉTAGE (living floor: entrance hall, living room, kitchen, 4 bedrooms, bathroom, WC)
# --------------------------------------------------------------------------
yE1 = YB + 3.06    # 3.38  bottom of north bedrooms
yE2 = yE1 + LP     # 3.45
yE3 = YF - 3.70    # 5.48  top of south rooms
yE4 = yE3 - LP     # 5.41
xH1 = 4.07         # hall west face
xH2 = 5.27         # hall east face
xH3 = xH2 + 0.12   # 5.39 chambre 1 west face
xP = 7.47          # chambre 4 east face
xP2 = xP + LP      # 7.54
yK = YB + 3.00     # 3.32 kitchen south face
yK2 = yK + LP      # 3.39

etg_rooms = [
    room("etg_ch3", "Chambre 3", "bedroom", XL, YB, xA, yE1, floor="parquet", wall="#f3e6e6"),
    room("etg_ch4", "Chambre 4", "bedroom", xB, YB, xP, yE1, floor="parquet", wall="#efe9df"),
    room("etg_placard", "Placard", "storage", xP2, YB, xC, 2.10, floor="parquet", wall="#efe9df"),
    room("etg_wc", "WC", "wc", xP2, 2.17, xC, yE1, floor="tile", wall="#e9e2cf"),
    room("etg_cuisine", "Cuisine", "kitchen", xD, YB, XR, yK, floor="tile_pattern", wall="#f2e8d5"),
    room("etg_sde", "Salle d'eau", "bathroom", XL, yE2, 2.90, yE4, floor="tile", wall="#f6dfe0"),
    room("etg_wc2", "WC 2", "wc", 2.97, 4.43, xA, yE4, floor="tile", wall="#efe9df"),
    room("etg_deg", "Dégagement", "corridor", 2.97, yE2, xC, 4.36, floor="tile_pattern", wall="#e8e0c8"),
    room("etg_pass", "Palier", "corridor", xB, 4.43, 5.15, yE3, floor="tile_pattern", wall="#e8e0c8"),
    room("etg_stair", "Trémie", "stairs", 5.15, 4.43, 8.05, yE4, floor="tile", wall="#e8e0c8", ceiling=True),
    room("etg_ch2", "Chambre 2", "bedroom", XL, yE3, xA, YF, floor="parquet", wall="#f4f1ea"),
    room("etg_hall", "Hall d'entrée", "corridor", xH1, yE3, xH2, YF, floor="tile_pattern", wall="#e8e0c8"),
    room("etg_ch1", "Chambre 1", "bedroom", xH3, yE3, xC, YF, floor="parquet", wall="#efe9df"),
    room("etg_sejour", "Salle de séjour", "living", xD, yK2, XR, YF, floor="tile_pattern", wall="#f0e3cf"),
    room("etg_balcon", "Balcon", "outdoor", 5.60, D_TOTAL, XR + 0.32, D_TOTAL + 1.00, floor="concrete", wall="#dddddd", ceiling=False),
    room("etg_terrasse", "Terrasse", "outdoor", xD, -2.70, W_TOTAL, 0.0, floor="concrete", wall="#dddddd", ceiling=False),
]

etg_walls = ext_loop("etg") + [
    wall(XL, yE1 + LP/2, xC, yE1 + LP/2, LP, id="etg_w_row1"),          # under north rooms
    wall(XL, yE4 + LP/2, xA, yE4 + LP/2, LP, id="etg_w_row2w"),         # above chambre 2
    wall(5.15, yE4 + LP/2, xC, yE4 + LP/2, LP, id="etg_w_row2e"),       # above chambre 1 (stairwell edge)
    wall(xA + LB/2, YB, xA + LB/2, yE1, LB, id="etg_w_ch3_ch4"),
    wall(xA + LB/2, 4.43, xA + LB/2, YF, LB, id="etg_w_west_col"),      # wc2 + chambre 2 east face
    wall(xP + LP/2, YB, xP + LP/2, yE1, LP, id="etg_w_ch4_placard"),
    wall(xP2, 2.10 + LP/2, xC, 2.10 + LP/2, LP, id="etg_w_placard_wc"),
    wall(xC + LB/2, YB, xC + LB/2, YF, LB, id="etg_w_east_col"),        # cuisine/séjour side
    wall(xD, yK + LP/2, XR, yK + LP/2, LP, id="etg_w_cuisine_sejour"),
    wall(2.90 + LP/2, yE2, 2.90 + LP/2, yE4, LP, id="etg_w_sde"),
    wall(2.97, 4.36 + LP/2, xA, 4.36 + LP/2, LP, id="etg_w_wc2"),
    wall(xH2 + 0.06, yE3, xH2 + 0.06, YF, 0.12, id="etg_w_hall_ch1"),
]

etg_openings = [
    # front chain: 1.40 | 1.40x1.50 | 1.42 | 0.90x2.40 | 1.17 | 1.40x1.50 | 1.96 | 2.10x2.40 | 1.25   (wall runs east->west)
    opening("etg_front", "window", W_TOTAL - 2.10, 1.40, 1.50, 0.90),           # Chambre 2
    opening("etg_front", "door", W_TOTAL - 4.67, 0.90, 2.20, 0.0, exterior=True, arched=True),  # front door
    opening("etg_front", "window", W_TOTAL - 6.99, 1.40, 1.50, 0.90),           # Chambre 1
    opening("etg_front", "french", W_TOTAL - 10.70, 2.10, 2.30, 0.0),           # séjour -> balcony
    # back chain: 1.40 | 1.40x1.50 | 2.27 | 1.40x1.50 | 1.47 | 0.60x1.00 | 0.62 | 0.80x2.40 | 3.04
    opening("etg_back", "window", 2.10, 1.40, 1.50, 0.90),                      # Chambre 3
    opening("etg_back", "window", 5.77, 1.40, 1.50, 0.90),                      # Chambre 4
    opening("etg_back", "window", 8.24, 0.60, 1.00, 1.30),                      # WC
    opening("etg_back", "door", 9.56, 0.80, 2.20, 0.0, exterior=True),          # cuisine -> terrasse
    # sides
    opening("etg_west", "window", D_TOTAL - 4.43, 1.00, 1.00, 1.20),            # salle d'eau
    opening("etg_east", "window", 1.95, 1.20, 1.10, 1.10),                      # cuisine
    opening("etg_east", "window", 6.20, 1.40, 1.50, 0.90),                      # séjour
    # interior
    opening("etg_w_row1", "door", 3.50 - XL, 0.80, 2.05),                        # Chambre 3
    opening("etg_w_row1", "door", 4.50 - XL, 0.80, 2.05),                        # Chambre 4
    opening("etg_w_row1", "door", 8.10 - XL, 0.70, 2.05),                        # WC
    opening("etg_w_ch4_placard", "door", 1.60 - YB, 0.55, 2.05),                # placard
    opening("etg_w_sde", "door", 3.85 - yE2, 0.80, 2.05),                       # salle d'eau
    opening("etg_w_wc2", "door", 3.45 - 2.97, 0.70, 2.05),                      # WC 2
    opening("etg_w_west_col", "door", 7.60 - 4.43, 0.80, 2.05),                 # Chambre 2 (from hall)
    opening("etg_w_hall_ch1", "door", 6.00 - yE3, 0.80, 2.05),                  # Chambre 1 (from hall)
    opening("etg_w_east_col", "door", 3.90 - YB, 0.70, 2.05, glazed=True),      # dégagement -> séjour
    opening("etg_w_cuisine_sejour", "door", 9.30 - xD, 0.90, 2.05, glazed=True),
    opening("etg_w_cuisine_sejour", "hatch", 11.30 - xD, 1.20, 1.00, 1.00),     # serving opening
]

# Exterior stairs (approximate: front entrance stairs to the balcony landing, rear terrace stairs)
front_rise = (ETG_FLOOR - GARDEN_Z) / 8
etg_stairs = [
    dict(id="stair_front", from_=[4.67, D_TOTAL + 1.00 + 8 * 0.25], dir=[0, -1], width=2.40, steps=8,
         rise=front_rise, run=0.25, z0=GARDEN_Z),
    dict(id="stair_rear", from_=[xD, -1.20], dir=[-1, 0], width=1.00, steps=9,
         rise=(ETG_FLOOR - GARDEN_Z) / 9, run=0.25, z0=GARDEN_Z, descending=True),
]

# --------------------------------------------------------------------------
# Photos (from the iCloud export). Assignment by visual inspection – adjust freely in the app.
# --------------------------------------------------------------------------
P = lambda *nums: [f"photos/IMG_{n}.JPG" for n in nums]
photos = {
    "rdc_stair": P(1407, 1408, 1409, 1464),
    "rdc_buand": P(1410, 1411, 1412, 1478, 1479),
    "rdc_hall": P(1414, 1449, 1450, 1451, 1452, 1453, 1454, 1467, 1480, 1489, 1490, 1513, 1514),
    "rdc_sde": P(1415, 1416, 1417, 1418, 1419, 1420, 1421, 1422),
    "rdc_ch3": P(1423, 1424, 1425, 1426, 1427, 1485, 1486),
    "rdc_ch2": P(1428, 1429, 1430, 1431, 1432, 1441, 1442, 1484),
    "rdc_ch1": P(1443, 1444, 1445, 1446, 1447, 1448, 1481, 1482),
    "rdc_garage": P(1455, 1468, 1469, 1470),
    "rdc_cave": P(1456),
    "etg_hall": P(1519, 1483, 1487, 1488),
    "etg_deg": P(1517, 1491),
    "etg_ch1": P(1501, 1502, 1503, 1504),
    "etg_ch2": P(1515, 1516),
    "etg_ch3": P(1492, 1493, 1495),
    "etg_ch4": P(1528, 1529, 1530),
    "etg_sde": P(1494, 1498, 1499, 1500),
    "etg_wc": P(1518),
    "etg_cuisine": P(1505, 1506, 1511, 1525, 1526, 1527, 1497, 1496),
    "etg_sejour": P(1465, 1507, 1508, 1509, 1510, 1520, 1521, 1522, 1523, 1524),
    "etg_terrasse": P(1466),
    "exterior": P(1471, 1472, 1473, 1474, 1475, 1476, 1477) + [
        "photos/19aae69c-56a4-449d-9f9b-247d6fd266af.jpg",
        "photos/39b1e72e-a518-4f28-beb9-bf8fba2d967d.jpg",
        "photos/ac5215ab-f507-44a3-a2dc-fc29bc5060f6.jpg",
    ],
}
drawings = [
    dict(id="rdc", name="Rez-de-chaussée", file="plans/1d78e94b-95e8-45ed-8ff2-a00c2c5f5ad9.JPEG"),
    dict(id="etg", name="Étage", file="plans/a5a363a5-77b1-42be-b3aa-39d35d7d7571.JPEG"),
    dict(id="coupe", name="Coupe A", file="plans/5caaf8b5-3bba-49d9-8c70-fec19cf71ed3.JPEG"),
    dict(id="facade_principale", name="Façade principale", file="plans/ba13ba15-c3e0-470c-9ef5-48a466ea7b73.JPEG"),
    dict(id="facade_posterieure", name="Façade postérieure", file="plans/b60f0928-93b9-4300-ad2d-0ca1c8ac7983.JPEG"),
]

def fix(obj):
    """rename from_ -> from (python keyword)"""
    if isinstance(obj, list):
        return [fix(o) for o in obj]
    if isinstance(obj, dict):
        return {("from" if k == "from_" else k): fix(v) for k, v in obj.items()}
    return obj

plan = dict(
    id="lrsy",
    name="Maison LRSY",
    units="m",
    footprint=dict(width=W_TOTAL, depth=D_TOTAL),
    site=dict(groundZ=GARDEN_Z, drivewayZ=0.0, driveway=rect(xD - 0.3, D_TOTAL, W_TOTAL + 1.5, D_TOTAL + 8.0),
              lot=rect(-6.0, -9.0, 19.0, 16.0)),
    levels=[
        dict(id="rdc", name="Rez-de-chaussée", elevation=RDC_FLOOR, height=RDC_H, slab=SLAB,
             rooms=rdc_rooms, walls=rdc_walls, openings=rdc_openings, stairs=rdc_stairs),
        dict(id="etg", name="Étage", elevation=ETG_FLOOR, height=ETG_H, slab=SLAB,
             rooms=etg_rooms, walls=etg_walls, openings=etg_openings, stairs=etg_stairs,
             floorHoles=[rect(5.40, 4.43, 8.05, yE4)]),
    ],
    roof=dict(type="gable", ridgeAxis="x", pitch=ROOF_PITCH, eave=EAVE, overhang=0.35,
              chimneys=[[3.0, 4.75], [7.9, 4.75], [11.6, 4.75]]),
    photos=photos,
    drawings=drawings,
)

out = os.path.join(os.path.dirname(os.path.abspath(__file__)), "plan.json")
with open(out, "w") as f:
    json.dump(fix(plan), f, indent=1, ensure_ascii=False)
print("wrote", out, "levels:", [ (l["id"], len(l["rooms"]), len(l["walls"]), len(l["openings"])) for l in plan["levels"]])
