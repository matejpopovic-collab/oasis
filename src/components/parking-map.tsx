/**
 * Interactive parking map (Leaflet). Shows every bookable car park:
 * the on-site Knebworth car parks (Red and Green zones) and the Stevenage Blue / Purple / Pink Zone car parks
 * drawn on the EP team ArcGIS map. Click a car park to select it.
 */
import { useEffect, useRef, useState } from "react";
import type * as Leaflet from "leaflet";
import "leaflet/dist/leaflet.css";
import {
  Expand,
  Shrink,
  Layers,
  Check,
  Footprints,
  ShieldCheck,
  Lock,
  Minus,
  Plus,
  ShoppingCart,
  ChevronRight,
  X,
} from "lucide-react";
import { VENUE, type Origin } from "@/lib/geo";
import onsiteRoutesJson from "@/lib/onsite-routes.json";
import type { StevenageZoneId } from "@/lib/stevenage-car-parks";
import {
  areas,
  routes as travelRoutes,
  formatPrice,
  availableOn,
  recommendedZones,
  westSide,
  parkingProducts,
  onsiteContext,
  zoneOutlines,
  zoneIds,
  type AreaId,
  type DirectionId,
  type ParkingProduct,
  productLabel,
  codeNumber,
} from "@/lib/tickets-data";
import { ParkCode } from "@/components/park-code";
import { ArrivalSlotPicker } from "@/components/arrival-slot-picker";
import type { SlotId } from "@/lib/arrival-slots";

type Props = {
  selectedId: string | null;
  /** Area to emphasise (the recommended zone, or the selected car park's area). */
  focusArea: AreaId | null;
  direction: DirectionId | null;
  origin: Origin | null;
  blueBadge: boolean;
  /** Chosen show night: car parks not on sale that night are faded. */
  fixtureId?: string | null;
  onSelect: (productId: string) => void;
  /** Vehicles booked for the selected car park (full screen panel shows a stepper). */
  qty?: number;
  onQty?: (qty: number) => void;
  maxQty?: number;
  /** "Add to cart" from full screen: adds the selection without leaving the map. */
  onAddToCart?: () => void;
  /** What's in the cart (one car park per booking), to swap Add to cart for the next step. */
  cart?: { productId: string; qty: number; slot?: SlotId | null } | null;
  /** Arrival time slot, picked in the full screen panel before adding to the cart. */
  slot?: SlotId | null;
  onSlot?: (slot: SlotId) => void;
  /** After adding: go to checkout, or to the step still missing. Called after full screen closes. */
  onNext?: () => void;
  /** Label for that button, e.g. "Continue to checkout" or "Next: pick a show date". */
  nextLabel?: string;
  /** Shown at the top of the full screen panel: the night and direction questions. */
  trip?: React.ReactNode;
  className?: string;
};

type LatLng = [number, number];

type ZoneId = StevenageZoneId;
type RouteVariant = DirectionId | "west-south";

/**
 * Approach routes traced along real roads by scripts/build-approach-routes.py
 * (src/lib/approach-routes.json, loaded with the map). For every direction there is
 * a line to every Stevenage car park; "hubs" are the car parks the line ends at
 * before one is chosen.
 */
type RoutesData = {
  hubs: Record<ZoneId, string>;
  variants: Record<
    RouteVariant,
    { label: string; start: LatLng; routes: Record<string, LatLng[]> }
  >;
};

/**
 * The drive into each on-site car park for each arrival direction, traced by
 * scripts/build-onsite-routes.py. "road" follows public roads; "join" is where the car park's
 * signed route begins (null if the line starts on it); "estate" is the gate-to-car-park
 * stretch off the road network.
 */
type OnsiteRoute = { road: LatLng[]; estate: LatLng[]; join: LatLng | null };
const onsiteRoutes = onsiteRoutesJson as unknown as Record<
  string,
  Record<DirectionId, OnsiteRoute>
>;

function onsiteRouteFor(p: ParkingProduct, d: DirectionId | null): OnsiteRoute | null {
  return onsiteRoutes[p.id]?.[d ?? "north"] ?? null;
}

const DIRECTION_LABEL: Record<DirectionId, string> = {
  north: "From the North",
  south: "From the South",
  east: "From the East",
  west: "From the West",
};

/** West drivers south of Knebworth (Harpenden...) come round the south side. */
const variantFor = (d: DirectionId, originLat?: number | null): RouteVariant =>
  d === "west" && westSide(originLat) === "south" ? "west-south" : d;

const LABEL_ZOOM = 15;

