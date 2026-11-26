import concertImg from "@/assets/event-concert.jpg";
import heroImg from "@/assets/hero-oasis.jpg";
import { stevenageCarParks, zoneOutlines, type StevenageZoneId } from "@/lib/stevenage-car-parks";
import onsiteOutlinesJson from "@/lib/onsite-outlines.json";

/* ------------------------------------------------------------------ */
/*  Core types                                                         */
/* ------------------------------------------------------------------ */

export type Fixture = {
  id: string;
  date: string; // ISO (show day)
  carParksOpen: string; // e.g. "12:00"
  status: "available" | "selling-fast" | "sold-out";
};

export type DirectionId = "north" | "south" | "west" | "east";

/** The on-site routes, plus one signed approach per Stevenage zone ("blue-zone", ...). */
export type RouteId = "black" | "blue" | "yellow" | `${StevenageZoneId}-zone`;

/** Where a car park sits: on the Knebworth estate, or one of the three Stevenage zones. */
export type AreaId = "onsite" | StevenageZoneId;

export type Area = {
  id: AreaId;
  name: string;
  short: string;
  colour: string;
  route: RouteId;
  summary: string;
};

export type Direction = {
  id: DirectionId;
  label: string;
  roads: string; // main approach road(s)
  from: string; // example origins
};

export type TravelRoute = {
  id: RouteId;
  name: string;
  colour: string; // hex, matches the Transport & Travel Plan colour coding
  summary: string;
};

export type ParkingProduct = {
  id: string;
  area: AreaId;
  /** Car park code for Stevenage zones: B1… (Blue), P1… (Pink), PU1… (Purple). */
  code?: string;
  name: string;
  short: string;
  location: string;
  colour: string;
  route: RouteId;
  gate: string;
  arrive: string; // arrival instructions
  depart: string; // egress instructions
  capacity: number | null; // working capacity (vehicles), if known
  price: number;
  unit: string;
  /** [lat, lng]. From the ArcGIS map outline where there is one, otherwise a placeholder. */
  centre: [number, number];
  /** Outlines from the ArcGIS map, each a ring of [lat, lng]. */
  polygons?: [number, number][][];
  requiresBlueBadge?: boolean;
  provisional?: boolean;
  /** Only on sale for the Saturday shows (the White Car Park / Coach Park area). */
  saturdayOnly?: boolean;
  /** Drawn on the map with another car park's outline (the Campervan Field is part of White). */
  sharesOutlineWith?: string;
  /** "Confirmed" in the Land Hire tracker sheet. */
  confirmed?: boolean;
  /** Walking time to the venue in minutes (Stevenage zones, from the tracker sheet). */
  walkMinutes?: number | null;
  perks: string[];
};

export type Product = ParkingProduct;

export type Event = {
  id: string;
  name: string;
  tagline: string;
  description: string;
  venue: string;
  address: string;
  image: string;
  heroImage?: string;
  fixtures: Fixture[];
  faq: { q: string; a: string }[];
  terms: string;
};

/* ------------------------------------------------------------------ */
/*  Event                                                              */
/* ------------------------------------------------------------------ */

