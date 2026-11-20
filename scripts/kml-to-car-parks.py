#!/usr/bin/env python3
"""
Turn the Google Earth project export (data/oasis-knebworth.kml) plus the
Land Hire (Car Park) Tracker sheet (data/land-hire-tracker.csv) into
src/lib/stevenage-car-parks.ts.

  python3 scripts/kml-to-car-parks.py

Which placemarks become bookable is decided by their outline colour in Google Earth:
  yellow (#ffee58) and green (#388e3c)  -> bookable
  orange, red, purple                   -> ignored
Placemarks named "<Site> Area 2", "<Site> - Area 1" etc. are merged into one car park.
Anything north of ZONE_SPLIT_LAT is the North Zone, the rest is the South Zone.

Capacity (column U) and walking time (column X) come from the tracker sheet, matched
on its Location column (E) via SHEET_TO_SITE below. Rows mapping to the same site are
added together. To refresh: in the sheet, File → Download → CSV, save it over
data/land-hire-tracker.csv and re-run this script.
"""
import csv, json, re, sys, xml.etree.ElementTree as ET
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / "data" / "oasis-knebworth.kml"
OUT = ROOT / "src" / "lib" / "stevenage-car-parks.ts"
ONSITE_OUT = ROOT / "src" / "lib" / "onsite-outlines.json"
SHEET = ROOT / "data" / "land-hire-tracker.csv"

BOOKABLE = {"ff58eeff": "yellow", "ff3c8e38": "green"}  # KML colours are aabbggrr
ZONE_SPLIT_LAT = 51.895

# On-site Knebworth placemarks, matched on name (any colour). These are pulled out before the
# Stevenage car parks are worked out and saved to src/lib/onsite-outlines.json.
#   carParks: outlines for the bookable on-site car parks in tickets-data.ts (merged per id)
#   context:  drawn on the map for orientation but not bookable
ONSITE_CAR_PARKS = [
    (r"^Green Car Park.*VIP", None),  # VIP parking: shown, not bookable (see ONSITE_CONTEXT)
    (r"^Red\b", "red"),
    (r"^Green\b", "green"),
    (r"^White\b", "white"),
    (r"^Coach Park\b", "white"),  # Coach Park A/B in Google Earth = White Car Park (campervans too)
    (r"^Campervan\b", "campervan"),
    (r"^Accessible\b", "accessible"),
]
ONSITE_CONTEXT = [
    (r"^Event Site$", "event-site", "Event site"),
    (r"^Green Car Park.*VIP", "vip", "VIP parking"),
]

# Tidy-ups for names typed in Google Earth.
RENAME = {
    "Brooms Barns Primary School": "Broom Barns Primary School",
    "Air Bus": "Airbus", "AirBus": "Airbus",
    "Longmeadow primary School": "Longmeadow Primary School",
    "Meadway Playing Field Car Park": "Meadway Playing Field",
    "B Upper School": "B Upper School",
}

# Sheet "Location" (column E) -> car park name on the map. Sheet rows not listed here
# (GSK, Fairlands Valley, Kings Court, Hertfordshire Development Centre, Q3, Redwing, ...)
# have no yellow/green outline in Google Earth, so they aren't on the site yet.
SHEET_TO_SITE = {
    "catapult - stevenage": "Catapult",
    "the institution engineering and technology": "IET",
    "stevenage - railway north": "Stevenage Railway North Car Park",
    "viavi (aeroflex)": "Viavi",
    "stevenage fc sports hub": "Stevenage FC Sports Hub",
    "mbda innovation gateway (horizon terminology park)": "MBDA Innovation Gateway",
    "stevenage borough council": "Stevenage Borough Council Car Park",
    "primett road south": "Primett Road South",
    "primett road north": "Primett Road North",
    "airbus ds argyle way car park": "Airbus",
    "southgate car park longstay": "Southgate Long Stay CP",
    "brooms barns primary school": "Broom Barns Primary School",
    "fairlands primary school": "Fairlands Primary School",
    "st georges multi-storey": "St Georges Car Park",
    "longmeadow primary school": "Longmeadow Primary School",
    "westgate multi-storey": "Westgate Multi-storey Car Park",
    "fujitsu ste04": "Fujitsu STE04",
    "barnwell upper school, barnwell, shephall, stevenage": "Barnwell Upper School",
    "barnwell middle school, barnwell, shephall, stevenage": "Barnwell Middle School",
    "the forum": "The Forum",
    "business & technology centre": "Business Technology Centre",
    "stevenage football club": "Stevenage FC",
    "meadway playing fields car park": "Meadway Playing Field",
    "meadway playing fields": "Meadway Playing Field",
}


