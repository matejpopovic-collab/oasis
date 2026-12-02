#!/usr/bin/env python3
"""
Trace the approach routes on the map along real roads and save them to
src/lib/approach-routes.json.

  python3 scripts/build-approach-routes.py

Uses the public OSRM router (OpenStreetMap road data) once, at build time; the site
itself never calls it. For every approach direction it calculates a route to every
Stevenage car park, forced through the junctions/roads the arrival directions describe
(see VIA). Re-run after changing car parks (scripts/arcgis-to-car-parks.py) or the VIA points.
"""
import json, math, re, sys, time, urllib.request
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from guidance import clip_index, steps_for, write as write_guidance  # noqa: E402

ROOT = Path(__file__).resolve().parent.parent
CAR_PARKS_TS = ROOT / "src" / "lib" / "stevenage-car-parks.ts"
OUT = ROOT / "src" / "lib" / "approach-routes.json"
OSRM = "https://router.project-osrm.org/route/v1/driving/"

STEVENAGE = (51.903, -0.199)
CLIP_KM = 8.5  # start each line where it comes within this distance of Stevenage

# Waypoints, as (lat, lng, bearing): the road must be passed heading that way.
A1M_NORTHBOUND_SOUTH_OF_J6 = (51.814952, -0.224901, 0)  # A1(M) northbound, Welwyn Garden City
A1M_NORTHBOUND_J7_J8 = (51.904933, -0.22496, 0)  # A1(M) northbound between J7 and J8
B197_KNEBWORTH_NORTHBOUND = (51.8660, -0.1840, 0)  # B197 through Knebworth village
# A602 Lytton Way, Stevenage town centre. Sends J8 traffic for the Pink Zone through town
# instead of back down the A1(M) to J7, which is venue-only on show days.
LYTTON_WAY_SOUTHBOUND = (51.90987, -0.20946, 180)

VARIANTS = {
    "north": {"label": "From the North · A1(M)", "origin": (52.02, -0.205)},
    "south": {"label": "From the South · A1(M) / B197", "origin": (51.775, -0.218)},
    "east": {"label": "From the East · A602", "origin": (51.811, -0.035)},
    "west": {"label": "From the West · Hitchin", "origin": (51.9489, -0.2802)},
    "west-south": {"label": "From the West · south side", "origin": (51.8155, -0.3565)},
}

# Extra waypoints per (variant, zone) so lines follow the signed routes, not just the fastest.
VIA = {
    ("north", "pink"): [LYTTON_WAY_SOUTHBOUND],
    ("west", "pink"): [LYTTON_WAY_SOUTHBOUND],
    ("south", "pink"): [B197_KNEBWORTH_NORTHBOUND],
    ("south", "blue"): [A1M_NORTHBOUND_J7_J8],
    ("south", "purple"): [A1M_NORTHBOUND_J7_J8],
    ("west-south", "pink"): [A1M_NORTHBOUND_SOUTH_OF_J6, B197_KNEBWORTH_NORTHBOUND],
    ("west-south", "blue"): [A1M_NORTHBOUND_SOUTH_OF_J6, A1M_NORTHBOUND_J7_J8],
    ("west-south", "purple"): [A1M_NORTHBOUND_SOUTH_OF_J6, A1M_NORTHBOUND_J7_J8],
}
ZONES = ("blue", "purple", "pink")


def km(a, b):
    dy = (a[0] - b[0]) * 111.2
    dx = (a[1] - b[1]) * 111.2 * math.cos(math.radians(a[0]))
    return math.hypot(dx, dy)


def simplify(pts, tol_m=6):
    """Douglas-Peucker in metres."""
    if len(pts) < 3:
        return pts
    lat0 = math.radians(pts[0][0])
    xy = [(p[1] * 111_320 * math.cos(lat0), p[0] * 110_540) for p in pts]

    def dp(i, j, keep):
        (x1, y1), (x2, y2) = xy[i], xy[j]
        dx, dy = x2 - x1, y2 - y1
        best, idx = 0, None
        for k in range(i + 1, j):
            x, y = xy[k]
            if dx == dy == 0:
                d = math.hypot(x - x1, y - y1)
            else:
                d = abs(dy * x - dx * y + x2 * y1 - y2 * x1) / math.hypot(dx, dy)
            if d > best:
                best, idx = d, k
        if idx is not None and best > tol_m:
            dp(i, idx, keep)
            keep.add(idx)
            dp(idx, j, keep)

    keep = {0, len(pts) - 1}
    dp(0, len(pts) - 1, keep)
    return [pts[k] for k in sorted(keep)]