export const event: Event = {
  id: "oasis-knebworth-27",
  name: "Oasis Live '27 - Knebworth Park",
  tagline:
    "Official pre-booked parking for all six Knebworth nights. Tell us where you're coming from and we'll put you on the right route.",
  description:
    "Oasis return to Knebworth Park across three weekends in September 2027. With more than 60,000 fans on site each night, every parking space is pre-sold so traffic can be planned before anyone sets off.\n\nOn-site car parks are deliberately capped at what the roads around the venue can clear within a 2.5-hour egress target, not at how much land there is. Each car park has its own dedicated route and gate, so picking the car park that matches the direction you're travelling from is the single biggest thing you can do to get in and out quickly.\n\nOn-site parking is split into the Red and Green zones. Off-site, Park & Walk is split into three Stevenage zones: Blue in the north and town centre, Purple in the east around Fairlands Valley, and Pink in the south around Shephall and Bedwell. Each zone has its own signed approach, and every car park in it is shown on the map so you can pick the one that suits you.",
  venue: "Knebworth Park",
  address: "Knebworth, Hertfordshire SG1 2AX",
  image: concertImg,
  heroImage: heroImg,
  fixtures: [
    { id: "sat-11", date: "2027-09-11T12:00:00Z", carParksOpen: "12:00", status: "selling-fast" },
    { id: "sun-12", date: "2027-09-12T12:00:00Z", carParksOpen: "12:00", status: "selling-fast" },
    { id: "sat-18", date: "2027-09-18T12:00:00Z", carParksOpen: "12:00", status: "available" },
    { id: "sun-19", date: "2027-09-19T12:00:00Z", carParksOpen: "12:00", status: "available" },
    { id: "sat-25", date: "2027-09-25T12:00:00Z", carParksOpen: "12:00", status: "available" },
    { id: "sun-26", date: "2027-09-26T12:00:00Z", carParksOpen: "12:00", status: "available" },
  ],
  faq: [
    {
      q: "Can I bring a campervan?",
      a: "Yes, for the Saturday shows only (11, 18 and 25 September). Campervans park in the White Car Park on the west of the estate, reached by the Blue Route (B656 southbound from Hitchin). The White Car Park is not available on Sundays.",
    },
    {
      q: "Why do you ask where I'm travelling from?",
      a: "Every car park has its own dedicated route and gate. Matching your car park to your direction of travel keeps you off other people's routes, spreads traffic across the road network and is how we hit the 2.5-hour egress target. You can still pick any car park in any zone, but you'll be signed along that car park's route on the day. If you're coming from the west, you'll cross the A1(M) to the north or south of Stevenage, so pick the Blue Zone (north) or the Pink Zone (south) for the side you'll cross.",
    },
    {
      q: "Can I just turn up and pay on the day?",
      a: "No. All parking is pre-booked only. There is no pay-on-the-day parking, and Controlled Parking Zones will be in force on residential streets around Knebworth and Stevenage.",
    },
    {
      q: "Which way will I leave after the show?",
      a: "You leave by the same route you arrived on, except Red (exits A1(M) northbound) and Green (exits via Old Knebworth Lane). The A1(M) J7 roundabout will only serve the venue on show days, with no access into Stevenage except for emergency vehicles.",
    },
    {
      q: "I have a Blue Badge. Where do I park?",
      a: "Book the Accessible Car Park. It's on-site and reached only by the Yellow Route along London Road (B656), the western approach, which on show days is shared only with coaches. Come off the A1(M) at J6 (Welwyn) from the south, or J8 from the north, and enter at the west gate. There is no accessible entry from the Red or Green side. Please bring your Blue Badge. It will be checked on entry.",
    },
    {
      q: "Is my pass valid for more than one night?",
      a: "Each pass is for one show date and one vehicle. If you're going to more than one night, make a booking for each date.",
    },
  ],
  terms:
    "Passes are valid for one vehicle on the selected show date only and must be shown (printed or on your phone) on entry. Vehicles must follow the signed route for the booked car park. Stevenage Blue, Purple and Pink Zone car parks are subject to final permissions; if yours is unavailable you will be moved to another car park in the same zone or refunded in full. Accessible parking requires a valid Blue Badge. Passes are non-transferable and may not be resold above face value. Car-park opening times are provisional and will be confirmed in your pre-event email.",
};

export const events: Event[] = [event];
export const getEvent = (id: string) => events.find((e) => e.id === id);

/* ------------------------------------------------------------------ */
/*  Directions & routes (from the Proposed Transport & Travel Plan)    */
/* ------------------------------------------------------------------ */

