import { westSide, type DirectionId, type ParkingProduct } from "@/lib/tickets-data";
import { directionFrom } from "@/lib/geo";

/**
 * Turn-by-turn guidance for the route page (/route/<car park>).
 *
 * The lines and steps are traced once, at build time, by scripts/build-approach-routes.py
 * and scripts/build-onsite-routes.py (see scripts/guidance.py), into one JSON file per car
 * park in src/lib/guidance/. The page only ever shows that approved line: it never asks a
 * routing service for a new route, so it can't send anyone down a closed road.
 */

export type LatLng = [number, number];

export type GuidanceIcon =
  | "straight"
  | "left"
  | "right"
  | "slight-left"
  | "slight-right"
  | "roundabout"
  | "uturn"
  | "arrive";

export type GuidanceStep = {
  at: number;
  lat: number;
  lng: number;
  icon: GuidanceIcon;
  text: string;
};

export type Guidance = {
  /** The approved route on public roads, [lat, lng]. */
  line: LatLng[];
  /** On-site only: gate to car park across the estate (not on the road network). */
  estate: LatLng[];
  /** Where the car park's signed route begins, if the line starts before it. */
  join: LatLng | null;
  /** Metres from the start of the line to the car park. */
  total: number;
  steps: GuidanceStep[];
};

/** Zones also have "west-south": west drivers south of Knebworth come round the south side. */
export type RouteVariant = DirectionId | "west-south";

export const VARIANT_LABEL: Record<RouteVariant, string> = {
  north: "From the North · A1(M)",
  south: "From the South · A1(M) / B197",
  east: "From the East · A602",
  west: "From the West · Hitchin",
  "west-south": "From the West · Luton, Harpenden",
};

export const variantsFor = (p: ParkingProduct): RouteVariant[] =>
  p.area === "onsite"
    ? ["north", "south", "east", "west"]
    : ["north", "south", "east", "west", "west-south"];

/** The approach for someone starting at `at`, limited to the ones this car park has. */
export function variantFrom(at: LatLng, p: ParkingProduct): RouteVariant {
  const d = directionFrom({ lat: at[0], lng: at[1] });
  const v: RouteVariant = d === "west" && westSide(at[0]) === "south" ? "west-south" : d;
  return variantsFor(p).includes(v) ? v : d;
}

const files = import.meta.glob<{ default: Record<string, Guidance> }>("./guidance/*.json");

/** Loads one car park's guidance (a separate small file per car park). */
export async function loadGuidance(productId: string): Promise<Record<string, Guidance> | null> {
  const load = files[`./guidance/${productId}.json`];
  return load ? (await load()).default : null;
}

/* ------------------------------------------------------------------ */
/*  Geometry                                                           */
/* ------------------------------------------------------------------ */

const R = 6_371_000;
const rad = (d: number) => (d * Math.PI) / 180;