def route(points):
    coords = ";".join(f"{p[1]},{p[0]}" for p in points)
    bearings = ";".join(f"{p[2]},60" if len(p) > 2 else "" for p in points)
    url = f"{OSRM}{coords}?overview=full&geometries=geojson&steps=true&bearings={bearings}"
    err = None
    for attempt in range(4):
        try:
            with urllib.request.urlopen(url, timeout=30) as r:
                d = json.load(r)
            err = d.get("code")
            if d.get("code") == "Ok":
                rt = d["routes"][0]
                refs = []
                for leg in rt["legs"]:
                    for s in leg["steps"]:
                        name = s.get("ref") or s.get("name")
                        if name and s["distance"] > 300 and (not refs or refs[-1] != name):
                            refs.append(name)
                return [(c[1], c[0]) for c in rt["geometry"]["coordinates"]], refs, rt
        except Exception as e:  # network hiccup: retry
            err = e
        time.sleep(1.5 * (attempt + 1))
    sys.exit(f"OSRM failed for {url}: {err}")


def clip(pts):
    for i, p in enumerate(pts):
        if km(p, STEVENAGE) <= CLIP_KM:
            return pts[i:]
    return pts


# Car parks from the generated TS file (the JSON array literal inside it).
src = CAR_PARKS_TS.read_text()
# The file is prettier-formatted TS, so pick the fields out with a regex.
car_parks = [
    {"id": m.group(1), "zone": m.group(2), "centre": (float(m.group(3)), float(m.group(4)))}
    for m in re.finditer(
        r'id: "([^"]+)",\s*(?:code: "[^"]*",\s*)?name: "[^"]*",\s*zone: "(blue|purple|pink)",\s*centre: \[\s*([\d.-]+),\s*([\d.-]+)\s*\]',
        src,
    )
]
if not car_parks:
    sys.exit("No car parks found in " + str(CAR_PARKS_TS))


def hub(zone):
    """The car park nearest the middle of a zone: the line ends there until one is chosen."""
    zs = [c for c in car_parks if c["zone"] == zone]
    mid = (sum(c["centre"][0] for c in zs) / len(zs), sum(c["centre"][1] for c in zs) / len(zs))
    return min(zs, key=lambda c: km(c["centre"], mid))["id"]


out = {"hubs": {z: hub(z) for z in ZONES}, "variants": {}}
guidance = {}
total = 0
for key, v in VARIANTS.items():
    entry = {"label": v["label"], "routes": {}}
    for c in car_parks:
        pts, refs, rt = route([v["origin"], *VIA.get((key, c["zone"]), []), c["centre"]])
        line = simplify(clip(pts))
        entry["routes"][c["id"]] = [[round(a, 5), round(b, 5)] for a, b in line]
        ci = clip_index(pts, lambda p: km(p, STEVENAGE) <= CLIP_KM)
        dist, steps = steps_for(pts, rt, ci, entry["routes"][c["id"]])
        guidance.setdefault(c["id"], {})[key] = {
            "line": entry["routes"][c["id"]],
            "estate": [],
            "join": None,
            "total": dist,
            "steps": steps,
        }
        total += 1
        if c["id"] in out["hubs"].values():
            print(f"{key:10} -> {c['zone']:5} zone ({c['id']}): {' > '.join(refs)}")
        # Through-town routes must not drop back onto the motorway after Lytton Way.
        if LYTTON_WAY_SOUTHBOUND in VIA.get((key, c["zone"]), []):
            after = refs[next((i for i, r in enumerate(refs) if "Lytton" in r or r == "A602"), 0) :]
            if "A1(M)" in after:
                print(f"  WARNING {key} -> {c['id']} rejoins the A1(M): {' > '.join(refs)}")
        time.sleep(0.25)
    # Start marker: where the line to the zone hubs begins.
    entry["start"] = entry["routes"][out["hubs"]["blue"]][0]
    out["variants"][key] = entry

OUT.write_text(json.dumps(out, separators=(",", ":")))
write_guidance(guidance)
print(f"{total} routes -> {OUT.relative_to(ROOT)} ({OUT.stat().st_size // 1024} KB)")