export const directions: Direction[] = [
  {
    id: "north",
    label: "From the North",
    roads: "A1(M) southbound",
    from: "Peterborough, Huntingdon, A14, the North",
  },
  {
    id: "south",
    label: "From the South",
    roads: "A1(M) northbound",
    from: "London, M25, Hatfield, Welwyn",
  },
  {
    id: "west",
    label: "From the West",
    roads: "A505 / B656 via Hitchin",
    from: "Luton, Hitchin, Bedford, M1",
  },
  {
    id: "east",
    label: "From the East",
    roads: "A10 / A602",
    from: "Hertford, Ware, Cambridge, Essex (A120)",
  },
];

/** Zone colours, matched to the EP team ArcGIS map ("Oasis Knebworth 2027 Concerts - Zone Ex"). */
const ZONE_COLOUR: Record<StevenageZoneId, string> = {
  blue: "#0c6af7",
  purple: "#a100dc",
  pink: "#db2bc9",
};

export const routes: Record<RouteId, TravelRoute> = {
  black: {
    id: "black",
    name: "Black Route",
    colour: "#111827",
    summary: "A1(M) corridor to J7, Gates 1, 1A and 2",
  },
  blue: {
    id: "blue",
    name: "Blue Route",
    colour: "#2563eb",
    summary: "B656 southbound from Hitchin",
  },
  yellow: {
    id: "yellow",
    name: "Yellow Route",
    colour: "#eab308",
    summary: "London Road (B656), from J6 or J8, into the west gate",
  },
  "blue-zone": {
    id: "blue-zone",
    name: "Blue Zone Route",
    colour: ZONE_COLOUR.blue,
    summary: "A1(M) J8 and the A602 into north and central Stevenage",
  },
  "purple-zone": {
    id: "purple-zone",
    name: "Purple Zone Route",
    colour: ZONE_COLOUR.purple,
    summary: "A602 into east Stevenage, Fairlands Valley",
  },
  "pink-zone": {
    id: "pink-zone",
    name: "Pink Zone Route",
    colour: ZONE_COLOUR.pink,
    summary: "B197 / A602 into south Stevenage",
  },
};

/* ------------------------------------------------------------------ */
/*  Parking products                                                   */
/* ------------------------------------------------------------------ */

export const areas: Record<AreaId, Area> = {
  onsite: {
    id: "onsite",
    name: "On-site",
    short: "Knebworth Park",
    colour: "#111827",
    route: "black",
    summary: "Car parks on the Knebworth estate, closest to the arena",
  },
  blue: {
    id: "blue",
    name: "Blue Zone",
    short: "North & town centre, Stevenage",
    colour: ZONE_COLOUR.blue,
    route: "blue-zone",
    summary: "Park & Walk in north and central Stevenage, reached from A1(M) J8",
  },
  purple: {
    id: "purple",
    name: "Purple Zone",
    short: "Fairlands Valley, east Stevenage",
    colour: ZONE_COLOUR.purple,
    route: "purple-zone",
    summary: "Park & Walk in east Stevenage, reached from the A602",
  },
  pink: {
    id: "pink",
    name: "Pink Zone",
    short: "Shephall & Bedwell, south Stevenage",
    colour: ZONE_COLOUR.pink,
    route: "pink-zone",
    summary: "Park & Walk in south Stevenage, reached from the B197 and A602",
  },
};

/** Zones in display order. */
export const zoneIds: StevenageZoneId[] = ["blue", "purple", "pink"];

export { zoneOutlines };

/* On-site outlines and capacities from the ArcGIS map (generated by scripts/arcgis-to-car-parks.py). */
type Outline = {
  centre: [number, number];
  polygons: [number, number][][];
  capacity?: number | null;
};
const onsiteOutlines = onsiteOutlinesJson as unknown as {
  carParks: Record<string, Outline>;
  context: (Outline & { id: string; kind: string; name: string })[];
};

/** Centre, outlines and capacity for an on-site car park, or the placeholder centre if it isn't on the map. */
const outline = (id: string, fallback: [number, number]) =>
  onsiteOutlines.carParks[id] ?? { centre: fallback };