export function metres(a: LatLng, b: LatLng): number {
  const dLat = rad(b[0] - a[0]);
  const dLng = rad(b[1] - a[1]);
  const h =
    Math.sin(dLat / 2) ** 2 + Math.cos(rad(a[0])) * Math.cos(rad(b[0])) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

/** The whole drive as one line: roads, then the stretch across the estate. */
export const fullLine = (g: Guidance): LatLng[] => [...g.line, ...g.estate.slice(1)];

export function cumulative(line: LatLng[]): number[] {
  const out = [0];
  for (let i = 1; i < line.length; i++) out.push(out[i - 1] + metres(line[i - 1], line[i]));
  return out;
}

export type Fix = {
  /** Metres along the route. */
  at: number;
  /** Metres from the route. */
  off: number;
  /** The nearest point on the route. */
  point: LatLng;
};

/**
 * Where a position sits on the route. A route can pass close to itself (a roundabout, a road
 * driven twice), so the search prefers the stretch just ahead of where the driver last was.
 */
export function locate(line: LatLng[], cum: number[], pos: LatLng, lastAt?: number | null): Fix {
  const k = Math.cos(rad(pos[0]));
  const toXY = (p: LatLng): [number, number] => [
    rad(p[1] - pos[1]) * R * k,
    rad(p[0] - pos[0]) * R,
  ];
  let best: Fix | null = null;
  let bestNear: Fix | null = null;
  for (let i = 0; i < line.length - 1; i++) {
    const [ax, ay] = toXY(line[i]);
    const [bx, by] = toXY(line[i + 1]);
    const dx = bx - ax;
    const dy = by - ay;
    const seg = dx * dx + dy * dy;
    const t = seg === 0 ? 0 : Math.max(0, Math.min(1, -(ax * dx + ay * dy) / seg));
    const off = Math.hypot(ax + t * dx, ay + t * dy);
    const at = cum[i] + t * (cum[i + 1] - cum[i]);
    const fix: Fix = {
      at,
      off,
      point: [
        line[i][0] + t * (line[i + 1][0] - line[i][0]),
        line[i][1] + t * (line[i + 1][1] - line[i][1]),
      ],
    };
    if (!best || off < best.off) best = fix;
    const near = lastAt == null || (at > lastAt - 250 && at < lastAt + 3000);
    if (near && (!bestNear || off < bestNear.off)) bestNear = fix;
  }
  // Stay on the stretch ahead unless the driver is clearly somewhere else on the route.
  if (bestNear && best && bestNear.off < best.off + 40) return bestNear;
  return best ?? { at: 0, off: Infinity, point: line[0] };
}

/** The next instruction ahead of a point on the route. */
export function nextStep(g: Guidance, at: number): { step: GuidanceStep; index: number } {
  const i = g.steps.findIndex((s) => s.at > at + 8);
  const index = i < 0 ? g.steps.length - 1 : i;
  return { step: g.steps[index], index };
}

/* ------------------------------------------------------------------ */
/*  Wording                                                            */
/* ------------------------------------------------------------------ */

const YARDS = 1.0936;
const MILE = 1609.34;

/** UK road distances: yards up to a quarter of a mile, then miles. */
export function formatDistance(m: number): string {
  if (m < 0.25 * MILE) {
    const yd = m * YARDS;
    const step = yd < 100 ? 10 : 50;
    return `${Math.max(step, Math.round(yd / step) * step)} yards`;
  }
  const mi = m / MILE;
  return mi < 10 ? `${mi.toFixed(1)} miles` : `${Math.round(mi)} miles`;
}

/** Spoken version: "half a mile" reads better than "0.5 miles". */
export function spokenDistance(m: number): string {
  if (m >= 0.4 * MILE && m < 0.6 * MILE) return "half a mile";
  if (m >= 0.9 * MILE && m < 1.1 * MILE) return "1 mile";
  return formatDistance(m).replace(/^0\.(\d) miles$/, "0.$1 of a mile");
}

/** Arrival wording for the last step. */
export function arrivalText(p: ParkingProduct): string {
  if (p.area === "onsite")
    return `Show your pass at ${p.gate} and follow the stewards to ${p.name}`;
  const walk = p.walkMinutes ? `, about ${p.walkMinutes} minutes` : "";
  return `Arrive at ${p.code ? `${p.code} ` : ""}${p.name}. Park, then follow the signed walk to Knebworth${walk}`;
}

/** Shown once the driver is there. */
export function arrivedText(p: ParkingProduct): string {
  if (p.area === "onsite")
    return `Show your pass at ${p.gate}. Stewards will guide you to ${p.name}.`;
  const walk = p.walkMinutes ? ` (about ${p.walkMinutes} minutes)` : "";
  return `Park at ${p.code ? `${p.code} ` : ""}${p.name}, then follow the signed walk to Knebworth${walk}.`;
}

export const stepText = (s: GuidanceStep, p: ParkingProduct) =>
  s.icon === "arrive" ? arrivalText(p) : s.text;

/* ------------------------------------------------------------------ */
/*  Hand-off to Google Maps                                            */
/* ------------------------------------------------------------------ */

/**
 * Google Maps directions to the car park, with stops along the approved route so it starts
 * on our route rather than its own fastest one. Phones accept only a few waypoints, so this
 * picks up to three turns spread along the route.
 */
/**
 * Directions in Google Maps through the approved route. With no `origin` Google starts from
 * the phone's own location; pass one (a postcode, say) to plan from somewhere else.
 */
export function googleMapsUrl(g: Guidance, p: ParkingProduct, origin?: string): string {
  const end = g.estate.length ? g.line[g.line.length - 1] : p.centre;
  const turns = g.steps.filter((s) => s.icon !== "arrive" && s.at > 300 && s.at < g.total - 500);
  const picks: GuidanceStep[] = [];
  for (const frac of [0.2, 0.5, 0.8]) {
    const target = g.total * frac;
    const s = turns.reduce<GuidanceStep | null>(
      (best, t) => (!best || Math.abs(t.at - target) < Math.abs(best.at - target) ? t : best),
      null,
    );
    if (s && !picks.includes(s)) picks.push(s);
  }
  const ll = (a: number, b: number) => `${a.toFixed(5)},${b.toFixed(5)}`;
  const q = new URLSearchParams({
    api: "1",
    destination: ll(end[0], end[1]),
    travelmode: "driving",
  });
  if (origin) q.set("origin", origin);
  if (picks.length) q.set("waypoints", picks.map((s) => ll(s.lat, s.lng)).join("|"));
  return `https://www.google.com/maps/dir/?${q.toString()}`;
}

/** Tidy a postcode for a link: letters, digits and single spaces, upper case. */
export const cleanPostcode = (v: unknown): string | undefined => {
  if (typeof v !== "string") return undefined;
  const pc = v
    .toUpperCase()
    .replace(/[^A-Z0-9 ]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 10);
  return pc || undefined;
};

/**
 * Link to the route page, for the pass QR code and emails. The home postcode rides along so a
 * phone that scans the pass (and has no copy of the booking) can still start from home when
 * location is off.
 */
export function routePath(
  productId: string,
  from?: RouteVariant | null,
  ref?: string,
  postcode?: string | null,
) {
  const q = new URLSearchParams();
  if (from) q.set("from", from);
  if (ref) q.set("ref", ref);
  const pc = cleanPostcode(postcode);
  if (pc) q.set("postcode", pc);
  const s = q.toString();
  return `/route/${productId}${s ? `?${s}` : ""}`;
}
