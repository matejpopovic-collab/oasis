import { createFileRoute, Link, notFound } from "@tanstack/react-router";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type * as Leaflet from "leaflet";
import "leaflet/dist/leaflet.css";
import {
  ArrowUp,
  ArrowUpLeft,
  ArrowUpRight,
  ChevronDown,
  ChevronLeft,
  CornerUpLeft,
  CornerUpRight,
  ExternalLink,
  Flag,
  LocateFixed,
  Navigation,
  RotateCw,
  TriangleAlert,
  Undo2,
  Volume2,
  VolumeX,
} from "lucide-react";
import { Wordmark } from "@/components/site-header";
import {
  getProduct,
  productLabel,
  routes as travelRoutes,
  type ParkingProduct,
} from "@/lib/tickets-data";
import {
  cumulative,
  formatDistance,
  fullLine,
  googleMapsUrl,
  loadGuidance,
  locate,
  metres,
  nextStep,
  spokenDistance,
  stepText,
  variantsFor,
  cleanPostcode,
  VARIANT_LABEL,
  variantFrom,
  type Fix,
  type Guidance,
  type GuidanceIcon,
  type LatLng,
  type RouteVariant,
  arrivedText,
} from "@/lib/guidance";
import { findBooking, lastBookingRef } from "@/lib/bookings-store";
import { lookupOrigin } from "@/lib/geo";

type RouteSearch = { from?: RouteVariant; ref?: string; postcode?: string };

const VARIANTS: RouteVariant[] = ["north", "south", "east", "west", "west-south"];

export const Route = createFileRoute("/route/$productId")({
  validateSearch: (s: Record<string, unknown>): RouteSearch => ({
    from: VARIANTS.includes(s.from as RouteVariant) ? (s.from as RouteVariant) : undefined,
    ref: typeof s.ref === "string" ? s.ref.slice(0, 20) : undefined,
    postcode: cleanPostcode(s.postcode),
  }),
  loader: ({ params }) => {
    const product = getProduct(params.productId);
    if (!product) throw notFound();
    return { productId: product.id };
  },
  head: () => ({
    meta: [
      { title: "Your route | Knebworth '27 Official Parking" },
      { name: "robots", content: "noindex" },
      { name: "theme-color", content: "#000000" },
    ],
  }),
  component: RoutePage,
});

/** Off the line by more than this (metres, plus GPS accuracy) counts as leaving the route. */
const OFF_ROUTE_M = 60;
/** Further than this from the line: still on the way to the start of the route. */
const AWAY_M = 1500;

const ICONS: Record<GuidanceIcon, typeof ArrowUp> = {
  straight: ArrowUp,
  left: CornerUpLeft,
  right: CornerUpRight,
  "slight-left": ArrowUpLeft,
  "slight-right": ArrowUpRight,
  roundabout: RotateCw,
  uturn: Undo2,
  arrive: Flag,
};

type Position = { at: LatLng; accuracy: number };
/** Where the trip starts: the phone's location, or the home postcode given at checkout. */
type Origin = { at: LatLng; label: string; source: "gps" | "postcode" };
type LocAsk = "idle" | "prompt" | "asking" | "denied" | "unavailable" | "insecure";
/** Show the trip from home on the overview map only when it's this close (further zooms out too far). */
const SHOW_ORIGIN_M = 150_000;
/** The drive from the start point to the approved route, on ordinary roads. */
type LeadIn = { line: LatLng[]; metres: number; traced: boolean };

/**
 * Ordinary-roads drive from `from` to the start of the approved route. Uses the public OSRM
 * demo server: fine for the prototype, swap for a keyed routing API before launch.
 * Falls back to a straight dashed line if routing fails.
 */
async function leadInRoute(from: LatLng, to: LatLng): Promise<LeadIn> {
  const straight: LeadIn = { line: [from, to], metres: metres(from, to), traced: false };
  try {
    const url = `https://router.project-osrm.org/route/v1/driving/${from[1]},${from[0]};${to[1]},${to[0]}?overview=full&geometries=geojson`;
    const res = await fetch(url);
    if (!res.ok) return straight;
    const j = await res.json();
    const r = j?.routes?.[0];
    const coords: [number, number][] | undefined = r?.geometry?.coordinates;
    if (!coords?.length) return straight;
    return {
      line: coords.map(([lng, lat]) => [lat, lng] as LatLng),
      metres: r.distance,
      traced: true,
    };
  } catch {
    return straight;
  }
}
const road = (v: RouteVariant) => VARIANT_LABEL[v].split(" · ")[1] ?? VARIANT_LABEL[v];
type GpsState = "off" | "waiting" | "on" | "denied" | "unavailable";