def read_sheet():
    """{site name: {"spaces": int|None, "walk": int|None, "confirmed": bool}} from the tracker CSV."""
    out = {}
    if not SHEET.exists():
        return out
    with SHEET.open(newline="", encoding="utf-8-sig") as f:
        for row in csv.DictReader(f):
            row = {(k or "").strip(): (v or "").strip() for k, v in row.items()}
            site = SHEET_TO_SITE.get(row.get("Location", "").lower())
            if not site:
                continue
            entry = out.setdefault(site, {"spaces": None, "walk": None, "confirmed": False})
            cap = re.sub(r"[^\d]", "", row.get("Capacity", ""))
            if cap:
                entry["spaces"] = (entry["spaces"] or 0) + int(cap)
            walk = re.search(r"\d+", row.get("Walking Distance To Venue", ""))
            if walk:
                entry["walk"] = int(walk.group())
            entry["confirmed"] |= row.get("Land Hire Agreement Status", "").lower() == "confirmed"
    return out


NS = {"k": "http://www.opengis.net/kml/2.2"}
GX = "{http://www.google.com/kml/ext/2.2}"
KID = "{http://www.opengis.net/kml/2.2}id"


def slug(s):
    return re.sub(r"[^a-z0-9]+", "-", s.lower()).strip("-")


def base_name(name):
    n = re.sub(r"\s*-\s*Confirmed$", "", name.strip())
    n = re.sub(r"\s*-?\s*Area\s*\d+$", "", n, flags=re.I).strip()
    return RENAME.get(n, n)


def spaces(desc):
    if not desc:
        return None
    m = re.search(r"(\d+)", re.sub(r"<[^>]+>", " ", desc))
    return int(m.group(1)) if m else None


def hull(points):
    pts = sorted(set(points))
    if len(pts) < 3:
        return pts
    cross = lambda o, a, b: (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0])
    lower, upper = [], []
    for p in pts:
        while len(lower) >= 2 and cross(lower[-2], lower[-1], p) <= 0:
            lower.pop()
        lower.append(p)
    for p in reversed(pts):
        while len(upper) >= 2 and cross(upper[-2], upper[-1], p) <= 0:
            upper.pop()
        upper.append(p)
    return lower[:-1] + upper[:-1]


def pad(poly, metres=180):
    """Push each hull vertex away from the centroid so the zone outline clears the car parks."""
    cy = sum(p[0] for p in poly) / len(poly)
    cx = sum(p[1] for p in poly) / len(poly)
    out = []
    for lat, lng in poly:
        dy, dx = (lat - cy) * 111_000, (lng - cx) * 69_000
        d = (dy * dy + dx * dx) ** 0.5 or 1
        k = (d + metres) / d
        out.append((round(cy + (lat - cy) * k, 6), round(cx + (lng - cx) * k, 6)))
    return out


root = ET.parse(SRC).getroot()
line_colour = {}
for cs in root.iter(GX + "CascadingStyle"):
    c = cs.find(".//k:LineStyle/k:color", NS)
    line_colour[cs.get(KID)] = c.text if c is not None else None

def ring_of(pm):
    coords = pm.find(".//k:Polygon//k:coordinates", NS)
    if coords is None:
        return None
    return [(round(float(c.split(",")[1]), 6), round(float(c.split(",")[0]), 6)) for c in coords.text.split()]


def centre_of(rings):
    pts = [p for ring in rings for p in ring[:-1] or ring]
    return [round(sum(p[0] for p in pts) / len(pts), 6), round(sum(p[1] for p in pts) / len(pts), 6)]