export function ParkingMap({
  selectedId,
  focusArea,
  direction,
  origin,
  blueBadge,
  fixtureId = null,
  onSelect,
  qty = 1,
  onQty,
  maxQty = 4,
  onAddToCart,
  cart = null,
  slot = null,
  onSlot,
  onNext,
  nextLabel = "Continue to checkout",
  trip,
  className = "",
}: Props) {
  const el = useRef<HTMLDivElement>(null);
  const L = useRef<typeof Leaflet | null>(null);
  const map = useRef<Leaflet.Map | null>(null);
  const shapes = useRef(new Map<string, Leaflet.Path[]>());
  const zoneShapes = useRef(new Map<string, Leaflet.Polygon>());
  const approachLayer = useRef<Leaflet.LayerGroup | null>(null);
  const originLayer = useRef<Leaflet.LayerGroup | null>(null);
  const tiles = useRef<{ map: Leaflet.TileLayer; sat: Leaflet.TileLayer } | null>(null);
  const pickedOnMap = useRef<string | null>(null);
  const onSelectRef = useRef(onSelect);
  onSelectRef.current = onSelect;

  const [ready, setReady] = useState(false);
  const [routes, setRoutes] = useState<RoutesData | null>(null);
  const [expanded, setExpanded] = useState(false);
  /**
   * Full screen only: the zone being browsed in the side panel ("all" shows every car park).
   * It overrides focusArea for highlighting and framing while the map is full screen.
   */
  const [browse, setBrowse] = useState<AreaId | "all" | null>(null);
  const highlight: AreaId | null =
    expanded && browse ? (browse === "all" ? null : browse) : focusArea;
  const [satellite, setSatellite] = useState(false);
  /** Bumped when the map goes from hidden (phones) to visible, so the camera re-frames. */
  const [shownTick, setShownTick] = useState(0);
  /** Phones: full screen puts the car park list in a bottom sheet instead of a side panel. */
  const phone = useMediaQuery("(max-width: 767.98px)");
  /** Touch screens: one finger scrolls the page past the inline map; two fingers move it. */
  const touch = useMediaQuery("(pointer: coarse)");
  /** Height of the phone bottom sheet in full screen; the map sits above it. */
  const [sheetH, setSheetH] = useState(0);
  const [twoFingerHint, setTwoFingerHint] = useState(false);

  /* ---------- create the map once (client only) ---------- */
  useEffect(() => {
    let cancelled = false;
    import("@/lib/approach-routes.json").then((m) => {
      if (!cancelled) setRoutes(m.default as unknown as RoutesData);
    });
    import("leaflet").then((mod) => {
      if (cancelled || !el.current || map.current) return;
      const Lf =
        (mod as unknown as { default?: typeof Leaflet }).default ?? (mod as typeof Leaflet);
      L.current = Lf;

      const m = Lf.map(el.current, {
        zoomControl: false,
        scrollWheelZoom: false,
        attributionControl: true,
      });
      Lf.control.zoom({ position: "topright" }).addTo(m);
      map.current = m;

      // Keep Leaflet's size in step with the container: it starts hidden on phones.
      let wasHidden = el.current.clientWidth === 0;
      const ro = new ResizeObserver(() => {
        const hidden = !el.current || el.current.clientWidth === 0;
        if (!hidden) m.invalidateSize();
        if (wasHidden && !hidden) setShownTick((t) => t + 1);
        wasHidden = hidden;
      });
      ro.observe(el.current);
      m.once("unload", () => ro.disconnect());

      const mapTiles = Lf.tileLayer(
        // OpenStreetMap's own tiles are fine for testing; switch to a paid tile provider
        // (MapTiler, Stadia, Mapbox…) before launch traffic hits the site.
        "https://tile.openstreetmap.org/{z}/{x}/{y}.png",
        {
          maxZoom: 19,
          attribution:
            '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
        },
      );
      const satTiles = Lf.tileLayer(
        "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}",
        { maxZoom: 19, attribution: "Imagery &copy; Esri, Maxar, Earthstar Geographics" },
      );
      mapTiles.addTo(m);
      tiles.current = { map: mapTiles, sat: satTiles };

      // Scroll-zoom only once the user has clicked into the map, so the page still scrolls.
      m.on("click", () => m.scrollWheelZoom.enable());
      m.on("mouseout", () => m.scrollWheelZoom.disable());

      // Zone outlines
      (Object.keys(zoneOutlines) as (keyof typeof zoneOutlines)[]).forEach((z) => {
        const poly = Lf.polygon(zoneOutlines[z], {
          color: areas[z].colour,
          weight: 2,
          dashArray: "6 6",
          fillColor: areas[z].colour,
          fillOpacity: 0.06,
          interactive: false,
        }).addTo(m);
        zoneShapes.current.set(z, poly);
        const top = zoneOutlines[z].reduce((a, b) => (b[0] > a[0] ? b : a));
        Lf.marker(top, {
          interactive: false,
          icon: Lf.divIcon({
            className: "pm-zone-label",
            html: `<span style="background:${areas[z].colour}">${areas[z].name}</span>`,
            iconSize: [0, 0],
          }),
        }).addTo(m);
      });

      // On-site areas that aren't bookable: event site, campsite, campsite parking.
      const labels = Lf.layerGroup();
      onsiteContext.forEach((c) => {
        // Event site and campsite are drawn as boundaries; campsite parking
        // as grey "not bookable" areas.
        const site = c.kind === "event-site" || c.kind === "campsite";
        c.polygons.forEach((ring) => {
          const poly = Lf.polygon(ring, {
            color: site ? "#111827" : "#6b7280",
            weight: site ? 2 : 1,
            dashArray: site ? "8 6" : undefined,
            fillColor: site ? "#111827" : "#9ca3af",
            fillOpacity: site ? 0.04 : 0.35,
            interactive: !site,
          }).addTo(m);
          if (!site)
            poly.bindTooltip(`<strong>${c.name}</strong><br/><span>Not bookable here</span>`, {
              sticky: true,
              className: "pm-tip",
              direction: "top",
            });
        });
        if (c.kind !== "event-site")
          labels.addLayer(
            Lf.tooltip({
              permanent: true,
              direction: "center",
              className: "pm-label",
              interactive: false,
            })
              .setLatLng(c.centre)
              .setContent(c.name),
          );
      });

      // Venue
      Lf.marker([VENUE.lat, VENUE.lng], {
        interactive: false,
        icon: Lf.divIcon({
          className: "pm-venue",
          html: "<span>★ Knebworth Park arena</span>",
          iconSize: [0, 0],
        }),
      }).addTo(m);

      // Car parks
      parkingProducts.forEach((p) => {
        // Drawn as part of another car park (Campervan Field inside White): reuse its shapes.
        if (p.sharesOutlineWith) {
          shapes.current.set(p.id, shapes.current.get(p.sharesOutlineWith) ?? []);
          return;
        }
        const layers: Leaflet.Path[] = [];
        const tip = tooltipHtml(p);
        if (p.polygons?.length) {
          p.polygons.forEach((ring) => {
            const poly = Lf.polygon(ring, {
              color: p.colour,
              weight: 1.5,
              fillColor: p.colour,
              fillOpacity: 0.5,
            });
            poly.bindTooltip(tip, { sticky: true, className: "pm-tip", direction: "top" });
            layers.push(poly);
          });
        } else {
          const dot = Lf.circleMarker(p.centre, {
            radius: 13,
            color: "#fff",
            weight: 3,
            fillColor: p.colour,
            fillOpacity: 1,
            className: "pm-dot",
          });
          dot.bindTooltip(tip, { className: "pm-tip", direction: "top", offset: [0, -8] });
          layers.push(dot);
        }
        layers.forEach((l) => {
          l.on("click", (e: Leaflet.LeafletMouseEvent) => {
            Lf.DomEvent.stopPropagation(e);
            pickedOnMap.current = p.id;
            // Keep the side panel's list showing this car park, so it can be scrolled to.
            setBrowse((b) => (b && b !== "all" && b !== p.area ? p.area : b));
            onSelectRef.current(p.id);
          });
          l.addTo(m);
        });
        shapes.current.set(p.id, layers);
        labels.addLayer(
          Lf.tooltip({
            permanent: true,
            direction: "center",
            className: "pm-label",
            interactive: false,
          })
            .setLatLng(p.centre)
            .setContent(productLabel(p)),
        );
      });
      const toggleLabels = () => {
        if (m.getZoom() >= LABEL_ZOOM) labels.addTo(m);
        else labels.remove();
      };
      m.on("zoomend", toggleLabels);

      approachLayer.current = Lf.layerGroup().addTo(m);
      originLayer.current = Lf.layerGroup().addTo(m);

      m.fitBounds(allBounds(Lf), { padding: [24, 24] });
      toggleLabels();
      setReady(true);
    });
    return () => {
      cancelled = true;
      map.current?.remove();
      map.current = null;
      shapes.current.clear();
      zoneShapes.current.clear();
    };
  }, []);

  /* ---------- base layer ---------- */
  useEffect(() => {
    const m = map.current;
    const t = tiles.current;
    if (!ready || !m || !t) return;
    if (satellite) {
      t.map.remove();
      t.sat.addTo(m);
    } else {
      t.sat.remove();
      t.map.addTo(m);
    }
  }, [ready, satellite]);

  /* ---------- touch: let one finger scroll the page past the inline map ---------- */
  useEffect(() => {
    const m = map.current;
    const node = el.current;
    if (!ready || !m || !node) return;
    const inline = touch && !expanded;
    // Leaflet swaps its touch-action CSS with this: without dragging, one finger pans the page
    // and a two-finger pinch still zooms and moves the map.
    if (inline) m.dragging.disable();
    else m.dragging.enable();
    setTwoFingerHint(false);
    if (!inline) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const onTouch = (e: TouchEvent) => {
      clearTimeout(timer);
      if (e.touches.length !== 1) return setTwoFingerHint(false);
      const t = e.touches[0];
      const x0 = t.clientX;
      const y0 = t.clientY;
      const onMove = (ev: TouchEvent) => {
        const u = ev.touches[0];
        if (ev.touches.length === 1 && Math.hypot(u.clientX - x0, u.clientY - y0) > 12) {
          setTwoFingerHint(true);
          clearTimeout(timer);
          timer = setTimeout(() => setTwoFingerHint(false), 1600);
          node.removeEventListener("touchmove", onMove);
        }
      };
      node.addEventListener("touchmove", onMove, { passive: true });
      node.addEventListener("touchend", () => node.removeEventListener("touchmove", onMove), {
        once: true,
        passive: true,
      });
    };
    node.addEventListener("touchstart", onTouch, { passive: true });
    return () => {
      clearTimeout(timer);
      node.removeEventListener("touchstart", onTouch);
    };
  }, [ready, touch, expanded]);

  /* ---------- resize when expanded ---------- */
  useEffect(() => {
    if (!ready) return;
    const id = setTimeout(() => map.current?.invalidateSize(), 50);
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setExpanded(false);
    const root = document.documentElement;
    if (expanded) {
      // Open the panel on the selected car park's zone, else the zone being emphasised.
      const picked = selectedId ? parkingProducts.find((p) => p.id === selectedId) : undefined;
      setBrowse(picked?.area ?? focusArea ?? "all");
      window.addEventListener("keydown", onKey);
      // Lift the booking section above the sticky header and stop the page scrolling behind the map.
      root.classList.add("map-expanded");
      root.style.overflow = "hidden";
    }
    return () => {
      clearTimeout(id);
      window.removeEventListener("keydown", onKey);
      root.classList.remove("map-expanded");
      root.style.overflow = "";
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, expanded]);

  /* ---------- full screen: fly to the zone picked in the side panel ---------- */
  const flyToArea = (a: AreaId | "all") => {
    const Lf = L.current;
    const m = map.current;
    if (!Lf || !m) return;
    let b: Leaflet.LatLngBounds;
    if (a === "all") b = allBounds(Lf);
    else if (a === "onsite") {
      b = Lf.latLngBounds([[VENUE.lat, VENUE.lng]]);
      parkingProducts
        .filter((p) => p.area === "onsite")
        .forEach((p) => (p.polygons ?? [[p.centre]]).forEach((r) => b.extend(r)));
    } else b = Lf.latLngBounds(zoneOutlines[a]);
    m.flyToBounds(b, { padding: [40, 40], duration: 0.6 });
  };
  const pickZone = (a: AreaId | "all") => {
    setBrowse(a);
    flyToArea(a);
  };

  /* ---------- styling: focus, selection, blue badge ---------- */
  useEffect(() => {
    if (!ready) return;
    parkingProducts.forEach((p) => {
      if (p.sharesOutlineWith) return; // styled with the car park it sits in
      const selected =
        p.id === selectedId ||
        parkingProducts.some((s) => s.sharesOutlineWith === p.id && s.id === selectedId);
      const locked = (p.requiresBlueBadge && !blueBadge) || !availableOn(p, fixtureId);
      const dim = (highlight && p.area !== highlight && !selected) || locked;
      shapes.current.get(p.id)?.forEach((l) => {
        // On-site car parks without an outline yet are single dots, so keep them solid: a faded dot disappears into the parkland.
        const dot = !p.polygons;
        l.setStyle({
          color: selected ? "#0f172a" : dot ? "#fff" : p.colour,
          weight: selected ? (dot ? 4 : 3.5) : dot ? 3 : 1.5,
          fillColor: p.colour,
          fillOpacity: dot ? (selected ? 1 : dim ? 0.7 : 1) : selected ? 0.9 : dim ? 0.22 : 0.6,
          opacity: dim && !dot ? 0.5 : 1,
        });
        if (selected) l.bringToFront();
      });
    });
    zoneShapes.current.forEach((poly, z) => {
      poly.setStyle({
        fillOpacity: highlight === z ? 0.12 : 0.04,
        weight: highlight === z ? 2.5 : 1.5,
      });
    });
  }, [ready, selectedId, highlight, blueBadge, fixtureId]);

  /* ---------- approach routes ---------- */
  const routeZone: ZoneId | null = focusArea && focusArea !== "onsite" ? focusArea : null;
  const side = westSide(origin?.lat);

  /** The road route for a direction into a zone: to the chosen car park, or the zone's hub. */
  const routeFor = (d: DirectionId, zone: ZoneId): LatLng[] | null => {
    if (!routes) return null;
    const selected = selectedId ? parkingProducts.find((p) => p.id === selectedId) : undefined;
    const id = selected?.area === zone ? selected.id : routes.hubs[zone];
    return routes.variants[variantFor(d, origin?.lat)].routes[id] ?? null;
  };

  useEffect(() => {
    const Lf = L.current;
    const g = approachLayer.current;
    if (!ready || !Lf || !g || !routes) return;
    g.clearLayers();

    // An on-site car park is selected: highlight its own signed route instead of the zone approaches.
    const picked = selectedId ? parkingProducts.find((p) => p.id === selectedId) : undefined;
    const onsite = picked?.area === "onsite" ? onsiteRouteFor(picked, direction) : null;
    if (picked && onsite) {
      const r = travelRoutes[picked.route];
      const light = r.id === "yellow"; // a pale line needs a dark edge and dark dashes
      const base = { lineCap: "round", lineJoin: "round", interactive: false } as const;

      // Split the drive: getting to the start of the signed route (grey), then the route itself.
      const j = onsite.join
        ? onsite.road.findIndex((pt) => pt[0] === onsite.join![0] && pt[1] === onsite.join![1])
        : 0;
      const lead = j > 0 ? onsite.road.slice(0, j + 1) : [];
      const signed = j > 0 ? onsite.road.slice(j) : onsite.road;

      if (lead.length) {
        Lf.polyline(lead, { ...base, color: "#fff", weight: 9, opacity: 0.95 }).addTo(g);
        Lf.polyline(lead, { ...base, color: "#475569", weight: 5, opacity: 1 }).addTo(g);
        Lf.polyline(lead, {
          ...base,
          color: "#fff",
          weight: 2,
          dashArray: "6 14",
          className: "pm-flow",
        }).addTo(g);
      }
      Lf.polyline(signed, {
        ...base,
        color: light ? "#422006" : "#fff",
        weight: 11,
        opacity: 0.95,
      }).addTo(g);
      Lf.polyline(signed, { ...base, color: r.colour, weight: 7, opacity: 1 }).addTo(g);
      Lf.polyline(signed, {
        ...base,
        color: light ? "#422006" : "#fff",
        weight: 2.5,
        dashArray: "6 14",
        className: "pm-flow",
      }).addTo(g);
      if (onsite.estate.length) {
        Lf.polyline(onsite.estate, { ...base, color: "#fff", weight: 7, opacity: 0.9 }).addTo(g);
        Lf.polyline(onsite.estate, { ...base, color: r.colour, weight: 4, dashArray: "2 9" }).addTo(
          g,
        );
      }
      const label = (at: LatLng, html: string, on: boolean) =>
        Lf.marker(at, {
          interactive: false,
          zIndexOffset: 1000,
          icon: Lf.divIcon({
            className: `pm-approach${on ? " is-on" : ""}`,
            html: `<span>${html}</span>`,
            iconSize: [0, 0],
          }),
        }).addTo(g);
      if (lead.length && direction) {
        label(lead[0], `▶ ${DIRECTION_LABEL[direction]}`, false);
        label(signed[0], `${r.name} starts here`, true);
      } else {
        label(signed[0], `▶ ${r.name}`, true);
      }
      shapes.current.get(picked.id)?.forEach((l) => l.bringToFront());
      return;
    }

    (["north", "south", "east", "west"] as DirectionId[]).forEach((d) => {
      const on = direction === d;
      if (direction && !on) return; // once a direction is chosen, show only that one
      const variant = routes.variants[variantFor(d, on ? origin?.lat : null)];

      if (!direction) {
        // Before a direction is picked: a faint hint of each approach.
        const line = routeFor(d, recommendedZones(d)[0]);
        if (line)
          Lf.polyline(line, {
            color: "#0f172a",
            weight: 2,
            dashArray: "2 7",
            lineCap: "round",
            opacity: 0.35,
            interactive: false,
          }).addTo(g);
      } else {
        const main = routeZone ?? recommendedZones(d, origin?.lat)[0];
        const others = recommendedZones(d, origin?.lat).filter((z) => z !== main);

        // The other zones: faint alternatives underneath.
        others.forEach((other) => {
          const alt = routeFor(d, other);
          if (alt)
            Lf.polyline(alt, {
              color: areas[other].colour,
              weight: 3,
              dashArray: "4 8",
              lineCap: "round",
              opacity: 0.45,
              interactive: false,
            }).addTo(g);
        });

        const line = routeFor(d, main);
        if (line) {
          const colour = areas[main].colour;
          // White casing + coloured line + flowing white dashes, readable on map and satellite.
          const base = { lineCap: "round", lineJoin: "round", interactive: false } as const;
          Lf.polyline(line, { ...base, color: "#fff", weight: 10, opacity: 0.95 }).addTo(g);
          Lf.polyline(line, { ...base, color: colour, weight: 6, opacity: 1 }).addTo(g);
          Lf.polyline(line, {
            ...base,
            color: "#fff",
            weight: 2.5,
            dashArray: "6 14",
            className: "pm-flow",
          }).addTo(g);
          Lf.marker(line[line.length - 1], {
            interactive: false,
            icon: Lf.divIcon({
              className: "pm-route-end",
              html: `<span style="background:${colour}"></span>`,
              iconSize: [0, 0],
            }),
          }).addTo(g);
        }
      }

      Lf.marker(variant.start, {
        interactive: false,
        zIndexOffset: 1000,
        icon: Lf.divIcon({
          className: `pm-approach${on ? " is-on" : ""}`,
          html: `<span>${on ? "▶ " : ""}${variant.label}</span>`,
          iconSize: [0, 0],
        }),
      }).addTo(g);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, routes, direction, routeZone, selectedId, side]);

  /* ---------- the customer's own location ---------- */
  useEffect(() => {
    const Lf = L.current;
    const g = originLayer.current;
    if (!ready || !Lf || !g) return;
    g.clearLayers();
    if (origin && origin.miles < 15) {
      Lf.circleMarker([origin.lat, origin.lng], {
        radius: 7,
        color: "#fff",
        weight: 3,
        fillColor: "#2563eb",
        fillOpacity: 1,
      })
        .bindTooltip("You", { permanent: true, direction: "right", className: "pm-label" })
        .addTo(g);
    }
  }, [ready, origin]);

  /* ---------- camera ---------- */
  const lastDirection = useRef<string | null>(null);
  useEffect(() => {
    const Lf = L.current;
    const m = map.current;
    if (!ready || !Lf || !m) return;
    if (!el.current || el.current.clientWidth === 0) return; // hidden: frame once it's shown
    // Re-frame when the direction changes, or a west driver turns out to be on the other side.
    const key = direction && routes ? `${direction}-${direction === "west" ? side : ""}` : null;
    const directionChanged = key !== null && key !== lastDirection.current;
    if (key) lastDirection.current = key;

    // A new direction: show the whole journey, from where they join to the zone / car park.
    if (direction && directionChanged && routeZone) {
      const line = routeFor(direction, routeZone);
      if (line) {
        const b = Lf.latLngBounds(line).extend(Lf.latLngBounds(zoneOutlines[routeZone]));
        m.flyToBounds(b, { padding: [40, 40], duration: 0.7 });
        return;
      }
    }

    // Where a car park sits on the map, as bounds.
    const shapeBounds = (id: string) => {
      const layers = shapes.current.get(id);
      if (!layers?.length) return null;
      const b = Lf.latLngBounds([]);
      layers.forEach((l) =>
        b.extend(
          "getBounds" in l
            ? (l as Leaflet.Polygon).getBounds()
            : (l as Leaflet.CircleMarker).getLatLng(),
        ),
      );
      return b.isValid() ? b : null;
    };
    /**
     * Don't drag the customer out of a view that already works. Re-framing is skipped when the
     * car park is comfortably on screen AND the new frame would be further out than where they
     * are now — so picking a car park never zooms out just to reveal the approach road. Flying
     * closer is still allowed, and a car park off screen is always brought into view.
     */
    const settleFor = (id: string, target: Leaflet.LatLngBounds, padding: Leaflet.Point) => {
      if (pickedOnMap.current === id) return true; // they clicked it: they're already looking
      const own = shapeBounds(id);
      if (!own || !m.getBounds().pad(-0.08).contains(own)) return false;
      return m.getBoundsZoom(target, false, padding) < m.getZoom();
    };

    // On-site car park: frame its whole route so the highlighted road is visible.
    const picked = selectedId ? parkingProducts.find((p) => p.id === selectedId) : undefined;
    const onsite = picked?.area === "onsite" ? onsiteRouteFor(picked, direction) : null;
    if (picked && onsite) {
      // The car park sits at the end of the route and is easily hidden under the legend at the
      // map's edge, so the frame carries extra bottom padding.
      const b = Lf.latLngBounds([...onsite.road, ...onsite.estate]);
      if (settleFor(picked.id, b, Lf.point(40, 70))) return;
      m.flyToBounds(b, {
        paddingTopLeft: [40, 60],
        paddingBottomRight: [40, 70],
        maxZoom: 15,
        duration: 0.6,
      });
      return;
    }

    if (selectedId) {
      const own = shapeBounds(selectedId);
      if (!own) return;
      const b = own.pad(0.6);
      if (settleFor(selectedId, b, Lf.point(0, 0))) return;
      m.flyToBounds(b, { maxZoom: 16, duration: 0.6 });
    } else if (focusArea && focusArea !== "onsite") {
      const b = Lf.latLngBounds(zoneOutlines[focusArea]).extend([VENUE.lat, VENUE.lng]);
      const line = direction ? routeFor(direction, focusArea) : null;
      if (line) b.extend(Lf.latLngBounds(line));
      m.flyToBounds(b, { padding: [30, 30], duration: 0.6 });
    } else {
      m.flyToBounds(allBounds(Lf), { padding: [24, 24], duration: 0.6 });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, routes, selectedId, focusArea, direction, side, shownTick]);

  // Reset the "picked on map" flag after each selection change so list picks fly again.
  useEffect(() => {
    if (pickedOnMap.current && pickedOnMap.current !== selectedId) pickedOnMap.current = null;
  }, [selectedId]);

  return (
    <div
      className={
        expanded
          ? "fixed inset-0 md:inset-6 z-[60] md:rounded-2xl overflow-hidden shadow-2xl bg-white"
          : `relative rounded-xl overflow-hidden border border-border bg-[#eef2f6] ${className}`
      }
    >
      {expanded && (
        <div className="fixed inset-0 -z-10 bg-black/50" onClick={() => setExpanded(false)} />
      )}
      {/* Sized by a wrapper: Leaflet adds its own classes to the inner div, so its className must not change. */}
      <div
        className={`absolute z-0 ${expanded ? "inset-x-0 top-0 bottom-0 md:right-[22rem]" : "inset-0"}`}
        style={expanded && phone && sheetH ? { bottom: sheetH } : undefined}
      >
        <div
          ref={el}
          className="absolute inset-0"
          role="application"
          aria-label="Map of every car park. Click one to select it."
        />
      </div>
      {twoFingerHint && (
        <div
          aria-hidden
          className="pointer-events-none absolute inset-0 z-[700] grid place-items-center bg-black/45 p-6 text-center text-sm font-semibold text-white animate-in fade-in duration-150 motion-reduce:animate-none"
        >
          Use two fingers to move the map, or tap Open full map
        </div>
      )}
      {!ready && (
        <div className="absolute inset-0 grid place-items-center text-sm text-muted-foreground">
          Loading map…
        </div>
      )}
      <div className="absolute left-3 top-3 z-[500] flex gap-2">
        {/* The main way to browse and pick a car park, so it gets the primary style; Satellite stays secondary. */}
        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          className={
            expanded
              ? "inline-flex items-center gap-1.5 rounded-lg bg-white border border-black/15 shadow-md px-3 py-2 text-sm font-bold cursor-pointer hover:bg-surface"
              : "inline-flex items-center gap-2 rounded-lg bg-primary text-primary-foreground shadow-lg ring-2 ring-white px-3.5 py-2 text-sm font-bold cursor-pointer hover:brightness-110 active:scale-[0.98] transition"
          }
        >
          {expanded ? <Shrink className="size-4" /> : <Expand className="size-4" />}
          {expanded ? "Exit full screen" : "Open full map"}
        </button>
        <button
          type="button"
          onClick={() => setSatellite((v) => !v)}
          aria-pressed={satellite}
          className="inline-flex items-center gap-1.5 self-center rounded-lg bg-white/95 border border-black/10 shadow-sm px-2.5 py-1.5 text-xs font-semibold cursor-pointer hover:bg-white"
        >
          <Layers className="size-3.5" />
          {satellite ? "Map" : "Satellite"}
        </button>
      </div>
      {expanded && (
        <BrowsePanel
          area={browse ?? "all"}
          onArea={pickZone}
          selectedId={selectedId}
          blueBadge={blueBadge}
          fixtureId={fixtureId}
          onSelect={(id) => onSelect(id)}
          onDone={() => setExpanded(false)}
          phone={phone}
          onHeight={setSheetH}
          qty={qty}
          onQty={onQty}
          maxQty={maxQty}
          onAddToCart={onAddToCart}
          cart={cart}
          slot={slot}
          onSlot={onSlot}
          trip={trip}
          nextLabel={nextLabel}
          onNext={
            onNext
              ? () => {
                  setExpanded(false);
                  onNext();
                }
              : undefined
          }
        />
      )}
      {/* Legend: hidden in full screen, where the panel's zone tabs carry the colours. */}
      <div
        className={`absolute left-3 bottom-3 z-[500] flex-wrap gap-x-3 gap-y-1 rounded-lg bg-white/95 border border-black/10 shadow-sm px-2.5 py-1.5 text-[11px] font-medium max-w-[calc(100%-1.5rem)] ${expanded ? "hidden" : "flex"}`}
      >
        {(["onsite", ...zoneIds] as AreaId[]).map((a) => (
          <span key={a} className="inline-flex items-center gap-1.5">
            <span
              className={`inline-block size-2.5 ${a === "onsite" ? "rounded-full" : "rounded-[3px]"}`}
              style={{ background: a === "onsite" ? "#dc2626" : areas[a].colour }}
            />
            {a === "onsite" ? "On-site (Red & Green)" : areas[a].name}
          </span>
        ))}
      </div>
    </div>
  );
}

/* ---------- full screen side panel: switch zones and pick a car park ---------- */

const BROWSE_TABS: (AreaId | "all")[] = ["all", "onsite", ...zoneIds];

function BrowsePanel({
  area,
  onArea,
  selectedId,
  blueBadge,
  fixtureId,
  onSelect,
  onDone,
  qty,
  onQty,
  maxQty,
  onAddToCart,
  cart,
  slot,
  onSlot,
  trip,
  onNext,
  nextLabel,
  phone,
  onHeight,
}: {
  trip?: React.ReactNode;
  phone: boolean;
  onHeight: (px: number) => void;
  cart: { productId: string; qty: number; slot?: SlotId | null } | null;
  slot: SlotId | null;
  onSlot?: (slot: SlotId) => void;
  onNext?: () => void;
  nextLabel: string;
  qty: number;
  onQty?: (qty: number) => void;
  maxQty: number;
  onAddToCart?: () => void;
  area: AreaId | "all";
  onArea: (a: AreaId | "all") => void;
  selectedId: string | null;
  blueBadge: boolean;
  fixtureId: string | null;
  onSelect: (id: string) => void;
  onDone: () => void;
}) {
  const isLocked = (p: ParkingProduct) =>
    (p.requiresBlueBadge && !blueBadge) || !availableOn(p, fixtureId);
  // Zone order, then bookable before locked, then by car park code B1, B2… (on-site keeps its own order).
  const list = parkingProducts
    .map((p, i) => ({ p, i }))
    .filter(({ p }) => area === "all" || p.area === area)
    .sort(
      (a, b) =>
        BROWSE_TABS.indexOf(a.p.area) - BROWSE_TABS.indexOf(b.p.area) ||
        Number(isLocked(a.p)) - Number(isLocked(b.p)) ||
        codeNumber(a.p) - codeNumber(b.p) ||
        a.i - b.i,
    )
    .map(({ p }) => p);
  const selected = selectedId ? parkingProducts.find((p) => p.id === selectedId) : undefined;
  const inCart =
    !!selected &&
    !!cart &&
    cart.productId === selected.id &&
    cart.qty === qty &&
    (!onSlot || cart.slot === slot);
  /** The arrival time is picked here too, so the cart is never short of one. */
  const needsSlot = !!onSlot && !slot;
  /** No show night yet: the CTA asks for one instead of sending the user back. */
  const needsDay = !!selected && !fixtureId;
  const tripEl = useRef<HTMLDivElement>(null);
  const [nudgeDay, setNudgeDay] = useState(false);
  useEffect(() => {
    if (!nudgeDay) return;
    const t = setTimeout(() => setNudgeDay(false), 1600);
    return () => clearTimeout(t);
  }, [nudgeDay]);
  const pointToDay = () => {
    const box = tripEl.current;
    if (!box) return;
    const smooth = !window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    box.scrollIntoView({ behavior: smooth ? "smooth" : "auto", block: "nearest" });
    box.querySelector<HTMLElement>("button:not([disabled])")?.focus({ preventScroll: true });
    setNudgeDay(true);
  };

  // Bring the selected car park into view in the list (e.g. after picking it on the map).
  const listEl = useRef<HTMLUListElement>(null);
  const rowEls = useRef(new Map<string, HTMLLIElement>());
  useEffect(() => {
    if (!selectedId) return;
    const ul = listEl.current;
    const li = rowEls.current.get(selectedId);
    if (!ul || !li) return;
    const above = li.getBoundingClientRect().top - ul.getBoundingClientRect().top;
    const below = li.getBoundingClientRect().bottom - ul.getBoundingClientRect().bottom;
    if (above >= 0 && below <= 0) return; // already visible
    const smooth = !window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    ul.scrollTo({
      top: ul.scrollTop + above - Math.max(0, (ul.clientHeight - li.offsetHeight) / 2),
      behavior: smooth ? "smooth" : "auto",
    });
  }, [selectedId, area]);
  const cartDiffers = !!cart && !inCart;
  const label = (a: AreaId | "all") =>
    a === "all" ? "All" : a === "onsite" ? "On-site" : areas[a].name.replace(" Zone", "");
  const colour = (a: AreaId | "all") =>
    a === "all" ? "#0f172a" : a === "onsite" ? "#dc2626" : areas[a].colour;
  const zoneInfo = area !== "all" && area !== "onsite" ? areas[area] : null;

  /* ---------- phones: a bottom sheet that snaps between peek, half and full ---------- */
  const asideEl = useRef<HTMLElement>(null);
  const topEl = useRef<HTMLDivElement>(null);
  const footEl = useRef<HTMLDivElement>(null);
  const [snap, setSnap] = useState<Snap>("half");
  const [dragH, setDragH] = useState<number | null>(null);
  const [dims, setDims] = useState({ frame: 0, top: 0, foot: 0 });
  useEffect(() => {
    const frame = asideEl.current?.parentElement;
    if (!phone || !frame) return;
    const measure = () =>
      setDims({
        frame: frame.clientHeight,
        top: topEl.current?.offsetHeight ?? 0,
        foot: footEl.current?.offsetHeight ?? 0,
      });
    measure();
    const ro = new ResizeObserver(measure);
    [frame, topEl.current, footEl.current].forEach((n) => n && ro.observe(n));
    return () => ro.disconnect();
  }, [phone]);
  const snapPx = (sn: Snap) => {
    const peek = dims.top + dims.foot;
    if (sn === "peek") return peek;
    if (sn === "full") return Math.max(peek, dims.frame - 88);
    return Math.max(peek, Math.round(dims.frame * 0.5));
  };
  const sheetH = phone && dims.frame ? (dragH ?? snapPx(snap)) : 0;
  useEffect(() => {
    // The map is sized to the snapped height, not every frame of a drag.
    if (dragH === null) onHeight(sheetH);
  }, [sheetH, dragH, onHeight]);
  // A pick (on the map or in the list) should leave room to see it on the map.
  useEffect(() => {
    if (selectedId) setSnap((sn) => (sn === "full" ? "half" : sn));
  }, [selectedId]);
  const drag = useRef<{ y: number; h: number; moved: boolean } | null>(null);
  const justDragged = useRef(false);
  const onSheetDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!phone || (e.target as HTMLElement).closest("[data-no-drag]")) return;
    drag.current = { y: e.clientY, h: sheetH, moved: false };
    e.currentTarget.setPointerCapture(e.pointerId);
  };
  const onSheetMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    if (!d) return;
    const dy = e.clientY - d.y;
    if (Math.abs(dy) > 5) d.moved = true;
    if (d.moved) setDragH(Math.min(snapPx("full"), Math.max(snapPx("peek"), d.h - dy)));
  };
  const onSheetUp = (e: React.PointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    drag.current = null;
    if (!d?.moved) return;
    justDragged.current = true;
    const dy = e.clientY - d.y;
    const h = d.h - dy;
    const order: Snap[] = ["peek", "half", "full"];
    let next = order.reduce((a, b) => (Math.abs(snapPx(b) - h) < Math.abs(snapPx(a) - h) ? b : a));
    // A short flick still moves one step in the direction of the drag.
    if (next === snap && Math.abs(dy) > 36) {
      const i = order.indexOf(snap) + (dy < 0 ? 1 : -1);
      next = order[Math.max(0, Math.min(2, i))];
    }
    setSnap(next);
    setDragH(null);
  };
  const cycleSnap = () => {
    if (justDragged.current) return void (justDragged.current = false);
    setSnap((sn) => (sn === "full" ? "half" : sn === "half" ? "full" : "half"));
  };

  return (
    <aside
      ref={asideEl}
      className={`absolute inset-x-0 bottom-0 h-[50%] md:h-auto md:inset-y-0 md:left-auto md:right-0 md:w-[22rem] z-[600] flex flex-col bg-white rounded-t-2xl md:rounded-none shadow-[0_-10px_30px_-12px_rgba(15,23,42,0.35)] md:shadow-none md:border-l border-border ${dragH === null ? "motion-safe:transition-[height] motion-safe:duration-200" : ""}`}
      style={sheetH ? { height: sheetH } : undefined}
      aria-label="Car parks and zones"
    >
      <div
        ref={topEl}
        onPointerDown={onSheetDown}
        onPointerMove={onSheetMove}
        onPointerUp={onSheetUp}
        onPointerCancel={onSheetUp}
        className="px-4 pt-1 pb-2 md:pt-4 md:pb-0 touch-none md:touch-auto select-none md:select-auto"
      >
        <button
          type="button"
          onClick={cycleSnap}
          aria-label={snap === "full" ? "Show more of the map" : "Show more of the list"}
          className="md:hidden flex w-full justify-center pt-1.5 pb-2 cursor-grab"
        >
          <span aria-hidden className="h-1.5 w-10 rounded-full bg-slate-300" />
        </button>
        <div className="flex items-center justify-between gap-2">
          <p className="text-sm font-semibold">
            Car parks &amp; zones
            {phone && snap === "peek" && (
              <span className="ml-1.5 font-normal text-muted-foreground">
                · {list.length} shown
              </span>
            )}
          </p>
          <button
            type="button"
            data-no-drag
            onClick={onDone}
            aria-label="Close map"
            title="Close map (Esc)"
            className="-mr-1.5 -my-1 grid place-items-center size-8 rounded-full text-slate-500 hover:text-slate-900 hover:bg-slate-100 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900"
          >
            <X className="size-4.5" />
          </button>
        </div>
      </div>
      <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
        <div className="px-4 pt-1 pb-3 md:pt-0 border-b border-border">
          {trip && (
            <div
              ref={tripEl}
              className={`mt-1.5 md:mt-2.5 mb-3 rounded-xl transition-shadow ${nudgeDay ? "ring-2 ring-accent-blue ring-offset-4" : ""}`}
            >
              {trip}
            </div>
          )}
          <div
            className="-mx-4 px-4 mt-1.5 md:mt-2.5 flex flex-nowrap md:flex-wrap gap-1.5 overflow-x-auto md:overflow-visible [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
            role="tablist"
          >
            {BROWSE_TABS.map((a) => {
              const on = a === area;
              const count =
                a === "all"
                  ? parkingProducts.length
                  : parkingProducts.filter((p) => p.area === a).length;
              return (
                <button
                  key={a}
                  type="button"
                  role="tab"
                  aria-selected={on}
                  onClick={() => {
                    onArea(a);
                    setSnap((sn) => (sn === "peek" ? "half" : sn));
                  }}
                  className={`shrink-0 inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 md:px-2.5 md:py-1 text-xs font-semibold cursor-pointer transition-colors ${
                    on ? "text-white border-transparent" : "bg-white border-border hover:bg-surface"
                  }`}
                  style={on ? { background: colour(a) } : undefined}
                >
                  {!on && (
                    <span
                      className={`inline-block size-2 ${a === "onsite" ? "rounded-full" : "rounded-[2px]"}`}
                      style={{ background: colour(a) }}
                    />
                  )}
                  {label(a)}
                  <span className={on ? "opacity-80" : "text-muted-foreground"}>{count}</span>
                </button>
              );
            })}
          </div>
          {zoneInfo && (
            <p className="mt-2 text-xs text-muted-foreground line-clamp-2 md:line-clamp-none">
              {zoneInfo.short} · {zoneInfo.summary}
            </p>
          )}
          {area === "onsite" && (
            <p className="mt-2 text-xs text-muted-foreground">
              Red and Green zones on the Knebworth estate, closest to the arena.
            </p>
          )}
        </div>

        <ul ref={listEl} className="flex-1 overflow-y-auto divide-y divide-border">
          {list.map((p) => {
            const locked = isLocked(p);
            const on = p.id === selectedId;
            const where = p.area === "onsite" ? "On-site" : areas[p.area].name;
            return (
              <li
                key={p.id}
                ref={(node) => {
                  if (node) rowEls.current.set(p.id, node);
                  else rowEls.current.delete(p.id);
                }}
              >
                <button
                  type="button"
                  disabled={locked}
                  onClick={() => onSelect(p.id)}
                  className={`w-full text-left flex items-start gap-3 px-4 py-2.5 transition-colors ${
                    on
                      ? "bg-primary/5"
                      : locked
                        ? "opacity-50 cursor-not-allowed"
                        : "hover:bg-surface cursor-pointer"
                  }`}
                >
                  <span
                    className={`mt-1 size-3 shrink-0 ${p.area === "onsite" ? "rounded-full" : "rounded-[3px]"}`}
                    style={{ background: p.colour }}
                    aria-hidden
                  />
                  <span className="flex-1 min-w-0">
                    <span className="flex items-center gap-1.5 flex-wrap text-sm font-medium">
                      <ParkCode code={p.code} colour={p.colour} />
                      {p.name}
                      {p.confirmed && (
                        <span className="inline-flex items-center gap-0.5 text-[10px] font-bold uppercase text-success bg-success/10 rounded-full px-1.5 py-0.5">
                          <ShieldCheck className="size-3" />
                          Confirmed
                        </span>
                      )}
                    </span>
                    <span className="mt-0.5 block text-xs text-muted-foreground">
                      {locked ? (
                        <>
                          <Lock className="inline size-3 -mt-0.5 mr-1" />
                          {p.requiresBlueBadge && !blueBadge
                            ? "Blue Badge holders only"
                            : "Saturday shows only"}
                        </>
                      ) : (
                        <>
                          {area === "all" && <span>{where} · </span>}
                          {p.area === "onsite" ? (
                            <span>{p.short}</span>
                          ) : (
                            <>
                              <Footprints className="inline size-3 -mt-0.5 mr-1" />
                              {p.walkMinutes ? `${p.walkMinutes} min walk` : "Walk time TBC"}
                            </>
                          )}
                          {p.capacity ? ` · ${p.capacity.toLocaleString("en-GB")} spaces` : ""}
                        </>
                      )}
                    </span>
                  </span>
                  <span className="text-sm font-semibold whitespace-nowrap">
                    {formatPrice(p.price)}
                  </span>
                  {on && <Check className="size-4 text-primary shrink-0 mt-0.5" />}
                </button>
              </li>
            );
          })}
        </ul>
      </div>

      <div
        ref={footEl}
        className="relative z-10 p-3 space-y-2.5 bg-slate-100 border-t border-slate-200 shadow-[0_-6px_16px_-8px_rgba(15,23,42,0.18)]"
      >
        {selected && onQty && (
          <>
            <p className="hidden md:flex items-center gap-1.5 px-1 text-[11px] font-bold uppercase tracking-wide text-slate-500">
              Your selection
            </p>
            <div
              className={`rounded-xl bg-white border border-slate-200 shadow-sm px-3 py-2.5 md:p-3 space-y-3 ${phone && snap !== "peek" ? "hidden" : ""}`}
            >
              <div className="flex items-center gap-2 min-w-0">
                <span
                  className={`size-3 shrink-0 ${selected.area === "onsite" ? "rounded-full" : "rounded-[3px]"}`}
                  style={{ background: selected.colour }}
                  aria-hidden
                />
                <ParkCode code={selected.code} colour={selected.colour} />
                <span className="flex-1 min-w-0 truncate text-sm font-semibold">
                  {selected.name}
                </span>
                <span className="text-xs text-muted-foreground whitespace-nowrap">
                  {formatPrice(selected.price)} each
                </span>
              </div>
              <div className="hidden md:flex items-center justify-between gap-3 rounded-lg bg-slate-50 border border-slate-200 pl-3 pr-1.5 py-1.5">
                <span className="text-sm font-semibold">
                  {selected.id === "campervan" ? "Campervans" : "Vehicles"}
                </span>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => onQty(Math.max(1, qty - 1))}
                    disabled={qty <= 1}
                    className="size-8 bg-white border border-slate-300 rounded-full grid place-items-center disabled:opacity-30 hover:border-accent-blue transition-colors cursor-pointer"
                    aria-label="Remove vehicle"
                  >
                    <Minus className="size-3.5" />
                  </button>
                  <span
                    className="w-7 text-center font-bold tabular-nums text-base"
                    aria-live="polite"
                  >
                    {qty}
                  </span>
                  <button
                    type="button"
                    onClick={() => onQty(Math.min(maxQty, qty + 1))}
                    disabled={qty >= maxQty}
                    className="size-8 bg-white border border-slate-300 rounded-full grid place-items-center disabled:opacity-30 hover:border-accent-blue transition-colors cursor-pointer"
                    aria-label="Add vehicle"
                  >
                    <Plus className="size-3.5" />
                  </button>
                </div>
              </div>
            </div>
          </>
        )}
        {selected && onSlot && fixtureId && (
          <div className="rounded-xl bg-white border border-slate-200 shadow-sm p-3">
            <ArrivalSlotPicker
              tone="light"
              columns={2}
              productId={selected.id}
              fixtureId={fixtureId}
              qty={qty}
              value={slot}
              onPick={onSlot}
            />
          </div>
        )}
        <div className="flex items-end gap-2.5">
          {selected && onQty && (
            <div
              className="md:hidden flex items-center gap-1 shrink-0 rounded-xl bg-white border border-slate-200 p-1"
              role="group"
              aria-label={
                selected.id === "campervan" ? "Number of campervans" : "Number of vehicles"
              }
            >
              <button
                type="button"
                onClick={() => onQty(Math.max(1, qty - 1))}
                disabled={qty <= 1}
                className="size-9 rounded-lg grid place-items-center disabled:opacity-30 cursor-pointer"
                aria-label="Remove vehicle"
              >
                <Minus className="size-4" />
              </button>
              <span className="w-5 text-center font-bold tabular-nums text-base" aria-live="polite">
                {qty}
              </span>
              <button
                type="button"
                onClick={() => onQty(Math.min(maxQty, qty + 1))}
                disabled={qty >= maxQty}
                className="size-9 rounded-lg grid place-items-center disabled:opacity-30 cursor-pointer"
                aria-label="Add vehicle"
              >
                <Plus className="size-4" />
              </button>
            </div>
          )}
          <div className="flex-1 min-w-0 space-y-2.5">
            {selected && inCart && onNext ? (
              <>
                <p className="flex items-center justify-center gap-1.5 text-xs font-semibold text-success">
                  <Check className="size-3.5" strokeWidth={3} />
                  {qty} {qty === 1 ? "vehicle" : "vehicles"} in your cart
                </p>
                <button
                  type="button"
                  onClick={onNext}
                  className="w-full inline-flex items-center justify-center gap-1.5 rounded-xl bg-foreground text-background text-sm font-semibold py-3 md:py-2.5 cursor-pointer hover:opacity-90"
                >
                  {nextLabel}
                  <ChevronRight className="size-4" />
                </button>
              </>
            ) : selected && onAddToCart ? (
              <button
                type="button"
                onClick={onAddToCart}
                disabled={needsSlot}
                className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-foreground text-background text-sm font-semibold py-3 md:py-2.5 cursor-pointer hover:opacity-90 disabled:opacity-40 disabled:cursor-not-allowed"
              >
                {needsSlot ? (
                  "Choose an arrival time"
                ) : (
                  <>
                    <ShoppingCart className="size-4" />
                    {cartDiffers ? "Update cart" : "Add to cart"} ·{" "}
                    {formatPrice(selected.price * qty)}
                  </>
                )}
              </button>
            ) : needsDay && trip ? (
              <button
                type="button"
                onClick={pointToDay}
                className="w-full rounded-xl bg-foreground text-background text-sm font-semibold py-3 md:py-2.5 cursor-pointer hover:opacity-90"
              >
                Select the day
              </button>
            ) : (
              <button
                type="button"
                onClick={onDone}
                className="w-full rounded-xl bg-foreground text-background text-sm font-semibold py-3 md:py-2.5 cursor-pointer hover:opacity-90"
              >
                Back to booking
              </button>
            )}
          </div>
        </div>
      </div>
    </aside>
  );
}