/**
 * Roughly Great Britain. A GPS fix outside it (abroad, or a laptop's guessed location) is no use
 * as the start of a drive to Knebworth, so the booking postcode is used instead.
 */
const inGB = ([lat, lng]: LatLng) => lat > 49.8 && lat < 60.9 && lng > -8.7 && lng < 1.8;

function RoutePage() {
  const { productId } = Route.useLoaderData();
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const product = getProduct(productId) as ParkingProduct;
  const variants = variantsFor(product);
  const variant: RouteVariant =
    search.from && variants.includes(search.from)
      ? search.from
      : search.from === "west-south"
        ? "west"
        : "north";
  const signed = travelRoutes[product.route];

  const [all, setAll] = useState<Record<string, Guidance> | null | undefined>(undefined);
  useEffect(() => {
    let live = true;
    loadGuidance(product.id).then((g) => live && setAll(g));
    return () => {
      live = false;
    };
  }, [product.id]);
  /* ---------- where the driver starts ---------- */
  const [origin, setOrigin] = useState<Origin | null>(null);
  const [locAsk, setLocAsk] = useState<LocAsk>("idle");
  // Once the driver picks a direction themselves, stop choosing it for them. A direction already
  // in the link (from the booking, the pass QR or the email) counts as picked: location only
  // fills in a direction when the link doesn't give one.
  const [picked, setPicked] = useState(() => !!search.from);

  // Fallback: the home postcode from checkout (this booking, or the last one for this car park).
  useEffect(() => {
    const b = search.ref
      ? findBooking(search.ref)
      : (() => {
          const last = findBooking(lastBookingRef());
          return last?.productId === product.id ? last : null;
        })();
    // The booking's own postcode if this browser has it, else the one in the link (a phone
    // that scanned the pass QR has no copy of the booking).
    const pc = b?.postcode || search.postcode;
    if (!pc) return;
    let live = true;
    lookupOrigin(pc)
      .then((o) => {
        if (!live || !o) return;
        // A GPS fix in Great Britain wins over the postcode; one from abroad doesn't.
        setOrigin((cur) =>
          cur?.source === "gps" && (inGB(cur.at) || gpsChosen.current)
            ? cur
            : { at: [o.lat, o.lng], label: pc, source: "postcode" },
        );
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [search.ref, search.postcode, product.id]);

  // Set when the driver taps "Use my location": then their location wins even from abroad.
  const gpsChosen = useRef(false);

  // Ask for the phone's location straight away; the browser shows its permission prompt.
  // `chosen`: the driver asked for it (the button), rather than the page asking on open.
  const askLocation = useCallback((chosen = false) => {
    if (chosen) gpsChosen.current = true;
    if (typeof window !== "undefined" && !window.isSecureContext) {
      // Browsers only offer location on https (or localhost): it fails silently otherwise.
      setLocAsk("insecure");
      return;
    }
    if (typeof navigator === "undefined" || !("geolocation" in navigator)) {
      setLocAsk("unavailable");
      return;
    }
    setLocAsk("asking");
    navigator.geolocation.getCurrentPosition(
      (p) => {
        setLocAsk("idle");
        const at: LatLng = [p.coords.latitude, p.coords.longitude];
        // Abroad: keep the booking postcode if there is one, unless the driver asked for this.
        setOrigin((cur) =>
          !gpsChosen.current && !inGB(at) && cur?.source === "postcode"
            ? cur
            : { at, label: "your location", source: "gps" },
        );
      },
      (e) => setLocAsk(e.code === e.PERMISSION_DENIED ? "denied" : "unavailable"),
      { enableHighAccuracy: false, maximumAge: 5 * 60_000, timeout: 15_000 },
    );
  }, []);
  // On open: if location is already allowed, use it. If the browser would ask, ask now (and
  // keep a button on screen, since some browsers hold back prompts that don't follow a tap).
  useEffect(() => {
    let live = true;
    const perms = typeof navigator !== "undefined" ? navigator.permissions : undefined;
    if (!perms?.query) {
      askLocation();
      return;
    }
    perms
      .query({ name: "geolocation" as PermissionName })
      .then((st) => {
        if (!live) return;
        if (st.state === "denied") setLocAsk("denied");
        else askLocation();
        if (st.state === "prompt") setLocAsk((cur) => (cur === "asking" ? "prompt" : cur));
      })
      .catch(() => live && askLocation());
    return () => {
      live = false;
    };
  }, [askLocation]);

  const g = all?.[variant] ?? null;
  const line = useMemo(() => (g ? fullLine(g) : []), [g]);
  const cum = useMemo(() => cumulative(line), [line]);

  const [leadIn, setLeadIn] = useState<LeadIn | null>(null);
  useEffect(() => {
    setLeadIn(null);
    if (!origin || !g || metres(origin.at, g.line[0]) < 500) return;
    let live = true;
    leadInRoute(origin.at, g.line[0]).then((r) => live && setLeadIn(r));
    return () => {
      live = false;
    };
  }, [origin, g]);

  /* ---------- live position ---------- */
  const [started, setStarted] = useState(false);
  const [gps, setGps] = useState<GpsState>("off");
  const [pos, setPos] = useState<Position | null>(null);
  const [voice, setVoice] = useState(true);
  const [follow, setFollow] = useState(true);
  const [showSteps, setShowSteps] = useState(false);
  const lastAt = useRef<number | null>(null);

  // Pick the approach from where the driver starts, until they choose one or start driving.
  useEffect(() => {
    if (!origin || picked || started) return;
    const v = variantFrom(origin.at, product);
    if (v !== search.from) navigate({ search: (s) => ({ ...s, from: v }), replace: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [origin, picked, started]);
  const wasOff = useRef(false);

  useEffect(() => {
    if (!started) return;
    if (!("geolocation" in navigator)) {
      setGps("unavailable");
      return;
    }
    setGps("waiting");
    const id = navigator.geolocation.watchPosition(
      (p) => {
        setGps("on");
        setPos({ at: [p.coords.latitude, p.coords.longitude], accuracy: p.coords.accuracy });
      },
      (e) => setGps(e.code === e.PERMISSION_DENIED ? "denied" : "unavailable"),
      { enableHighAccuracy: true, maximumAge: 2000, timeout: 20000 },
    );
    return () => navigator.geolocation.clearWatch(id);
  }, [started]);

  // Keep the screen on while guiding: a locked phone can't show the next turn.
  useEffect(() => {
    if (!started || !("wakeLock" in navigator)) return;
    let lock: WakeLockSentinel | null = null;
    const get = () =>
      navigator.wakeLock
        .request("screen")
        .then((l) => (lock = l))
        .catch(() => {});
    get();
    const onShow = () => document.visibilityState === "visible" && get();
    document.addEventListener("visibilitychange", onShow);
    return () => {
      document.removeEventListener("visibilitychange", onShow);
      lock?.release().catch(() => {});
    };
  }, [started]);

  // A new direction is a new route: forget where the driver was on the old one.
  useEffect(() => {
    lastAt.current = null;
  }, [variant]);

  const fix: Fix | null = useMemo(() => {
    if (!g || !pos || line.length < 2) return null;
    return locate(line, cum, pos.at, lastAt.current);
  }, [g, pos, line, cum]);

  const away = !!fix && fix.off > AWAY_M;
  // Hysteresis, so a wobbly fix near the edge doesn't flicker the warning on and off.
  const limit = OFF_ROUTE_M + Math.min(pos?.accuracy ?? 0, 60);
  const offRoute = !!fix && !away && (wasOff.current ? fix.off > limit * 0.7 : fix.off > limit);
  useEffect(() => {
    wasOff.current = offRoute;
    if (fix && !offRoute && !away) lastAt.current = fix.at;
  }, [fix, offRoute, away]);

  const onRoute = !!fix && !offRoute && !away;
  const at = onRoute ? fix.at : 0;
  const next = g ? nextStep(g, at) : null;
  const toNext = next ? Math.max(0, next.step.at - at) : 0;
  const arrived = !!g && onRoute && g.total - at < 40;
  const remaining = g ? Math.max(0, g.total - at) : 0;

  /* ---------- voice ---------- */
  const said = useRef(new Set<string>());
  useEffect(() => {
    said.current.clear();
  }, [variant]);
  const say = (text: string) => {
    if (!voice || typeof window === "undefined" || !("speechSynthesis" in window)) return;
    const u = new SpeechSynthesisUtterance(text);
    u.lang = "en-GB";
    window.speechSynthesis.cancel();
    window.speechSynthesis.speak(u);
  };
  useEffect(() => {
    if (!started || !g || !next || !pos) return;
    const key = (k: string) => `${next.index}:${k}`;
    const once = (k: string, text: string) => {
      if (said.current.has(key(k))) return;
      said.current.add(key(k));
      say(text);
    };
    if (away) return;
    if (offRoute) {
      if (!said.current.has(`off:${Math.round(at / 200)}`)) {
        said.current.add(`off:${Math.round(at / 200)}`);
        say("You've left the event route. Please head back to the highlighted route.");
      }
      return;
    }
    const text = stepText(next.step, product);
    const gap = next.index > 0 ? next.step.at - g.steps[next.index - 1].at : Infinity;
    if (arrived) return once("arrived", `You've arrived. ${arrivedText(product)}`);
    if (toNext < 60) once("now", next.step.icon === "arrive" ? text : `Now, ${lower(text)}`);
    else if (toNext < 300) once("near", `In ${spokenDistance(toNext)}, ${lower(text)}`);
    else if (toNext < 1000 && gap > 1500)
      once("far", `In ${spokenDistance(toNext)}, ${lower(text)}`);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [started, pos, next?.index, offRoute, away, arrived]);

  const start = () => {
    setStarted(true);
    setFollow(true);
    // Speech needs a tap before it may play on phones: queue a short confirmation now.
    if (voice) say("Route guidance started. Follow the highlighted route and the event signs.");
  };

  /* ---------- map ---------- */
  const el = useRef<HTMLDivElement>(null);
  const map = useRef<Leaflet.Map | null>(null);
  const L = useRef<typeof Leaflet | null>(null);
  const routeLayer = useRef<Leaflet.LayerGroup | null>(null);
  const meLayer = useRef<Leaflet.LayerGroup | null>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    let cancelled = false;
    import("leaflet").then((mod) => {
      if (cancelled || !el.current || map.current) return;
      const Lf =
        (mod as unknown as { default?: typeof Leaflet }).default ?? (mod as typeof Leaflet);
      L.current = Lf;
      const m = Lf.map(el.current, { zoomControl: false, attributionControl: true });
      Lf.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
        maxZoom: 19,
        attribution:
          '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
      }).addTo(m);
      m.setView(product.centre, 13);
      routeLayer.current = Lf.layerGroup().addTo(m);
      meLayer.current = Lf.layerGroup().addTo(m);
      m.on("dragstart", () => setFollow(false));
      const ro = new ResizeObserver(() => m.invalidateSize());
      ro.observe(el.current);
      m.once("unload", () => ro.disconnect());
      map.current = m;
      setReady(true);
    });
    return () => {
      cancelled = true;
      map.current?.remove();
      map.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // The approved route, and only that.
  useEffect(() => {
    const Lf = L.current;
    const layer = routeLayer.current;
    const m = map.current;
    if (!ready || !Lf || !layer || !m || !g) return;
    layer.clearLayers();
    const light = product.route === "yellow";
    const base = { lineCap: "round", lineJoin: "round", interactive: false } as const;
    const nearby = !!origin && metres(origin.at, g.line[0]) < SHOW_ORIGIN_M;
    if (leadIn && nearby && !started) {
      Lf.polyline(leadIn.line, { ...base, color: "#fff", weight: 9, opacity: 0.9 }).addTo(layer);
      Lf.polyline(leadIn.line, {
        ...base,
        color: "#64748b",
        weight: 5,
        dashArray: leadIn.traced ? undefined : "6 10",
      }).addTo(layer);
    }
    Lf.polyline(g.line, {
      ...base,
      color: light ? "#111827" : "#fff",
      weight: 11,
      opacity: 0.95,
    }).addTo(layer);
    Lf.polyline(g.line, { ...base, color: signed.colour, weight: 7 }).addTo(layer);
    if (g.estate.length) {
      Lf.polyline(g.estate, { ...base, color: signed.colour, weight: 5, dashArray: "2 10" }).addTo(
        layer,
      );
    }
    (product.polygons ?? []).forEach((ring) =>
      Lf.polygon(ring, {
        color: product.colour,
        weight: 2,
        fillColor: product.colour,
        fillOpacity: 0.35,
        interactive: false,
      }).addTo(layer),
    );
    const pin = (at: LatLng, label: string, cls: string) =>
      Lf.marker(at, {
        interactive: false,
        keyboard: false,
        icon: Lf.divIcon({
          className: `rt-pin ${cls}`,
          html: `<span>${label}</span>`,
          iconSize: [0, 0],
        }),
      }).addTo(layer);
    pin(g.line[0], "Route starts", "rt-start");
    if (g.join) pin(g.join, `${signed.name} starts`, "rt-join");
    pin(fullLine(g).at(-1) ?? product.centre, product.code ?? "P", "rt-end");
    if (!started) {
      const pts = fullLine(g);
      if (nearby) pts.push(origin!.at, ...(leadIn?.line ?? []));
      m.fitBounds(Lf.latLngBounds(pts), { padding: [40, 40] });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, g, origin, leadIn, started]);

  // The driver, and a dashed line back to the route when they've left it.
  useEffect(() => {
    const Lf = L.current;
    const layer = meLayer.current;
    const m = map.current;
    if (!ready || !Lf || !layer || !m) return;
    layer.clearLayers();
    if (!pos) {
      if (origin)
        Lf.marker(origin.at, {
          interactive: false,
          keyboard: false,
          icon: Lf.divIcon({
            className: "rt-pin rt-me",
            html: `<span>${origin.source === "gps" ? "You" : "Home"}</span>`,
            iconSize: [0, 0],
          }),
        }).addTo(layer);
      return;
    }
    if (pos.accuracy > 25) {
      Lf.circle(pos.at, {
        radius: pos.accuracy,
        color: "#2563eb",
        weight: 1,
        fillOpacity: 0.08,
        interactive: false,
      }).addTo(layer);
    }
    if (fix && (offRoute || away)) {
      Lf.polyline([pos.at, fix.point], {
        color: "#dc2626",
        weight: 3,
        dashArray: "4 8",
        interactive: false,
      }).addTo(layer);
    }
    Lf.circleMarker(pos.at, {
      radius: 9,
      color: "#fff",
      weight: 3,
      fillColor: "#2563eb",
      fillOpacity: 1,
      interactive: false,
    }).addTo(layer);
    if (follow) {
      const target = onRoute ? fix!.point : pos.at;
      // A jump off screen (GPS coming back after a tunnel, say): go straight there. Leaflet
      // ignores a move while a zoom animation is running, so stop that first.
      if (m.getZoom() < 15 || !m.getBounds().contains(target)) {
        m.stop();
        m.setView(target, Math.max(m.getZoom(), 16), { animate: false });
      } else m.panTo(target, { animate: true });
    }
  }, [ready, pos, fix, offRoute, away, follow, onRoute, origin]);

  const recentre = () => {
    setFollow(true);
    if (pos) map.current?.setView(pos.at, 16, { animate: true });
  };

  /* ---------- render ---------- */
  const heading = (() => {
    if (all === undefined) return { icon: Navigation, big: "Loading route…", small: "" };
    if (!g) return { icon: TriangleAlert, big: "No route for this car park yet", small: "" };
    if (!started)
      return {
        icon: ICONS[g.steps[0].icon],
        big: "Your event route",
        small: origin
          ? `From ${origin.label} · ${road(variant)} to ${productLabel(product)}`
          : `${VARIANT_LABEL[variant]} to ${productLabel(product)}`,
      };
    if (gps === "denied")
      return {
        icon: TriangleAlert,
        big: "Location is off",
        small: "Allow location for this site to see your next turn. The route is still on the map.",
      };
    if (gps === "unavailable")
      return {
        icon: TriangleAlert,
        big: "Can't find your location",
        small: "Follow the route on the map and the event signs.",
      };
    if (!pos) return { icon: Navigation, big: "Finding your location…", small: "" };
    if (away)
      return {
        icon: Navigation,
        big: `${formatDistance(fix!.off)} to your route`,
        small: `Make your way to the start of the route (${g.steps[0].text.replace(/^Follow /, "")}). Guidance starts when you join it.`,
      };
    if (offRoute)
      return {
        icon: TriangleAlert,
        big: "You've left the event route",
        small: `Head back to the highlighted route, ${formatDistance(fix!.off)} away. Don't follow other apps through closed roads.`,
      };
    if (arrived) return { icon: Flag, big: "You've arrived", small: arrivedText(product) };
    return {
      icon: ICONS[next!.step.icon],
      big: formatDistance(toNext),
      small: stepText(next!.step, product),
    };
  })();
  const HeadIcon = heading.icon;
  const alert = started && (offRoute || gps === "denied" || gps === "unavailable");

  return (
    <div className="fixed inset-0 flex flex-col bg-black text-white">
      {/* Next instruction */}
      <div
        className={`shrink-0 px-4 pt-3 pb-4 ${alert ? "bg-red-700" : "bg-black"}`}
        style={{ borderBottom: `6px solid ${alert ? "#991b1b" : signed.colour}` }}
      >
        <div className="flex items-center justify-between gap-3 mb-3">
          <Link
            to={search.ref ? "/manage" : "/"}
            search={search.ref ? { ref: search.ref } : undefined}
            className="flex items-center gap-1 text-sm text-white/70 hover:text-white -ml-1"
          >
            <ChevronLeft className="size-4" /> {search.ref ? "Booking" : "Home"}
          </Link>
          <Wordmark small />
        </div>
        <div className="flex items-start gap-4" aria-live="polite">
          <div className="grid place-items-center size-16 shrink-0 rounded-2xl bg-white/10">
            <HeadIcon className="size-10" strokeWidth={2.5} />
          </div>
          <div className="min-w-0">
            <p className="text-3xl font-bold leading-tight tabular-nums">{heading.big}</p>
            {heading.small && (
              <p className="mt-1 text-lg leading-snug text-white/90">{heading.small}</p>
            )}
          </div>
        </div>
      </div>

      {/* Map */}
      <div className="relative flex-1 min-h-0 bg-[#eef2f6]">
        <div
          ref={el}
          className="absolute inset-0"
          role="application"
          aria-label={`Map of your route to ${productLabel(product)}`}
        />
        {started && !follow && (
          <button
            type="button"
            onClick={recentre}
            className="absolute right-3 bottom-3 z-[500] flex items-center gap-2 h-11 px-4 rounded-full bg-white text-black font-semibold shadow-lg"
          >
            <LocateFixed className="size-5" /> Re-centre
          </button>
        )}
      </div>

      {/* Controls */}
      <div className="shrink-0 bg-white text-foreground rounded-t-2xl -mt-3 relative z-[600] px-4 pt-4 pb-[max(1rem,env(safe-area-inset-bottom))] max-h-[55dvh] overflow-y-auto">
        <div className="flex items-center gap-3">
          <div className="min-w-0 flex-1">
            <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground truncate">
              {productLabel(product)}
            </p>
            <p className="font-bold tabular-nums">
              {g ? `${formatDistance(remaining)} to go` : ""}
              <span className="font-normal text-muted-foreground" style={{ color: signed.colour }}>
                {" "}
                · {signed.name}
              </span>
            </p>
          </div>
          <button
            type="button"
            onClick={() => setVoice((v) => !v)}
            aria-pressed={voice}
            aria-label={voice ? "Turn voice off" : "Turn voice on"}
            className="grid place-items-center size-11 rounded-full border border-border"
          >
            {voice ? <Volume2 className="size-5" /> : <VolumeX className="size-5" />}
          </button>
          {!started ? (
            <button
              type="button"
              onClick={start}
              disabled={!g}
              className="h-11 px-5 rounded-full bg-black text-white font-semibold disabled:opacity-40"
            >
              Start
            </button>
          ) : (
            <button
              type="button"
              onClick={() => {
                setStarted(false);
                setPos(null);
                setGps("off");
              }}
              className="h-11 px-5 rounded-full border border-border font-semibold"
            >
              Stop
            </button>
          )}
        </div>

        {!started && (
          <p className="mt-3 text-sm text-muted-foreground leading-relaxed">
            Set this up before you drive and put your phone in a holder. Road signs, police and
            stewards on the day always come first.
          </p>
        )}

        {!started && g && (
          <div className="mt-3 rounded-lg bg-surface border border-border px-3 py-2.5 text-sm leading-snug">
            {origin && (
              <p>
                {metres(origin.at, g.line[0]) < 500
                  ? `You're at the start of the route.`
                  : `Grey: ${leadIn?.traced ? "about " + formatDistance(leadIn.metres) : "your usual roads"} from ${origin.source === "gps" ? "you" : origin.label} to the start of the event route. Then follow the ${signed.name.toLowerCase()} from the green pin.`}
              </p>
            )}
            {origin?.source !== "gps" &&
              (locAsk === "asking" ? (
                <p className="text-muted-foreground mt-1">Finding your location…</p>
              ) : locAsk === "insecure" ? (
                <p className="text-muted-foreground mt-1">
                  {origin ? "Using the postcode from your booking. " : ""}
                  Location only works on a secure (https) address, so it can&apos;t be used here.
                </p>
              ) : locAsk === "denied" ? (
                <p className="text-muted-foreground mt-1">
                  {origin ? "Using the postcode from your booking. " : ""}
                  Location is off for this site. To start from where you are, allow location in your
                  browser settings, then reload.
                </p>
              ) : (
                <div className="flex items-center justify-between gap-3 mt-1">
                  <p className="text-muted-foreground">
                    {locAsk === "unavailable"
                      ? "We couldn't find your location."
                      : locAsk === "prompt"
                        ? "Allow location to start from where you are now."
                        : origin
                          ? "Using the postcode from your booking."
                          : "Start from where you are now."}
                  </p>
                  <button
                    type="button"
                    onClick={() => askLocation(true)}
                    className="shrink-0 flex items-center gap-1.5 h-9 px-3 rounded-full border border-border font-semibold"
                  >
                    <LocateFixed className="size-4" /> Use my location
                  </button>
                </div>
              ))}
          </div>
        )}

        <div className="mt-3 grid grid-cols-1 sm:grid-cols-2 gap-2">
          <label className="block">
            <span className="sr-only">Where are you coming from?</span>
            <select
              value={variant}
              onChange={(e) => {
                setPicked(true);
                navigate({
                  search: (s) => ({ ...s, from: e.target.value as RouteVariant }),
                  replace: true,
                });
              }}
              className="w-full h-11 rounded-lg border border-border bg-surface px-3 text-sm font-medium"
            >
              {variants.map((v) => (
                <option key={v} value={v}>
                  {VARIANT_LABEL[v]}
                </option>
              ))}
            </select>
          </label>
          {g && (
            <a
              href={googleMapsUrl(
                g,
                product,
                origin?.source === "postcode" ? origin.label : undefined,
              )}
              target="_blank"
              rel="noopener noreferrer"
              className="h-11 rounded-lg border border-border flex items-center justify-center gap-2 text-sm font-semibold"
            >
              Open in Google Maps <ExternalLink className="size-4" />
            </a>
          )}
        </div>

        {g && (
          <div className="mt-3 border-t border-border pt-2">
            <button
              type="button"
              onClick={() => setShowSteps((v) => !v)}
              aria-expanded={showSteps}
              className="w-full flex items-center justify-between py-2 text-sm font-semibold"
            >
              All directions ({g.steps.length})
              <ChevronDown
                className={`size-4 transition-transform ${showSteps ? "rotate-180" : ""}`}
              />
            </button>
            {showSteps && (
              <ol className="pb-2">
                {g.steps.map((s, i) => {
                  const Icon = ICONS[s.icon];
                  const done = onRoute && s.at <= at + 8;
                  return (
                    <li
                      key={`${s.at}-${i}`}
                      className={`flex items-start gap-3 py-2 border-b border-border last:border-0 ${done ? "opacity-40" : ""}`}
                    >
                      <Icon className="size-5 mt-0.5 shrink-0" />
                      <span className="flex-1 text-sm leading-snug">{stepText(s, product)}</span>
                      <span className="text-xs text-muted-foreground tabular-nums whitespace-nowrap">
                        {i === 0 ? "Start" : formatDistance(s.at - g.steps[i - 1].at)}
                      </span>
                    </li>
                  );
                })}
              </ol>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

const lower = (s: string) => s.charAt(0).toLowerCase() + s.slice(1);