onsite_parks, onsite_context = {}, []
sites = {}
skipped = []
for pm in root.iter("{http://www.opengis.net/kml/2.2}Placemark"):
    name = pm.findtext("k:name", default="", namespaces=NS).strip()

    # On-site Knebworth placemarks first: they never count as Stevenage car parks.
    onsite = False
    for pattern, pid in ONSITE_CAR_PARKS:
        if re.search(pattern, name, re.I):
            onsite = True
            if pid and ring_of(pm):
                onsite_parks.setdefault(pid, []).append(ring_of(pm))
            break
    for pattern, cid, label in ONSITE_CONTEXT:
        m = re.search(pattern, name, re.I)
        if m and ring_of(pm):
            onsite = True
            suffix = m.group(1) if m.groups() else ""
            onsite_context.append({
                "id": f"{cid}-{slug(suffix)}" if suffix else cid,
                "kind": cid,
                "name": label.format(suffix),
                "centre": centre_of([ring_of(pm)]),
                "polygons": [ring_of(pm)],
            })
            break
    if onsite:
        continue
    style = (pm.findtext("k:styleUrl", default="", namespaces=NS) or "")[1:] + "_normal"
    colour = BOOKABLE.get(line_colour.get(style))
    coords = pm.find(".//k:Polygon//k:coordinates", NS)
    if colour is None or coords is None:
        skipped.append(name)
        continue
    ring = [(round(float(c.split(",")[1]), 6), round(float(c.split(",")[0]), 6)) for c in coords.text.split()]
    site = sites.setdefault(base_name(name), {"polygons": [], "spaces": 0, "confirmed": False})
    site["polygons"].append(ring)
    site["spaces"] += spaces(pm.findtext("k:description", default="", namespaces=NS)) or 0
    site["confirmed"] |= colour == "green"

ONSITE_OUT.write_text(json.dumps({
    "carParks": {k: {"centre": centre_of(v), "polygons": v} for k, v in onsite_parks.items()},
    "context": onsite_context,
}, separators=(",", ":")))
print(f"On-site: {', '.join(f'{k} ({len(v)})' for k, v in onsite_parks.items())}; "
      f"context: {', '.join(c['name'] for c in onsite_context)} -> {ONSITE_OUT.relative_to(ROOT)}")

sheet = read_sheet()
unmatched = sorted(set(SHEET_TO_SITE.values()) - set(sites))
if unmatched:
    print("WARNING: sheet names with no map outline:", ", ".join(unmatched))

car_parks = []
for name, s in sites.items():
    info = sheet.get(name, {})
    pts = [p for ring in s["polygons"] for p in ring]
    lat = sum(p[0] for p in pts) / len(pts)
    lng = sum(p[1] for p in pts) / len(pts)
    car_parks.append({
        "id": slug(name),
        "name": name,
        "zone": "north" if lat >= ZONE_SPLIT_LAT else "south",
        "centre": [round(lat, 6), round(lng, 6)],
        # The sheet is the source of truth for capacity; fall back to the Google Earth note.
        "spaces": info.get("spaces") or s["spaces"] or None,
        "walkMinutes": info.get("walk"),
        "confirmed": s["confirmed"] or info.get("confirmed", False),
        "polygons": s["polygons"],
    })
car_parks.sort(key=lambda c: (c["zone"], c["name"]))

zones = {}
for z in ("north", "south"):
    pts = [p for c in car_parks if c["zone"] == z for ring in c["polygons"] for p in ring]
    zones[z] = pad(hull(pts))

ts = f"""/* GENERATED by scripts/kml-to-car-parks.py from data/oasis-knebworth.kml. Do not edit by hand. */

export type StevenageZoneId = "north" | "south";

export type StevenageCarPark = {{
  id: string;
  name: string;
  zone: StevenageZoneId;
  /** [lat, lng] */
  centre: [number, number];
  /** Capacity from the Land Hire tracker sheet (column U), else the Google Earth note. */
  spaces: number | null;
  /** Walking time to the venue in minutes, from the tracker sheet (column X). */
  walkMinutes: number | null;
  /** Green outline in Google Earth, or "Confirmed" in the tracker sheet. */
  confirmed: boolean;
  /** One or more outlines, each a ring of [lat, lng]. */
  polygons: [number, number][][];
}};

export const stevenageCarParks: StevenageCarPark[] = {json.dumps(car_parks)};

/** Padded outline around every car park in each zone, as [lat, lng]. */
export const zoneOutlines: Record<StevenageZoneId, [number, number][]> = {json.dumps(zones)};
"""
OUT.write_text(ts)
print(f"{len(car_parks)} car parks ({sum(c['zone']=='north' for c in car_parks)} north, "
      f"{sum(c['zone']=='south' for c in car_parks)} south) -> {OUT.relative_to(ROOT)}")
print("Skipped:", ", ".join(skipped))
for c in car_parks:
    print(f"  {c['zone']:5} {c['name']:40} {len(c['polygons'])} outline(s) spaces={c['spaces']} walk={c['walkMinutes']} {'CONFIRMED' if c['confirmed'] else ''}")
