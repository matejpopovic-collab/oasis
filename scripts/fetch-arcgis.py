#!/usr/bin/env python3
"""
Download the parking and zone layers behind the EP team ArcGIS map
("Oasis Knebworth 2027 Concerts - Zone Ex",
https://eventpeople.maps.arcgis.com/apps/instant/basic/index.html?appid=2ef23bf5c934493f806449f5cf259d4e)
into data/arcgis/*.geojson.

  python3 scripts/fetch-arcgis.py
  python3 scripts/arcgis-to-car-parks.py

The layers are public, so no login is needed. If the network can't reach arcgis.com,
download each URL below by hand (it returns GeoJSON) and save it under the same name.
"""
import json, urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "data" / "arcgis"
BASE = "https://services3.arcgis.com/hHDQkgojj58wkwXq/arcgis/rest/services"
LAYERS = {
    "parking-offsite": "Knebworth_2027_v2_Additional_Layers/FeatureServer/7",
    "parking-onsite": "Knebworth_2027_v2_Base_Layers/FeatureServer/7",
    "zones": "Knebworth_2027_Zones/FeatureServer/0",
    "arena": "Knebworth_2027_v2_Base_Layers/FeatureServer/0",
}
QUERY = "/query?where=1%3D1&outFields=*&returnGeometry=true&outSR=4326&f=geojson"

OUT.mkdir(parents=True, exist_ok=True)
for name, path in LAYERS.items():
    with urllib.request.urlopen(f"{BASE}/{path}{QUERY}", timeout=60) as r:
        data = json.load(r)
    if "error" in data:
        raise SystemExit(f"{name}: {data['error']}")
    # Keep only what the importer reads, rounded to ~10 cm.
    def rnd(c):
        return [round(c[0], 6), round(c[1], 6)] if isinstance(c[0], (int, float)) else [rnd(x) for x in c]
    feats = [
        {"type": "Feature", "properties": f["properties"],
         "geometry": {"type": f["geometry"]["type"], "coordinates": rnd(f["geometry"]["coordinates"])}}
        for f in data["features"] if f.get("geometry")
    ]
    (OUT / f"{name}.geojson").write_text(json.dumps({"type": "FeatureCollection", "features": feats}, separators=(",", ":")))
    print(f"{name}: {len(feats)} features -> {(OUT / (name + '.geojson')).relative_to(ROOT)}")