type Snap = "peek" | "half" | "full";

/** Tracks a CSS media query (false during server render). */
function useMediaQuery(query: string) {
  const [match, setMatch] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia(query);
    const on = () => setMatch(mq.matches);
    on();
    mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, [query]);
  return match;
}

function allBounds(Lf: typeof Leaflet) {
  const b = Lf.latLngBounds([[VENUE.lat, VENUE.lng]]);
  parkingProducts.forEach((p) => b.extend(p.centre));
  return b;
}

function tooltipHtml(p: ParkingProduct) {
  const where = p.area === "onsite" ? "On-site" : areas[p.area].name;
  const spaces =
    (p.capacity ? ` · ${p.capacity.toLocaleString("en-GB")} spaces` : "") +
    (p.walkMinutes ? ` · ${p.walkMinutes} min walk` : "");
  const badge = p.confirmed
    ? ` · <b style="color:#15803d">Confirmed</b>`
    : p.requiresBlueBadge
      ? " · Blue Badge only"
      : p.saturdayOnly
        ? " · Saturdays only"
        : "";
  return `<strong>${productLabel(p)}</strong><br/><span>${where}${spaces}${badge}</span><br/><span>${formatPrice(p.price)} ${p.unit} · ${tapOrClick()} to choose</span>`;
}

function tapOrClick() {
  return typeof window !== "undefined" && window.matchMedia?.("(pointer: coarse)").matches
    ? "tap"
    : "click";
}
