#!/usr/bin/env python3
"""
Trace the drive into each on-site Knebworth car park along real roads, for every arrival
direction, and save them to src/lib/onsite-routes.json.

  python3 scripts/build-onsite-routes.py

Each on-site car park has one signed route (Black, Blue or Yellow). A driver coming from
another direction first has to reach the start of that route, e.g. the Yellow Route starts
on the B656 at Welwyn, so from the north it means carrying on down the A1(M) to J6 first.
So for each direction the line runs: where they join the map -> start of the signed route
-> along the signed route -> gate, then a straight dashed stretch across the estate
(its tracks aren't in OpenStreetMap's road network).

Calls the public OSRM router once, at build time. Car park positions come from
src/lib/onsite-outlines.json (the ArcGIS map outlines, via arcgis-to-car-parks.py), and from the
placeholder centres in src/lib/tickets-data.ts for car parks not traced yet. Re-run after either changes.
"""
import json, math, re, sys, time, urllib.request
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from guidance import clip_index, steps_for, write as write_guidance  # noqa: E402

ROOT = Path(__file__).resolve().parent.parent
DATA_TS = ROOT / "src" / "lib" / "tickets-data.ts"
OUT = ROOT / "src" / "lib" / "onsite-routes.json"
OUTLINES = ROOT / "src" / "lib" / "onsite-outlines.json"
OSRM = "https://router.project-osrm.org/route/v1/driving/"

_outlines = json.loads(OUTLINES.read_text()) if OUTLINES.exists() else {"carParks": {}, "context": []}
VENUE = next(
    (tuple(c["centre"]) for c in _outlines["context"] if c["kind"] == "event-site"), (51.8735, -0.2135)
)
CLIP_KM = 9  # start each line where it comes within this distance of the venue

# Where traffic from each direction comes from (same as build-approach-routes.py).
ORIGINS = {
    "north": (52.02, -0.205),
    "south": (51.775, -0.218),
    "east": (51.811, -0.035),
    "west": (51.9489, -0.2802),
}

# Waypoints as (lat, lng, bearing): the road must be passed heading that way.
A1M_SOUTHBOUND_J8_J7 = (51.8977, -0.2166, 180)
A1M_NORTHBOUND_J6_J7 = (51.8647, -0.1969, 0)
J7 = (51.8871, -0.2069)  # A1(M) J7 roundabout: Gates 1 and 1A open off it
GATE_2 = (51.8680, -0.1976, 0)  # direct from the A1(M) northbound (placeholder)
B656_SOUTHBOUND_HITCHIN = (51.9235, -0.2622, 180)  # Blue Route starts here
B656_NORTHBOUND_WELWYN = (51.8312, -0.2152, 0)  # Yellow Route from the south (J6 side)
J8 = (51.9277, -0.2189)  # A1(M) J8 (Little Wymondley): Yellow Route from the north
# West entrance off London Road / B656 (Hitchin Lane). Accessible traffic must enter here:
# there's no route across the site from the Red / Green (east) side.
WEST_GATE = (51.86908, -0.22523)
GATES = (J7, GATE_2)

# Per car park: the signed route as waypoints. The first one is where the signed route
# starts (shown on the map); the last is the gate, or the car park itself if None.
# Red's Black Route depends on the side: from the north it's the southbound hard shoulder.
SIGNED = {
    "red": {
        "north": [A1M_SOUTHBOUND_J8_J7, J7],
        "west": [A1M_SOUTHBOUND_J8_J7, J7],
        "south": [A1M_NORTHBOUND_J6_J7, J7],
        "east": [A1M_NORTHBOUND_J6_J7, J7],
    },
    "green": [A1M_NORTHBOUND_J6_J7, GATE_2],
    "white": [B656_SOUTHBOUND_HITCHIN, None],
    "campervan": [B656_SOUTHBOUND_HITCHIN, None],
    # Accessible: London Road / B656 only, into the west gate. From the north (and Hitchin)
    # leave the A1(M) at J8 and take the inner road (Little Wymondley, St Ippolyts) south;
    # from the south and east, J6 (Welwyn) and the B656 north.
    "accessible": {
        "north": [J8, B656_SOUTHBOUND_HITCHIN, WEST_GATE],
        "west": [B656_SOUTHBOUND_HITCHIN, WEST_GATE],
        "south": [B656_NORTHBOUND_WELWYN, WEST_GATE],
        "east": [B656_NORTHBOUND_WELWYN, WEST_GATE],
    },
}


def km(a, b):
    dy = (a[0] - b[0]) * 111.2
    dx = (a[1] - b[1]) * 111.2 * math.cos(math.radians(a[0]))
    return math.hypot(dx, dy)


def simplify(pts, tol_m=6):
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
            d = (
                math.hypot(x - x1, y - y1)
                if dx == dy == 0
                else abs(dy * x - dx * y + x2 * y1 - y2 * x1) / math.hypot(dx, dy)
            )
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
        except Exception as e:
            err = e
        time.sleep(1.5 * (attempt + 1))
    sys.exit(f"OSRM failed for {url}: {err}")


def clip(pts):
    for i, p in enumerate(pts):
        if km(p, VENUE) <= CLIP_KM:
            return pts[i:]
    return pts


src = DATA_TS.read_text()
# Placeholder centres for car parks without an outline (one product object at a time).
centres = {}
for m in re.finditer(
    r'id: "([a-z-]+)",\s*area: "onsite",[^{}]*?(?:centre: |outline\("([a-z-]+)", )\[([\d.-]+),\s*([\d.-]+)\]',
    src,
):
    pid, traced = m.group(1), m.group(2) or m.group(1)
    # A traced outline wins (outline("white", ...) on the Campervan Field uses White's);
    # otherwise the placeholder centre.
    if traced in _outlines["carParks"]:
        centres[pid] = tuple(_outlines["carParks"][traced]["centre"])
    else:
        centres[pid] = (float(m.group(3)), float(m.group(4)))

rnd = lambda pts: [[round(a, 5), round(b, 5)] for a, b in pts]
out = {}
guidance = {}
for pid, signed in SIGNED.items():
    if pid not in centres:
        print(f"skip {pid}: not an on-site car park in tickets-data.ts")
        continue
    end = centres[pid]
    for d, origin in ORIGINS.items():
        via = signed[d] if isinstance(signed, dict) else signed
        *ways, gate = via
        stops = [origin, *ways, gate if gate else end]
        pts, refs, rt = route(stops)
        line = simplify(clip(pts))
        start = ways[0]
        # Where the signed route begins: the point on the line nearest that waypoint.
        join = min(line, key=lambda p: km(p, start))
        joined_from_start = km(line[0], start) < 0.6  # the line already starts on the route
        out.setdefault(pid, {})[d] = {
            "road": rnd(line),
            "estate": rnd([line[-1], end]) if km(line[-1], end) > 0.03 else [],
            "join": None if joined_from_start else rnd([join])[0],
        }
        ci = clip_index(pts, lambda p: km(p, VENUE) <= CLIP_KM)
        dist, steps = steps_for(pts, rt, ci, out[pid][d]["road"], out[pid][d]["estate"])
        guidance.setdefault(pid, {})[d] = {
            "line": out[pid][d]["road"],
            "estate": out[pid][d]["estate"],
            "join": out[pid][d]["join"],
            "total": dist,
            "steps": steps,
        }
        print(f"{pid:10} {d:5} {' > '.join(refs)}")
        time.sleep(0.3)

OUT.write_text(json.dumps(out, separators=(",", ":")))
write_guidance(guidance)
print(f"-> {OUT.relative_to(ROOT)} ({OUT.stat().st_size // 1024} KB)")
