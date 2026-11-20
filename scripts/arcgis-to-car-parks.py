#!/usr/bin/env python3
"""
Turn the EP team ArcGIS map layers (data/arcgis/*.geojson, downloaded by
scripts/fetch-arcgis.py) plus the Land Hire (Car Park) Tracker sheet
(data/land-hire-tracker.csv) into:

  src/lib/stevenage-car-parks.ts   off-site Park & Walk car parks and the zone outlines
  src/lib/onsite-outlines.json     on-site car park outlines, capacities and context areas

  python3 scripts/fetch-arcgis.py          # refresh the layers (needs arcgis.com)
  python3 scripts/arcgis-to-car-parks.py
  python3 scripts/build-approach-routes.py # then re-trace the routes
  python3 scripts/build-onsite-routes.py

This replaces scripts/kml-to-car-parks.py (Google Earth) as the source of the car parks.

Zones come straight from the map:
  "Parking (Off-site)" layer, field Zone_1: "Blue Parking" / "Purple Parking" / "Pink Parking"
  "Zone Ex Sub Zones" layer, field Type_1: the Blue / Purple / Pink Zone outlines drawn on the site
  "Parking (Onsite)" layer, field Name: matched to the on-site car parks below

Capacity is the map's Cap field, falling back to the tracker sheet (column U). Walking time
(column X) and "Confirmed" status come from the sheet, matched via SHEET_TO_SITE.
"""
import csv, json, re
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "data" / "arcgis"
OUT = ROOT / "src" / "lib" / "stevenage-car-parks.ts"
ONSITE_OUT = ROOT / "src" / "lib" / "onsite-outlines.json"
SHEET = ROOT / "data" / "land-hire-tracker.csv"

ZONES = {"Blue Parking": "blue", "Purple Parking": "purple", "Pink Parking": "pink"}
ZONE_OUTLINES = {"Blue Zone": "blue", "Purple Zone": "purple", "Pink Zone": "pink"}

# Car park codes shown on the site and on signage: zone letter(s) + number.
#   Blue = B, Pink = P, Purple = PU
# Pinned so a code never moves once printed. First numbered by shortest walk, then confirmed,
# then biggest capacity (the order the booking list shows them). A car park that appears on the
# map later gets the next free number in its zone, with a warning to add it here.
CODE_PREFIX = {"blue": "B", "pink": "P", "purple": "PU"}
CODES = {
    "IET (Institution of Engineering and Technology)": "B1",
    "Viavi / Aeroflex": "B2",
    "Hertfordshire Development Centre": "B3",
    "Kings Court": "B4",
    "Q3 Building (Caxton Way)": "B5",
    "Southgate Long Stay": "B6",
    "St George's Multi-storey": "B7",
    "MBDA Gateway": "B8",
    "Business & Technology Centre": "B9",
    "Broom Barns Primary School": "B10",
    "Railway Car Park North": "B11",
    "Westgate Multi-storey": "B12",
    "Fujitsu": "B13",
    "Meadway Playing Field & Car Park": "B14",
    "Primett Road North & South": "B15",
    "Fairlands Primary School": "B16",
    "Catapult": "P1",
    "Stevenage FC": "P2",
    "Stevenage FC Performance Centre": "P3",
    "Barnwell Middle School": "P4",
    "Shephalbury Primary School": "P5",
    "Barnwell Upper School": "P6",
    "Longmeadow Primary School": "P7",
    "Catalyst": "P8",
    "Purple Car Park 1": "PU1",
    "Purple Car Park 2": "PU2",
}

# On-site "Parking (Onsite)" features, matched on Name (first match wins).
#   carParks: outlines of the bookable car parks in tickets-data.ts (merged per id)
#   context:  drawn on the map for orientation, not bookable
ONSITE_CAR_PARKS = [
    (r"Guests", None),  # Green Car Park 4 - Guests: not bookable and not drawn
    (r"^Red Car Park", "red"),
    (r"^Green Car Park", "green"),
    (r"^Accessible", "accessible"),
    (r"^Caravan|Campervan", "white"),  # the White Car Park: caravans and campervans
]
# Guest parking and the North/South coach parks are left off the map on purpose.
ONSITE_CONTEXT = [
    (r"^Campsite Parking\s*(\d+)", "campsite-parking", "Campsite parking {0}"),
]
# "Arena" layer, field Type_1.
ARENA_CONTEXT = {"Arena": ("event-site", "Event site"), "Campsite": ("campsite", "Campsite")}