/** Non-bookable on-site areas drawn on the map for orientation: event site, campsite, campsite parking. */
export const onsiteContext = onsiteOutlines.context;

/**
 * Price per car (incl. VAT) for each Stevenage car park, by code.
 * Source: LandHire Commercial Dashboard V2, column I "Customer Price / Space / Day".
 */
const ZONE_PRICES: Record<string, number> = {
  B1: 35, // IET
  B2: 35, // Viavi
  B3: 35, // Hertfordshire Development Centre (HCC in the sheet)
  B4: 35, // Kings Court
  B5: 35, // Q3 Building / Caxton Way
  B6: 30, // Southgate Car Park Longstay
  B7: 35, // St Georges Multi-storey
  B8: 35, // MBDA Innovation Gateway
  B9: 35, // Business & Technology Centre
  B10: 25, // Brooms Barns Primary School
  B11: 35, // Stevenage - Railway North
  B12: 35, // Westgate Multi-storey
  B13: 35, // Fujitsu STE04
  B14: 35, // Meadway Playing Fields (& Car Park)
  B15: 35, // Primett Road North & South
  B16: 25, // Fairlands Primary School
  PU1: 35, // Fairlands Valley Car Park (assumed)
  PU2: 35, // Fairlands Valley Car Park (assumed)
  P1: 50, // Catapult
  P2: 40, // Stevenage Football Club
  P3: 40, // Stevenage FC Performance Centre
  P4: 25, // Barnwell Middle School
  P5: 20, // Shephalbury Park Primary School
  P6: 25, // Barnwell Upper School
  P7: 25, // Longmeadow Primary School
  P8: 50, // Catalyst
};

/** Fallback for a Stevenage car park missing from ZONE_PRICES. */
const ZONE_PRICE = 35;

const onsiteProducts: ParkingProduct[] = [
  {
    id: "red",
    area: "onsite",
    name: "Red Car Park",
    short: "North car park",
    location: "On-site",
    colour: "#dc2626",
    route: "black",
    gate: "Gate 1 / Gate 1A",
    arrive:
      "Follow the Black Route. From the north, use the A1(M) southbound hard shoulder from J8 to J7, then cross the J7 roundabout into Gate 1A. From the south, come up the A1(M) to J7 and enter at Gate 1.",
    depart: "Exit onto the A1(M) northbound.",
    capacity: 5000,
    price: 35,
    unit: "per car",
    ...outline("red", [51.8795, -0.2125]),
    perks: ["Short walk to the arena", "Dedicated J8 to J7 hard-shoulder lane"],
  },
  {
    id: "green",
    area: "onsite",
    name: "Green Car Park",
    short: "South car park",
    location: "On-site",
    colour: "#16a34a",
    route: "black",
    gate: "Gate 1 / Gate 2",
    arrive:
      "Follow the Black Route. Take the A1(M) northbound hard shoulder from J6 to J7 and enter at Gate 1, or at the new Gate 2 direct from the A1(M) if signed.",
    depart: "Exit via Old Knebworth Lane.",
    capacity: 4000,
    price: 35,
    unit: "per car",
    ...outline("green", [51.8675, -0.2135]),
    perks: ["Short walk to the arena", "Dedicated J6 to J7 hard-shoulder lane"],
  },
  {
    id: "white",
    area: "onsite",
    name: "White Car Park",
    short: "West car park",
    location: "On-site",
    colour: "#94a3b8",
    route: "blue",
    gate: "West gate (B656)",
    arrive: "Follow the Blue Route: B656 southbound from Hitchin into the West car parks.",
    depart: "Leave the way you came, B656 northbound towards Hitchin.",
    capacity: 3200,
    price: 35,
    unit: "per car",
    ...outline("white", [51.8745, -0.2285]),
    saturdayOnly: true,
    perks: [
      "Saturday shows only",
      "Separate from A1(M) traffic",
      "Shared with the campervan pitches",
    ],
  },
  {
    id: "campervan",
    area: "onsite",
    name: "Campervan Field",
    short: "West (White zone)",
    location: "On-site",
    colour: "#64748b",
    route: "blue",
    gate: "West gate (B656)",
    arrive:
      "Follow the Blue Route: B656 southbound from Hitchin. Campervans arrive before the coaches, so set up your pitch before heading into the arena.",
    depart: "Leave the way you came, B656 northbound towards Hitchin.",
    capacity: 1800,
    price: 120,
    unit: "per van",
    ...outline("white", [51.8765, -0.2305]),
    sharesOutlineWith: "white",
    saturdayOnly: true,
    perks: ["Saturday shows only", "Arrive early and set up camp", "One pitch per van"],
  },
  {
    id: "accessible",
    area: "onsite",
    name: "Accessible Car Park",
    short: "Blue Badge holders",
    location: "On-site",
    colour: "#0ea5e9",
    route: "yellow",
    gate: "West gate (London Road / B656)",
    arrive:
      "Follow the Yellow Route along London Road (B656) and enter at the west gate. On show days the road is shared only with coaches. Have your Blue Badge ready at the gate.",
    depart: "Leave the way you came, back along London Road (B656) to the A1(M).",
    capacity: 800,
    price: 20,
    unit: "per car",
    ...outline("accessible", [51.8705, -0.2225]),
    requiresBlueBadge: true,
    perks: ["Closest parking to the arena", "Step-free route to the viewing platform"],
  },
];

