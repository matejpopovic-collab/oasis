"""
Turn-by-turn steps for the route page (/route/<car park>), shared by
build-approach-routes.py and build-onsite-routes.py.

Each script already asks OSRM for the route with steps=true. This turns those steps into
short UK-style instructions ("At the roundabout, take the 2nd exit onto the A602") and
places each one along the simplified line the map draws, so the page can work out
"in 400 yards..." from the driver's position on that same line.

Output, one file per car park: src/lib/guidance/<car park id>.json
  { "<direction>": { "line": [[lat, lng]...], "estate": [...], "join": [lat, lng] | null,
                     "total": metres, "steps": [{ "at": metres along line, "lat", "lng",
                     "icon", "text" }] } }
The last step is always { "icon": "arrive", "text": "" }: the page words the arrival itself.
"""
import json, math
from pathlib import Path

GUIDANCE_DIR = Path(__file__).resolve().parent.parent / "src" / "lib" / "guidance"

ORD = {1: "1st", 2: "2nd", 3: "3rd"}
ordinal = lambda n: ORD.get(n, f"{n}th")


def _m(a, b):
    dy = (a[0] - b[0]) * 110_540
    dx = (a[1] - b[1]) * 111_320 * math.cos(math.radians(a[0]))
    return math.hypot(dx, dy)


def cumulative(line):
    out, total = [0.0], 0.0
    for a, b in zip(line, line[1:]):
        total += _m(a, b)
        out.append(total)
    return out


def project(line, cum, pt):
    """(metres along the line, metres off it) for the nearest point on the line."""
    best = (math.inf, 0.0)
    lat0 = math.radians(pt[0])
    to_xy = lambda p: ((p[1] - pt[1]) * 111_320 * math.cos(lat0), (p[0] - pt[0]) * 110_540)
    for i, (a, b) in enumerate(zip(line, line[1:])):
        (ax, ay), (bx, by) = to_xy(a), to_xy(b)
        dx, dy = bx - ax, by - ay
        seg = dx * dx + dy * dy
        t = 0.0 if seg == 0 else max(0.0, min(1.0, -(ax * dx + ay * dy) / seg))
        px, py = ax + t * dx, ay + t * dy
        d = math.hypot(px, py)
        if d < best[0]:
            best = (d, cum[i] + t * math.sqrt(seg))
    return best[1], best[0]


def way(step):
    """'Lytton Way (A602)', 'the A1(M)', or '' when the road has no name."""
    name = (step.get("name") or "").strip()
    ref = (step.get("ref") or "").split(";")[0].strip()
    if name and ref and ref not in name:
        return f"{name} ({ref})"
    if ref:
        return f"the {ref}"
    return name


def _side(mod):
    return "left" if "left" in (mod or "") else "right" if "right" in (mod or "") else ""


def _icon(mod):
    mod = (mod or "straight").replace(" ", "-")
    return {"sharp-left": "left", "sharp-right": "right"}.get(mod, mod)