# Tidy-ups for names typed on the map.
RENAME = {
    "Medway Playing Field & Car Park": "Meadway Playing Field & Car Park",
    "Brooms Barns Primary School": "Broom Barns Primary School",
    "Institute of Engineering": "IET (Institution of Engineering and Technology)",
    "Long Meadow Primary School": "Longmeadow Primary School",
    "HDC": "Hertfordshire Development Centre",
    "Q3": "Q3 Building (Caxton Way)",
    "West Gate Multi-storey": "Westgate Multi-storey",
}

# Sheet "Location" (column E, lower case) -> car park name on the map (after RENAME).
SHEET_TO_SITE = {
    "catapult - stevenage": "Catapult",
    "the institution engineering and technology": "IET (Institution of Engineering and Technology)",
    "stevenage - railway north": "Railway Car Park North",
    "viavi (aeroflex)": "Viavi / Aeroflex",
    "kings court": "Kings Court",
    "stevenage fc sports hub": "Stevenage FC Performance Centre",
    "mbda innovation gateway (horizon terminology park)": "MBDA Gateway",
    "primett road south": "Primett Road North & South",
    "primett road north": "Primett Road North & South",
    "southgate car park longstay": "Southgate Long Stay",
    "brooms barns primary school": "Broom Barns Primary School",
    "hertfordshire development centre": "Hertfordshire Development Centre",
    "fairlands primary school": "Fairlands Primary School",
    "st georges multi-storey": "St George's Multi-storey",
    "longmeadow primary school": "Longmeadow Primary School",
    "shephalbury park primary school": "Shephalbury Primary School",
    "westgate multi-storey": "Westgate Multi-storey",
    "fujitsu ste04": "Fujitsu",
    "barnwell upper school, barnwell, shephall, stevenage": "Barnwell Upper School",
    "barnwell middle school, barnwell, shephall, stevenage": "Barnwell Middle School",
    "business & technology centre": "Business & Technology Centre",
    "q3 building/caxton way": "Q3 Building (Caxton Way)",
    "stevenage football club": "Stevenage FC",
    "meadway playing fields car park": "Meadway Playing Field & Car Park",
    "meadway playing fields": "Meadway Playing Field & Car Park",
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


def load(name):
    return json.loads((DATA / f"{name}.geojson").read_text())["features"]


def slug(s):
    return re.sub(r"[^a-z0-9]+", "-", s.lower()).strip("-")


def rings_of(geom):
    """Outer rings as [lat, lng] lists (holes dropped)."""
    polys = [geom["coordinates"]] if geom["type"] == "Polygon" else geom["coordinates"]
    return [[[round(p[1], 6), round(p[0], 6)] for p in poly[0]] for poly in polys]


def centre_of(rings):
    pts = [p for ring in rings for p in (ring[:-1] or ring)]
    return [round(sum(p[0] for p in pts) / len(pts), 6), round(sum(p[1] for p in pts) / len(pts), 6)]


def cap(props):
    c = re.sub(r"[^\d]", "", str(props.get("Cap") or ""))
    return int(c) if c else None


# ---------- on-site ----------
onsite_parks, onsite_context = {}, []
for f in load("parking-onsite"):
    p = f["properties"]
    name = (p.get("Name") or "").strip()
    rings = rings_of(f["geometry"])
    for pattern, pid in ONSITE_CAR_PARKS:
        if re.search(pattern, name, re.I):
            if pid:
                park = onsite_parks.setdefault(pid, {"polygons": [], "capacity": 0, "parts": []})
                park["polygons"] += rings
                park["capacity"] += cap(p) or 0
                park["parts"].append(f"{name} ({cap(p) or '?'})")
            break
    for pattern, kind, label in ONSITE_CONTEXT:
        m = re.search(pattern, name, re.I)
        if m:
            suffix = m.group(1) if m.groups() else ""
            onsite_context.append({
                "id": f"{kind}-{slug(suffix)}" if suffix else kind,
                "kind": kind,
                "name": label.format(suffix),
                "centre": centre_of(rings),
                "polygons": rings,
            })
            break
for f in load("arena"):
    kind_label = ARENA_CONTEXT.get(f["properties"].get("Type_1"))
    if kind_label:
        rings = rings_of(f["geometry"])
        onsite_context.append({"id": kind_label[0], "kind": kind_label[0], "name": kind_label[1],
                               "centre": centre_of(rings), "polygons": rings})

ONSITE_OUT.write_text(json.dumps({
    "carParks": {k: {"centre": centre_of(v["polygons"]), "polygons": v["polygons"],
                     "capacity": v["capacity"] or None} for k, v in onsite_parks.items()},
    "context": onsite_context,
}, separators=(",", ":")))
print("On-site:")
for k, v in onsite_parks.items():
    print(f"  {k:10} {v['capacity']:>6} spaces  <- {', '.join(v['parts'])}")
print(f"  context: {', '.join(c['name'] for c in onsite_context)} -> {ONSITE_OUT.relative_to(ROOT)}")

# ---------- off-site ----------
sheet = read_sheet()
car_parks = []
for f in load("parking-offsite"):
    p = f["properties"]
    zone = ZONES.get((p.get("Zone_1") or "").strip())
    if not zone:
        print("Skipped (no zone):", p.get("Name"))
        continue
    name = RENAME.get(p["Name"].strip(), p["Name"].strip())
    info = sheet.get(name, {})
    rings = rings_of(f["geometry"])
    car_parks.append({
        "id": slug(name),
        "code": CODES.get(name),
        "name": name,
        "zone": zone,
        "centre": centre_of(rings),
        # The map is the source of truth for capacity; fall back to the tracker sheet.
        "spaces": cap(p) or info.get("spaces"),
        "walkMinutes": info.get("walk"),
        "confirmed": info.get("confirmed", False),
        "polygons": rings,
    })
order = list(ZONES.values())


def code_num(code):
    return int(re.sub(r"\D", "", code))


# Give any car park without a pinned code the next free number in its zone.
for c in sorted(car_parks, key=lambda c: (c["walkMinutes"] or 999, not c["confirmed"], -(c["spaces"] or 0), c["name"])):
    if c["code"]:
        continue
    prefix = CODE_PREFIX[c["zone"]]
    used = [code_num(x["code"]) for x in car_parks if x["code"] and re.fullmatch(prefix + r"\d+", x["code"])]
    c["code"] = f"{prefix}{max(used, default=0) + 1}"
    print(f"WARNING: no pinned code for {c['name']!r}, gave it {c['code']} - add it to CODES")
dupes = {x["code"] for x in car_parks if sum(y["code"] == x["code"] for y in car_parks) > 1}
if dupes:
    raise SystemExit(f"Duplicate car park codes: {', '.join(sorted(dupes))}")

car_parks.sort(key=lambda c: (order.index(c["zone"]), code_num(c["code"])))

zones = {}
for f in load("zones"):
    z = ZONE_OUTLINES.get(f["properties"].get("Type_1"))
    if z:
        zones[z] = rings_of(f["geometry"])[0]
missing = [z for z in order if z not in zones]
if missing:
    raise SystemExit(f"No outline on the map for zone(s): {', '.join(missing)}")

unmatched = sorted(set(SHEET_TO_SITE.values()) - {c["name"] for c in car_parks})
if unmatched:
    print("WARNING: sheet names with no car park on the map:", ", ".join(unmatched))

ts = f"""/* GENERATED by scripts/arcgis-to-car-parks.py from data/arcgis/*.geojson. Do not edit by hand. */

export type StevenageZoneId = {" | ".join(f'"{z}"' for z in order)};

export type StevenageCarPark = {{
  id: string;
  /** Short code for the site and signage: B1, B2… (Blue), P1… (Pink), PU1… (Purple). */
  code: string;
  name: string;
  zone: StevenageZoneId;
  /** [lat, lng] */
  centre: [number, number];
  /** Capacity from the ArcGIS map (Cap), else the Land Hire tracker sheet (column U). */
  spaces: number | null;
  /** Walking time to the venue in minutes, from the tracker sheet (column X). */
  walkMinutes: number | null;
  /** "Confirmed" in the tracker sheet. */
  confirmed: boolean;
  /** One or more outlines, each a ring of [lat, lng]. */
  polygons: [number, number][][];
}};

export const stevenageCarParks: StevenageCarPark[] = {json.dumps(car_parks)};

/** Zone outlines drawn on the ArcGIS map ("Zone Ex Sub Zones"), as [lat, lng]. */
export const zoneOutlines: Record<StevenageZoneId, [number, number][]> = {json.dumps(zones)};
"""
OUT.write_text(ts)
print(f"{len(car_parks)} off-site car parks -> {OUT.relative_to(ROOT)}")
for c in car_parks:
    print(f"  {c['code']:4} {c['name']:48} spaces={c['spaces']} walk={c['walkMinutes']} {'CONFIRMED' if c['confirmed'] else ''}")