/* Approach directions into each Stevenage zone. DRAFT: confirm against the Traffic Management Plan. */
const ZONE_ARRIVE: Record<StevenageZoneId, Record<DirectionId, string>> = {
  blue: {
    north: "Leave the A1(M) at J8 and follow the A602 into Stevenage, then the Blue Zone signs.",
    south:
      "Stay on the A1(M) northbound past J7 (venue traffic only on show days), leave at J8 and follow the A602 into Stevenage, then the Blue Zone signs.",
    west: "From Hitchin, take the A602 and cross the A1(M) at J8, then follow the Blue Zone signs. Coming from further south (Harpenden, St Albans), join the A1(M) northbound at J6 and leave at J8 instead.",
    east: "Follow the A602 from Ware and Hertford into Stevenage, then the Blue Zone signs through town.",
  },
  purple: {
    north:
      "Leave the A1(M) at J8, follow the A602 into Stevenage and keep following the Purple Zone signs to Fairlands Valley.",
    south:
      "Stay on the A1(M) northbound past J7 (venue traffic only on show days), leave at J8 and follow the Purple Zone signs through Stevenage to Fairlands Valley.",
    west: "From Hitchin, take the A602, cross the A1(M) at J8 and follow the Purple Zone signs through Stevenage to Fairlands Valley.",
    east: "Follow the A602 from Ware and Hertford into east Stevenage, then the Purple Zone signs to Fairlands Valley.",
  },
  pink: {
    north:
      "Leave the A1(M) at J8, follow the A602 into Stevenage and keep following the Pink Zone signs through town.",
    south:
      "Leave the A1(M) at J6 and follow the B197 north through Knebworth village into south Stevenage, then the Pink Zone signs.",
    west: "Come round the south side: take the A1(M) northbound, leave at J6 (Welwyn) and follow the B197 north through Knebworth village into south Stevenage, then the Pink Zone signs. From Hitchin, cross the A1(M) at J8 and follow the signed Pink Zone route through Stevenage instead.",
    east: "Follow the A602 from Ware and Hertford into south Stevenage, then the Pink Zone signs.",
  },
};

const ZONE_DEPART: Record<StevenageZoneId, string> = {
  blue: "Leave the way you came. Stewards will direct Blue Zone traffic back to the A602 and A1(M) J8.",
  purple: "Leave the way you came. Stewards will direct Purple Zone traffic back to the A602.",
  pink: "Leave the way you came. Stewards will direct Pink Zone traffic back to the A602 and B197.",
};