def instruction(step, prev_way):
    """(icon, text) for one OSRM step, or None for steps not worth saying."""
    m = step["maneuver"]
    kind, mod = m["type"], m.get("modifier")
    w = way(step)
    onto = f" onto {w}" if w else ""
    dest = (step.get("destinations") or "").split(":")[-1].split(",")[0].strip()
    toward = f" towards {dest}" if dest else ""

    if kind in ("depart", "arrive", "new name", "notification", "use lane", "exit roundabout", "exit rotary"):
        return None
    if kind == "continue":
        if mod in (None, "straight") and w == prev_way:
            return None
        if mod in (None, "straight"):
            return "straight", f"Continue{onto}"
        if mod == "uturn":
            return "uturn", "Make a U-turn"
        return _icon(mod), f"Keep {_side(mod) or 'ahead'}{onto}"
    if kind in ("roundabout", "rotary"):
        n = m.get("exit")
        what = f"take the {ordinal(n)} exit" if n else "take the exit"
        return "roundabout", f"At the roundabout, {what}{onto}"
    if kind == "roundabout turn":
        return "roundabout", f"At the mini-roundabout, turn {_side(mod) or 'ahead'}{onto}"
    if kind == "off ramp":
        j = (step.get("exits") or "").split(";")[0]
        lead = f"Leave at junction {j}" if j else f"Take the exit on the {_side(mod) or 'left'}"
        return _icon(mod) if mod else "slight-left", f"{lead}{toward or onto}"
    if kind == "on ramp":
        return _icon(mod) if mod else "slight-left", f"Take the slip road to join {w or 'the main road'}"
    if kind == "merge":
        return _icon(mod) if mod else "straight", f"Merge{onto}"
    if kind == "fork":
        return _icon(mod), f"Keep {_side(mod) or 'ahead'}{onto or toward}"
    if kind == "end of road":
        return _icon(mod), f"At the end of the road, turn {_side(mod)}{onto}"
    if kind == "turn":
        if mod == "uturn":
            return "uturn", "Make a U-turn"
        if mod == "straight":
            return "straight", f"Continue{onto}" if w else "Go straight on"
        side = _side(mod)
        verb = "Bear" if (mod or "").startswith("slight") else "Turn"
        return _icon(mod), f"{verb} {side}{onto}"
    return None


def steps_for(full_pts, osrm_route, clip_i, line, estate=()):
    """Instructions for the part of the route the page shows (from clip_i on)."""
    whole = [list(p) for p in line] + [list(p) for p in estate[1:]]
    cum = cumulative(whole)
    out, prev_way = [], None
    # The road the line starts on: the page opens with "Follow ..." until the first turn.
    first_way = None
    for leg in osrm_route["legs"]:
        for s in leg["steps"]:
            loc = (s["maneuver"]["location"][1], s["maneuver"]["location"][0])
            idx = min(range(len(full_pts)), key=lambda k: _m(full_pts[k], loc))
            if idx <= clip_i and way(s):
                first_way = way(s)
    if first_way:
        out.append({"at": 0, "lat": whole[0][0], "lng": whole[0][1], "icon": "straight",
                    "text": f"Follow {first_way}"})
    for leg in osrm_route["legs"]:
        for s in leg["steps"]:
            loc = (s["maneuver"]["location"][1], s["maneuver"]["location"][0])
            idx = min(range(len(full_pts)), key=lambda k: _m(full_pts[k], loc))
            said = instruction(s, prev_way)
            prev_way = way(s) or prev_way
            if not said or idx < clip_i:
                continue
            at, off = project(whole, cum, loc)
            if off > 80 or at < 1:  # simplified away, or before the line starts
                continue
            icon, text = said
            # Never tell a driver to U-turn: that only happens where a waypoint sits just off
            # the road, and the line itself carries straight on. Same for steps that would
            # run backwards along the line.
            if icon == "uturn" or (out and at < out[-1]["at"]):
                continue
            if out and at - out[-1]["at"] < 15 and out[-1]["text"] == text:
                continue
            # "Turn left" then "Turn left onto X" a few metres later: keep the named one.
            if out and at - out[-1]["at"] < 80 and out[-1]["icon"] == icon and " onto " not in out[-1]["text"]:
                out.pop()
            out.append({"at": round(at), "lat": round(loc[0], 5), "lng": round(loc[1], 5), "icon": icon, "text": text})
    total = cum[-1]
    out.append({"at": round(total), "lat": whole[-1][0], "lng": whole[-1][1], "icon": "arrive", "text": ""})
    return round(total), out


def clip_index(pts, keep_from):
    """Index of the first point clip() kept."""
    for i, p in enumerate(pts):
        if keep_from(p):
            return i
    return 0


def write(per_product):
    GUIDANCE_DIR.mkdir(parents=True, exist_ok=True)
    for pid, variants in per_product.items():
        (GUIDANCE_DIR / f"{pid}.json").write_text(json.dumps(variants, separators=(",", ":")))
    print(f"{len(per_product)} guidance files -> src/lib/guidance/")
