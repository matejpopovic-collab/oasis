# Oasis Live '27 Knebworth: Parking

Pre-booked parking for the six Oasis nights at Knebworth Park
(Sat/Sun 11–12, 18–19, 25–26 September 2027). Forked from `tickets-live-erewash`.

Built with React, TanStack Router/Start, Tailwind CSS 4 and Leaflet. Deployed on Netlify as a
static single-page app (`netlify.toml`).

## Booking flow
1. **Date**: one of the six show nights
2. **Direction**: North (A1(M) southbound), South (A1(M) northbound), West (Hitchin/B656), East (A10/A602), plus an optional Blue Badge toggle
3. **Car park**: the Stevenage zone on that route is recommended (north → Blue, east → Purple, south → Pink; west → Blue, or Pink from the south-west) and listed first, tagged "Best for your route". The other two zones sit underneath under **Other zones**, as cards that open to show their car parks. On-site Knebworth car parks sit alongside
4. **Checkout**: details, payment and a confirmation pass. Bookings can be looked up again on `/manage`

The map (Leaflet + OpenStreetMap, with a satellite option) shows every car park. Click an outline
to select it. The recommended zone is highlighted, and traffic from the west is shown crossing the
A1(M) either at J8 (north side) or round the south side. **Open full map** (the main map button)
opens it full screen with a side panel, or a bottom sheet on phones, for browsing every car park
by zone and adding one to the basket.

## Car park codes
Every Stevenage Park & Walk car park has a short code for the site and for signage:

| Zone | Prefix | Example |
|---|---|---|
| Blue | `B` | B1 IET (Institution of Engineering and Technology), B2 Viavi / Aeroflex … B16 |
| Pink | `P` | P1 Catapult, P2 Stevenage FC … P8 |
| Purple | `PU` | PU1 Purple Car Park 1, PU2 Purple Car Park 2 |

They were numbered shortest walk first, then confirmed, then biggest capacity, and are **pinned**
in `CODES` in `scripts/arcgis-to-car-parks.py`, so a code never changes once printed. A car park
that appears on the map later gets the next free number in its zone and the script prints a
warning to add it to `CODES`. The codes show as zone-coloured badges in the lists
(`src/components/park-code.tsx`) and as "B1 IET…" in map labels, tooltips, checkout, the pass,
manage and the arrival instructions (`productLabel()` in `tickets-data.ts`). Lists are sorted by
code. On-site car parks (Red, Green, White, Accessible) have no code.

## Car park data
Car parks and zones come from the EP team ArcGIS map "Oasis Knebworth 2027 Concerts - Zone Ex"
(https://eventpeople.maps.arcgis.com/apps/instant/basic/index.html?appid=2ef23bf5c934493f806449f5cf259d4e).
There are five zones: **Red** and **Green** on-site, and **Blue** (north and town centre),
**Purple** (east, Fairlands Valley) and **Pink** (south) Park & Walk in Stevenage.

1. Run `python3 scripts/fetch-arcgis.py` to download the map layers into `data/arcgis/` (needs
   arcgis.com; the URLs are in the script if you need to save them by hand)
2. In the Land Hire (Car Park) Tracker sheet: File → Download → CSV, and save it over `data/land-hire-tracker.csv`
3. Run `python3 scripts/arcgis-to-car-parks.py`
4. Run `python3 scripts/build-approach-routes.py` and `python3 scripts/build-onsite-routes.py`

`arcgis-to-car-parks.py` regenerates `src/lib/stevenage-car-parks.ts` and `src/lib/onsite-outlines.json`:
- **Off-site**: every feature in the "Parking (Off-site)" layer, zoned by its `Zone_1` field
  (Blue / Purple / Pink Parking). The zone outlines are the Blue, Purple and Pink polygons from
  the "Zone Ex Sub Zones" layer. Capacity is the map's `Cap` field, falling back to the sheet
  (column U); walking time (column X) and "Confirmed" come from the sheet, matched on its Location
  column (E) through `SHEET_TO_SITE`. `RENAME` tidies names typed on the map.
- **On-site**: "Parking (Onsite)" features matched by name (`ONSITE_CAR_PARKS`): Red Car Park 1–4
  → Red, Green Car Park 1–3 → Green, Accessible Car Park → Accessible, Caravan/Campervan Parking →
  the White Car Park (the Campervan Field shares its outline). Their capacities are summed from
  `Cap`. Campsite Parking 1–2, the Arena (event site) and the Campsite are drawn as non-bookable
  areas (`ONSITE_CONTEXT`, `ARENA_CONTEXT`); the arena marker sits at the centre of the Arena
  outline. Green Car Park 4 (Guests) and the North and South Coach Parks are deliberately left
  off the map.

`scripts/kml-to-car-parks.py` (the old Google Earth import) is kept for reference but no longer used.

### Route page (`/route/<car park id>?from=<direction>`)

The pass QR code (confirmation page and Manage booking) opens a satnav-style page that shows
only the approved route to that car park: live position, turn-by-turn directions with voice, a
red warning with a line back to the route if the driver leaves it, and an "Open in Google Maps"
button that hands off with stops along our route. It never asks a routing service for a new
route, so it can't send anyone down a closed road.

The lines and turn instructions come from the same two route scripts (step 4 above), which also
write one file per car park to `src/lib/guidance/` via `scripts/guidance.py`. Re-run them whenever
car parks or route waypoints change. `from` is `north`, `south`, `east`, `west`, or `west-south`
(Stevenage zones only: west drivers coming round the south side).

The approach lines on the map are traced along real roads by `build-approach-routes.py`, using the
public OSRM router once and saving `src/lib/approach-routes.json`. The junctions each route is
forced through are listed at the top of the script.

Selecting an on-site car park (Red, Green, White, Campervan Field, Accessible) highlights the
drive in for the customer's direction: grey until the car park's signed route (Black, Blue or
Yellow) begins, then in that route's colour. Those lines come from `build-onsite-routes.py`,
which saves `src/lib/onsite-routes.json`. The last stretch from the gate to the car park is drawn
dashed, because the estate tracks aren't public roads.

## Where things live
- `src/lib/tickets-data.ts`: event, fixtures, directions, routes, parking products, recommendation rules
- `src/lib/booking.ts`: price and route summary, checkout URL params
- `src/components/booking-panel.tsx`: the 3-step selector
- `src/components/parking-map.tsx`: interactive car park map (Leaflet), full-screen browse panel
- `src/components/park-code.tsx`: the B1 / P1 / PU1 code badge
- `src/lib/stevenage-car-parks.ts`, `src/lib/onsite-outlines.json`: generated from the ArcGIS map, do not edit by hand
- `src/routes/events.$eventId.tsx`: booking page
- `src/routes/checkout.$eventId.tsx`: details, payment, confirmation pass
- `src/routes/manage.tsx`, `src/lib/bookings-store.ts`: look up and manage a booking (stored in the browser for now)
- `scripts/`: ArcGIS import, code assignment and route tracing (Python 3, no extra packages)
- `data/`: downloaded ArcGIS layers and the Land Hire tracker export

Prices, car-park opening times, Gate 2, Stevenage approach directions and the ticket-reference format are placeholders.

## Run
```
npm install
npm run dev      # local dev server
npm run build    # production build into dist/
npm run lint
```