const zoneProducts: ParkingProduct[] = stevenageCarParks.map((c) => ({
  id: c.id,
  area: c.zone,
  code: c.code,
  name: c.name,
  short: [
    c.spaces ? `${c.spaces.toLocaleString("en-GB")} spaces` : "Spaces TBC",
    c.walkMinutes ? `${c.walkMinutes} min walk` : null,
  ]
    .filter(Boolean)
    .join(" · "),
  location: `Stevenage · ${areas[c.zone].name}`,
  colour: areas[c.zone].colour,
  route: `${c.zone}-zone`,
  gate: `${c.code} ${c.name}`,
  arrive: ZONE_ARRIVE[c.zone].south,
  depart: ZONE_DEPART[c.zone],
  capacity: c.spaces,
  price: ZONE_PRICES[c.code] ?? ZONE_PRICE,
  unit: "per car",
  centre: c.centre,
  polygons: c.polygons,
  confirmed: c.confirmed,
  walkMinutes: c.walkMinutes,
  perks: [],
}));

export const parkingProducts: ParkingProduct[] = [...onsiteProducts, ...zoneProducts];

export const allProducts: Product[] = parkingProducts;

export const getProduct = (id: string) => allProducts.find((p) => p.id === id);

/** "B1 IET (Institution of…)" for Stevenage car parks, the plain name on-site. */
export const productLabel = (p: Pick<ParkingProduct, "code" | "name">) =>
  p.code ? `${p.code} ${p.name}` : p.name;

/** Number part of a car park code (B12 -> 12), for sorting; on-site car parks sort last. */
export const codeNumber = (p: Pick<ParkingProduct, "code">) =>
  p.code ? Number(p.code.replace(/\D/g, "")) : 999;

/** True if the show night is a Saturday. */
export const isSaturday = (fixtureId?: string | null) => {
  const f = event.fixtures.find((x) => x.id === fixtureId);
  return !!f && new Date(f.date).getUTCDay() === 6;
};

/** Whether a car park can be booked for a show night (no night chosen yet counts as yes). */
export const availableOn = (p: ParkingProduct, fixtureId?: string | null) =>
  !p.saturdayOnly || !fixtureId || isSaturday(fixtureId);

/* ------------------------------------------------------------------ */
/*  Recommendation logic                                               */
/* ------------------------------------------------------------------ */

/** On-site car parks that suit each direction, in order. */
const onsiteByDirection: Record<DirectionId, string[]> = {
  north: ["red"],
  south: ["green"],
  west: ["white", "campervan"],
  east: ["green"],
};

/** Knebworth Park arena: centre of the "Arena" outline on the ArcGIS map. */
const EVENT_SITE = onsiteContext.find((c) => c.kind === "event-site")?.centre ?? [51.8735, -0.2135];
export const VENUE_LATLNG = { lat: EVENT_SITE[0], lng: EVENT_SITE[1] };

/**
 * Stevenage zones for each direction, best first: north -> Blue, east -> Purple, south -> Pink.
 * Traffic from the west can't reach Stevenage directly: it crosses the A1(M) at J8 (north side,
 * Blue) or comes round the south side (Pink); see westSide() for the south-west exception.
 */
const zoneByDirection: Record<DirectionId, StevenageZoneId[]> = {
  north: ["blue", "purple", "pink"],
  south: ["pink", "purple", "blue"],
  east: ["purple", "pink", "blue"],
  west: ["blue", "purple", "pink"],
};

/**
 * Which side of Knebworth a west driver is on. South of the venue (Harpenden, St Albans,
 * Welwyn...) they come round the south side via the A1(M) at J6; otherwise they come
 * through Hitchin and cross at J8. Unknown (direction picked by hand) counts as north.
 */
export const westSide = (originLat?: number | null): "north" | "south" =>
  originLat != null && originLat < VENUE_LATLNG.lat ? "south" : "north";

export function recommendedZones(
  direction: DirectionId,
  originLat?: number | null,
): StevenageZoneId[] {
  if (direction === "west" && westSide(originLat) === "south") return ["pink", "purple", "blue"];
  return zoneByDirection[direction];
}

export function recommendedOnsite(direction: DirectionId, blueBadge: boolean): string[] {
  const base = onsiteByDirection[direction];
  return blueBadge ? ["accessible", ...base] : base;
}

/** First choice for a direction: the Blue Badge car park if relevant, otherwise the zone's car parks. */
export function recommendedParking(direction: DirectionId, blueBadge: boolean): string[] {
  const zone = zoneByDirection[direction][0];
  return [
    ...(blueBadge ? ["accessible"] : []),
    ...parkingProducts.filter((p) => p.area === zone).map((p) => p.id),
    ...onsiteByDirection[direction],
  ];
}

/**
 * How to reach the start of an on-site car park's signed route from each direction, where it
 * isn't on the way. Matches the lines traced by scripts/build-onsite-routes.py.
 */
const ONSITE_LEAD: Record<string, Partial<Record<DirectionId, string>>> = {
  red: {
    east: "From the east, head for Welwyn and join the A1(M) northbound at J6.",
    west: "From the west, join the A1(M) southbound at J8.",
  },
  green: {
    north:
      "From the north, stay on the A1(M) southbound past J7 to J6 (Welwyn), then rejoin it northbound.",
    east: "From the east, head for Welwyn and join the A1(M) northbound at J6.",
    west: "From the west, join the A1(M) at J8, head south to J6 (Welwyn), then rejoin it northbound.",
  },
  white: {
    north:
      "From the north, leave the A1(M) at J8 and head west towards Hitchin to pick up the B656.",
    south:
      "From the south, stay on the A1(M) to J8 and head west towards Hitchin to pick up the B656.",
    east: "From the east, take the A602 to the A1(M), go north to J8 and head west towards Hitchin.",
  },
  // Accessible traffic can only enter from the west: there's no route across the site from the
  // Red / Green (east) side, so never send it to J7.
  accessible: {
    north:
      "From the north, leave the A1(M) at J8 and take the inner road through Little Wymondley and St Ippolyts to London Road (B656), heading south. Don't stay on for J7: there's no accessible entry on that side.",
    south: "From the south, leave the A1(M) at J6 (Welwyn) and take the B656 north.",
    east: "From the east, follow the signs to the J6 roundabout at Welwyn (A414, then A1000) and take the B656 north.",
    west: "From Hitchin, take London Road (B656) south.",
  },
};
ONSITE_LEAD.campervan = ONSITE_LEAD.white;

/** Arrival directions for a car park, worded for the direction the customer is coming from. */
export function arriveFor(product: ParkingProduct, direction: DirectionId | null): string {
  if (product.area === "onsite") {
    const lead = direction ? ONSITE_LEAD[product.id]?.[direction] : undefined;
    return lead
      ? `${lead} Then ${product.arrive.charAt(0).toLowerCase()}${product.arrive.slice(1)}`
      : product.arrive;
  }
  const lead = ZONE_ARRIVE[product.area][direction ?? "north"];
  const walk = product.walkMinutes ? ` (about ${product.walkMinutes} minutes)` : "";
  return `${lead} Park at ${productLabel(product)} and walk to the venue on the signed pedestrian route${walk}.`;
}

/* ------------------------------------------------------------------ */
/*  Formatting helpers                                                 */
/* ------------------------------------------------------------------ */

export const formatDate = (iso: string) =>
  new Date(iso).toLocaleDateString("en-GB", {
    weekday: "short",
    day: "numeric",
    month: "short",
    year: "numeric",
  });

export const formatDayMonth = (iso: string) =>
  new Date(iso).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" });

// Prices not confirmed yet: every price on the site shows "£- TBC".
export const formatPrice = (_n: number) => "£- TBC";

export const BOOKING_FEE = 1.5;
